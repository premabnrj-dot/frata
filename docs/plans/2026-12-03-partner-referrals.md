# Plan: partner earnings (a page for the partner, a tab for Admin)

Spec: `docs/specs/2026-12-03-partner-referrals.md` · Status: done
**Mockup:** https://claude.ai/artifact/PoWLbdT71tXxzm3jgwSDxa (`docs/mockups/2026-12-03-partner-referrals.html`)
**Approved:** owner, 2026-12-03 ("approved as drawn"; scope narrowed same day after review — Referrer/bounty
track dropped, commission-visibility only)
**Review:** architecture-reviewer 3 findings fixed (scope dropped the rest), 2026-12-03 · tenancy-auditor 1 critical
fixed (scope dropped the rest), 2026-12-03 · security-reviewer 1 high fixed (scope dropped the rest), 2026-12-03 ·
unit-economics-reviewer n/a — no pricing change in the narrowed scope, 2026-12-03 · speed-reviewer 1 high fixed
(N+1 avoided), 2026-12-03 · impact-reviewer (close, task 7) 1 high fixed (`distinct on` collapsed two partners'
overlapping windows on one tenant to one row — now keyed on tenant+partner, proved in `verify:tenancy`), 1 high
fixed (added the promised e2e step), 1 medium fixed (spec's `SHARE_IN_RUPEES` contradiction reconciled), 1 low
noted (comment on the deliberate full-table admin read), 2026-12-03

## Why the plan is this small

The first draft of the spec also proposed a Referrer/bounty track. Five review agents ran on it and found: the
bounty could be earned with hand-marked fake deliveries (unit-economics, security), "shop open 30 days" could be
hit inside a free trial before any money moved (unit-economics), the mockup leaked a referred shop's live order
count to someone outside it (security, architecture), eligibility read live orders in a way that would have forced
either a tenancy-breaking `withTenant` call from a non-member or an `orders` read `frata_admin` has no grant for
(tenancy, architecture), and an approved Referrer would silently inherit every Builder permission (security). The
owner's decision (2026-12-03) was to drop the whole track rather than patch it. What's left — reading the existing,
already-correct Builder commission on two new pages — survived review with only the fixes below.

## Regression net first

- Existing, unchanged by this plan: `src/domains/partners/__tests__/share.test.ts` (or wherever `share.ts`'s pure
  functions are tested today — confirm the file and keep it green), `e2e/flows` covering `/partner/clients` (confirm
  which flow number touches it; re-run before and after).
- New: a unit test for nothing new is needed in `src/domains/partners/` (no new pure logic — `share.ts` is reused
  as-is). The new SQL (extracted inner function) is proved by `npm run verify:tenancy`, not vitest.
- New e2e: one flow step that opens `/partner/earnings` and Admin's new Earnings tab, asserting the figures match
  what `/partner/clients` already shows for the same partner.

## Tasks

| # | Task | Verify |
|---|---|---|
| 1 | Migration: extract the window/month SQL already in `app_partner_client_shares` (`drizzle/0147_partner_bills_access.sql:66-85`) into one `partner_link_share_month(...)` SQL function (no caller filter inside it); rewrite `app_partner_client_shares` to call it, filtered by `me.partner_id`. No behaviour change. | `npm run verify:tenancy`; existing `src/lib/db/__tests__/partner-bills.int.test.ts` (or equivalent) stays green |
| 2 | Same migration: add `admin_partner_earnings()` — `security definer set search_path = ''`, no caller-supplied id, reads every active `partner_links` row via `partner_link_share_month`, scoped the same way `listPartners` already is for `frata_admin`. Grant to `frata_admin` only; revoke from everyone else, same pattern as 0147's grants. | `npm run verify:tenancy`; add the row to `scripts/verify/tenancy.sql` (no role but `frata_admin` may call it; a Lead/Builder session gets nothing) |
| 3 | `src/lib/admin/partners.ts` (or a new `partner-earnings.ts`): read function calling `admin_partner_earnings()`, grouped by partner — one statement, not one per partner. | `npm run typecheck`; `check:tenant` |
| 4 | Admin: add `'earnings'` to `admin/partners/page.tsx`'s `TABS` tuple; render the per-partner commission list (last month's figure per client, and the total — the only figure the engine computes, no in-progress estimate) read-only — no action, no "mark paid". | `npm test`; e2e flow touching `admin/partners` |
| 5 | Partner workspace: `src/app/(partner)/partner/(workspace)/earnings/page.tsx` — owner-only (same gate `clients/[link]/page.tsx` already uses: `partnerCan(role, 'billing')`), reads `clientShares()` + `monthShare()` + `shareTotal()` (all existing, `src/domains/partners/share.ts` / `src/lib/db/partner-bills.ts`), gated by `SHARE_IN_RUPEES` exactly as `/partner/clients` is today. Add "Earnings" to the workspace side nav. | `npm test`; `npm run typecheck`; e2e |
| 6 | Partner workspace: `src/app/(partner)/partner/(workspace)/earnings/about/page.tsx` — "How earnings work," one fact card (20%, 24 months, 90-day notice), no slab table, words-reviewer pass on the copy. | `npm test`; `words-reviewer` on the page |
| 7 | Close: `impact-reviewer` on the full diff; confirm no caller of `share.ts`/`partner-bills.ts` changed behaviour. | `impact-reviewer` |

## Deviations (mockup element · built · reason · owner seen)

| Mockup element | Built | Reason | Owner seen |
|---|---|---|---|
| — | — | The approved mockup's Referrer/bounty screens were removed from the mockup itself before build (not built-then-deviated) once the owner dropped that scope the same day. Nothing drawn in the mockup that ships was changed. | yes (this plan) |

## Owner items still open (not blocking this plan's build, blocking only the rupee figure)

- `SHARE_IN_RUPEES` stays `false` until the owner confirms the merchant-terms disclosure line is live and the
  lawyer has signed off (`src/domains/partners/share.ts:16-21`). Both new pages build and ship with terms-only
  display ("20% · ends `<date>`") either way — flipping the flag later needs no further build work.

## Practices recorded in skills

None new — this plan reuses existing patterns (definer extraction, owner-only partner reads, `SHARE_IN_RUPEES`
gate) without introducing a new one.

## Repetitive work → agents and scripts

None new.
