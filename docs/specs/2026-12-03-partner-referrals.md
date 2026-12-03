# Partner referrals: the Referrer track, partner earnings, Admin commissions

Status: active · Date: 2026-12-03 · Mockup: https://claude.ai/artifact/PoWLbdT71tXxzm3jgwSDxa (`docs/mockups/2026-12-03-partner-referrals.html`) · Approved: owner, 2026-12-03 ("approved as drawn")
Research: `docs/research/2026-11-07-partner-program.md` (checked 2026-11-07, within 12 months)

## Goal

Distribution (frata-planning § North star, ranked problems 3 and 5: catalogue ops and a premium
storefront, "without a developer"). The Builder track (Phase P) already lets a partner build a
client's store for a revenue share. This closes the two gaps the owner flagged: (1) the "Referrer"
track in the 2026-11-07 research — anyone sharing a link, paid a one-time bounty — was never built;
(2) neither a partner nor Admin can see what a partner has earned, in either track.
**Measure:** shops created through a referral code; referral bounties paid per month; partners who
open the Earnings page weekly.

## Job

A partner (Builder, Agency, or a new lighter-weight Referrer) shares a link; when the shop they
brought in or built pays off (bounty condition, or the existing revenue-share window), the partner
sees it on their own Earnings page, and Frrata staff see every partner's running total on one Admin
page, to pay it by hand until Phase 6 billing makes it payable automatically.

## Research

Reusing `docs/research/2026-11-07-partner-program.md` (current, dated 2026-11-07):
- **Shopify Partners**: attribution by *building* the store, not a cookie. **Taken** already by the
  Builder track; the Referrer track is the one place Frata needs a cookie/code, because nobody builds
  anything — they just introduce a merchant who signs up alone.
- **Shopify's $500-per-referral bonus, Q4 2026**: a flat one-time bounty, not a %, paid only once a
  real signal fires (a dev-store transfer). **Taken**: our bounty fires only on 100 delivered orders +
  30 days open, not on signup, for the same anti-fraud reason.
- **Codebase** (`src/domains/partners/`, `src/lib/db/schema-partners.ts`, `src/app/(partner)`,
  `src/app/(admin)/admin/partners/`): the Builder track's shape — one `partners` row per org, one
  `partnerLinks` row per client store with its terms *snapshotted* at creation (`PARTNER_TERMS`), state
  always derived from timestamps, never a status column, platform-scope RLS (no grant to `frata_app`,
  reads through `frata_admin` or the partner's own session). The Referrer track reuses this shape
  rather than inventing a parallel one.

## Design

Three phases, each usable alone.

### R1 — Referrer track foundations
- `partners.kind` ('builder' | 'referrer', default 'builder'); for `kind = 'referrer'`, `services`,
  `brandsNow`, `workUrl` become optional (a referrer isn't building anything, so the Builder
  application's work-sample fields don't apply). Admin's existing approve/decline/suspend flow serves
  both kinds unchanged — this is the "build it once" pattern the Builder/Agency tiers already use,
  extended to a third kind.
- `partners.referralCode`: a short unique slug, generated on approval for every kind (a Builder may
  also refer a merchant who signs up alone, not just build for one).
- `referrals` table (Frata-owned, like `partnerLinks`): `partnerId`, `tenantId` (one referrer per
  shop, unique), `createdAt` (when the code was used), `bountyAmount` and `windowDays` **snapshotted**
  from a `REFERRAL_TERMS` constant at creation (never rewritten by a later rate change — same pattern
  as `PARTNER_TERMS` on `partnerLinks`), `bountyPaidAt`, `bountyPaidBy` (Admin, by hand).
- Attribution: a `?ref=<code>` on the public signup (`/start`), read into a short-lived cookie,
  resolved server-side to a `partnerId` at `app_create_shop` time (never a raw id from the URL or
  form — ADR-0002) and written into `referrals` in the same transaction as the shop's creation.
  Honoured only within **60 days** of the code being set (research § 3.2); a code used after a
  Builder link already exists for that merchant is refused (one partner per merchant).
- Bounty eligibility is **derived**, never stored as a status: `shop_settings.published_at` ≥ 30 days
  ago **and** ≥ 100 delivered orders (`src/domains/orders/order-state.ts`'s own delivered count — never
  a second counter). Once derived `eligible`, Admin can mark it paid; `bountyPaidAt` is the one fact
  that must be stored, because "we actually paid them" is not derivable from anything else.

### R2 — Partner earnings page (`/partner/earnings`)
- One page, two sections: **Referrals** (each referred shop, derived state — building / eligible /
  paid — and the bounty amount) and **Client shares** (every `partnerLinks` row this partner holds,
  reusing `clientShares()` and `monthShare()` already in `src/domains/partners/share.ts` — no new
  money math).
- The rupee figure for client shares is gated by `SHARE_IN_RUPEES`, which is **not a build decision**:
  the file's own comment says it stays `false` until the merchant terms carry the disclosure line
  ("Your partner sees what Frrata earns from your store.") and the lawyer confirms it. **Owner call
  needed before R2 ships** — see § Design review → Security/Legal.
- Referral bounty amounts are Frrata's own payment to the partner, not a merchant disclosure, so they
  are not gated by `SHARE_IN_RUPEES` — but the words still need a legal/words-reviewer pass before
  publishing a page that says "we owe you ₹X."
- **"How earnings work"** (`/partner/earnings/about`, linked from Earnings): two facts, not a slab
  table — the "slab" (Partner/Silver/Gold tiers by client count) in the 2026-11-07 research was a
  **hypothesis**, never an owner decision; only a flat rate is built (`PARTNER_TERMS.shareBps = 2000`,
  24 months). The page states what is actually live: the referral bounty rule (₹2,000, 100 delivered
  orders, shop open 30 days) and the commission rule (20% of what Frrata collects from the client, for
  24 months from the shop's first opening, 90 days after removal). No invented tiers. If the owner later
  approves real tiers, this page is where they'd show — flagged in § Out of scope.

### R3 — Admin commissions view (`admin/partners`, new tab "Earnings")
- Per partner: every active `partnerLinks` row's derived share this month (Admin already sees costs,
  ADR-0007 — no `SHARE_IN_RUPEES` gate here), every `referrals` row's derived bounty state, and a
  running total. One action, matching the existing `decidePartnerAction`/`suspendPartnerAction`
  pattern: **Mark bounty paid** (writes `bountyPaidAt`/`bountyPaidBy`, audited, only on an `eligible`
  row — fails closed on anything else).
- This is Frata staff's tool for the "tracked in a sheet, paid by hand" process the 2026-11-07 spec
  already commits to until Phase 6; it does not pay anyone — RazorpayX payouts stay a Phase 6 item.

## Design review

- **UI/UX** — partner reads Earnings (own data only); Admin reads Earnings tab (cross-partner, staff
  only, ADR-0007). States: empty ("No referrals yet" with the code to share), building, eligible,
  paid, error, phone. Primary action per row: none for the partner (read-only); "Mark paid" for Admin.
  Norman: the derived states are the signifier (a badge), no separate "check eligibility" button.
- **Tenancy** — `referrals` is Frata-owned data, not merchant data: same platform-scope pattern as
  `partners`/`partnerLinks` (no grant to `frata_app`; written only by a definer that takes the
  partner from the caller's own session or from `frata_admin`; read by the partner's own
  `app_my_referrals(uid)`-style definer and by `frata_admin`). `tenancy-auditor` reviews the migration
  before merge, same as every `partnerLinks`-adjacent table.
- **Modularity** — engine: `src/domains/partners/referrals.ts` (pure: eligibility derivation, bounty
  math). Reads: `src/lib/db/partners.ts` / a new `partner-referrals.ts` query module. Mutations:
  `referral-actions.ts` (partner) and `admin/partners/actions.ts` (Admin's "Mark paid").
- **SSOT/DRY** — delivered-order count: read once from the existing order-state engine, never a second
  counter on `referrals`. Bounty amount/window: snapshotted once at creation, read everywhere else.
  Eligibility: computed, never cached as a column.
- **YAGNI** — deliberately out: multiple codes per partner, click/visit tracking before signup,
  tiered bounty amounts, a public "Hire a partner" directory, self-serve payout requests. Signal to
  build each: a partner asks for a second code; fraud/attribution disputes need click data; Phase 6
  billing exists and payouts can run through RazorpayX.
- **KISS** — one slug column on `partners`, one new table (`referrals`). No separate "referral codes"
  table (one code per partner is enough for V1); no new role (Referrer uses the existing `partner`
  member role once/if they get member access — most referrers never touch the referred shop at all).
- **Scalability** — `referrals` grows with signups, not orders; an index on `(partner_id)` and a
  unique index on `(tenant_id)` cover every read. Eligibility is computed from an already-indexed
  delivered-order count per tenant (existing profit/order-state queries), not a per-row scan at read
  time for the Admin list — batch it per partner, not per referral, to avoid N queries on the Earnings
  tab.
- **Performance** — Admin's Earnings tab: one `withTenant`-free query (platform data) with
  `Promise.all` across partners' links and referrals; no seq scan risk since both new indexes are on
  small, Frata-owned tables (hundreds of partners, not millions of orders). Partner's own Earnings
  page: one query per section, both already `withTenant`-scoped via the partner's session.
- **Reliability** — no outbound calls in R1–R3 (no payout automation yet); "Mark paid" is a direct
  write, audited, not an outbox row (it's a record of a payment already made outside the product, like
  `partnerClientBills.paidAt`).
- **Security** — `app_create_shop` resolving `?ref=` server-side: rate-limited the same as any
  signup write, fails closed (an invalid/expired code is silently ignored, never surfaced as an error
  a prober could use to enumerate codes). Admin's "Mark paid": `requireStaff`, master-admin only (money
  leaving the sheet), audited with who and when. **Legal**: R2's client-share rupee figure needs the
  owner to confirm the merchant terms disclosure is live before `SHARE_IN_RUPEES` flips — this is the
  same kind of business-track blocker as Phase 6's GSTIN/SAC/Razorpay account, not a code gap. The
  referral bounty figure needs a words-reviewer pass (new copy that promises money) before it ships.
- **Motion and visuals** — no new pattern; badges and a simple list, same as `admin/partners` and
  `partner/clients`. A small pictogram on the empty state ("share this link") instead of a paragraph.
- **Unit economics** — the bounty (₹2,000 per referred shop, after 100 delivered orders **and** the
  shop open ≥ 30 days — owner, 2026-12-03) is a fixed cost per referred merchant, not a % of revenue
  like the Builder share, so it doesn't touch `src/domains/orders/profit.ts`. Run
  `unit-economics-reviewer` on whether ₹2,000 flat is affordable before contribution per ₹100 is
  measured (same open question the 2026-11-07 research flagged for the Builder share).
- **Blast radius** — touches `src/domains/partners/` (new file, no change to existing exports),
  `schema-partners.ts` (one column + one table, additive), `app_create_shop` (one new optional input,
  server-resolved), `admin/partners` (one new tab, existing page untouched otherwise), a new
  `/partner/earnings` route (no change to `/partner/clients`). No shared resource (middleware, pool,
  layout token) changes.
- **Storefront API** — n/a, nothing here reaches `api.frrata.shop`.
- **Theme blocks** — n/a.

### Stress test
| Severity | What | File | Fix |
|---|---|---|---|
| High | `SHARE_IN_RUPEES` is a legal gate, not a build flag — R2 cannot ship the client-share rupee figure without the owner confirming the merchant-terms disclosure is live | `src/domains/partners/share.ts:16-21` | Owner confirms before R2's client-share section ships; referral bounty section can ship independently (it's Frata's own money, not a merchant disclosure) |
| Med | A referral code used by someone who already has a Builder-linked store must not create a second `referrals` row competing with `partnerLinks`'s "one partner per merchant" rule | `partner_links_one_active` index, new `referrals` table | `app_create_shop`'s referral-resolution step checks no active `partnerLinks` exists for the tenant before writing `referrals`; refuse silently (fail closed, no error leaking code validity) |
| Med | 100 delivered orders is a live count, not a stamped date — a return/RTO after the 100th delivered order must not un-derive eligibility once reached, or a partner could lose a bounty they already earned | eligibility derivation in `src/domains/partners/referrals.ts` | Eligibility is "reached 100 delivered orders at any point," checked with a one-way `greatest()`-style read (max count ever seen), not "currently has ≥100" — needs its own stored high-water mark or an append-only read; decide in the plan, flag to `architecture-reviewer` |
| Low | Admin's "Mark paid" on a referral with no `bountyAmount` snapshot (a pre-existing row from a rate change) must not silently pay ₹0 | `referrals.bountyAmount` | `bountyAmount` is `not null`, set once at creation from `REFERRAL_TERMS`, same as `partnerLinks.shareBps` |

## Out of scope (signal to revisit)
- Automated RazorpayX payouts, monthly statements — Phase 6 billing ships.
- Tiered commission slab (Partner/Silver/Gold by active client count, researched 2026-11-07 but never
  an owner decision) and tiered/rising bounty amounts — the owner approves real tiers and rates.
- Multiple referral codes, click tracking before signup — a design partner asks, or fraud disputes
  need the data.
- "Hire a partner" directory — a later Builder-retention phase (research § 3.4).
- Self-serve payout requests by the partner — after Phase 6 makes payouts real.

## Facts used
- Bounty amount and threshold: ₹2,000 after 100 delivered orders, shop open ≥ 30 days — owner decision,
  2026-12-03 (this spec). The 2026-11-07 research's worked example used ₹2,000/30 orders; the owner
  raised the order threshold to 100 and anchored the "paying" proxy to shop-open-30-days (the same
  stand-in the Builder track already uses for "started paying" until Phase 6 exists).
- Builder share model (20–30% tiers, 24-month window, `SHARE_IN_RUPEES` gate): unchanged, from
  `docs/specs/2026-11-07-partner-foundations.md` and `src/domains/partners/share.ts`.
