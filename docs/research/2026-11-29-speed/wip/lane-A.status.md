# Lane A report (paused at the coordinator's request)

Worktree: /home/user/frata/.claude/worktrees/agent-a3e296b41880cf946 (it had been created at an old commit; I reset it to 7503be6 before starting). My Postgres on 54351 is stopped. The e2e stack on offset 100 was torn down by my script.

## Commits (7503be6..HEAD)
- 3192176 1·9: the app's pool connects with fetch_types off; built-in array types registered statically
- c7f197f 1·7b: withTenant sends the shop's setting without waiting; the first read rides behind it

## Per task
- **1·9: DONE (committed).** `APP_POOL = {...POOL, fetch_types:false}` plus `withArrayTypes` (src/lib/db/pg-arrays.ts, which mirrors postgres.js addArrayType for the 64 built-in array types). `pg-arrays.int.test.ts` checks all 25 array columns, every built-in type and parameter sending against postgres.js's default, and passes on frata_proof and the 10× seed. Reconnect cost (connect plus first query, median of 7): localhost 6.7 → 3.3 ms; 10 ms RTT proxy 36.5 → 23.6 ms. idle_timeout is left as it was. The other pools (admin, analytics, builder, studio-cron) still fetch types.
- **1·7b withTenant: DONE (committed).** set_config now uses a literal UUID (already regex-checked) and is sent unawaited before work. Proxy at 5 ms each way: 6.5 → 4.3 RTT per transaction. The proof is `tenant-pipeline.int.test.ts`: red on the old code, green on the new.
  - **KEY FINDING:** with prepare:false, postgres.js describes every parameterised statement first. That costs 2 RTT, and nothing pipelines behind it, even under Promise.all inside one transaction: 4 reads in one tx = 12.9 RTT, versus 6.6 RTT as 4 parallel txs. speed.md's "postgres-js pipelines them" is false for parameterised reads. So folding transactions saves statements, BEGIN/COMMIT and pool slots, but not wall time. The skill text needs fixing (that is not my file).
- **1·7 / 1·7b (fewer transactions) and 3·5: WRITTEN, NOT COMMITTED, typecheck PASSES, not yet tested or measured.** These are the uncommitted files listed by git status:
  - **Shell:** src/lib/queries/shell.ts (`consoleShell(tenantId, manages)`). One transaction holds the modules, the trial, the pause and the failing domain. The module facts are handed over early through module-facts.ts, which holds one entry per tenant per request (F10).
  - **trial-facts.ts:** trialFactsIn and shopPauseIn moved here; trial-pause.ts re-exports them.
  - **Banners:** shopPauseFor, failingMainFor, shopTrial, billingBanner and planLine now read from the shell plus one cached `ownerBills` transaction in billing.ts.
  - **Settings:** `settingsOverview` (one transaction).
  - **Home:** `homeFor` (one snapshot transaction; setupIn plus todaySummaryIn).
  - **Order page:** risk runs in a savepoint inside the detail transaction, and the prefix is read inside it too.
  - **Product editor:** `productEditorFor` (one transaction, cached per request; generateMetadata shares it).
  - **Preview:** stage 1 now runs in parallel.
  - **3·5:** `riskMedianFor` uses unstable_cache keyed `['risk-median-v1', tenant, hour]`, tagged `shop:<id>`. It is read before transactions and passed into `riskFactsWith(…, median)`. If the cache is unavailable it returns undefined, and the median is then read in the transaction as before.
  - **Deviation to tell the owner:** on Settings, a failed secondary read (payments, shipping costs) now shows the page's error panel instead of a per-row "Couldn't load".
- **1·8 Admin: WRITTEN, NOT COMMITTED.**
  - src/lib/admin/today.ts: gather now runs all sources in parallel, each with a 1.5 s limit.
  - Admin layout.tsx: the counts stream through `<Suspense><AdminCount/></Suspense>`; adminHealth's `select 1` is kept for 60 s per instance.
- **F16 partner: NOT DONE.** The fix needs src/lib/auth/require-partner.ts (run myPartner beside accessOf) and a one-client definer in src/lib/db/partners.ts. Neither file is in my lane, so this goes to the coordinator.
- **3·4 keyset (Orders, Customers): NOT STARTED.** True keyset changes the URL and cursor scheme in orders-list/rows route.ts, which are not my files. The plan was to try "ids first" (OFFSET over ids only, then per-row subqueries for 51 ids) and EXPLAIN page 1000 on the seed. Also needed: apply scratchpad/seed-extra.sql for the linked customers.

## Baseline numbers (before; e2e stack + stress-big.sql, log_statement=all, median of 3)

Full data: scratchpad/laneA/before.json

| Page | Statements | Transactions |
|---|---|---|
| owner /console | 65 | 11 |
| /settings | 63 | 13 |
| /orders | 51 | 9 |
| /orders/1008 | 40 | 8 |
| product | 69 | 11 |
| /customers | 36 | 7 |
| /customers?page=2 | 42 | 8 |
| /preview | 69 | 10 |
| partner /console | 50 | 7 |
| /admin | 19 | 0 (admin pool) |
| /admin/merchants | 28 | 0 (admin pool) |

## Next steps to resume
1. Restart the Postgres: `su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /var/tmp/frata-pg-A/data -o '-p 54351 -k /var/tmp/frata-pg-A' -l /var/tmp/frata-pg-A/log start"`.
2. Run `INT_DB_HOST=localhost:54351 INT_DB_NAME=frata_proof npx vitest run src/lib/queries src/lib/db src/lib/admin --maxWorkers=2`. order-risk.int.test already failed on the old code (a fixture of the reused database).
3. Build and measure. `npm run build`'s postbuild check:pdf-trace FAILS in worktrees with linked node_modules, so build with `npx next build`, passing stack.mjs's PUBLIC_ENV. Then run `ROOT=<worktree> E2E_PORT_OFFSET=100 BUILD=0 OUT=…/after.json node scratchpad/laneA/measure.mjs` (BUILD=1 does the build inside the script).
4. Commit as 3–4 commits with the before → after numbers: shell + banners; Settings/Home/product/order/preview; 3·5; 1·8.
5. Run e2e with `--no-build` for orders, 13-paging, settings, home/today, admin, partner.
6. Then 3·4.
