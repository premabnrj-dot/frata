# End-to-end flows

`npm run e2e` boots a local stack and runs every flow in `e2e/flows/` in a real
Chromium. `npm run e2e -- --only checkout` runs one; `--no-build` reuses the
last build (only when nothing under `src/` changed since).

**The stack** (`e2e/stack.mjs`): a throwaway Postgres in `/var/tmp/frata-e2e`
on port 54340 (or `E2E_ADMIN_URL`, as in CI), a fresh database every run, every
migration (`scripts/verify/apply-migrations.sh`), then `e2e/seed.sql`; the fake
Supabase auth (`e2e/fakes/auth.mjs`: a session per `USERS` person, a real `auth.sessions` row, a token signed ES256 with a key it
publishes, so the app checks the sign-in itself and a deleted row signs the browser out; the emailed code `246810` signs that
person in; `authCalls()` in `e2e/lib.mjs` counts its requests; `AUTH_LOCAL_CLAIMS=off npm run e2e` runs the old getUser path) and fake Razorpay API
(`e2e/fakes/razorpay.mjs`); a stand-in Blob store (`e2e/fakes/blob.mjs`: a flow puts what the browser
uploaded there, and the app reads it through the test-only preload `e2e/fakes/blob-read.mjs`); the fake Managed Agents server
(`e2e/fakes/anthropic.mjs`, port 4070, with the Studio settings on `next start`; never the live API); the fake GitHub
(`e2e/fakes/github.mjs`, port 4080: one site repository seeded from kit/starter, the session App's key made per run); a production build started on port 3077 (and on 3078 with Studio open to partners, V3b K6, for 99-studio-agent), the shop
reached as `kesar-studio.frata.test` through Chromium's host resolver. `E2E_PORT_OFFSET=<n>` runs a second stack
beside the first: every port + n, Postgres in `/var/tmp/frata-e2e-<n>` (a worktree, or `npm run speed` beside `npm run e2e`). It never
touches Supabase; the app's database password is made up per run.

**`npm run speed`** (`e2e/speed/`, speed plan 0·6) boots the same stack on its own Postgres, loads `fixtures/speed-scale.sql`
(5,000 orders, 600 products, 60 other shops) and measures statements, tenant transactions, Auth calls and times per page,
click and key action, and the shop's marks at 390 px / 4× CPU / Slow 4G. It writes `.out/speed.json`,
`.out/speed-breakdown.json` (per page: pre, each transaction by kind, between, tail; Admin › Speed's side panel reads
`docs/research/2026-11-29-speed/lab-pages.json`, written beside it) and runs `check:speed` against
`scripts/speed-pins.json`. Not part of `npm run e2e`: it reads Postgres's statement log, so it needs its own server
(`frata-verify` § Speed proof).

**A flow** is `e2e/flows/NN-name.mjs` exporting `{ name, run(t) }`. `t.step(name,
fn)` runs one step; assert with `node:assert`; a failed step ends its flow.
`t.db` is a superuser handle on the throwaway database for setting up and
checking; `t.out(name)` is a screenshot path; push page errors into `t.errors`.
Sign in with `signedIn(t.browser, 'owner' | 'staff' | 'frata')` from `e2e/lib.mjs`
(`frata` is Frata staff; it exists only once a flow adds its `platform_staff` row,
as 90-ux's fixture does). Admin works: the stack sets a per-run `frata_admin`
password and `ADMIN_DATABASE_URL`. `E2E_ADMIN_URL` must be localhost or
127.0.0.1, or the run refuses (role passwords are server-wide).

**Rules:** every bug fixed gets a step that fails without the fix. Wait for what
the page shows (`locator.waitFor()`), never a fixed sleep. Assert on the
database as well as the screen when money, stock or state moves. A new flow is
proven by planting the bug it guards against and watching it go red.

**The UX net** (`flows/90-ux.mjs`, runs last) loads `fixtures/ux-stress.sql`
(refuses any database but `frata_e2e`), measures every Console and Admin page
at 320, 390, 1280 and 200 % (`ux-measure.mjs`) and compares the failures with
`ux-known.mjs`: a new or worse failure fails it, so does a known one that now
passes. The full list is `.out/90-ux-failures.txt`. Fixing one means deleting
(or lowering the ceiling of) its line. It leaves its data; the next run drops
the database.

Output (screenshots, the app's and fakes' logs) is in `e2e/.out/`, gitignored.
The `e2e-runner` agent runs this and reads the screenshots.

## The flash drop (`npm run load`, speed plan 0·9; not a gate)

`scripts/load/flash-drop.mjs` boots this stack (`--no-build` reuses the build), puts one variant of the seeded shop on
sale with `--stock` pieces, and sends shoppers at `--rate` a minute for `--seconds` (defaults 600, 60, 300): each asks
for a quote and places a pay-on-delivery order from its own network and phone, retrying a 503 "busy" after its
Retry-After (`--retries 3`). It samples the app's pool (frata_app's backends, and the instance's own sockets to Postgres:
what Supavisor counts) every 250 ms, waits for the outbox to empty (and runs `/api/cron/drain` once what went back is due:
no cron runs here), checks every placed order with an email has its sent order email (`orderEmails`), and prints orders a minute, the 503 share, placement
p50/p95, stock sold (never oversold), outbox lag and whether X1 holds (no `CONNECTION_DESTROYED`, no recycled pool).
The report is `e2e/.out/load-report.json`; it exits non-zero on an oversell or a broken X1. Always with a port offset of
its own: `E2E_PORT_OFFSET=1300 npm run load -- --no-build --rate 1200 --stock 600`. One `next start` serves every
shopper on a machine the client shares, so the latencies are a floor for one instance, not Vercel's many.

Measured 2026-11-30 (one instance, 4 CPUs, load average in brackets):

| Rate a minute | Accepted a minute | 503 share | Place p50 / p95 | Pool active / connections | Outbox lag p95 | X1 |
|---|---|---|---|---|---|---|
| 600 (6.2) | 600 | 0 % | 47 / 137 ms | 5 / 6 | 0.22 s | holds |
| 600 (2.7) | 601 | 0 % | 38 / 72 ms | 3 / 4 | 0.10 s | holds |
| 1,200 (3.0) | 1,161 | 7.4 % | 77 / 603 ms | 10 / 10 | 0.8 s | holds |
| 3,000 (4.1) | 1,348 | 34.5 % | 12.6 / 16.1 s | 10 / 10 | 63 s | holds |
