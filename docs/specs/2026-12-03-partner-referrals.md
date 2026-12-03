# Partner earnings: a page for the partner, a tab for Admin

Status: active · Date: 2026-12-03 · Mockup: https://claude.ai/artifact/PoWLbdT71tXxzm3jgwSDxa (`docs/mockups/2026-12-03-partner-referrals.html`, revised) · Approved: owner, 2026-12-03 ("approved as drawn"; scope narrowed 2026-12-03 after review — see § Revision)
Research: `docs/research/2026-11-07-partner-program.md` (checked 2026-11-07, within 12 months)

## Revision (2026-12-03, after review)

The first draft of this spec also proposed a "Referrer" track (anyone shares a link/code, earns a
flat ₹2,000 bounty once a referred shop hit 100 delivered orders and was open 30 days). Five review
agents (architecture, tenancy, security, unit-economics, speed) ran on that draft and converged on
the same conclusion from different angles: the bounty condition could be gamed cheaply (a partner
self-refers a shop, places cheap COD orders, bulk-marks them delivered by hand — only Shiprocket-
confirmed deliveries are protected from this), "shop open 30 days" could be hit inside a free trial
before Frrata ever billed anything, the mockup leaked a referred shop's live order volume to someone
who isn't its member, and an approved Referrer would inherit every Builder permission because the
existing checks don't look at `kind`. **Owner decision, 2026-12-03: drop the Referrer/bounty track
entirely.** This spec now covers only making the Builder track's existing revenue share visible —
to the partner, and to Admin. Nothing here adds a referral code, a bounty, or any new attribution
path. The review findings above are recorded for if a referral/bounty feature is proposed again.

## Goal

Distribution (frata-planning § North star, ranked problems 3 and 5). The Builder track (Phase P) is
built and already earns partners a 20% revenue share — but neither the partner nor Admin has anywhere
to read what that share actually comes to. This closes that one gap.
**Measure:** partners who open the Earnings page weekly; support questions about "what do I earn"
(should fall).

## Job

A partner sees their own commission — per client and in total — on one page. Frata staff see every
partner's commission on one Admin page, for the "tracked in a sheet, paid by hand" process the
2026-11-07 spec already commits to until Phase 6 billing makes statements and RazorpayX payouts real.

## Research

Reusing `docs/research/2026-11-07-partner-program.md` (current, dated 2026-11-07) and the codebase:
- **Shopify Partners / Wix Studio**: one dashboard lists every client and what they earn from each.
  **Taken**: Earnings sits beside the existing `/partner/clients` page in the same workspace, not a
  new surface.
- **Codebase**: the money math already exists and is correct — `src/domains/partners/share.ts`
  (`shareOf`, `monthShare`, `shareTotal`, `visibleShare`) and the reader `clientShares()` in
  `src/lib/db/partner-bills.ts`, which calls `app_partner_client_shares(uid, session, stepup)`
  (`drizzle/0147_partner_bills_access.sql`). This spec reads it, never recomputes it.

## Design

One phase.

### Partner workspace — Earnings (`/partner/earnings`)
- One page: every active `partnerLinks` row this partner holds, each with its share %, window end
  date, and last month's commission — built entirely from `clientShares()` + `monthShare()`, already
  in the codebase. No new money math, no new table.
- Owner-only, like the existing client-share read (`app_partner_client_shares` already requires
  `(uid, session, stepup)` — a Lead or Builder cannot call it; the Earnings page follows the same
  gate `src/domains/partners/team.ts`'s `seeClientTerms`/`billing` checks use).
- The rupee figure stays gated by `SHARE_IN_RUPEES` (`src/domains/partners/share.ts:21`), exactly as
  `/partner/clients` already does. This is **not a build decision**: the file's own comment says it
  stays `false` until the merchant terms carry the disclosure line ("Your partner sees what Frrata
  earns from your store.") and the lawyer confirms it. **Owner call still needed** before the rupee
  figure can show here — see § Design review → Security/Legal. Until then, Earnings shows the same
  "20% · ends `<date>`" shape `/partner/clients` already shows, just gathered onto one page.
- **"How earnings work"**: one fact card — 20% of what Frrata collects from the client, for 24
  months from the shop's first opening, continuing 90 days after a removal then stopping. No slab
  table: the Partner/Silver/Gold tiers in the 2026-11-07 research were a hypothesis, never an owner
  decision — only the flat rate (`PARTNER_TERMS.shareBps = 2000`) is built. If the owner later
  approves real tiers, this is where they'd show (§ Out of scope).

### Admin — Partners, new "Earnings" tab
- Per partner: every active `partnerLinks` row's derived share for last month (the only figure the
  commission engine computes — there is no in-progress-month estimate to show, and this plan adds
  none), and a total across their clients. Read-only — no "mark paid" action, because a commission
  isn't a one-time bounty; it's paid the same by-hand/sheet process the 2026-11-07 spec already
  describes, and this tab is Admin's visibility into that sheet, not a payout tool.
- Admin already sees costs (ADR-0007), so no `SHARE_IN_RUPEES` gate here — this is the rule that shipped;
  the stress-test row below is corrected to match it (impact review, 2026-12-03).
- Reads batched per the speed review below — **not** one query per partner.

## Design review

- **UI/UX** — partner reads Earnings (own data only, owner role, read-only). Admin reads the new
  Earnings tab (cross-partner, staff only, ADR-0007, read-only). States: empty ("No clients yet"),
  one client, many, `SHARE_IN_RUPEES` off on the partner's own page only (terms only, no rupees — Admin's
  tab is unguarded, see Tenancy above), error, phone. No primary action on
  either page — this is a read surface, which is itself the simplification: no new write path, no
  new failure mode to design for.
- **Tenancy** — no new table, no new grant, no new definer input. The partner's read is the existing
  `app_partner_client_shares(uid, session, stepup)`; it already enforces "owner only" and "this
  partner's own links only." Admin's read needs one new aggregate definer (see Performance) that
  takes no tenant id and no partner id from the caller — it reads every `partnerLinks` row through
  `frata_admin`'s existing cross-partner scope (same scope `listPartners` already uses), so
  `tenancy-auditor` reviews that one new definer, not a new table.
- **Modularity** — no new domain file: `src/domains/partners/share.ts`'s pure functions are reused
  as-is. New: one admin query function (`src/lib/admin/partners.ts` or a new `partner-earnings.ts`),
  one partner page (`src/app/(partner)/partner/(workspace)/earnings/page.tsx`), one Admin tab
  (`src/app/(admin)/admin/partners/` — extends the existing `TABS` tuple).
- **SSOT/DRY** — the share figure is computed once (`share.ts`) and read by three callers now
  (`/partner/clients`, `/partner/earnings`, Admin's tab) — none of them duplicate the math. The
  per-link window/month SQL in `drizzle/0147` is the one place that rule lives; the new Admin definer
  calls the same inner logic rather than re-deriving it.
- **YAGNI** — no referral code, no bounty, no new attribution path (§ Revision). No payout action in
  Admin — that is Phase 6 (RazorpayX via the outbox). No monthly statement — also Phase 6.
- **KISS** — the simplest version: two new pages reading one existing, already-correct money engine.
  No new table, no new migration beyond what Admin's one new definer needs.
- **Scalability** — `partnerLinks` is a small, Frata-owned table (hundreds of rows, not millions);
  Admin's aggregate read is one grouped statement, not N calls to a per-partner definer.
- **Performance** — the first draft's Admin design (`Promise.all` across partners, one call per
  partner to the existing owner-scoped definer) does not work for Admin at all — `app_partner_client_shares`
  requires a partner-owner session, which Admin doesn't have, and calling it per partner would be P
  statements. **Fix (from review): one new `admin_partner_earnings()` definer** that returns every
  active link's current figure in a single statement, reusing `0147`'s window/month SQL as an inner
  function so the rule lives in one place. Admin's tab then reads a fixed small number of statements,
  not one per partner. The partner's own Earnings page is unchanged from today's query shape (2
  definer calls, `Promise.all`).
- **Reliability** — no outbound calls, no outbox rows; this is a read-only addition.
- **Security** — Admin's new definer: no caller-supplied tenant or partner id (it returns every
  active link, scoped by `frata_admin`'s existing role, same as `listPartners`); `requireStaff`
  (`ANY_STAFF`, matching the existing Partners page — this is a read, not a decision, so it doesn't
  need master-admin-only or a fresh passkey check). **Legal**: the rupee figure on both pages stays
  off until the owner confirms the merchant-terms disclosure is live — unchanged from today's
  `/partner/clients` behaviour, just now also gating Earnings and Admin's tab consistently.
- **Motion and visuals** — no new pattern; reuses `admin/partners`' `ViewTabs`/`TABS` and
  `partner/clients`' row and badge styles.
- **Unit economics** — no change to the commission model (still the flat 20%/24-month rate from
  `docs/specs/2026-11-07-partner-foundations.md`); this is a read surface, not a pricing change, so
  `unit-economics-reviewer` is not re-run — nothing about what Frata or a merchant pays changes.
- **Blast radius** — one new admin definer (additive, drizzle migration), one new partner route, one
  new Admin tab (existing `admin/partners` page and its other tabs untouched). No middleware, no
  signup flow, no new table.
- **Storefront API / Theme blocks** — n/a.

### Stress test
| Severity | What | File | Fix |
|---|---|---|---|
| High | `SHARE_IN_RUPEES` is a legal gate on what a *partner* sees — Earnings must not show a rupee figure before the owner confirms the merchant-terms disclosure is live | `src/domains/partners/share.ts:16-21` | `/partner/earnings` calls `visibleShare(f, SHARE_IN_RUPEES)` exactly as `/partner/clients` does today; no new flag, no bypass. Admin's tab is unguarded by design (Design § Admin tab: ADR-0007, staff already see costs) — shipped that way, not a gap |
| Med | Admin's new definer must not become a second place the window/month rule is computed, drifting from `0147`'s rule over time | new migration | The new definer calls `0147`'s existing inner SQL function (extracted, not copied) |

## Out of scope (signal to revisit)
- A Referrer track, referral codes, and any bounty — dropped 2026-12-03 after review (§ Revision).
  Revisit only with a gaming-resistant eligibility rule (courier-confirmed deliveries, a real paid
  signal rather than "shop open N days") and an explicit owner cap, if the owner raises this again.
- Tiered commission slab (Partner/Silver/Gold by active client count, researched 2026-11-07 but never
  an owner decision) — the owner approves real tiers and rates.
- Automated RazorpayX payouts, monthly statements, a "mark paid" action in Admin — Phase 6 billing.

## Facts used
- Builder share model (flat 20%, 24-month window, `SHARE_IN_RUPEES` gate): unchanged, from
  `docs/specs/2026-11-07-partner-foundations.md` and `src/domains/partners/share.ts`.
