# frata-architecture — Speed

Part of `frata-architecture` (SKILL.md holds the rules every change obeys: layers, tenancy, auth, actions, the outside world). These sections are moved here unchanged (practices plan G4).

## Contents

- Speed
- Writes
- The outbox at festive scale

## Speed (review 2026-11-08; findings P1–P15 in `docs/research/2026-11-08-performance-security-motion-review.md`)

**Targets per surface (owner, 2026-11-29; spec `docs/specs/2026-11-29-speed.md`, plan `docs/plans/2026-11-29-speed.md`).**
The one table is code: `src/domains/speed/targets.ts` (`TARGETS`), read by Admin › Speed, Admin › Today and the gates;
this file repeats no number (a test holds that). One rule for every row (`src/domains/speed/verdict.ts`): met when the
p75 over 28 days is at or under `good` AND at least 95 % of events fall inside `limit`. Console and the store websites
are judged on the MEDIAN of stores' own p75 and share inside (any member can open a store and any visitor can send a
beacon: one store must not steer them; `perf_fold` also caps one store's rows in a shared hour), and every verdict is
shown with its count of events and stores (`surfaceVerdicts`). Percentiles are read from 64
fixed log buckets (`src/domains/speed/histogram.ts`, the shop beacon's own `floor(ln(v+1)/ln 1.2)`), never from stored
percentiles: hours merge into days and days into 28 only as bucket counts. Real-user numbers land in the visits
database (`perf_events` → `perf_hourly`, `perf_tenant_daily`, drizzle-analytics/0006); only a route template from
`src/domains/speed/routes.ts` is ever stored, and the tenant is the server's own check, never the body.

Budgets. Each says whether a gate holds it yet:

| Budget | Held by |
|---|---|
| Shop first-load JS ≤ 120 kB gz; About/FAQ and checkout also have an own-files ceiling (first load minus `rootMainFiles`, measured + 0.5) and a whole-page one (measured + 1.5, ≤ 120), page weight 2026-11-23; lazy chunk hashes are 8 characters (next.config.ts) | `check:storefront-build` |
| Every shop route ISR; second visit HIT | build + `check:payload` |
| Console/Admin/partner first-load JS ≤ 150 kB gz (pinned pages at their measured size + 2 kB, last lowered 2026-11-23; customizer 149.7; sign-in, start, join and the preview group not budgeted). Off Vercel a page within 0.5 kB of its limit fails (Vercel builds ~0.3 kB heavier); zod in any first load fails; the shell loads once (`appShell` in next.config.ts). Every failure names `npm run weight -- '<page>'`: the page's first-load files, heaviest first, the components that bring each and the libraries in them | `check:storefront-build` |
| Largest shop page HTML ≤ 300 kB raw, RSC ≤ 150 kB; lists paged | lists page at 48 (`PAGE_SIZE`, `/products/page/N`, e2e 13-paging); HTML bytes a review |
| A cached loader entry ≤ 1 MB (Next refuses > 2 MB, silently) | `catalogue-size.int.test.ts` (880 kB at 600 products with an offer; `src/lib/storefront/catalogue-entry.ts`) |
| A cold shop page ≤ 12 statements, none repeated | review (loaders are `cache()`d since P3) |
| No preloaded font (by design, see Fonts below) and `priority` only on the first section's photos | review (P6, P15 fixed) |
| Console page < 1 s p95; a query < 100 ms at the 10× seed, no seq scan on `orders` | review + EXPLAIN |
| A page's statements, tenant transactions and Auth-server calls, and an action's: at or under its pin in `scripts/speed-pins.json` (measured at 5,000 orders, 600 products, 60 shops; times are reported, never gated) | `check:speed` (run by `npm run speed`, which needs the e2e stack, so not in `npm run gates`; frata-verify § Speed proof) |
| **Named exception:** Analytics' window aggregate (one grouped read of a period and the one before) is held to the page's 1 s, not 100 ms (the timings at 10× live in the test's header) | `analytics-speed.int.test.ts` (`SPEED=1`) |
| **Named exception:** Orders' filter values with counts and saved views' counts (N1c): their own transaction, `jit = off`, an 800 ms ceiling, no count on a timeout; never inside another read | review (speed N1c: 18–212 ms at 150 k) |

Rules:
- Every exported storefront loader is `cache(shopCached(...))`. `unstable_cache`
  does not merge parallel misses, and layout, `generateMetadata` and page
  render in parallel.
- **Never** call a cached loader or `withTenant` inside a `withTenant`
  callback; pass `tx` (`*In(tx, …)`). A second connection inside a
  transaction deadlocks a full pool until the 30 s idle-in-transaction
  timeout (P4).
- **Inside one transaction, reads take turns; they do not pipeline** (measured 2026-11-29, speed plan 1·7b). With
  `prepare: false` postgres.js describes every statement that has a parameter first (Parse + Describe, one round
  trip, then Bind + Execute, another) and sends nothing behind it meanwhile, `Promise.all` or not. Through a proxy
  adding 5 ms each way: 4 parameterised reads in one transaction took 12.9 round trips, the same 4 as 4 parallel
  transactions 6.6. `withTenant` costs BEGIN, `set_config` and COMMIT around them (with
  `DB_PIPELINE_TENANT=on` its `set_config` rides in front of the first read, two round trips fewer; off by default
  until checked against Supavisor, `src/lib/db/tenant.ts`, frata-gotchas row 29). So: fold a page's reads into one `withTenant` when they are few or must agree (one
  snapshot), which saves statements and pool slots; keep up to about 4 independent heavy reads as parallel
  transactions when folding would make them wait for each other. Never one transaction per helper, one after another
  (P8), and never more than a page's share of the pool's 10 slots. Choose by the page's measured round-trip time.
- `cache()`d functions take no array or object argument; `cache` keys on
  identity, so `requireMember(CAN_BUILD)` misses the layout's entry (P7).
- A shopper's write invalidates the narrowest tag it can: the product, not
  the shop. **A sale purges by what it changed** (speed 2·4, `src/lib/queries/sold-out.ts` `refreshSold`, after the
  reply; one read after the commit gives each touched variant's stock − held − owed): a variant left at "Only N left"
  (≤ `LOW_STOCK_AT`) or none purges its product's own tag; a variant with NONE left also purges the catalogue, because
  the Storefront API's size + in-stock filter and its in-stock counts read the catalogue (api-contract review of 2·4: a
  size purged only by product tag read "in stock" for up to an hour). A sale above the low count purges nothing (the
  API card's `left` waits for the next catalogue purge or its hour). An offer used up purges the catalogue. A sell-out's catalogue purge runs at most once per shop per 30 s across every instance (`refreshSoldOut`,
  limiter `soldOutPurge`); one inside a purged window queues ONE trailing purge at its end (`soldOutTrail`, in
  `after()`), never dropped. A sell-out is the last piece by stock OR hold (stock − held − owed), and an offer an order
  uses up (`usedUp`) purges the same way: the bar (`shopAnnouncement`) is tagged catalogue with the showcase. So do a
  live product's new photos from the Photos page (`addPhotos`, PI·2): many products' photos, one purge per 30 s.
- **Shop pages read holds once per entry** (`heldByVariant`, grouped from the holds index): `heldSql` per variant over a
  3,000-variant catalogue cost 265 ms at 10× (1 ms grouped). Checkout's ≤ 20 variants keep `heldSql`; one rule.
- A flash drop (2026-11-11): placing an order waits at most 2 s for a lock (`set local lock_timeout`) and a shop places
  at most `PLACE_SLOTS` (8) orders at once, as transaction advisory locks shared by every instance
  (`src/lib/orders/place.ts`); past either, 503 "busy, try again", `Retry-After: 2`, nothing written, and the try is
  given back to the IP limit (`uncount`). A try whose order was already placed finds it before any slot. **The phone
  limit counts orders** (2026-11-12): counted before placement, given back unless the try wrote a new order
  (`Placed.fresh`). **A try's limits are one statement** (speed 2·5, `withinLimits`): network, /48, bag, phone, inbox,
  each counted only once those it depends on were within; given back in one (`uncountAll`). **The order number is taken
  last** (2·5, M4): the order is written under its slot's placeholder (−slot − 1, which no committed order and no
  placement beside it can hold) and numbered by the counter in the transaction's final statement, so every placement in
  the shop waits on the counter row for one statement, not fourteen. An online order asks Razorpay with what its
  placement read (`startPayment(…, known)`): one transaction after the call, none before.
  **Limits behind a carrier NAT** (2·7; security review M6): the network (IPv4 address or IPv6 /64) stays the ceiling,
  raised; inside it each bag has its own bucket, by a token the server issued and signed (`src/lib/http/bag-token.ts`,
  host-only cookie), counted only once its network was within, so minting tokens never lifts the ceiling. A client that
  sends no token gets the network's whole raised ceiling (a known choice, security review of 2·5 L1: the phone's limit
  still holds placements). Placing also counts an IPv6 /48, given back on every try that writes no order, so a few
  /64s' failing tries never lock out a carrier's /48 (review M1); the quote has no /48 (it writes nothing). A route on
  `shopBody` counts its own limits with `withinLimits` (`check:actions`). The limiter's 1 % sweep runs after the reply.
  Everything else that takes stock shares the slots and the wait (`takeSlot`): a payment landing, a switch to pay on
  delivery, a retried payment (`src/lib/orders/payment.ts`). A captured payment is recorded FIRST where nothing waits
  (a Razorpay-shaped `webhook_events` row; storing a capture keeps the order's hold ≥ 15 min while it still runs),
  then applied if there is room — a switch or a released hold that finds a capture, alike. The browser's signed reply
  is answered once it is stored (speed 2·5, M3: one transaction reads the order, checks the signature, stores it) and
  applied after the reply (`processEvents` in `after()`); storing's hold update skips an order row another transaction
  holds, in a savepoint, so storing never waits on a lock.
  `processEvents` takes a slot only when something waits; a lock wait, deadlock, serialization failure or statement
  timeout inside an event LEAVES it unprocessed (marking it would lose the payment); the 5-minute drain
  (`/api/cron/drain`) is the next pass; the order page says "Payment received · confirming" and looks again
  (`paymentWaiting`).
- A cached loader (`shopCached`) never runs inside a `withTenant`: it opens a second connection while the first is
  held, and at a drop the pool deadlocks (P4). Read it before the transaction, or after it closes (`quoteData`
  resolves offer collections after its transaction).
- Fonts: a shop preloads none (corrected 2026-11-29, speed 2·1): its faces are `@font-face` in `store-fonts.css` with build-hashed files, `font-display: swap` and size-adjusted fallbacks, and the page's largest paint is a photo, so a preload would add a request ahead of the photo for a face that only swaps headings. The photo host is preconnected in the shop shell instead. Console faces never reach `/s/` (P6).
- Pool: `POOL` in src/lib/db/index.ts (`idle_timeout: 20, connect_timeout: 5, max_lifetime: 600`), and
  `attachDatabasePool` on Vercel through a pg-shaped adapter: `withTenant` reports each release
  (`poolReleased`). It does not know postgres-js and throws on it unadapted. A pool kept across requests (main,
  visits) is dropped for a fresh one when it has been silent past `STALE_AFTER_MS` (idle timeout + 5 s; 90 s while a
  slot is held): its sockets slept with the instance (`idleWatch`, frata-gotchas "first shop page after a quiet spell").
  Each query's and transaction's whole life, its wait for a slot included, is handed to Vercel's `waitUntil`
  (`keepAlive`, capped at 25 s): queued background refreshes must not be paused with the instance.
- **Row security keeps Postgres off an index for ILIKE / LIKE** (not leakproof): a trigram index helps
  no query `frata_app` runs (P10, measured; drizzle/0044). Search a tenant's history with ILIKE only
  where the plan can walk an ordered index and stop at the page (orders search: 100 ms at 150k), or
  through a tenant-bound definer — measured both ways first.
- **No expression index for a tenant's search** (N1c speed review, measured at 150 k under RLS): `right(phone, 4)`
  and any function is not leakproof, so the index is never used; a search compares plain columns with `=` (AWB:
  `shipments (tenant_id, tracking_number)`, 0.12 ms) and never ORs a fast test with the name's ILIKE (one parse,
  `parseOrderSearch`, picks the test). An unqualified column in a correlated subquery binds to the inner table: write
  `"orders"."id"`, never `${orders.id}`, inside one (N1c: an AWB search matched nothing).
- **A list that answers as you type** (N1c, Orders): a GET rows route next to the page, reading the page's own query
  string, building rows with the page's own builder (`orders/_components/rows.ts`), one transaction (list ‖ prefix,
  then risk), no counts, `statement_timeout` on a name scan, rate-limited per member, `private, no-store`, logs
  `errName` only. Fetch one row past the page ("50+") instead of a window count.
- **One analytics window for every read** (Neel N1b): `src/domains/analytics/period.ts` parses the address and gives
  `[start, end)` against `[prevStart, prevEnd)`; orders, visits and the charts all take it, and every read bounds by
  `end` (a custom range ends in the past). Custom is at most 92 days (a year and its comparison timed out at 3 s).
- **Charts in one savepoint, last** (`src/lib/queries/analytics-series.ts`): savepoints cannot nest under `Promise.all`
  on one connection, and its `SET LOCAL statement_timeout` outlives the savepoint, so it runs after every other read; a
  failure hides the charts, never the page. Fold related series into ONE statement at the finest grain (a 3-hour IST slot
  × kind) and derive days, weeks and the heat in TypeScript (speed review: half the time of three statements).
- **A named exception to the 100 ms query budget**: "+ Filter"'s values with counts (`filterValues`) and saved views'
  counts (`viewCounts`) run in their own transaction with `jit = off` and an 800 ms ceiling, streamed or on demand, and
  show no count when they time out; never inside another read's transaction.
- **A page's popup reads when it opens, never with the page** (O2a, 2026-11-23): Home's setup popups and Delivery
  Zones' Pickup PIN code load with next/dynamic on first open and call their loader then; the page's own reads stay
  as they were. **Every async chunk is one more entry in every console page's script loader** (~20 B gzipped each):
  pages at their pins felt four popup chunks, so related popups share ONE chunk (`setup/popups.ts`), and a rarely drawn
  part of a pinned page (Settings' LockedFacts, Brand's ReviewCard) loads when drawn rather than raising a pin.
- **A lazy-loaded component reached from a shared LAYOUT, not one page, costs more than the ~20 B above** (D·1,
  2026-12-02, `docs/plans/2026-12-02-partner-notices.md`, the needs-you popup): measured on a real build,
  `next/dynamic`'s own loadable manifest added about 1 kB to the console's shared layout chunk — enough on its own
  to put Orders over its pin, which the ~20 B same-page figure did not predict. A plain dynamic `import()` inside a
  `useEffect` (no `next/dynamic` wrapper) gave the same lazy load back within budget. Measure a layout-level
  lazy-loaded trigger on a real `npm run build`, never assume the same-page figure carries over.

## Writes (speed plan SP·1 1·4–1·6, lane W, 2026-11-30)

- **A write redraws with `rerender()`** (`src/lib/rerender.ts`), never `revalidatePath('/console', 'layout')`: that tag
  matches no cached read (a page's implicit tags name its route group, `_N_T_/(console)/console/layout`), and a page
  path (`revalidatePath('/console/orders')`) expires every cached read on that page. In Next 15.5 any revalidate in an
  action answers with the page drawn from the ROOT layout down (the nav pill and counts with it) and empties the
  browser's kept pages. Data a write changes is purged by its own tag (refreshShop and friends).
- **After an action that redraws, `settle(router)`, never `router.refresh()`**: `<Drawn>` (AppShell) counts each server
  draw and the count at the last press; settle refreshes once, 400 ms after the action resolved, only if no draw came
  since (frata-gotchas row 70). A write that follows no press (after an upload, a poll, a payment window's handler, a
  second write after one press) passes `drawnNow()` read just before its call. A refusal draws nothing: a plain
  `router.refresh()` there, as after an action that never redraws, or a flow of many writes. A refresh no action asked
  for: `refreshSettled` (TenantCheck, ExpiryRefresh).
- **A bulk action is ONE `asMember` inside `oncePerCall`**: one transaction, a savepoint per record (`tx.transaction`),
  records in id order (overlapping selections lock in one order), at most 50 (the rest said back as not done), a cached
  read (the risk median) before the transaction, the support audit rows from the result (`{ rows }`), one redraw after
  the commit (orders' `confirmMany`; `bulk.int.test.ts`, High risk skipped).
- **A whole-form save takes `store: string` first**, the store its page was drawn for (a prop the page drew, or
  `drawnStore()`, the shell's data-tenant), and hands it to asMember's `what.store` (or the content write's,
  saveBrand's, saveCheckout's), which refuses a mismatch, an empty one included, before anything is read (security
  review 2026-11-29 M3, 2026-11-30 MED-1). `check:actions` WHOLE_FORMS lists them: Settings (sections, policy text, ship
  costs, both logos), Online payments (connect, disconnect), the product editor, Brand and Checkout, Content (bars,
  menus, Contact line, pages, FAQ). A new whole-form save joins the list.
- **A product save purges only what shoppers see** (`src/lib/catalogue/shopper-print.ts`): the card moved → the
  catalogue (its tag reaches every product entry and the drafts); the page alone → the product's own tag and
  `shop:<t>:drafts`; a draft or a cost → `shop:<t>:drafts` only (build keys and Studio read drafts). F24;
  `save-product.int.test.ts` pins each case.
- **Optimistic rows are a plain-state overlay** (the queue): marked at the press, writes wait their turn in Next's action queue, a
  refusal takes its own mark off with the toast. Not useOptimistic: e2e 92-transition-probe (2026-11-30) still saw 1 of
  20 transitions around a console action never settle on Next 15.5, and its marks live as long as the transitions do.

## The outbox at festive scale (speed plan 3·6, 2026-11-30)

- A claim of 50 is sent up to `AT_ONCE` (8) rows together, each outside service under its own cap (`CONNECTORS` in
  `src/lib/outbox/lanes.ts`: SES 6, SES set-up 1, Razorpay 4, Mux 1, Vercel 2, GitHub 1 (V2a `site.build`), WhatsApp 4,
  photos 2), and Mux, Vercel and GitHub rows of one shop go one at a time in claim order. A new sender names its service in `KIND` there (a test fails
  on one left as "other"). The provider's 429 is still the real guard: the sender's `Later`. Measured on a real
  Postgres with a 200 ms stub send: 4.9 → 26 rows/s a drain (17/s is the 10× festive need).
- A row whose turn comes after the drain's deadline goes back as a one-minute `Later` (no attempt spent); the 5-minute
  cron sends it. No transaction spans a send: the claim and each settle are single statements.
- Done rows go after 30 days: sent or dead outbox rows and processed webhook events of every provider, one hour of
  creation time a call through BRIN (`app_prune_done`, drizzle/0202; `pruneDone` last in the daily cron, ≤ 8 s),
  never one statement over the whole table. 1.5M outbox + 750k webhook rows: 4–5 s. Nothing still to send or to
  process is deleted, however old (`tenancy.sql` § 3·6). A pruned key no longer blocks a replay, so no provider's
  event is stored past `EVENT_MAX_AGE_MS` (8 days, `src/domains/infra/replay.ts`) by a time it signed: Mux and SES at
  the signature, Razorpay's `created_at` and Meta's entry or status time at the store (`replay-after-prune.test.ts`).
- `npm run load` (e2e/README.md § The flash drop) is the check for a change to placement, the pool or the outbox.

