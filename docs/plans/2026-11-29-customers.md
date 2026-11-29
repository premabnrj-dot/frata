# Customers — build plan

**Mockup:** https://claude.ai/artifact/P9erqKLYcaYm3Hcb2RLkQg
**Approved:** owner, 2026-11-29 (four recommended calls)
**Review:** architecture-reviewer 12 findings fixed in this plan, 2026-11-29
**Review:** tenancy-auditor 8 findings (tenancy and security) fixed in this plan, 2026-11-29
**Review:** speed-reviewer 7 findings fixed in this plan (a per-shop cache of a derivation, measured at the 10× seed), 2026-11-29

Unit economics: not run, nothing a merchant pays or Frrata charges changes.

Status: done (CM·1 released 2026-11-29) · Spec: `docs/specs/2026-11-29-customers.md` · Phase CM·1 (store import follows, `docs/plans/2026-11-29-store-import.md`)

## What the reviews changed (overrides the spec where they differ)
| Spec said | Now | Why |
|---|---|---|
| Checkout creates the customer for every order | Only a **placed** order (`placedSql`): COD at placement, online when paid or switched to COD | An abandoned online order is erased after 90 days (`erase.ts`); a customer row would outlive it (DPDP) |
| Name shown is the latest order's; checkout writes it | Checkout's conflict clause is a no-op (`set phone = phone`, as `drops.ts`); the name is read from the latest non-erased order, the stored name as fallback | One writer per field; a guest typing an EkCode customer's phone never renames it or touches `pairwise` |
| One grouped read per page | The first page and the chip counts come from one pass (`count(*) filter`) in `shopCached`, 60 s, tag `shop:{tenant}`; up to a minute behind an order's change (accepted at build, simpler than purging from every order writer); search and chip pages read live | Measured 120–260 ms at 60k customers; 5–10 ms at 1–5k. A cache of a derivation, never a stored count |
| `source` tells EkCode sign-ins apart | EkCode's figures read "signed in" from `customer_sessions`; `source` gains a CHECK (`ekcode`, `email`, `checkout`, `import`, or null) | `source` is first-writer-wins; Shoppers would otherwise count every buyer |
| Backfill in the migration | Migration is schema only; the backfill is an idempotent per-tenant batched script (`where customer_id is null`, batches of 5k), run after the push and once more | A one-statement rewrite of every order risks the timeout and strands orders placed in between |
| Spent from delivered net revenue | What was kept: delivered orders less credit notes, through `keptOf` (`true-profit.ts`) | Call 3 says "what you kept" |
| Orders count | Placed and not cancelled | Matches Orders' own counts |

Identity: a customer is the row for `(tenant_id, phone)`; orders link by `customer_id` at insert. Risk keeps counting by phone as of
each order; the order page says "came back before this order", the customer page counts now.

## Regression net (before task 1)
A `placeOrder` int test (a repeat phone links one customer; two concurrent placements make one row); a `cameBackSql` parity test;
`npm run e2e -- --only checkout,orders,ekcode` green.

## Tasks
| # | Task | Verify |
|---|---|---|
| 1 | Migration: `shop_customers_source` CHECK; optional covering index on `orders (tenant_id, customer_id) include (placed_at, delivered_at, rto_initiated_at, rto_delivered_at, cancelled_at)` only if task 4's EXPLAIN needs it; `pg_trgm` name index only if search is over 50 ms. Tenancy proof: two shops with the same phone, the FK refusing a cross-shop link, `frata_builder` added to the no-privilege line, the conflict clause leaving `pairwise`, `source` and name untouched | `npm run db:generate`; `npm run verify:tenancy`; `npm run check:migrations` |
| 2 | Checkout links: in `placeOrder`, upsert the customer before the `orders` insert and pass `customerId` (COD); on payment capture or switch to COD, link then; `linkCustomer`'s follow-up update goes. Phone from `cleanMobile` only. Nothing treats `customer_id` as proof of a verified phone | int tests above; `npm run e2e -- --only checkout` |
| 3 | Backfill script `scripts/backfill-customers.mjs`: per tenant, insert `distinct on (tenant_id, phone)` from placed, non-erased orders with `on conflict do nothing`, name `left(coalesce(nullif(btrim(customer_name),''),'Shopper'),80)`, then link `where customer_id is null`; re-runnable; a verify script counts placed orders left unlinked | run twice on the throwaway seed, second run changes 0 rows |
| 4 | Reads `src/lib/queries/customers-list.ts` (server-only, `withTenant`, tenant from `requireMember`, `customer_id is not null` in every grouped predicate, `o.tenant_id = c.tenant_id` on every join, consents filtered by tenant): page (one pass, `placedSql`, `cameBackSql`, kept spend), counts, search (`MAX_SEARCH`, `escapeLike`, a 10-digit phone as equality, 4+ digits a prefix, a name `ilike`), quick look (four reads in one `withTenant` with `Promise.all`). Pure words and filters in `src/domains/customers/` | `npx vitest run src/domains/customers`; int tests; EXPLAIN as `frata_app` at the 10× seed, first page and chips under 100 ms from the cache and under 150 ms cold |
| 5 | Page `console/customers/` as drawn: chips, search, table, quick look beside it (a page on a phone, `[id]` checked as a uuid with the member's tenant, not-found on a miss), states; nav item between Orders and Products with `ANY_MEMBER`, hidden for the accountant and the Builder; the order page's line links to the customer (hidden once erased); a gate keeps `customers-list` out of shop, Storefront API and Builder code | `npm run e2e -- --only customers,orders,ux`; first load at or under Orders'; `mockup-parity-reviewer`, `design-system-reviewer`, `words-reviewer` |
| 6 | EkCode's Shoppers and overview read sign-ins from `customer_sessions`; their tests updated | `npm run e2e -- --only ekcode` |
| 7 | Release: migration applied with its drizzle row, code pushed on the owner's word, backfill run in production and again after an hour, verify script shows 0 unlinked placed orders; runtime errors after an hour and the next day; skills updated | `release-agent`; `npm run check:skills` |

Each task ends with `npm test`, `npm run typecheck` and `impact-reviewer` on its diff.

## Stress test
| Severity | What | Where | Fix |
|---|---|---|---|
| High | An abandoned online order leaves a customer | `erase.ts` | Link only placed orders (task 2) |
| High | A guest overwrites a verified customer's name or `pairwise` | `customers.ts:46` | No-op conflict clause (task 2), proof (task 1) |
| Medium | Orders placed between migration and backfill stay unlinked | deploy order | Script re-run, verify count (tasks 3, 7) |
| Medium | Store import's customers show 0 orders | CM·2 | Store import task 5 unions `past_orders` by phone on the quick look |
| Low | A phone typed into search lands in logs and the Referer | `?q=` | Strict Referrer-Policy; never logged |

## Practices recorded in skills
- `frata-architecture`: a customer is one row per phone, linked at placement; a per-shop cache of a derivation (never a stored count).
- `frata-design-language`: Customers follows Orders' list and quick look.

## Repetitive work → agents and scripts
| Chore | Becomes |
|---|---|
| Linking orders to customers after a deploy | `scripts/backfill-customers.mjs` with its verify count |

## Deviations
| Mockup element | Built | Reason | Owner seen |
|---|---|---|---|
| Empty state's "Bring your store" button | No button | Store import isn't built yet; the button arrives with it | Told in the build report, 2026-11-29 |
| A customer's own page on a phone (`/console/customers/[id]`) | The customer opens as a section above the list (`?id=`), as Admin › Costs does | One shared record frame (`src/components/data/record-frame.tsx`); the mockup drew no phone quick look | Told in the build report, 2026-11-29 |
| "Came back before" on the order page | "came back before this order" | The order page counts as of the order, the customer page counts now (architecture review) | Told in the build report, 2026-11-29 |
| The quick look's order chips: To confirm blue, Came back yellow | Orders' own state badges (`orders/_components/labels.ts`): To confirm amber, Came back grey, Coming back red | One copy of an order state's look across the console (design language § Work queues) | Told in the build report, 2026-11-29 |
| Empty title "Your customers appear with their first order" | "Customers appear with their first order" | The words gate refuses "Your customers" (glossary) | Told in the build report, 2026-11-29 |

