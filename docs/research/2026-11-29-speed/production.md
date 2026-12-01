# Production telemetry (pulled 2026-11-29, read-only)

## Platform
- Vercel project `frata` (prj_7FMo28q5WaWJTR8knTAo6lpe443v), Node 26.x, functions bom1. SSO protection on previews.
- Speed Insights query → **402 payment_required**: no real-user Web Vitals are being collected.
- Supabase: Postgres 17.11, ap-south-1, max_connections 60, shared_buffers 224 MB (28672×8k), work_mem ~2 MB,
  statement_timeout 120 s, idle_in_transaction_session_timeout 0 (off at server level), jit off. DB size 30 MB.
  Heap hit 100 %, index hit 99.98 %. pg_stat_statements on since 2026-11-06.
- Auth JWT signing key: **ES256 (asymmetric)** → `getClaims()` verifies locally with no network call.
- PostgREST 14.18 is running (2 idle `authenticator` connections) and is the single largest DB time consumer.

## Traffic (2026-11-16 → 11-29)
- ~18.3k function invocations in the last 7 days; ~80/hour are crons. `/api/cron/studio` alone 9,160 (every minute).
- Real page traffic is small (owner + partners testing): e.g. /console 258, /console/orders 279, /s/[host] 260.

## Function TTFB by route, ms (p75 / p95, 2-week window)
| Route | p75 | p95 | calls |
|---|---|---|---|
| /console (Home) | 184 | 1027 | 258 |
| /console/orders | 40 | 921 | 279 |
| /console/orders/[number] | 108 | 447 | 92 |
| /console/products | 99 | 1043 | 215 |
| /console/products/[handle] | 293 | 1329 | 125 |
| /console/analytics | 184 | 1010 | 164 |
| /console/notices (a plain page) | 67 | 977 | 172 |
| /console/content | 77 | 896 | 190 |
| /console/offers | 35 | 792 | 141 |
| /console/collections | 55 | 850 | 139 |
| /console/look | 47 | 764 | 119 |
| /admin | 125 | 941 | 82 |
| /partner | 22 | 492 | 432 |
| /partner/team | 83 | 815 | 84 |
| /partner/credits | 26 | 736 | 112 |
| /login | 773 | 879 | 284 |
| /start | 775 | 970 | 319 |
| /api/console/tenant | 462 | 913 | 471 |
| /s/[host] (shop home, function = ISR miss/revalidate) | 611 | 940 | 260 |
| /s/[host]/products/[handle] | 65 | 1208 | 199 |
| /s/[host]/collections/[handle] | 996 (wk1) | 1313 | 84 |
| /s/[host]/policies/[page] | 45 | 1223 | 282 |
| /api/shop/quote (bag/checkout price) | 195 | 1038 | 87 |
| /api/shop/e (beacon) | 49 | 489 | 94 |
| Storefront API /shop | 86 | 249 | 1784 |
| Storefront API collections page | 126 | 932 | 1458 |
| Storefront API product | 118 | 285 | 929 |

Reading: p75 is fine on most pages; **p95 is ~0.8–1.3 s almost everywhere, including a page with no data (Notices)**.
A uniform tail independent of the page's work = per-request fixed cost: cold instance + new DB connection (TLS to
Supavisor, postgres-js type fetch) + Supabase Auth `getUser()` round trip + `app_access_for`. Function TTFB excludes
the browser's own network and the client render.

## Function duration (wall time) p75 ≈ 20,000 ms on most routes
`attachDatabasePool` keeps every function alive until the pool's 20 s idle timeout (src/lib/db/index.ts). Not user
latency, but it is what Vercel bills as provisioned-memory time.

## pg_stat_statements (since 2026-11-06), top by total time
| Role | Calls | Mean ms | Max ms | Statement |
|---|---|---|---|---|
| authenticator | 59,920 | 2.06 | 30 | PostgREST role-settings reload (Data API should be off) |
| frata_app | 20,124 | 1.78 | 210 | **postgres-js type fetch** `select b.oid, b.typarray from pg_type…` — once per new connection, ~500 rows |
| frata_app | 3,536 | 8.75 | 823 | `app_access_for($1,$2,$3,$4)` — every signed-in request |
| frata_app | 8,445 | 2.06 | 100 | `app_studio_due` (cron every minute) |
| frata_app | 2,308 | 6.31 | 71 | per-variant sold-qty correlated subquery over order_lines (shop/catalogue) |
| frata_app | 1,539 | 7.76 | 460 | `app_shop_for_name` (host → shop lookup) |
| frata_app | 3,112 / 1,325 | 2.57 / 4.96 | 87 / 493 | `app_access_for` other arities |
| frata_admin | 3,958 | 1.04 | 30 | postgres-js type fetch (Admin pool) |
| frata_app | 7,096 | 0.71 | 122 | rate_limits upsert |

## Supabase advisors (performance)
- 70 unindexed foreign keys (INFO; most on small tables; notable: order_lines_replaced_by, order_events_undoes,
  order_refunds_*, studio_* tables).
- 55 unused indexes (INFO; production is 3 weeks old with little data — re-check at volume, do not drop yet).
- No `auth_rls_initplan` or `multiple_permissive_policies` lints.

## Data volume
products 87, variants 423, pincodes 19,486 — production is near-empty; DB plans must be judged at the 10× seed.
