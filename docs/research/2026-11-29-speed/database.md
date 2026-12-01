# Database and background-work speed audit (whole codebase), 2026-11-29

Scope: RLS cost, `withTenant` and the pool, indexes against the hot reads, the outbox, crons and webhooks, and the analytics database. Branch `claude/youthful-cannon-llzwp3` at 7c9f20e. No build was run and nothing touched production.

## Verdict: OVER BUDGET

## How it was measured
- Throwaway PostgreSQL 16 on port 54330 under `/var/tmp/frata-pg-speed`: all 192 migrations applied, then `scripts/verify/seed-10x.sql`, then an extension seed (`scratchpad/seed-extra.sql`). The server is stopped and the directory deleted.
- **What the extension added.** 498 more shops (500 in all) with 300 orders each, so orders holds 304k rows across 500 shops. Shop A gets 600 products × 5 variants × 5 images, 20 collections and 150k customers (every order linked). Also 450k `order_events` (3 per order), 303k outbox rows (3k due), and 200k `webhook_events`.
- **The seed gap.** The stock 10× seed has no `order_events`, no catalogue and no linked customers. On the stock seed `analytics-speed.int.test.ts` passes. On the enriched seed it **fails at baseline: today 584 ms, 7 days 1,068 ms, 30 days 1,8xx ms** (budget 1 s).
- **Faithful SQL.** The real loaders were called through vitest (`scratchpad/harness`) with `auto_explain` and `log_min_duration_statement=0` on. Every statement was then replayed under `EXPLAIN (ANALYZE, BUFFERS)` as `frata_app`, with the tenant set. Timings are the minimum of 5 runs, interleaved across states.
- **Noise.** The machine is shared (4 cores, other agents running Chromium and Next), so wall-clock numbers are noisy. The per-statement minimums are the reliable ones.

## Budget → measured

| Budget | Measured (baseline, 10× enriched) | |
|---|---|---|
| Query < 100 ms at 10× | Orders list p1 93–112 ms; risk median 57–83 ms on every Orders/order/Today view; Customers (chip/search/page>1) 472–570 ms; Orders page 1000 760–1,000 ms (wall 1.5–1.7 s) | OVER |
| Analytics window (named exception) ≤ 1 s page | 7 days 1,068–1,326 ms, 30 days 1.8–2.0 s (wall); main statement 1,332 ms | OVER |
| No seq scan on orders | none found on orders under a tenant; `shipments` seq-scanned in couriers (seed artefact: all shipments are shop A's) | OK |
| Console page < 1 s p95 | Orders page ≈ 200 ms of DB, Today 340–480 ms, Analytics 1.8–2.0 s | Analytics OVER |
| Cold shop page ≤ 12 statements | catalogue fill: 11 statements, 33 ms in DB (140–180 ms wall) | OK |

## Findings

### HIGH

**H1. `app_current_tenant()` cannot be inlined, and every tenant policy calls it.** Evidence: `drizzle/0003_pin_search_path.sql:5` and `drizzle/0001_tenant_isolation.sql:37`.
- *Why:* the function carries `SET search_path = ''`, and Postgres never inlines a function that has a `SET` clause. Each place a policy predicate is not an index condition (a correlated subplan's One-Time Filter, a join filter, a seq scan) pays a full SQL-function call per row.
- *Measured (micro):* a forced seq scan over 155k orders takes 330 ms with the function vs 38 ms with `(select app_current_tenant())`. That is about 2 µs a row.
- *Measured (real statements, min of 5):*

| Statement | Baseline (S0) | Inlinable (S1np) |
|---|---|---|
| Analytics 30-day window | 1,354 ms | 880–933 ms |
| Orders list page 1 | 93 ms | 31–33 ms |
| Orders page 1000 | 761 ms | 562 ms |
| Open-tab counts | 68 ms | 50 ms |
| Shop catalogue's owed read | 32 ms | 16–17 ms |
| Today lists | 32 ms | 24–25 ms |

- *Regressions:* none, provided the function stays PARALLEL UNSAFE.
- *Fix (one migration):*
  `create or replace function public.app_current_tenant() returns uuid language sql stable parallel unsafe begin atomic select nullif(pg_catalog.current_setting('app.tenant_id', true), '')::uuid; end; alter function public.app_current_tenant() reset all;`
  - A `BEGIN ATOMIC` body is parsed when the function is created, so `search_path` cannot shadow anything in it. The protection 0003 wanted holds.
  - Supabase lint 0011 will flag the function again. That needs an owner ruling (a proposed accepted-findings row).
  - Re-run `verify:tenancy`.
- *Measured, do NOT do these:*
  - Making it PARALLEL SAFE turns on parallel plans that are slower here: couriers 10→78 ms.
  - Wrapping the 150 policies in `(select app_current_tenant())` (the usual Supabase advice) is worse. The InitPlan param turns correlated subplans into hashed scans of the whole shop: To-confirm count 29→124 ms, Today 32→105 ms, phone search 102→212 ms.

**H2. `withFreshPool` mistakes a busy pool for a lost one, then `recyclePool` destroys healthy in-flight transactions.** Evidence: `src/lib/db/index.ts:75-95`, called from `src/lib/db/platform.ts:105` (`accessFor`, the first query of every signed-in request).
- *Why:* the 3 s deadline also counts the time a query waits for a `onePerConnection` slot.
- *Measured:* with 10 tenant transactions holding all 10 slots for 6 s, `accessFor` logged "a pooled connection did not answer", answered at 3,022 ms, and **all 10 healthy transactions failed with `CONNECTION_DESTROYED` at 4,215 ms**. With 4 s holds they finished just inside the 1 s grace.
- *Why it matters at peak:* one Orders render takes 4–6 slots in parallel (navCounts, queueCounts, ordersPage, countOrders, savedViews, viewCounts). Two or three concurrent renders, an analytics read (1.2–2 s) or placements waiting on a 2 s `lock_timeout` fill the pool. A recycle then kills order placements and payment applies mid-transaction, and opens 10 new pooler connections, which is a storm.
- *Fix:*
  - Start the deadline when the slot is granted: expose `waiting` from `onePerConnection`, or apply the race only to the query's own time on the wire.
  - Never end a recycled pool under in-flight work: drop it from `db()` and let it drain (`end({ timeout: 30 })`).
  - Also put the Orders page's reads into at most 2 transactions.

**H3. The Orders list, its tab counts, the nav pill and Today each scan all of a shop's order lines for "stock not taken".** Evidence: `src/lib/db/order-predicates.ts:33-35` (`stockShortSql`).
- *Measured:* the `EXISTS (order_lines sl … kind='in_stock' and stock_taken_at is null and removed_at is null)` subquery becomes a hashed subplan over all 150k of the shop's lines through `order_lines_variant`: 109 of the list's 111 ms.
- *Fix:* `create index order_lines_untaken on order_lines (tenant_id, order_id) where kind='in_stock' and stock_taken_at is null and removed_at is null;`

| Read | Before | After |
|---|---|---|
| Orders list page 1 | 93–112 ms | **1.6 ms** |
| Nav To-confirm count (every console request, via the layout) | 30 ms | 15 ms |
| To-confirm tab | 30 ms | 14.5 ms |
| Today lists | 32 ms | 15–17 ms |

### MED

**M1. Analytics window over 1 s at 7 and 30 days.** Evidence: `src/lib/queries/analytics.ts:98-105`, predicates in `src/lib/db/order-predicates.ts:243-275`.
- *Measured, baseline main statement at 30 days (1,332 ms):*
  - The `restocked` subplan reads all 450k of the shop's `order_events` through `order_events_order`: 203 ms and 156k buffers. It grows with all-time history, not with the window.
  - Three credit-note subplans run per order row: 85k loops each.
  - A sort and group over about 20 wide keys takes about 600 ms.
- *Fixes:*
  - `create index order_events_restocked on order_events (tenant_id, order_id) where kind='rto' and reason='restocked'`.
  - Pre-aggregate `credit_notes` by order once, with a LEFT JOIN instead of three correlated subplans.
  - Group on a derived source key.
- *With H1, H3 and the index:* today 319 ms, 7 days 669 ms, **30 days still 1,214 ms**. A per-day rollup is needed.
- *Seed:* add `order_events` to `seed-10x.sql`, otherwise the speed test cannot see this.

**M2. Customers past the first page re-aggregates every order of the shop.** Evidence: `src/lib/queries/customers-list.ts:28` and `:74`.
- *Measured:* **472–570 ms** with 150k linked orders. The repeat chip, came-back chip, new chip, phone search and every page above 1 all pay it. The cached first look (`:97`) pays it once a minute per active shop.
- *Fix:* a per-customer stats read keyed by `orders_tenant_customer` for the page's ids only (ids first, as Products does), or cache the stats subquery per shop for 60 s and filter and page in memory.

**M3. The risk median runs on every Orders, order and Today view.** Evidence: `src/lib/queries/order-risk.ts:33`.
- *Measured:* `percentile_cont` over 90 days of COD orders sorts 72,656 rows: 57–83 ms and 11.5k buffers per call. It grows with volume.
- *Fix:* a shop-level fact cached for an hour (`unstable_cache`, tag `shop`), or carried by Analytics. Expected gain: −57 ms per view.

**M4. Orders paging uses OFFSET up to page 1000, and the per-row subqueries run on every skipped row.** Evidence: `src/lib/queries/orders.ts:54`.
- *Measured:* page 100 takes 80–105 ms; page 1000 takes 760–1,000 ms, with 50,001 loops of the lines and shipments subplans and a 23 MB top-N sort.
- *Fix:* ids first, then the facts for 51 ids (as `listProductsWith` already does), plus keyset on `(placed_at, number)`.

**M5. The outbox drain sends one row at a time, and the cron alone cannot keep up with 10× peak.** Evidence: `src/lib/outbox/drain.ts:75`.
- *Cost per row:* one claim per 25 rows (2.3 ms, `outbox_due`, fine), then a serial `await send()` and a settle round trip.
- *Capacity:* at about 200 ms a send, the 5-minute cron moves about 250 rows a run, 72k a day (0.8 rows/s). `drainSoon` adds one serial drain per instance.
- *Demand:* 500 shops at a festive 750 orders/day each, with 4 rows per order, is about 1.5M rows a day (17/s average, about 50/s at the peak hour).
- *Fix:* send claimed rows with `eachLimited(rows, 8)` (SKIP LOCKED already makes that safe). Per-provider caps stay in the senders.

**M6. The analytics fold rebuilds every shop's rollups for the touched day, every 15 minutes.** Evidence: `drizzle-analytics/0002_events_and_locks.sql:175`, `0003_product_cap.sql:106`.
- *Measured:* `analytics_rollup(today)` over 2M visitor-days (500 shops × 4k) takes 5.4–6.1 s. One fold of 624k events plus the rollup takes 13.4 s.
- *Cost:* linear in the day's visitors, 96 times a day.
- *Fix:* roll up only the `(tenant_id, day)` pairs the fold touched (it already has them in `ins`).

### LOW

| # | Finding | Measured | Fix |
|---|---|---|---|
| L1 | `withTenant` costs 3 fixed round trips (BEGIN, set_config, COMMIT; a snapshot adds SET TRANSACTION), and `set local jit/statement_timeout` add one each (`orders.ts:83`, `:165`). `queueCountsWith` awaits three counts in turn (`orders.ts:90-94`). Order detail opens a second transaction for risk (`order-detail.ts:138`, about 11–12 sequential round trips). | 7 RTT for queueCounts | One `select set_config(tenant), set_config(jit)` statement, sent without awaiting before the work's first statement (same connection, FIFO; prove it with an int test). `Promise.all` the counts. Risk inside the detail's transaction. Saves 1–3 RTT per transaction. |
| L2 | `orders` has 20 indexes (189 MB against a 161 MB heap). Every state stamp is non-HOT (0 of 60k updates were HOT) because the partial-index predicates name the stamp columns. | 1,000 `packed_at` updates wrote 20.6 MB of WAL (with FPIs) | Audit `pg_stat_user_indexes.idx_scan` on production; drop unused ones (`orders_tenant_packed`, `orders_tenant_token`, `orders_tenant_idempotency` showed 0 here, but the unique ones are constraints). |
| L3 | Analytics ingest commits synchronously. | pgbench 8 clients: 6.2k calls/s with sync on, 14.6k with sync off (2.35×) | `alter role frata_app in database <analytics> set synchronous_commit = off` (a lost beacon is acceptable; this is that project only). |
| L4 | The outbox is never pruned (`schema.ts:88`), and nor is `webhook_events`. | 68 MB per 300k rows; about 340 MB/day at the M5 rate | A retention sweep for sent and dead rows older than N days, keeping `admin_db_health`'s counts. |
| L5 | FK columns with no index on large tables. `shop_customers (tenant_id, import_job_id)`: undoing an import counts and deletes by `import_job_id` (`src/lib/import/store.ts:142-143`) through `(tenant_id, id)` plus a filter, and the FK's set-null on deleting a job scans as well. Also `order_lines (tenant_id, replaced_by)`, `order_discounts (…, code_id)` (ON DELETE RESTRICT, a scan per code delete), `order_events (…, undoes)`. | 60k–150k rows walked per shop | Partial indexes `where import_job_id is not null` / `where replaced_by is not null`. |
| L6 | Erasure's `orders_to_erase (placed_at)` is not tenant-leading, so each shop's erase reads every shop's candidates. | 148 kept of 25k read, 39 ms | Steady state is small (rows leave the index). `(tenant_id, placed_at)` if a backlog appears. |
| L7 | Best-sellers fill. | 103–165 ms, once an hour per shop: about 12k a day at 500 shops | None needed. |

## Every EXPLAINed statement (as frata_app, tenant set, min of 5, baseline unless marked)

| Statement | ms | Plan shape |
|---|---|---|
| Orders list p1 (all) | 93–112 → 1.6 with H3 | idx backward `orders_tenant_placed` LIMIT 51; hashed subplan over 150k lines (`order_lines_variant`) |
| Orders list p1000 | 761–1,007 | bitmap `orders_tenant_placed_only` 150k → top-N sort 23 MB; 50,001 subplan loops |
| Orders p100 | 80–105 | as above, 5k loops |
| To-confirm tab list | 29 | `orders_open_idx` + stock subplan per row |
| queueCounts open / in flight / all | 68 / 19 / 9 | bitmap `orders_open_idx` / `orders_inflight_idx` / index-only `orders_tenant_placed_only` (P9 holds) |
| Nav to-confirm count | 30–36 → 15 with H3 | bitmap `orders_open_idx` 11.4k rows; stock subplan |
| Search by name | 98–107 | (P10, kept) |
| Search by phone | 102–106 | (P10, kept) |
| Filter values (pay) | 68–82 | (N1c exception, 800 ms cap) |
| Risk median (90-day COD) | 57–83 | bitmap `orders_tenant_placed_only` 150k → 72k sorted |
| Order detail couriers | 10.5 | seq `shipments` (seed artefact) + hash join |
| Order detail pin outcomes | 12 | `orders_outcome_state` |
| Today list ×2 | 32 / 32 | `orders_open_idx` + stock subplan |
| Analytics 30-day main | 1,332 → 933 (H1) | bitmap `orders_tenant_placed` 85k; hashed `restocked` subplan (450k events, 203 ms); 3 credit subplans × 85k; sort and group on 20 keys |
| Analytics slots series | 110 | `orders_tenant_placed`, group |
| Analytics cohort mask | 68–72 | group |
| Best-sellers 30 days | 103–165 | bitmap `orders_tenant_delivered` 30k → NL `order_lines_order` |
| Customers page (repeat chip) | 472–570 | Append(orders by tenant 150k ∪ past_orders) → hash join `shop_customers` → sort and group |
| Shop catalogue: owed per variant | 30–32 → 16 (H1) | `order_lines_preorder_owed` |
| Shop catalogue: images | 1.4–2 | `product_images_product` |
| Held + owed, hot variant (10k lines) | 0.36 | `orders_tenant_holds` → `order_lines_order`; `order_lines_preorder_owed` |
| Products list / stock sort / facts | 9–15 / 12–15 / 30–45 wall | `products_tenant_updated`, ids first |
| `tenantForHost` / `app_access_for` / pending events | 0.4 / 2.9 / 0.6 | definers, indexed |
| Outbox claim (25 of 3k due, 303k rows) | 2.3 | `outbox_due` partial |
| 5-minute sweeps (boundary, key stop, content, domain gone) | 2.2–4.5 | indexed, including `products_publish_at` |
| Erase abandoned (shop A) | 39 | bitmap `orders_to_erase`, 25k read / 148 kept |
| Admin listMerchants / todayCounts | 31–45 / 100–157 wall (25 statements, each < 3 ms) | — |
| Analytics DB: rollup of one day at 2M visitor-days / fold of 624k events | 5,400–6,060 / 13,376 | — |

## Against the last review (P1–P15)

| # | Status |
|---|---|
| P9 | Holds: All count 9.4 ms |
| P10 | Holds: search 98–107 ms |
| P13 | Holds: owed 0.36 ms |
| P12 | **Worse**: H2, recycle destroys in-flight work |
| P5 | Open: M5, serial sends |
| P8 | Partly open: L1, order detail's second transaction; queueCounts serial |
| P3, P4 | Unchanged |

## Accepted (docs/decisions/accepted-findings.md)
No row covers anything here. H1's fix would bring Supabase lint 0011 back; that wants a proposed row for the owner.

## Files
- Seed extension: `/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad/seed-extra.sql` (+ `seed-extra2.sql`)
- Harness: `/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad/harness/`
- Benchmarks: `/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad/bench.tsv`, `bench2.tsv`
- Captured statements: `/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad/stmts/`
