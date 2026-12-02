# Partner and brand emails — closing the email map
Status: active (D·1 and D·2 built; D·3 parked by the owner alongside shopper marketing) · Date: 2026-12-02 · Mockup: https://claude.ai/artifact/3SDoJCcop5w69oYim4pPZx
(`docs/mockups/2026-12-02-partner-notices.html`) · Approved: owner, 2026-12-02 (D·1: all six events, email + in-app,
none required; colour by kind; detail drawer; the needs-you popup as a new third popup kind)
Builds on: `docs/specs/2026-11-08-messaging.md` (E·0–E·2, built), `docs/plans/2026-11-11-email.md` (held: partner
notices, E·3 own domain), `docs/specs/2026-11-11-email-marketing.md` (parked by the owner, 2026-11-11)

## Goal
Problem 1 (COD/RTO) already gets order emails; problem 6 (true profit) and partner retention are unserved. A partner
who finds out a client ended the engagement from a dead login, or a merchant who never hears a partner's draft is
ready, both cost Frrata a relationship it didn't have to lose. Measure: partner notices delivered ÷ events that
should raise one = 100% (none today); share of shop order mail sent from the shop's own domain once E·3 ships;
no new support ticket of the form "how do I know what my partner/client did."

## Job
Every pair in the product tells the other what it needs to know, in writing it recognises as its own, without a
developer and without reading English-teacher prose.

## What exists today (code map, 2026-12-02)
One engine, two layouts, already built and shipped (E·0–E·2, 2026-11-11):

| Pair | Exists? | How | Where |
|---|---|---|---|
| Frrata → merchant | **Yes** | `frrataEmail` layout; billing, support-visit-opened, handover accepted/owner changed, Admin compose (fan-out) | `src/domains/email/notices.ts`, `src/lib/email/notice-sender.ts` |
| Merchant → shopper | **Yes** | `shopEmail` layout, shop's own logo/accent (`emailBrand`), per-kind wording overrides (`shop_emails`), Settings editor + preview + test send | `src/domains/email/{words,layouts}.ts`, `src/app/(console)/console/settings/emails` |
| Frrata → partner | **Partial** | `frrataEmail` layout, but only Studio-credit billing (low balance, 80% budget, pre-debit, renewal failed, paid, details changed) | `src/domains/email/partner-credits.ts` |
| Frrata → staff | **Yes** | `frrataEmail` layout, security-relevant staff mail | `src/domains/email/staff-security.ts` |
| Sign-in (all roles) | **Yes, but generic** | Supabase's magic-link mail through the Send Email Hook — same template for a merchant member, a partner invite, a handover accept. Reused, not written for the moment | `src/app/api/auth/send-email/route.ts`, `handover-actions.ts`, `partner/team/actions.ts` |
| **Partner ↔ merchant, every non-billing event** | **No** | Nothing raises a notice for: a partner invited to build a store, a handover offered/accepted, a client ends the engagement, a change request approved/declined, a store/page published, an assignment added/removed, a Builder draft ready for review | — (held, E·1 task list, "partner notices held") |
| Shopper marketing (campaigns, flows) | **No** | Designed, mockup approved for review, **parked by the owner 2026-11-11** | `docs/specs/2026-11-11-email-marketing.md` |
| Own domain for shop mail | **No** | Every shop's order mail still sends from the shared `frratamail.app`; a shop's logo and accent are on the mail, but the **From domain is Frrata's, not the shop's** | held as E·3 |

So three of the six pairs the request named are unserved: **merchant → partner**, **partner → merchant**, and the
non-billing half of **Frrata → partner**. The fourth gap — shopper marketing — is a deliberate park, not an oversight;
it is not reopened here except where E·3 is a shared prerequisite.

## Research — what to take
- **Shopify Partners / agency platforms** (Shopify Partner Dashboard, Webflow, WordPress agency plugins): the
  platform, not the agency, sends the client-facing mail, worded platform-neutral ("A collaborator was added to your
  store") — the agency never gets its own From address or logo inside it. *Taken:* Frrata stays the one sender for
  partner↔merchant mail too; a partner gets no visual identity in it, only its name as a fact ("Studio Ten added a
  change"). This avoids a second branding system and a second trust question (whose name is this mail really from).
- **Stripe Connect, Linear workspaces** (in-app inbox + typed email, critical types locked on): confirms the existing
  `notices` + `notice_prefs` table already built for merchants is the right shape for partners too — same engine,
  new audience, not a new system.
- **Baymard / Courier.com (dark mode, logos on a plate)**: already followed by the two existing layouts; nothing new
  needed here.
- *No current source found* on Indian-market partner/agency email conventions — "Indianism" in content means tone
  (see below), not a new design pattern; treated as unverified where it would otherwise be cited as a convention.

### On "Indianism" and simple wording
The shop layout and `words.ts` already read as direct, warm, short sentences ("We've got your order and we're
getting it ready," "Finish paying to keep your order, or choose pay on delivery") — COD-aware, rupee-first, no
corporate filler. That register should carry into partner and notice mail (e.g. "Studio Ten's access to Vibe
Clothing ended" rather than "Your collaborator access has been revoked"). Two decisions for the owner:
1. **No regional-language mail yet.** English stays the only language (as `words.ts` already states, spec § 8);
   nothing in this proposal changes that. A Hindi/regional pass is a separate, later decision with its own cost
   (translation, RTL-safe layout checks) and no signal yet that it is needed.
2. **Festive-calendar subject lines belong to the parked marketing spec**, not here — pulling them into transactional
   mail (e.g. a "Shipped" email wished Diwali) mixes an operational message with a promotional one and risks the
   Gmail/Microsoft bulk-sender rules already in `frata-integrations` § Email. Recommendation: leave festive tone to
   M·4 when marketing is unparked.

## Design — the three mails this proposal adds, and the one deliverability fix

**D·1 Partner notices (revives E·1's held item) — revised 2026-12-02 after architecture, tenancy, security and
speed review (all four: RETHINK/FIX BEFORE MERGE as first written).** The first draft said this "reuses `notices` /
`notice_prefs` / `app_admin_notice_fanout` exactly." That is wrong and would have leaked: a partner has no
`tenant_id` (one partner serves many client tenants), so a row written under a shop's tenant is readable by that
shop's own Staff and, after a relink, by a *later* partner. The sender would mail the same facts to every member of
that shop through `app_notice_members`. Corrected design:

- **One own table, no reuse of `notices`/`notice_reads`/`notice_prefs`/`outbox`.** `partner_notices` — platform
  scope, no grant to any role, RLS `using (false) with check (false)` (the pattern `partner_credit_notices` already
  uses), keyed on `partner_id` and `partner_member_id` (never `tenant_id`; a tenant id is the row's *subject*,
  never its access key). As built: one recipient per row, so read state (`read_at`) and the mail queue's send
  state live on that same row — no second table, no join. Read only through a definer (`app_partner_notices(uid)`)
  that resolves the caller's own live partner membership the way `app_pm_live` and `app_partner_clients` already
  do. Mail never uses the shared `outbox` (`outbox.tenant_id` is `not null`; a partner row has none) — its own
  claim/done definers (`partner_notices_claim`/`partner_notices_mail_done`), the `partner_credit_notices` pattern.
- **Five events, corrected audience and direction** (the first draft had two directions wrong and two events that
  don't exist yet — see Deviations):
  1. **Client approved a change** — raised inside `decideBrand`'s own transaction (`src/lib/content/save.ts`), not a
     separate notify step; recipient is the proposal's `proposed_by` partner member, resolved and copied (summary,
     ≤120 characters, the decision's own words) at decision time — never read back out of `brand_proposals` from the
     partner side, which has no tenant context to read it with.
  2. **Client declined a change** — same trigger and recipient as 1.
  3. **Client ended the engagement** — raised inside `app_remove_partner`/`admin_end_partner`'s own transaction; one
     notice, to the removed member only, never one per thing that closes as a result.
  4. **A person was assigned to a client** — raised inside `app_partner_assign`, owner-triggered only, only on an
     actual change (not a no-op reassignment), to the assigned person.
  5. **Budget raised — partner-internal, not merchant-facing** (the first draft had this backwards). Raised inside
     `app_partner_set_budget`; recipients are the partner owner and the Leads assigned to that client, never the
     merchant. No button; it is a fact, not a decision.
  All five are FYI: no popup, in-app + email, email coalesced to one open notice per subject per day (the
  `app_ask_owner` dedupe pattern), recipients re-checked at send time (still live, still assigned, partner not
  suspended, link not removed) since mail can go out minutes after the event.
- **Deferred out of D·1 (not a UI gap — a missing mechanism; recorded under Out of scope):**
  - *Handover offered.* It already has its own secure, email-bound accept flow (`src/app/handover/actions.ts`,
    `claimKey`/`acceptHandoverAction`) — adding a second, notice-based Approve/Decline on top of it is exactly the
    hole the security review caught (nobody but the invitee can safely decide it that way, and before acceptance the
    store has no owner, so a tenant-scoped notice would reach the wrong people). If it ships at all it is FYI-only,
    to the partner's own team, with no buttons — the decision stays on the existing link.
  - *Draft ready for review.* No review/publish-draft mechanism exists anywhere in the code today. A notice needs
    something to point at; building the review flow itself (an immutable draft version, an Approve bound to that
    exact version, a refusal if the draft changed since) is a separate feature with its own spec and mockup.
- **The console's existing mark-on-view also changes.** With an Unread filter in the redesigned page, marking
  everything on a page *read* the moment it's viewed defeats the filter. Read moves to: a row is read when its
  **drawer opens**, not when the list renders. This applies to the merchant console's existing Notices page too,
  not only the new partner one — the ten-minute "already read, skip the optional email" rule keeps using that same
  moment.
- **The "needs you" popup ships for the one case that already justifies it**: a brand/checkout change waiting on
  the owner or a Manager. It is not invented for the other four partner events (none of them need a decision) or
  for the two deferred ones. "Is anything still waiting" is asked of the *source* (`brand_proposals.decision is
  null` for the caller's tenant) as a scalar subquery folded into the page's existing `navCounts` call — never a
  scan over `notices` (measured at 20 ms and growing with the whole table when tried the naive way) — so it adds no
  new statement or round trip. The popup component itself loads with `next/dynamic` only when that check is true,
  so pages that show nothing pay nothing against their JS budget (Orders has 0.8 kB of headroom left in Neel).
- Partner workspace gets its own `/partner/notices` page, visually the same component (colour by kind, the drawer),
  reading from `app_partner_notices` instead of `listNotices`.

**D·2 Frrata → partner, the rest of the lifecycle.** Same `frrataEmail` layout and `partner-credits.ts` pattern,
new facts: application approved/declined, a member invited/accepted/removed, a passkey request needing the owner's
decision (today only in-app — a partner who isn't looking at the screen misses it).

**D·3 Own domain for shop mail (E·3, the deliverability prerequisite).** Without this, "customized as per the
merchant" is half true: the shop's logo and colour are there, but every inbox shows the mail came from
`frratamail.app`. Two consequences worth the owner's attention: (a) a shop that later wants marketing mail cannot
have it (the marketing spec already makes this a hard requirement, since Gmail judges bulk sending by the From
domain); (b) order mail itself reads more trustworthy, and resists spoofing better, from the shop's own domain.
This is **shared infrastructure**, not a new template — the layouts are unchanged; only the sending domain and its
SES identity per shop move.

**Not proposed:** a partner-branded visual layer (logo/colour) on any mail, a block/visual editor beyond the
existing plain-text field overrides, or any change to the parked marketing spec.

## Design review (frata-planning § 3 — run 2026-12-02: architecture, tenancy, security, speed; all four returned
RETHINK/FIX BEFORE MERGE against the first draft above the line in § Design; the design above is the corrected one,
folding every finding. Full reports kept in the plan's Findings map.)
- **Tenancy/security** — `notices`/`outbox` do not extend to a partner audience (no `tenant_id` of their own); fixed
  by `partner_notices` as its own platform-scope table pair, `using (false)` RLS, definer-only reads keyed to the
  live partner membership, never a tenant filter. Every write happens inside the existing state-changing definer
  (`decideBrand`, `app_remove_partner`, `app_partner_assign`, `app_partner_set_budget`), never a separate
  `notify(kind)` call a lower-privileged role could reach. Recipients re-checked at send time. `handover offered`
  stays on its existing email-bound accept action; no new notice-based decide path for it.
- **Modularity/SSOT** — a new small domain module (`src/domains/partners/notices.ts`, mirroring
  `src/domains/email/notices.ts`'s shape: types, tone, words) rather than bending the merchant one; one pure
  `noticeTone(type, state)` function is the single source for colour, read by both the console and partner pages
  (the first mockup drew "Approved" in two different colours in two places — exactly the drift this prevents).
- **YAGNI** — partner visual branding, regional language, festive tone, and (newly) a notice-based decision path
  for handovers and an unbuilt draft-review flow are all deliberately left out, each with the signal that reopens
  it (named above and in Out of scope).
- **Scalability/speed** — measured on a 10× seed (220k existing notices, 120k partner-notice rows for a 200-client
  agency): the corrected design's reads are sub-millisecond with `(partner_member_id, created_at desc)` and a
  partial `where read_at is null` index; the naive "ask `notices`" version of the popup check was a 20 ms seq scan
  and is replaced by asking the source table directly. Outbox-equivalent volume for the five events is under 0.2
  rows/s against the drain's 26 rows/s — no new hot path. D·3 is unchanged by this revision.
- **Maintainability/customizability** — still one template engine (`frrataEmail`); partner mail is Frrata's own
  operational voice, no per-partner overrides, matching Research's "no second branding system" call. The popup
  component is lazy-loaded so pages that never need it (four of the five events, both deferred ones) pay nothing.

## Out of scope (with the signal that brings each back)
- Shopper email marketing — stays parked; reopened only by the owner.
- Any partner-visible branding on mail — reopened if a partner explicitly asks and the owner agrees it is worth a
  second trust surface.
- Regional-language mail — reopened by a measured support signal, not by this proposal.
- WhatsApp for any of these pairs — M·1 territory, not written here.
- **A notice-based decision path for a handover offer** — reopened only if the existing accept-by-link flow proves
  insufficient in practice (a real support ticket, not a hypothetical).
- **"Draft ready for review" as a notice** — reopened once a review/publish-draft flow exists to point at; that
  flow is its own spec, not a line item here.
- **Partner notice preferences as a full Settings page** — D·1 ships the five events at their one default
  (email + in-app, not switchable); a partner "Your notifications" page is reopened only if a partner asks to turn
  one off.

## Phases (mockup before code, per Rule 1)
1. **D·1 Partner notices** — events, definer, workspace bell/page, 4–6 notice kinds. **Built, 2026-12-02.**
2. **D·2 Frrata → partner lifecycle mail** — application, membership, passkey-request kinds on the existing layout.
3. **D·3 Own domain (E·3)** — **parked by the owner, 2026-12-02**, alongside shopper marketing (§ Out of scope).
   SES identity + DNS per shop, cutover of existing order mail; unblocks marketing later if the owner reopens it.

## D·2 design — Frrata → partner, the rest of the lifecycle (revised 2026-12-02 evening, after architecture (RETHINK)
and tenancy (FIX BEFORE MERGE) review — both findings folded in; the draft below the line is kept only as the record
of what was wrong and why.)

**What the first draft got wrong, in order of how badly:**
1. **`signInHref` can't exist.** A real sign-in link is minted once, only inside Supabase's Send Email Hook
   (`src/app/api/auth/send-email/route.ts`), from `signInWithOtp`. There is no service-role key (deliberately —
   CLAUDE.md), so nothing else in the app can mint one; queuing it into a mail row would also put a live credential
   somewhere `frata_admin` claims to read mail, not auth. **Fixed:** `application_approved` and `member_invited`
   carry a static `/partner` button — no credential — exactly the pattern `store_invite` already uses. For
   `application_approved` the applicant already has an account (`partners.userId` is `not null` from the moment
   they applied) — so the old post-approval `sendSignInLink()` call is simply dropped, not replaced; they sign in
   the normal way. For `member_invited`, the real OTP mail (unworded, generic) still goes out exactly as it does
   today — this is a **second, separate** mail that only says what happened, same two-mail shape as `store_invite`.
2. **`passkey_request` already has a mail.** `app_partner_pk_request` (`drizzle/0190`) already calls
   `app_partner_notify('partner_request_made', ...)`, which queues `staff_notices` mail to the requester, their
   owner, and — for an owner's own request — every master admin (`src/lib/admin/staff-notices.ts`). Admin › Today
   already lists an owner's open request (`admin_waiting_passkeys`, `drizzle/0138`). **Fixed:** dropped from D·2
   entirely. No new mail, no new in-app row, no `forAdmin` case (deleted — `partner_notices` is keyed to a partner's
   own live membership; a master admin has none, and the table's `href` check refuses anything outside `/partner/`
   on top of that). If the owner wants friendlier wording on the existing mail, that's a one-line `staff-notices.ts`
   edit, not a D·2 task.
3. **`member_accepted` would have double-mailed.** D·1's own drain already mails every `partner_notices` row
   (`partner-notice-sender.ts`). `lifecycleMail`'s separate email for this kind was a second, redundant mail saying
   the same thing. **Fixed:** `member_accepted` is in-app only, through the table and sender D·1 already built — no
   new module, no new mail path. Its words live in `src/domains/partners/notices.ts` (mirroring D·1's five), not in
   a new `lifecycleMail`.
4. **The four truly-mail-only events had no queue.** `partner-credits.ts`'s pattern resolves the recipient live, at
   send time — it can't reach someone already removed, or someone who was never a member. `staff_notices` is
   already the Frrata→partner mail pipe keyed by a fixed email address (`store_invite`, `partner_role_changed`),
   written inside the state-changing transaction itself. **Fixed:** `application_declined` and `member_removed` (and
   the informational half of `application_approved`/`member_invited`) ride `staff_notices`, each written inside its
   own definer's existing transaction — no `partner_notices` involvement (a removed person, and an undecided
   applicant, have no live partner membership to key a row on).
5. **`invitedBy` lookup bug.** It is a bare `auth.users` id; one person can hold a different partner's live
   membership after leaving one. **Fixed:** the lookup joins on `partner_id` too — `pm.partner_id = r.partner_id and
   pm.user_id = r.invited_by and pm.removed_at is null`.
6. **Smaller fixes folded in:** `device`/`city` on a passkey request are documented as gone with the request —
   never snapshot them anywhere persistent (moot now that passkey mail is dropped). `application_declined`'s body is
   always the decline reason (a decline requires one, per `drizzle/0124`) — the earlier "You can apply again"
   fallback was false; `app_partner_apply` refuses a second application once one is decided. `member_removed` fires
   only when `accepted_at is not null` — `app_partner_remove_member` also clears unaccepted invites, which must
   never read as "your access ended" to someone who never had any. `partner_notices_claim` gets a `partners.suspended_at`
   join (a D·1 bug the spec claimed was already fixed; it wasn't).

**D·2's design, corrected:**

| # | Event | Mail? | Mechanism | Recipient |
|---|---|---|---|---|
| 1 | Application approved | Yes — new, static `/partner` button, no credential | New `frata_admin`-only definer, called inside `decidePartner()`'s transaction, writing a `staff_notices`-shaped row | The applicant |
| 2 | Application declined | Yes — body is the decline reason, no button | Same new definer, decline path | The applicant |
| 3 | Member invited | Yes — new informational mail (static button) **and** the unchanged generic OTP mail, same as today | New write inside `app_partner_invite`'s transaction; OTP path untouched | The invitee |
| 4 | Member accepted | In-app only, through `partner_notices` | New kind in `src/domains/partners/notices.ts`, written inside `app_partner_accept` | The owner (today always == the inviter; `distinct` so never twice) |
| 5 | Member removed | Yes — no button | New write inside `app_partner_remove_member`'s transaction, only when `accepted_at is not null` | The removed person |
| 6 | Passkey request | **Dropped — already ships.** | — | — |

No new table, no new sender module, no `lifecycleMail.ts`. Three small additions: one `frata_admin`-only definer
for the two application-decision mails, one write apiece inside `app_partner_invite` and `app_partner_remove_member`,
and one new `partner_notices` kind (a name distinct from the table's existing `approved`/`declined` — e.g.
`member_joined`) for the one in-app case.

**Security review (2026-12-02, FIX BEFORE MERGE, folded in):**
- **The decision and its mail are one definer, not two steps** — `admin_decide_partner(p_staff, p_partner, p_approve,
  p_reason)`, shaped like `admin_end_partner` (`drizzle/0124`): checks `platform_staff.role = 'admin'` itself, runs
  `update partners ... where id = p_partner and approved_at is null and declined_at is null returning ...`, and
  writes the mail row **only when that update returned a row**. `decidePartner()` calls this instead of a raw
  update. Without this, the mail could be replayed indefinitely (nothing dedupes `staff_notices`, and the "is it
  decided" check reads columns `frata_admin` can write itself through its own grant — proving nothing). Revoke
  `frata_admin`'s column `UPDATE` on `approved_at`/`approved_by`/`declined_at`/`declined_by`/`decline_reason` once
  this definer exists.
- **`staff_notices`' button/footer can't be inferred from a kind-name prefix** — it needs each new kind's button
  (`null` for declined and removed, a static `/partner` for approved and invited) and footer text named explicitly,
  with a migration widening `staff_notices_kind`'s constraint. The sender's existing kind-prefix guess would
  otherwise show an applicant an "Open Frrata Admin" button.
- **The invite mail**: `businessName` is partner-written, capped at 80 — snapshot it as
  `left(coalesce(nullif(business_name,''), name), 60)`, plain text, control characters stripped, never in an href.
  Insert the row to the invitee only (not through `app_partner_notify`, which also mails the owner).
- **The removal mail**: the "only if accepted" guard reads `accepted_at` from the definer's own locked row, never
  a parameter. The recipient's address comes from `auth.users` via the row's `user_id`, not the invite-time
  `partner_members.email` (which can go stale) — direct insert, not `app_partner_notify`.
- **`member_joined`'s shape**: `client` (not null, 1–80 chars) and `detail` need a defined value — this event has
  no client; the invited person has no name column, only an email. Dedupe key `'member_joined:' || <invite row id>`.
  Resolve the recipient (the owner) from the locked invite row's `partner_id`, which already requires the caller's
  confirmed email to match — no IDOR risk. Widen `PARTNER_NOTICE_KINDS`; write through an internal definer with no
  grant, like `_from_removal`/`_assign`/`_budget`.
- **Carry-over confirmed still open**: `partner_notices_claim` only checks `removed_at`/`accepted_at`, not
  `partners.suspended_at`, despite the spec earlier claiming this was folded in. Add the join in D·2's migration.
- **Passkey request (dropped from D·2)**: confirmed sound as it stands — `app_partner_notify` has no grant, takes
  no address argument, and its `device`/`city` stay request-scoped and capped. Nothing here reopens it.

---

### Original draft (2026-12-02, superseded above — kept as the record of what review caught)

**Code map** (§ Step 2): six moments on the partner's own lifecycle have no purpose-built mail today.

| # | Event | Trigger (file) | Today | Recipient |
|---|---|---|---|---|
| 1 | Application approved | `decidePartner()` approve path, `src/lib/admin/partners.ts` | Reuses the generic sign-in-link mail; no partner-specific wording | The applicant (`partners.email`) |
| 2 | Application declined | `decidePartner()` decline path | Nothing — no mail, no record the applicant can see | The applicant |
| 3 | Member invited | `invitePartnerPerson()`, `src/app/(partner)/partner/(workspace)/team/actions.ts` | The generic Supabase sign-in-link mail, no "invited to X" framing | The invitee |
| 4 | Member accepted | `acceptPartnerInvite()` → `app_partner_accept` | Nothing — the owner has no signal someone joined without opening Team | The owner and whoever invited them |
| 5 | Member removed | `removePartnerPerson()` → `app_partner_remove_member` | Nothing — the removed person isn't told why their session stopped working | The removed person |
| 6 | Passkey request | `partner_passkey_requests` row created (Lead/Builder "Let me add a passkey"; the owner's own request goes to a master admin) | In-app only — `RequestCard` inside `/partner/team` (or Admin › Partners for the owner's own), read fresh each page load, no push | The owner (or a master admin for the owner's own request) |

**Facts used, not guessed:** `partners.businessName` (the applicant's/partner's name on every mail below — never "your account"), `partnerMembers.role` through `PARTNER_ROLE_LABEL` (`Owner`/`Lead`/`Builder`, never the raw `lead`/`builder` string on screen), `partnerPasskeyRequests.device`/`.city` (already captured, ≤ 60 characters each, § schema comment "context for the approver only").

**Mail** — same `frrataEmail` layout, same `partner-credits.ts` shape (`{ subject, body, button }`, pure function, figures formatted in):

```ts
export type LifecycleMail = { subject: string; body: string; button: { label: string; href: string } | null }

export type LifecycleFacts =
  | { kind: 'application_approved'; signInHref: string }
  | { kind: 'application_declined'; reason: string | null }
  | { kind: 'member_invited'; partnerName: string; role: string; signInHref: string }
  | { kind: 'member_accepted'; partnerName: string; memberName: string; role: string }
  | { kind: 'member_removed'; partnerName: string }
  | { kind: 'passkey_request'; requesterName: string; device: string | null; city: string | null; forAdmin: boolean }

export function lifecycleMail(f: LifecycleFacts): LifecycleMail {
  switch (f.kind) {
    case 'application_approved':
      return { subject: 'Frrata approved your partner application', body: 'Sign in to set up your Studio.', button: { label: 'Sign in', href: f.signInHref } }
    case 'application_declined':
      return { subject: 'Frrata didn’t approve your partner application', body: f.reason ?? 'You can apply again.', button: null }
    case 'member_invited':
      return { subject: `${f.partnerName} invited you to join as ${f.role}`, body: `Sign in to join ${f.partnerName}’s team.`, button: { label: 'Sign in', href: f.signInHref } }
    case 'member_accepted':
      return { subject: `${f.memberName} joined ${f.partnerName}`, body: `They’re now a ${f.role} on your team.`, button: { label: 'Open team', href: '/partner/team' } }
    case 'member_removed':
      return { subject: `Your access to ${f.partnerName} ended`, body: 'You can no longer sign in to its workspace.', button: null }
    case 'passkey_request':
      return {
        subject: `${f.requesterName} asks to add a passkey`,
        body: f.device && f.city ? `From ${f.device} in ${f.city}.` : 'Review it to allow or decline.',
        button: { label: 'Review request', href: f.forAdmin ? '/admin/partners' : '/partner/team' },
      }
  }
}
```

**Two items unlike `partner-credits.ts`:** (a) `application_approved` and `member_invited`'s button `href` is the live magic sign-in link itself (one-time, short-lived), not a static app path like every other button in this file and in `partner-credits.ts` — the sender must pass it through unchanged, never re-derive or cache it. (b) `application_declined` and `member_removed` carry no button at all: both tell someone a door closed, and Research's "state what happened, not what to do next" (words rule 4) holds — there is nothing to do.

**In-app — an owner call, not yet decided.** D·1 built `partner_notices` as a platform-scope table keyed to a *live* partner membership. Two of these six events have one at the moment they fire:
- **Member accepted** — the owner is already live; this fits `partner_notices` exactly as an FYI kind (`member_accepted`, tone `neutral`), same shape as D·1's five.
- **Passkey request** — the owner (or the requester, who is also live) is reading a decision that's still open; this is `needs_you`-shaped, not FYI, so it would need its own popup-or-drawer treatment, not a sixth email-only kind sitting outside everything D·1 just built.

The other four do **not** fit `partner_notices`: an applicant has no partner row yet (approve/decline), an invitee has no membership row yet (invited), and a removed person's membership is no longer live the moment the event fires (removed) — `partner_notices`' own access rule ("resolves the caller's own **live** partner membership") would make the row unreadable by the one person it's for. Those three stay email-only, like the magic-link mail they replace today.

**Recommendation:** ship all six as email (this is D·2's whole job — the lifecycle gap); also raise an in-app `partner_notices` row for *member_accepted* (FYI, cheap, consistent) and *passkey_request* (reuses D·1's `needs_you` popup pattern, since it already blocks a decision the exact same way a brand/checkout change does). Owner to confirm before the mockup is drawn for sign-off — this changes what ships in-app, not just the mail.

## Owner calls (recommendation first)
1. **Partner mail carries no partner branding** — one sender, one trust signal, per Research. 2. **No regional
   language yet** — English only, revisit on a real signal. 3. **Order of phases: D·1 before D·3** — partner notices
   are pure gap-filling with existing infrastructure and ship fastest; D·3 touches every shop's DNS and deserves its
   own careful rollout, not bundled under this request. 4. **Decided (2026-12-02), revised after review (2026-12-02
   evening): five partner events get a notice, email + in-app, none required-locked** — client approved a change,
   client declined a change, client ended the engagement, a person assigned, budget raised (partner-internal).
   Handover offered and draft ready for review are deferred (§ Out of scope) — the owner should know the six
   became five and why before this ships, even though the direction (ship D·1) stands.

## Notices page — recorded additions (mockup `docs/mockups/2026-12-02-partner-notices.html`, 2026-12-02)
Beyond D·1's content, the owner asked for three UI changes that apply to both the console's and the partner
workspace's Notices page (one component, Research § "no second branding system" still holds):
1. **Colour by kind**, reusing the five existing status tokens — no new hex: `billing` → warn, `security` → danger,
   `frrata_action` → info, `product_update`/every FYI partner event (all five of D·1's) → neutral, `needs_you` → the
   one action colour, not a status tone, since it is literally a call to action. The unread/read dot carries the
   colour (filled when unread, a coloured ring when read), so one mark does both jobs instead of a second colour
   code. Single source: `noticeTone(type, state)`, read by both pages — not redrawn per screen (a drift the first
   mockup already had: "Approved" in two different colours in two places).
2. **A detail drawer**, not a bigger inline row: opening a notice slides in a panel (desktop: from the right, over
   a scrim; phone: the existing Dialog sheet) with the full title, body, source facts and its action if it has one.
   The list stays mounted behind it — closing returns to where it was, nothing re-fetched. **Opening the drawer is
   also what marks a notice read now** (not rendering the list), on both pages, so the Unread filter means
   something.
3. **A popup for the one notice that blocks a decision** — proposed as a new, third popup kind beside Dialog's
   confirm and setup popups (frata-design-language § Feedback rule 4), so it needs the owner's sign-off before it
   is written into that skill. Scope corrected after review: only the existing brand/checkout-change decision uses
   it (D·1's five events are all FYI, and the two deferred events have no popup to speak of). "Is anything
   waiting" is asked of `brand_proposals` directly, folded into the page's existing count query, never a scan over
   `notices`; the popup component itself loads only when that's true, so it costs nothing on every other page view.
   Full design in the mockup § "Needs you" popup and § Your calls.
