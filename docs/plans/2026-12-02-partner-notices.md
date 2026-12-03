# D·1 — partner notices
Status: active · Date: 2026-12-02
**Mockup:** https://claude.ai/artifact/3SDoJCcop5w69oYim4pPZx (`docs/mockups/2026-12-02-partner-notices.html`)
**Approved:** owner, 2026-12-02 (five events, email + in-app, none required; colour by kind; detail drawer;
needs-you popup rescoped to the brand/checkout decision alone)
**Review:** architecture-reviewer — RETHINK on draft 1, fixed below, 2026-12-02 · tenancy-auditor — FIX BEFORE
MERGE on draft 1, fixed below, 2026-12-02 · security-reviewer — FIX BEFORE MERGE on draft 1, fixed below, 2026-12-02
· speed-reviewer — within budget once folded as below, 2026-12-02

Spec: `docs/specs/2026-12-02-partner-and-brand-emails.md` § D·1 (revised). Findings map at the foot of this plan.

## Regression net (before any change)
`npm test` green on main. e2e flows that touch what this changes: `71-email` (notices, the Emails card),
`81-neel` (Neel primitives gallery — the drawer and popup join it). No existing flow touches partner screens yet
(the partner workspace has no e2e flow today — noted as a gap, not fixed here; out of scope).

## Corrected design (what changed from the mockup's first pass, and why)
- `notices`/`notice_reads`/`notice_prefs`/`outbox` are **not reused**. Partners have no `tenant_id`; reusing them
  would show a shop's own staff (and a later partner, after a relink) another partner's notice content. One new
  platform-scope table, `partner_notices` (§ Data) — as built, read state is `read_at` on the row itself, not a
  second join table: one recipient per row makes a `notice_reads`-style table unnecessary.
- **Five events**, not six: client approved a change, client declined a change, client ended the engagement, a
  person assigned, budget raised. Two deferred (§ Out of scope in the spec): handover offered (its own secure
  accept link already covers it) and draft ready for review (no review flow exists to point at).
- **Budget raised is partner-internal** (owner + assigned Leads only) — the first draft had it merchant-facing.
- The **needs-you popup** ships only for the existing brand/checkout decision. Its "is anything waiting" check
  reads `brand_proposals` directly (folded into the page's existing count query), never `notices`.
- **Mark-read moves to drawer-open**, on the console's existing page too, not just the new partner one.

## Data (migration 0203/0204; platform scope, no tenant_id as an access key)
- `partner_notices`: id, partner_id, partner_member_id (the one recipient — one row per recipient, never a list),
  kind (`approved`|`declined`|`ended`|`assigned`|`budget_raised`), tenant_id (the client this is about; a fact,
  never a policy key), **`client` and `detail`** (two flat facts, not a summary blob — `client` ≤80 chars,
  `detail` ≤160; copied at write time, never read back from `brand_proposals` or any tenant table from the partner
  side), href (`/partner/...` only, mirroring the `^/console` check), created_at, `read_at` (nullable — one
  recipient per row, so read state is the row itself, not a join table), and the mail-send state on the same row
  (`mail_sent_at`, `mail_tries`, `mail_failed_at`, `mail_error` — ids only, no address, no body; the address is
  resolved at send time, never stored). Dedupe: one open notice per subject **per day** — every dedupe key for
  `ended`/`assigned`/`budget_raised` includes the day (`to_char(now(),'YYYY-MM-DD')`), fixed after impact review
  caught the first cut dedupe-ing forever with no day in the key (a later, genuine re-engagement-then-ending, or a
  reassignment after unassigning, would otherwise never notify again).
- `enable row level security`, `create policy definer_only ... using (false) with check (false)`, **no grant to
  any role** — the exact `partner_credit_notices` shape. Indexes: `(partner_member_id, created_at desc)`, a
  partial `(partner_member_id) where read_at is null`, and a partial `(created_at) where mail_sent_at is null and
  mail_failed_at is null` for the drain.
- Definers (search_path '', revoked from public/anon/authenticated/service_role, granted execute to `frata_app`
  only — the same caller role every partner definer already uses):
  - `partner_notice_from_brand(p_tenant uuid, p_proposal_id uuid, p_user_id uuid, p_decision text, p_summary text)`
    — resolves `members.partner_member_id` for `(tenant_id=p_tenant, user_id=p_user_id)`; if null (the proposer
    wasn't a partner seat, e.g. the owner's own save), does nothing; else checks that partner_member is live
    (`removed_at is null`) and the link to that tenant is still active, then inserts one `partner_notices` row and
    its mail-queue row, deduped on `'brand:'||p_proposal_id`.
  - `partner_notice_from_removal(p_tenant uuid, p_partner_member_id uuid)` — called from inside `app_remove_partner`
    with the row it already looked up; no re-query, no new trust boundary.
  - `partner_notice_from_assign(p_tenant uuid, p_member uuid, p_changed boolean)` — called from inside
    `app_partner_assign`; no-ops when `p_changed` is false (speed/security: no spam from a no-op toggle).
  - `partner_notice_from_budget(p_link uuid, p_credits integer)` — called from inside `app_partner_set_budget`;
    resolves the partner owner and the Leads assigned to that link's tenant from inside the same function (it
    already has `partner_id` and `tenant_id` in scope); never reaches the merchant side.
  - `app_partner_notices(p_uid uuid, p_session uuid, p_stepup text)` — read, the `app_pm_live`/`app_partner_need`
    pattern: resolves the live partner_member for this session, returns that member's own rows only, newest 50,
    plus the two counts (`unread`, `all`) in the same call (speed finding, one statement).
  - `app_partner_notices_read(p_uid uuid, p_session uuid, p_stepup text, p_ids uuid[])` — marks read, same caller
    resolution, writes only rows that belong to the caller's own `partner_member_id`.

## Tasks (each ends with its tests, `npm test`, typecheck, impact-reviewer on its diff)

1. **Migration**: the two tables, the mail queue, the five write-definers, the two read-definers, as above. Add a
   row to `scripts/verify/tenancy.sql` (cross-partner read/write refused; an unassigned Lead gets no row; a
   relinked partner cannot read the prior partner's rows; a no-op assign writes nothing). `npm run db:generate`,
   `npm run verify:tenancy` on a throwaway Postgres (this plan's own run, kept, below).
2. **Wire the five writers**: `decideBrand` calls `partner_notice_from_brand` after `settle()`, both branches, with
   the summary it already has. `app_remove_partner`, `app_partner_assign`, `app_partner_set_budget` each gain one
   call inside their existing transaction (expand-then-contract per frata-architecture's definer-versioning rule:
   a new version of each, old one dropped only after the new build serves).
3. **Domain module** `src/domains/partners/notices.ts` (mirrors `src/domains/email/notices.ts`'s shape): the five
   kinds, their words (Research's register: direct, short, no filler), `noticeTone(type, state)` — the single
   source for colour, read by both the console's and the partner's tone mapping.
4. **Queries** `src/lib/db/partner-notices.ts` — platform scope, beside `src/lib/db/partners.ts`, not
   `src/lib/queries/` (`check:tenant`'s `PLATFORM_SCOPE` only allows the raw connection under `src/lib/db/`): thin
   wrappers over the read definers. `src/lib/queries/notices.ts` gains the "is anything waiting" scalar subquery
   folded into the existing count call (merchant side); its partner-side equivalent folds into
   `app_partner_notices`'s own return.
5. **The send path**: a small sender beside `src/domains/email/partner-credits.ts`'s pattern, drained by the
   existing credits cron's cadence (no new cron). Recipients re-checked at send time (live, assigned, link active).
6. **UI**: the console's existing Notices page gains colour-by-kind, the drawer (mark-read-on-open replacing
   mark-on-view), the All/Unread segment, Mark all read. The partner workspace gets `/partner/notices`, same
   component, reading `app_partner_notices`. The needs-you popup: a `next/dynamic` component mounted from the
   console layout only when the folded check says yes; reused for the existing brand/checkout decision.
7. **e2e**: extend `71-email` (or a new `82-partner-notices` flow) — a change approved raises a partner notice; an
   unassigned Lead's workspace shows none of it; ending the engagement raises one, not a flurry; a no-op assign
   raises nothing; the popup shows once, "Not now" doesn't repeat it this session, deciding clears it everywhere.
8. **Skills**: `frata-design-language` § Feedback — the third popup kind, version bump. `frata-architecture` §
   Email/Partners — the platform-scope notice pattern (own tables, own queue, definer-resolved recipient, never a
   tenant filter), version bump. `frata-planning`'s worked example (this plan) stays as the record of why the
   first draft was wrong, for the next feature that reaches for "just reuse the merchant table."

## Findings map (from the four agent reports, 2026-12-02)
| # | Reviewer | Finding | Where fixed |
|---|---|---|---|
| A1 | architecture | `notices`/`notice_prefs` can't take a partner recipient (no tenant_id) | § Data, own tables |
| A2 | architecture | Sender/outbox not reusable (tenant-bound) | § Data, own mail queue |
| A3 | architecture | Event list inconsistent across spec/mockup; "draft ready" has no writer | Five events, two deferred |
| A4 | architecture | `app_admin_notice_fanout` is Admin-only, wrong pattern to copy | Five small definers instead |
| A5 | architecture | Needs-you popup has nothing backing "once per session" | Derived from `brand_proposals` state |
| A6 | architecture | Mark-on-view contradicts the Unread filter | Mark-read-on-drawer-open |
| A7 | architecture | Email default for FYI types defaults off | Partner registry sets its own default |
| A8 | architecture | Colour has no single source | `noticeTone(type, state)` |
| A9 | architecture | Skill not yet updated for the third popup kind | Task 8 |
| T1 | tenancy | Reusing `notices` leaks across a shop's own staff and a relink | Own tables, `using (false)` RLS |
| T2 | tenancy | Sender would mail every member of the shop via `app_notice_members` | Own mail queue, resolved recipient |
| T3 | tenancy | Merchant-side write path unstated; `decideBrand` doesn't use a definer | `partner_notice_from_brand` |
| T4 | tenancy | Recipients keyed by user_id would follow a person across partners | Keyed by `partner_member_id` |
| T5 | tenancy | Partner side has no tenant context to read `brand_proposals.summary` | Summary copied at write time |
| T6 | tenancy | "Budget raised" direction wrong; audiences for assign/handover undefined | § Data, corrected directions |
| T7 | tenancy | No rate limit on draft/handover notices | N/A — both deferred |
| S1 | security | Handover offered has no safe decider; a second decide path is a hole | Deferred; FYI only if it ships |
| S2 | security | Draft ready: Approve could publish a draft that changed since the notice | Deferred until a real review flow |
| S3 | security | The owner-only list exists twice (`shownTo` and the SQL grant) | One list, referenced both places |
| S4 | security | No cap on notice mail; assign has no rate limit | No-op suppressed; dedupe key |
| S5 | security | Recipients must be re-checked at send time | Task 5 |
| S6 | security | Partner name in subjects; href host picked per audience | Task 5/6, `partner_notices_href` check |
| S7 | security | Popup focus order; "Not now" storage | Task 6: browser-only, focus never on Approve |
| P1 | speed | Naive "is anything waiting" check is a 20 ms seq scan over `notices` | Folded scalar subquery on the source |
| P2 | speed | The popup as a shell-level client component breaks the Orders JS pin | `next/dynamic`, loads only when shown |
| P3 | speed | Partner reads need their own index, not `notices`' | `(partner_member_id, created_at desc)` + partial |
| P4 | speed | "Draft ready" could fire 600 times from one bulk import | Deferred; `assigned`'s no-op suppressed similarly |
| P5 | speed | Drawer must not re-fetch | Reuses the 50 rows the page already loaded |

## As built (2026-12-02)
Tasks 1–7 built and verified; task 8 (skills) follows in the same commit series.
- **Tasks 1–5** (migration, writers, domain words, queries, sender): as planned, plus the dedupe-forever fix
  (impact review) and the file move to `src/lib/db/` (`check:tenant`'s platform-scope rule).
- **Task 6 (UI)**: the drawer is `Dialog`'s own `variant="drawer"` (a CSS-only addition to the existing primitive,
  not a new one) — right-anchored on a wide screen, the existing phone sheet below 768px. The needs-you popup is
  the existing `Dialog` too, just opened by application logic instead of a click; **no new popup kind was added to
  the design language** (the plan's first pass over-stated this — Dialog already covers the shape). **Found while
  building:** `next/dynamic` (as the speed review's fix suggested) still cost ~1 kB on the shared console layout —
  enough to put Orders over its 148.5 kB pin — measured with and without it on a real build; a plain dynamic
  `import()` in a `useEffect` (no `next/dynamic` wrapper) gave the same lazy-load with Orders back at 147.8 kB.
  Recorded in frata-architecture § Speed (task 8) so the next lazy-loaded layout-level component starts there.
- **Task 7 (e2e)**: `71-email.mjs` updated for mark-on-drawer-open (was mark-on-render); new
  `100-partner-notices.mjs` (isolation between a Lead and the owner, the bell, the drawer, mark-read). Both run
  green in a real browser. The partner-side UI for actually assigning a person has no page yet (`app_partner_assign`
  has no caller outside `src/lib/db/partners.ts` today) — out of scope here; this flow seeds the notice directly,
  the same way the backend proof does, and checks only what D·1 owns: reading and marking it.

## Parity review and two real bugs it led to (2026-12-02)
`mockup-parity-reviewer` first FAILed task 6 against the mockup — mostly real gaps (fixed below), two already in
the Deviations table above and not re-raised (`needs_you`'s tone, Dialog as the drawer/popup). Fixed:
- **Filter control**: kept `ViewTabs` over the mockup's drawn segmented pill — a fourth deviation, same reasoning
  as the other two (`ViewTabs` is already the console's answer to "switch between views of a list"; redrawing a
  one-off pill for the identical job would fork the list primitives for no reason). Added to both console and
  partner pages (the partner page had no filter at all — a real miss, not a deviation).
- **Row layout, Mark all read, empty state**: time moved to its own right-aligned column; "Mark all read" moved
  beside the filter, the redundant "N unread" sentence removed (Rule 0 — the Unread tab's own count already said
  it); the empty state gained a picto tile.
- **The one open brand/checkout change stays expanded in the list** (Approve/Decline right there), not gated
  behind the drawer — restored from the mockup's Unread view and, it turns out, from the console's own pre-D·1
  behaviour (the original page already did this; task 6's first pass was the regression, not the mockup).
- **Drawer and popup content**: added a picto tile to both, a "Changed"/"Decided" fact grid to the drawer and a
  "See Brand" button; dropped the mockup's "Partner" fact from both — `partners`/`partner_members` are platform
  scope with no grant to `frata_app` (CLAUDE.md), so naming the partner here would need a definer of its own,
  which this one drawer fact doesn't justify on its own.

**Fixing the inline decision surfaced two real bugs, caught only by running the real brand e2e flow (94-brand.mjs)
repeatedly, not by any gate or a single green run:**
1. **A redundant `onDone={() => router.refresh()}`** on the restored inline `BrandDecision` raced
  `BrandDecision`'s own internal `settle(router)` (every other caller — `ReviewCard` on Brand and Brand ›
  Checkout — passes `onDone` for focus management only, never a refresh). The extra, earlier refresh could
  re-render the row away before the toast resolved. Removed; `onDone` is now unset on the list and
  `setOpenId(null)` only in the drawer.
2. **The needs-you popup also opened on `/console/notices` itself**, stacking a second, independent copy of the
  same Approve/Decline over the list's own inline one — two live buttons for one decision, racing the same
  server action. `NeedsYouMount` now also suppresses itself on `/console/notices`, the same way it already did on
  `/console/brand*`.
Both were invisible to single-run testing (`npm test`, one `node e2e/run.mjs` pass, even several passes early on)
and showed up only once the same flow was rerun five-plus times in a loop — worth doing for any change to a
page the needs-you popup can appear on.

## Deviations (BUILT AS DRAWN, CLAUDE.md)
| Mockup element | What was built | Reason | Owner seen |
|---|---|---|---|
| `needs_you`'s badge and dot in a sixth, invented "action colour" (not `ok`/`warn`/`danger`/`info`/`neutral`) | `tone="warn"`, the existing five tones only | `console/brand/_components/review-card.tsx` already colours the same "Needs you" label `tone="warn"`; a second, mockup-only colour for the identical label would fork the design system for no reason not found until the existing component was read during build, not before | no |
| "A new, third popup kind beside Dialog's confirm and setup popups" | The existing `Dialog`, a `variant="drawer"` CSS addition for the drawer only; the needs-you popup is the same `Dialog` opened by application logic, nothing new in the design language | `Dialog` already takes a title, description, actions and an error slot — exactly the needs-you popup's shape; the "new kind" was the trigger (on load, not a click), not the component | no |
| Mockup's segmented pill for All/Unread | The existing `ViewTabs` | `ViewTabs` is the console's one standing filter pattern (frata-design-language § Console patterns) and already does exactly this job; a one-off pill for this screen alone would fork a pattern the design language already owns | no |
| Drawer and popup's "Partner" fact (partner/agency name) | Dropped — drawer and popup show only `Changed`/`Decided` | A merchant-side read of a partner's name joins `members`→`partnerMembers`→`partners`, tables with no grant to `frata_app`; those joins only exist under `frata_admin` (ADR-0007). Showing it would need a new cross-scope definer, not a UI change, and no such definer was in the signed-off plan | no |

## Repetitive work → agents and scripts
| Chore | Becomes |
|---|---|
| "Does this definer leak across a relink/unassigned Lead" | a `scripts/verify/tenancy.sql` row, run every time a partner table changes |
| Checking a popup's "waiting" count doesn't scan a big table | a pattern note in frata-architecture § Speed, checked by `speed-reviewer` on every notice-like feature |
