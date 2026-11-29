# Speed · phased plan (draft)

Status: draft, waiting on the owner. It moves to `docs/plans/2026-11-29-speed.md` with its **Mockup:**, **Approved:** and
**Review:** header lines once SP·0 is approved and the review agents have run (frata-planning steps 5–6, `check:plans`).

Spec: `docs/specs/2026-11-29-speed.md` · Evidence: `docs/research/2026-11-29-speed/`

Nothing below is executed before the owner approves SP·0's mockup and calls 1–7, and the review agents have run on this
plan (ADR-0001). Each phase is usable on its own. Models: each task names the model that should run it (owner,
2026-11-29: "use the right model by complexity"): **Opus** for auth, tenancy, transactions, caching and anything a
reviewer must reason about; **Sonnet** for UI built from a drawn mockup, measurement scripts, mechanical refactors with
a test; **Haiku** for inventories and one-line config.

## Regression net first (rule 5)
| Net | What it holds | Exists? |
|---|---|---|
| `npm run speed` (new, SP·0·6) | On the e2e stack at the 10× seed: per page, statements, transactions, Auth calls, server time, click-to-content; per shop tap, the marks. Writes `e2e/.out/speed.json` | No: SP·0·6 |
| `check:speed` gate (new) | Deterministic only: statements per page ≤ its pin, Auth calls per request = pin, transactions per page ≤ pin. Times are reported, never gated (CI noise) | No: SP·0·6 |
| e2e flows 13-paging, checkout, orders, 90-ux | Unchanged behaviour after each phase | Yes |
| `check:storefront-build` | First-load JS budgets | Yes |
| `analytics-speed.int.test.ts`, `catalogue-size.int.test.ts` | 10× query and cache-entry budgets | Yes |

## SP·0 · Measure (the Admin › Speed page) — mockup SP·0
| # | Task | Model | Verify |
|---|---|---|---|
| 0·1 | `src/domains/speed/`: targets (one table, SSOT), percentile and verdict engines, route-template normaliser (ids and queries stripped), sampling rule. Unit tests | Sonnet | `npx vitest run src/domains/speed` |
| 0·2 | `src/lib/perf/timed.ts`: marks for auth, access, connect, each `withTenant` (statement count from drizzle's logger), render; `Server-Timing` for staff only; a sampled record in `after()` to the visits database with a 300 ms deadline | Opus | int test: a console page records its parts; a shopper response carries no `Server-Timing` |
| 0·3 | Visits database migration: `perf_requests`, `perf_vitals` (raw, partitioned by day, ungranted schema like events), hourly pg_cron fold to percentile rollups per route × surface × hour and per tenant; retention 14 days raw / 13 months rollups. RLS as ADR-0013 | Opus | `scripts/verify/analytics-tenancy.sql` gains the two tables; `npm run verify:tenancy` |
| 0·4 | Browser reporters: Console/Admin/partner `useReportWebVitals` + the soft-navigation mark in `NavProgress` (inside the shell chunk, ≤ 1.5 kB gz); the shop beacon carries LCP, INP, CLS, TTFB, FCP and the add-to-bag and pay marks; `/api/perf` ingest (Zod, body cap, per-/64 limit, no PII) | Sonnet | `check:storefront-build` unchanged budgets; e2e 90-ux; a flow asserts one vitals row per page |
| 0·5 | `admin_db_speed()` definer for `frata_admin` (pg_stat_statements for app roles, connections by role, cache hit), hourly snapshot by `/api/cron/infra`; the same cron pulls Vercel function TTFB p75/p95 per route | Opus | `npx vitest run src/lib/admin` on the real-roles database; the cron returns `ok` |
| 0·6 | `npm run speed` on the e2e stack at the 10× seed (the lab lane's script, `docs/research/2026-11-29-speed/lab.md`), `check:speed` pins from its first run | Sonnet | run it twice; pins identical; plant an extra statement → gate fails |
| 0·7 | Admin › Speed page built as drawn (Overview, Pages + panel, Database, Background, states, phone) | Sonnet | `mockup-parity-reviewer`; `design-system-reviewer`; `words-reviewer` |
| 0·8 | Baseline: one week of production numbers recorded in this plan before SP·1 merges | Haiku | the page's Overview, copied here |

## SP·1 · Every signed-in click answers at once — skeleton and optimistic-row mockup before it starts
| # | Task | Model | Verify |
|---|---|---|---|
| 1·1 | **Call 1 proof:** an e2e flow that reproduces Ekatan's failure (a search-param link under a `loading.tsx` commits nothing) on Next 15.5.29. Passes → 1·2; fails → 1·2b | Sonnet | the flow, red with the boundary, green without |
| 1·2 | A `loading.tsx` per page segment drawing that page's skeleton (Console, Admin, partner, customizer); `experimental.staleTimes.dynamic = 30`; remove the 23 `prefetch={false}` where the target now has a boundary. Design-language rule updated in the same commit | Sonnet | click to skeleton ≤ 100 ms in `npm run speed`; e2e all |
| 1·2b | (if 1·1 fails) Page-level `<Suspense>`: the page returns its frame, reads move into a child | Sonnet | same |
| 1·3 | **Call 2:** `signedInUser()` = `getClaims()` (local, ES256) + the session-live check inside `app_access_for` (one read, no Auth call); `getUser()` kept only where the email must be fresh (sign-in, email change). Behind `AUTH_LOCAL_CLAIMS`; legacy path kept one release | Opus | `npm run verify:tenancy`; e2e sign-in, sign-out, revoked session, support visit, partner step-up; `check:speed` Auth calls per request 1 → 0 |
| 1·4 | Bulk actions (`confirmMany`, `holdMany`, `deliverMany`): `oncePerCall`, one transaction, a savepoint per order, one revalidation | Opus | int test: 25 orders → 1 access read, 1 tx; e2e orders |
| 1·5 | Writes: replace `revalidatePath('/console','layout')` (36) with the narrowest path or tag; drop `router.refresh()` where the action revalidates; `settle()` once | Opus | `check:speed` renders per action = 1; e2e all |
| 1·6 | **Call 4:** `useOptimistic` for queue confirm/hold/deliver, status changes, switches; refusal rolls back with the toast | Sonnet | e2e orders: the row moves before the reply; a planted refusal rolls back |
| 1·7 | Reads in one `withTenant` + `Promise.all`: Settings (F7), Home (F8, one snapshot tx), product editor (F11), order page risk (F13), partner workspace (F16), preview (F20); `shopModules` keyed by tenant (F10) | Opus | `check:speed` statements and transactions per page at their new pins |
| 1·7b | Round trips: a page opens at most 2 tenant transactions (lab: 7–11 today, ~60 % of statements are BEGIN / `set_config` / COMMIT); `withTenant` sends `set_config` without awaiting it before the first read (postgres.js pipelines inside a transaction); per-request reads repeated 2–3 times (shop_trials, shop_domains, plan) read once (`cache` keyed by tenant). Pins: statements per page ≤ 20, order confirm and Settings save ≤ 40 | Opus | `check:speed` pins from `npm run speed`; `pipeline.int.test.ts` |
| 1·8 | Admin layout: 14 counts in parallel, streamed behind Suspense; no `select 1` per page (F6) | Opus | Admin click p75 in `npm run speed` |
| 1·9 | Connections: no postgres.js type re-read on connect (`fetch_types: false` with the array types registered statically, proven by an int test over every array column); idle timeout raised within Supavisor's client limit (number from SP·0's connection figures) | Opus | `src/lib/db/__tests__/pipeline.int.test.ts` + a new array-parsing test; production new-connection count falls |
| 1·10 | Products search through a rows GET like Orders (F22); editor `memo` (F21); product editor and Content first-load under 150 kB by lazy panels | Sonnet | `check:storefront-build` with the two pins lowered |
| 1·11 | `frata-architecture` § Speed and `frata-design-language` (loading, optimistic) updated, versions bumped | Haiku | `check:skills` |

## SP·2 · Shopper taps at once — mockup none — the drawn screens don't change, only the wait
| # | Task | Model | Verify |
|---|---|---|---|
| 2·1 | `preconnect()` to the photo host in the shop shell (H1); preload the shop's own face as `speed.md` says | Sonnet | LCP at 390 px, 4G, 4× CPU in `npm run speed` |
| 2·2 | Razorpay: preconnect and load the script when "Pay online" is chosen; prefetch `checkout-place`/`checkout-pay` on mount; `setBusy` before any await (H2, H3) | Sonnet | pay mark ≤ 1.0 s p75 in the lab; e2e checkout |
| 2·3 | Bag: lines seeded from the product page's data, quantity applied locally, quote debounced 150 ms and started at add; prefetch `/checkout` once the bag has a line (H4) | Sonnet | add-to-bag mark ≤ 100 ms; e2e checkout, bag |
| 2·4 | Purges: a variant's sell-out purges its product, the catalogue only when the product sold out (M1); a product save purges only a live change, by product tag (F24) | Opus | `check:payload`; a test per writer's tag; `api-contract-reviewer` |
| 2·5 | Placement and payment: limiter writes folded into one statement; the counter row locked last; the payment return replies once the event is stored and applies in `after()` (M2–M4) | Opus | e2e checkout and flash-drop; `place.int` tests; security-reviewer |
| 2·6 | Storefront API: explicit `s-maxage` + `stale-while-revalidate` on live responses and search (M7) | Sonnet | `scripts/verify/api-isr.mjs`; `api-contract-reviewer` |
| 2·7 | Limits by /64 and bag token (M5); EkCode replies at enqueue (M6); limiter sweep in `after()` | Opus | security-reviewer; e2e ekcode |

## SP·3 · Database and background at festive scale — mockup none — no screen
From `docs/research/2026-11-29-speed/database.md` (10× seed enriched to 500 shops; numbers in the spec's D1–D10).
**D2 is a bug and is not held for sign-off** (frata-planning: a bug fix needs no spec): fix first, its own commit.
| # | Task | Model | Verify |
|---|---|---|---|
| 3·0 | **D2 bug:** `withFreshPool`'s deadline starts when `onePerConnection` grants the slot; `recyclePool` drops the pool from `db()` and lets it drain (`end({ timeout: 30 })`) | Opus | int test: 10 transactions holding every slot for 6 s all commit; a truly dead connection still recycles; `pipeline.int.test.ts` |
| 3·1a | D3: partial index for "stock not taken" (migration with its own verify) | Opus | EXPLAIN before/after at 10×: Orders list ≤ 5 ms; `npm run verify:tenancy` |
| 3·1b | D1: `app_current_tenant()` as `BEGIN ATOMIC`, no `SET`, parallel-unsafe; accepted-findings row for lint 0011 (owner) | Opus | the five reads in D1 at their measured "after"; `verify:tenancy` incl. the search_path attack the 0003 pin guarded |
| 3·1c | D4: `order_events` restocked partial index; credit notes pre-aggregated; `analytics-speed` passes on the enriched seed | Opus | `SPEED=1 … analytics-speed` ≤ 1 s at 7 and 30 days |
| 3·1d | D5, D7: keyset paging for Customers and Orders | Sonnet | page 1000 ≤ 100 ms; e2e 13-paging |
| 3·1e | D6: risk median cached per shop per hour (`shopCached`, tag) | Sonnet | Orders view statements −1 |
| 3·1f | D8: outbox batched claim and concurrent sends; drain after `enqueue`; prune sent rows | Opus | 10× peak simulation ≥ 17 rows/s; P5 closed |
| 3·1g | D9, D10: fold only changed shops; async commit on analytics ingest; prune webhook rows after reconciliation window | Opus | fold ≤ 1 s at 2M visitor-days; ingest throughput |
| 3·1h | Seed: commit the lane's enrichment (`scripts/verify/seed-10x.sql` gains catalogue, order events, linked customers, outbox, webhooks) so every later review measures the same shape | Sonnet | `analytics-speed` reproduces 1,068 ms at baseline |
| 3·2 | Measure the dedicated pooler against Supavisor from a bom1 function (`select 1` round trip, a page's transaction); keep the faster (call 6) | Opus | numbers in this plan |
| 3·3 | Indexes for the foreign keys the 10× seed shows on a hot path (not all 70) | Opus | EXPLAIN before/after in this plan |
| 3·4 | Owner: confirm the Data API is off; if PostgREST must run, its schema reload interval | owner | `authenticator` calls stop growing |

## SP·4 · Platform, by measurement — owner calls 3 and 6
- Speed Insights Plus only as a cross-check (call 3). Vercel Performance CPU only if SP·0 shows render time leads
  after SP·1. Supabase compute only if database time leads. `unit-economics-reviewer` on any purchase.
- Next 16 (Turbopack, `proxy.ts`, `revalidateTag` signature, Cache Components for shops only): its own spec and plan.

## Deviations
| Mockup element | What was built | Reason | Owner seen |
|---|---|---|---|

## Practices recorded in skills (rule 6)
- `frata-architecture` § Speed: the target table; "one Auth check per request, local"; "a bulk action is one
  transaction"; "a write revalidates the narrowest path"; `check:speed`.
- `frata-design-language`: the loading rule as call 1 decides; optimistic rows and their rollback.
- `frata-verify`: `npm run speed` beside the Speed proof.

## Repetitive work → agents and scripts
| Chore | Becomes |
|---|---|
| Counting statements, transactions and Auth calls per page by hand | `npm run speed` + `check:speed` |
| Reading production latency through MCP queries | Admin › Speed + the infra cron |
| `speed-reviewer` lab runs | `npm run speed` output read by the agent |
