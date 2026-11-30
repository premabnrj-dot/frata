# The analytics database — the second Postgres, its locks and the visit beacon

Read with `SKILL.md` § Tenancy (the rules both databases share). Moved here unchanged from SKILL.md (2026-11-24, the
body limit).

## The analytics database (A·2, ADR-0013, 2026-11-11; plan docs/plans/2026-11-11-guardrails-infra-a2.md § A2·1 as built)

- Visits live in a **second Postgres** (`frata-analytics`), migrated from `drizzle-analytics/`
  (`drizzle.analytics.config.ts`, `npm run db:generate:analytics`), schema in `src/lib/db/analytics-schema.ts`.
  The same locks: `frata_app` with RLS, `withAnalyticsTenant` (`src/lib/db/analytics.ts`), the
  tenant from `requireMember` or the host. `check:tenant` § 8 and `scripts/verify/analytics-tenancy.sql` hold it.
- Never open it inside a main-database transaction or await it from one; it may be down, and Console › Analytics then says "Visits unavailable". A rate of orders per visit divides
  only over a window visits fully cover (`coverage` in `src/domains/analytics/traffic.ts`).
- **The fold moves only what its slice changed** (speed plan 3·7, drizzle-analytics/0009). `analytics_fold()` keeps
  each touched visitor-day as it was (−1) and as it is (+1) in `fold_delta`; traffic and browser rollups add those
  signed rows; sources and cities keep untruncated counts per shop-day in definer-only `source_groups`/`city_groups`
  (two days kept), and only the touched shop-days are re-ranked from them (`analytics_rank`, as a difference). A shop
  with nothing new is never rewritten. `analytics_rollup(day)` still rebuilds a whole day from `visitor_days`, groups
  included: the reconciliation, and `analytics-tenancy.sql` § 10b holds the fold equal to it. Measured at 2M
  visitor-days: 8.7–10.4 s → 0.30–0.44 s with 50 shops in a slice; 2.5–3.3 s when all 500 shops are (the ranking of
  ~400k source groups); asynchronous commit for `frata_app` is set in 0000 and checked in § 1.
- Raw events are written only through `ingest_events()` and read only by the fold. Partitions live in `ev`, which
  has no grant; a new grant there is a bug. Rollups keep raw source inputs, classified on read (§ Attribution).
- Role settings there use `alter role … in database` (a throwaway server shares its roles with the main database).
- **The visit beacon** is `src/beacon/fe.ts`, built into `public/fe.js` (`npm run build:beacon`; `check:beacon` fails a
  stale file, the 1.7 kB ceiling, a cost field, `href`/`hash`/cookies or a DOM write). It is not a React island: no shop
  page's script grows. Its rules shared with the server are in `src/domains/analytics/beacon-rules.ts`, never copied.
  Its ingest `/api/shop/e` (`src/lib/analytics/ingest.ts`) is off until `ANALYTICS_INGEST_ON`. It runs the header
  checks before the cached shop lookup, stores paths only as the shop's own shapes, and drops personal-looking tags. A
  page tells the beacon what happened with a server-drawn `<i hidden data-fe=…>` marker, never with component code.
- Its migrations never go to the main project. Both databases are named `postgres`, and 0000 refuses to run there.
  They reach the analytics project only as the paste from `scripts/ops/analytics-paste.mjs` (docs/setup.md
  § Analytics database), never through the main account's Supabase tools.
- **Speed (plan 2026-11-29-speed SP·0, drizzle-analytics/0006–0007).** The signed-in reporter's rows go into
  `perf_events` only through `ingest_perf()` (an invoker, like `ingest_events`), under the shop the server's own check
  resolved, or the nil uuid for Admin and partners; the body never names a shop. `perf_fold()` folds them, and the shop
  beacon's `web_vital` events, into `perf_hourly` (IST hour × surface × route template × metric × deployment, no shop)
  and `perf_tenant_daily` (shop first). No app role reads any of them: staff read through `admin_perf()`, the one
  definer `frata_admin` may run here (`ANALYTICS_ADMIN_DATABASE_URL`, read only in `src/lib/admin/speed.ts`;
  `analytics-tenancy.sql` § 4 names it). Raw rows 14 days, rollups 13 months. One store adds at most 25 rows per hour
  × route × metric to `perf_hourly` per fold (0008, § 18). Percentiles come from 64 log buckets,
  the same engine as Console › Analytics (`src/domains/speed/histogram.ts`; `traffic.ts` p75 reads it).
- Grant each object by name, with the exact privilege. TRUNCATE ignores RLS. No default-privilege grants, no
  `alter policy` (drop and create), and nothing ever disables RLS. `check:tenant` § 8 fails each.
