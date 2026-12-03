# D·2 — Frrata → partner lifecycle mail
Status: done · Date: 2026-12-02
**Mockup:** https://claude.ai/artifact/Y3QqNGqD1bSCq8TGg1dF2w (`docs/mockups/2026-12-02-partner-lifecycle.html`)
**Approved:** owner, 2026-12-02 (five mails — application approved/declined, member invited/accepted/removed;
member accepted in-app only, no separate mail; static buttons, no magic link; passkey request dropped — it already
ships, see § Dropped in the mockup)
**Review:** architecture-reviewer — RETHINK on draft 1, fixed, 2026-12-02 · tenancy-auditor — FIX BEFORE MERGE on
draft 1, fixed, 2026-12-02 · security-reviewer — FIX BEFORE MERGE on draft 2, fixed below, 2026-12-02 · speed-reviewer
— n/a: no new table, no new background job; the one new write path rides D·1's already-measured `partner_notices`
drain, and `staff_notices`' existing drain already carries its own volume (speed finding in staff passkeys spec)

Spec: `docs/specs/2026-12-02-partner-and-brand-emails.md` § D·2 (revised twice — both review passes folded in).
Findings map at the foot of this plan.

## Regression net (before any change)
`npm test` green on main (post D·1 merge). e2e flows that exercise what this touches: `80-partner-team` (invite →
accept → remove, the exact three definers task 2-4 write into), `40-partners` (the owner-accepts/owner-removes
side of a partner link, unaffected by this plan but shares `partner_links` context), `98-partner-credits` (reads
`staff_notices`-adjacent mail plumbing). No e2e flow exercises `decidePartner`/Admin › Partners' approve/decline
today — a real gap, not fixed here (Admin flows have no e2e coverage yet, a pre-existing condition, out of scope).

## Corrected design (what changed from the spec's first and second drafts, and why — full detail in the spec)
- **Not six mails, five** — passkey request already ships (`app_partner_notify('partner_request_made', ...)`,
  drizzle/0190); building it again would have duplicated a working mail and invented an in-app path that cannot
  exist for an owner's-own request (a master admin has no partner membership).
- **No magic sign-in link in a button** — it can only be minted inside Supabase's Send Email Hook; no service-role
  key exists to mint one elsewhere (deliberately). `application_approved` and `member_invited` carry a static
  `/partner` button instead, like `store_invite` already does.
- **The decision and its mail are one definer**, not a plain `UPDATE` plus a later queue write — `decidePartner`'s
  own re-check ("is it decided") read columns `frata_admin` can write itself, proving nothing; replay was open.
  `admin_decide_partner` does the conditional update and the mail write atomically, and `frata_admin`'s column
  `UPDATE` grant on the decision columns is revoked.
- **`member_accepted` is in-app only** — D·1's own drain already mails every `partner_notices` row; a second,
  separate email would double-mail the same fact.
- **No kind-prefix guessing** for `staff_notices`' button/footer — each new kind gets its button and footer named
  explicitly in the sender's switch, not inferred, after the kind-prefix guess was shown to misfire (it would have
  handed an applicant an "Open Frrata Admin" button).

## Data (migration 0205; three new `staff_notices` kinds, one new `partner_notices` kind, one new definer, two
new writes inside existing definers — no new table)

- **`staff_notices_kind` constraint** (`drizzle/0109`, widened): adds `'application_approved'`,
  `'application_declined'`, `'member_invited'`, `'member_removed'`. None is prefixed `partner_` —
  `isPartnerNotice()`'s "also mails the owner, and every admin for an owner's own request" footer does not apply
  to any of these (each goes to exactly one person).
- **`admin_decide_partner(p_staff uuid, p_partner uuid, p_approve boolean, p_reason text) returns boolean`** —
  `search_path = ''`, revoked from `public, anon, authenticated, service_role, frata_app`, granted to `frata_admin`
  only. Shaped like `admin_end_partner` (`drizzle/0124:536`): checks `platform_staff.role = 'admin'` itself (never
  trusts the caller), runs `update partners set approved_at = now(), approved_by = p_staff` (or the decline
  columns, with `p_reason` capped `btrim`'d 1–300 server-side, not just by the Zod caller) `where id = p_partner and
  approved_at is null and declined_at is null returning email, coalesce(nullif(business_name,''), name)`. Writes
  the `staff_notices` row **only when that update returned a row** — an already-decided partner can never be
  mailed again. Revoke `frata_admin`'s column `UPDATE` on `approved_at`/`approved_by`/`declined_at`/`declined_by`/
  `decline_reason` in the same migration, now that only this definer may set them.
- **`app_partner_invite`** (`drizzle/0131:184`, `create or replace`): one more insert after the existing
  `partner_members` insert — a `staff_notices` row, kind `member_invited`, `to_email = v_email`, `about =
  left(coalesce(nullif(me.business_name,''), me.name), 60)` (plain text, control characters stripped — never an
  href), `detail = p_role`. The real OTP sign-in mail is untouched; this is a second, separate mail.
- **`app_partner_remove_member`** (`drizzle/0129:662`, `create or replace`): inside the existing `if r.user_id is
  not null then` block (which already means "this was an accepted member" — the exact guard security review asked
  for, read server-side from the locked row, never a parameter) — a `staff_notices` row, kind `member_removed`,
  `to_email` from `auth.users` via `r.user_id` (never the invite-time `partner_members.email`, which can go stale),
  `about = left(coalesce(nullif(me.business_name,''), me.name), 60)`.
- **`partner_notices` kind widened** (`drizzle/0203`'s check): adds `'member_joined'` (distinct from the table's
  existing `approved`/`declined`, which name a brand decision, not a team one). **`partner_notice_from_accept(p_tenant
  uuid placeholder unused, p_member uuid)`-style internal definer, no grant** (like `_from_removal`/`_assign`/
  `_budget`, never `_from_brand`'s `frata_app` grant) — called from inside `app_partner_accept`
  (`drizzle/0131:288`) once accept succeeds: resolves the live owner (`select id from partner_members where
  partner_id = r.partner_id and role = 'owner' and removed_at is null`), writes one `partner_notices` row to that
  owner, `kind = 'member_joined'`, `client = left(v_email, 80)` (the joined person's own email — this event has no
  client store, so the table's NOT NULL `client` column holds the one fact this kind actually has), `detail = r.role`
  (`'lead'`/`'builder'`), `href = '/partner/team'`, dedupe `'member_joined:' || p_member` (one-shot per accepted
  invite row — never a day suffix: two people joining the same day must not share a key).
- **`partner_notices_claim`** (`drizzle/0204:179`, carry-over fix): joins `partners` and adds `and p.suspended_at is
  null` — the spec claimed this was already fixed after D·1; it wasn't.
- **Words**: `src/domains/partners/notices.ts` gets `member_joined`'s title/body (`"${email} joined your team"`,
  `"They're now a ${roleLabel} on your team."`), tone `neutral`. `src/domains/email/staff-security.ts` gets the four
  new `StaffNoticeKind` cases (words only — `about`/`by`/`detail` in, `{subject, body}` out, same shape as every
  existing case). `src/lib/admin/staff-notices.ts`'s button/footer switch gets four new explicit arms: `null` button
  for `application_declined`/`member_removed`, `{label:'Sign in', href: /partner}` for
  `application_approved`/`member_invited`; each with its own footer line (never falling through to the "every
  master admin" default, which is for staff-side kinds only).

## Tasks (each ends with its tests, `npm test`, typecheck, impact-reviewer on its diff)

1. **Migration 0205**: `staff_notices_kind` widened, `admin_decide_partner`, the two `create or replace` definer
   edits (`app_partner_invite`, `app_partner_remove_member`), `partner_notices` kind widened,
   `partner_notice_from_accept` (no grant) and its call from `app_partner_accept`, the `partner_notices_claim`
   suspension-join fix, the revoke of `frata_admin`'s column `UPDATE` on the decision columns. Proof: a
   `scripts/verify/tenancy.sql` section mirroring D·1's § 114 — an already-decided partner replayed through
   `admin_decide_partner` writes no second mail row; a removed-but-never-accepted invite writes no `member_removed`
   row; `member_joined` reaches only the live owner, never a removed or different partner's owner.
2. **`decidePartner()` calls `admin_decide_partner`** (`src/lib/admin/partners.ts`) instead of a raw `UPDATE` —
   same return shape callers already expect, so `decidePartnerAction` (`src/app/(admin)/admin/partners/actions.ts`)
   drops its `sendSignInLink()` call entirely (the mail is now written inside the definer) and its "Sign-in link
   sent" / "did not send" reply text, replaced by a plain "Approved."/"Declined." — the approval already stands
   without a sign-in email; the applicant signs in normally.
3. **Wire the mail words**: `staffSecurityWords` (new cases), `staff-notices.ts` (new button/footer arms),
   `src/domains/partners/notices.ts` (`member_joined` words, `noticeTone` case).
4. **`sendStaffNotices` drain**: no code change (it already drains every `staff_notices` row); confirm the four new
   kinds render through it with a unit test on `staffSecurityWords` per kind, and an integration test inserting one
   row of each new kind and reading back the rendered subject/body/button/footer.
5. **e2e**: extend `80-partner-team.mjs` to assert the new `member_invited` and `member_removed` mail rows (same
   `asked()` helper the flow already uses for the invite's sign-in mail) and the `member_joined` in-app notice
   (owner's `/partner/notices` bell count and row, mirroring `100-partner-notices.mjs`'s assertions). Add one new
   step to a flow covering Admin › Partners' approve/decline (there is none today — a short, focused addition, not
   a new flow file) asserting `admin_decide_partner`'s one-mail-ever guarantee: decide once, read the mail row;
   attempt `decidePartnerAction` again, confirm no second row.
6. **Record the practice**: `frata-architecture` gets a line on `admin_decide_partner`'s shape (decide-and-notify as
   one definer, never a plain `UPDATE` plus a later queue write, when the "is it decided" check would otherwise read
   columns the same role can write) — the same lesson D·1 already recorded for `partner_notices_claim`'s dedupe keys,
   one level up.

## Findings map
| Reviewer | Verdict (draft) | Finding | Fixed as |
|---|---|---|---|
| architecture-reviewer | RETHINK (1) | `signInHref` can't be minted outside Supabase's hook | static `/partner` button, drop the post-approval sign-in send |
| architecture-reviewer | RETHINK (1) | passkey_request already mailed via `app_partner_notify` | dropped from D·2 entirely |
| architecture-reviewer | RETHINK (1) | `member_accepted` would double-mail D·1's own drain | in-app only, no separate mail |
| architecture-reviewer | RETHINK (1) | no queue for the four truly mail-only events | ride `staff_notices`, written inside existing definers |
| tenancy-auditor | FIX BEFORE MERGE (1) | `invitedBy` lookup collides across a person's partners | join on `partner_id`, not just `user_id` (moot — invite mail now reads the inviting owner directly, not `invitedBy`) |
| tenancy-auditor | FIX BEFORE MERGE (1) | owner's-own passkey request can't key to `partner_notices` | moot — passkey_request dropped |
| security-reviewer | FIX BEFORE MERGE (2) | decision mail replayable; admin re-check circular | `admin_decide_partner` — one definer, update-then-mail, mail only if update returned a row |
| security-reviewer | FIX BEFORE MERGE (2) | `staff_notices` sender can't send a no-button mail correctly | explicit per-kind button/footer arms, no prefix guessing |
| security-reviewer | FIX BEFORE MERGE (2) | invite mail could carry unsanitised partner text to any address | capped, stripped, plain text, never in an href |
| security-reviewer | FIX BEFORE MERGE (2) | removal mail recipient/guard sourcing | read from the locked row and `auth.users`, never a parameter or stale email |
| security-reviewer | FIX BEFORE MERGE (2) | `member_joined`'s `client`/`detail` undefined | defined above; dedupe `'member_joined:' || member id`, one-shot |
| security-reviewer | FIX BEFORE MERGE (2) | `partner_notices_claim` suspension join still missing | added in this migration |

## Deviations (BUILT AS DRAWN, CLAUDE.md)
None — no screen was drawn for D·2 (mail only, plus one reused in-app row through D·1's own already-approved
component); the mails' wording, built and e2e-verified, matches the mockup's final revision exactly.

## As-built
Tasks 1–5 executed and verified on a real throwaway Postgres (§ 115 proof) and real browser e2e (`40-partners`,
`80-partner-team`, both green on the new assertions). Task 6 (record the practice) was attempted in
`frata-architecture` SKILL.md and reverted — the file sits at its 500-line cap, the same wall D·1 hit; the lesson
stays recorded here and in the migration's own comments instead, same precedent as D·1's reverted bullet.

One pre-existing, unrelated flow failure surfaced while verifying: `e2e/flows/40-partners.mjs` ("Frata approves in
Admin") fails later in its own step on a stale heading ("Frrata approves your first passkey") that matches no text
anywhere in `src/` — confirmed already failing identically on `main` before this branch existed (the earlier
release-agent run's baseline). Not a D·1 or D·2 regression; flagged, not fixed here (out of scope for this plan).
