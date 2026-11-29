# Speed · phased plan (draft, after the first reviews)

Status: draft, waiting on the owner. It moves to `docs/plans/2026-11-29-speed.md` with its **Mockup:**, **Approved:** and
**Review:** header lines once SP·0 is approved (frata-planning steps 5–6, `check:plans`).
Mockup: https://claude.ai/artifact/H6PJZBLRohfrJrEHzpDJy1 (SP·0, Admin › Speed) · Spec: `docs/specs/2026-11-29-speed.md` ·
Evidence: `docs/research/2026-11-29-speed/`

Reviews on this draft (2026-11-29; full reports in the evidence folder, `review-*.md`):
- architecture-reviewer CHANGES NEEDED (5 HIGH, 10 MED), folded in below
- tenancy-auditor FIX BEFORE MERGE (3 HIGH, 6 MED, 7 LOW; `verify:tenancy` passes with D1's SQL applied), folded in below
- security-reviewer FIX THE PLAN (1 HIGH, 9 MED, 11 LOW; gates clean), folded in below
- speed-reviewer: the three measuring lanes were speed-reviewer runs (signed-in, storefront, database)

Nothing below is executed before the owner approves SP·0's mockup and calls 1–7 (ADR-0001), **except § Fix first**:
bugs, which frata-planning lets go without a spec. Each phase is usable on its own. **Models** (owner, 2026-11-29:
"use the right model by complexity"): **Opus** for auth, tenancy, transactions, locks, caching and anything a reviewer
must reason about; **Sonnet** for UI built from a drawn mockup, measurement scripts and refactors a test pins; **Haiku**
for inventories, copying numbers and one-line config.

## Fix first (bugs; no sign-off needed; each its own commit with its own test)
| # | Bug | Model | Verify |
|---|---|---|---|
| X1 | **Pool recycle kills healthy transactions** (D2): `withFreshPool`'s 3 s deadline counts the wait for a free slot; `recyclePool` ends the pool in 1 s. Measured: 10 transactions holding the slots → all 10 `CONNECTION_DESTROYED` at 4.2 s. Fix: the deadline starts when `onePerConnection` grants the slot; a recycled pool leaves `db()` and drains (`end({ timeout: 30 })`), never kills, with a recycle cooldown (one recycle per instance per 30 s) so draining pools never pile up past Supavisor's slots | Opus | int test: 10 transactions holding every slot for 6 s all commit; a dead connection still recycles; `pipeline.int.test.ts` |
| X2 | **The visits database's `app_current_tenant()` can be hijacked through search_path** (tenancy MED, proved with the same probe as D1; `drizzle-analytics/0000_foundation.sql:46`). Fix: the D1 body there (`BEGIN ATOMIC`, `pg_catalog.current_setting`), owner-pasted | Opus | `scripts/verify/analytics-tenancy.sql` gains the hijack probe; red before, green after |
| X3 | **PostgREST is running** (59,920 `authenticator` calls) though CLAUDE.md says the Data API is off. Owner confirms in Supabase › API settings now; a security question first, then speed | owner | `authenticator` calls stop growing (pg_stat_statements) |

## Regression net (rule 5), before SP·1
| Net | What it holds | Exists? |
|---|---|---|
| Enriched 10× seed (task 0·0) | 500 shops, catalogue, 450k order events, 150k linked customers, outbox and webhook rows | No |
| `npm run speed` (0·6) | On the e2e stack at that seed: per page statements, transactions, Auth calls, server time, click-to-skeleton, click-to-content; per shop tap the marks; the parts (auth, access, connect, each transaction, render) per page | No |
| `check:speed` (0·6) | Deterministic only: statements, transactions and Auth calls per page and per action ≤ pins. Times reported, never gated | No |
| `npm run load` (0·9) | A flash drop on the e2e stack: 10× peak orders a minute, pool slots, limiter, outbox; reports 503 share and p95 | No |
| e2e 13-paging, checkout, orders, 90-ux; `check:storefront-build`; `analytics-speed`, `catalogue-size` | Behaviour and existing budgets | Yes |

## SP·0 · Measure (Admin › Speed) — mockup SP·0
Changed by the architecture review (H1, H5): no per-request server rows in production. Three sources, each cheap and
sufficient: **Vercel's per-route server times** (they already answer), **real-user browser marks** (the click truth),
and **the lab's per-part breakdown** (deterministic). The Pages panel's "where a slow request went" is the lab's.
| # | Task | Model | Verify |
|---|---|---|---|
| 0·0 | Commit the database lane's seed enrichment into `scripts/verify/seed-10x.sql` (catalogue, order events, linked customers, outbox, webhooks, 500 shops) and a variant that fills the e2e shop | Sonnet | `analytics-speed` reproduces 1,068 ms at 7 days at baseline |
| 0·1 | `src/domains/speed/`: targets (one table, SSOT), **fixed log-spaced histogram buckets** (percentiles merge across hours only as bucket counts), the verdict rule (p75 ≤ good **and** ≥ 95 % inside the limit), route-template normaliser (ids and queries stripped), fixed sampling per surface (100 % staff and partners; shops by a constant) | Sonnet | `npx vitest run src/domains/speed` (merge of 24 hours equals the day's percentile within one bucket) |
| 0·2 | Browser reporter for Console, Admin, partner: `useReportWebVitals` (INP, LCP, CLS, TTFB) + the soft-navigation mark from `NavProgress` start to the new page's **content** (`data-page-ready`, never a skeleton or `aria-busy`), inside the shell chunk (≤ 1.5 kB gz, no new async entry). Ingest `/api/perf`: signed-in only, the tenant **from `requireMember`/staff/partner result, never the cookie or body**, strict Zod with no tenant field, values clamped (0–60 s), body cap, per-/64 limit kept in memory or the visits database (no limiter writes on the main database), an Origin check, the console host only, a route-template allowlist from `src/domains/speed` | Sonnet | `check:storefront-build` budgets unchanged; a flow asserts one row per navigation; a body naming another tenant is refused |
| 0·3 | Shop beacon (`/fe.js` → `/api/shop/e`) carries LCP, INP, CLS, TTFB, FCP and the add-to-bag and pay marks within its 1.7 kB ceiling; tenant from the host only | Sonnet | `build-beacon --check`; e2e 13 |
| 0·4 | Visits database: `perf_vitals` raw (ungranted schema, partitioned by day, insert only through an `ingest_*`-style definer, **no SELECT for `frata_app`**), hourly bucket rollups per route × surface × hour and per tenant, raw 14 days, rollups 13 months; each row carries the deployment id (before/after a deploy). Owner-pasted (ADR-0013) | Opus | `analytics-tenancy.sql`: the two tables, RLS, grants, no SELECT for the app |
| 0·5 | A read path for staff: a `frata_admin` login on the visits database (new `ANALYTICS_ADMIN_URL`) with one definer that returns rollups; `analytics-tenancy.sql` check 4 amended to allow exactly that definer | Opus | `verify:tenancy` (both databases); `tenancy-auditor` |
| 0·6 | `npm run speed` (the lab lane's script, `lab.md`) + `check:speed` pins from its first run | Sonnet | run twice → identical pins; plant one statement → gate fails |
| 0·7a | `Server-Timing` (if kept, route handlers only): set only after a verified staff check, never on a cached or shop response | Opus | a shopper and a cached response carry none |
| 0·7 | Postgres figures: **extend `admin_db_health()`** (drizzle/0091) rather than a second definer: pg_stat_statements for app roles only (normalised text, 300 characters), connections by role, cache hit; never `pg_stat_activity.query`; the standard definer fencing; hourly snapshot by `/api/cron/infra` for deltas | Opus | `npx vitest run src/lib/admin` on real roles; security-reviewer |
| 0·8 | Vercel pull in the infra cron: function TTFB p75/p95 and invocations per route, 5xx and timeouts per route, ISR hit share. **Needs a named token with observability read** (the billing token's scope is unconfirmed; accepted-findings row 1 applies if it is the team token; the env-read refusal stays); without it the page shows "Vercel isn't connected" | Sonnet | cron returns `ok`; the not-connected state in e2e |
| 0·9 | `npm run load`: the flash-drop load test (k6-style script against the e2e stack): orders a minute at 10× peak, pool slots, `PLACE_SLOTS`, limiter, outbox lag | Opus | its report in this plan; X1 holds under it |
| 0·10 | Synthetic probe: the hourly infra cron fetches three production shop pages and one Storefront API path, records TTFB and cache status | Haiku | rows appear on Background |
| 0·11 | A missed target is a `TODAY_SOURCES` entry (Admin › Today), no messages | Sonnet | a planted breach shows on Today |
| 0·12 | Admin › Speed built as drawn (Overview, Pages + panel, Database, Background, states, phone) | Sonnet | `mockup-parity-reviewer`; `design-system-reviewer`; `words-reviewer` |
Production baseline: a week of numbers is copied here when it exists (Haiku). It does **not** block SP·1: SP·1 is held
by the lab pins, and production confirms.

## SP·1 · Every signed-in click answers at once — skeleton and optimistic-row mockup first
| # | Task | Model | Verify |
|---|---|---|---|
| 1·1 | **Call 1 proof:** e2e reproduces Ekatan's failure (a search-param link under `loading.tsx` commits nothing) on Next 15.5.29, and a `redirect()`/404 under a boundary. Green → 1·2; red → 1·2b | Sonnet | red with the boundary, green without |
| 1·2 | **One generic `loading.tsx` per surface** (Console, Admin, partner, customizer) + about 10 page-specific skeletons (Home, Orders, an order, Products, a product, Settings, Analytics, Admin Today, Merchants, partner Clients). Remove `prefetch={false}` from **nav links only, after 1·3**; row lists keep it. `staleTimes.dynamic`: the owner's number in call 1 (30 s proposed; live queues refresh on window focus). A cached page can belong to another store or to a support visit that just ended: `TenantCheck` stays, and whole-form actions carry the expected store and refuse on a mismatch. One-line revert each, listed in the commit | Sonnet | click to skeleton ≤ 100 ms and Auth calls per prefetch = 0 in `npm run speed`; e2e all |
| 1·2b | (if 1·1 is red) page-level `<Suspense>`: the page returns its frame, its reads move into a child | Sonnet | same |
| 1·3 | **Call 2, with its preconditions:** (a) owner confirms ES256 is the *current* key (or migrates: Migrate JWT secret, Rotate, wait 1 h 15 min); (b) **`signedInUser()` itself checks the session**: `getClaims()`, then one definer read (Studio's `auth.sessions` predicate + `not_after` + the user's `banned_until` and `deleted_at`) on the claims' `session_id`; a dead session returns null. This covers every caller, **including `requireUser()` paths that never reach `app_access_for`** (`/start` creating a shop, `/handover`, `/join`, `/partners/apply`, sign-out, `requirePartner`) and members who carry no step-up cookie (today `session.ts:86-88` passes no session id); (c) the same check folded into `app_access_for_v2` (expand, then contract; a plain rollback either locks members out or leaves a bypass) so a page costs one read, gating every key it returns, `staffRole`, support visits and the passkeys-off branch (0151:200) included; (d) `getUser()` only where the email must be fresh; (e) the architecture skill's Auth rule and `check:layers` text change with it; (f) behind `AUTH_LOCAL_CLAIMS`, the old path one release; (g) **the e2e fake auth signs ES256 and writes real `auth.sessions` rows**, or the revocation test passes through the old fallback | Opus | `verify:tenancy` + new checks (dead session → nothing, staff included); e2e sign-in, sign-out, revoked, banned, support visit, partner and staff step-ups; `check:speed` Auth calls per request 2 → 0; security-reviewer, tenancy-auditor |
| 1·4 | Bulk confirm/hold/deliver: `oncePerCall`, one transaction, a savepoint per order, orders sorted by id so variant locks are taken in one order, at most 50 per batch, one revalidation | Opus | int test: 25 orders → 1 access read, 1 transaction; two overlapping batches don't deadlock |
| 1·5 | Writes: narrow `revalidatePath('/console','layout')` (36 calls) to the page or tag, **with the nav pill and Today counts in their own streamed boundary so they still refresh**; drop `router.refresh()` where the action revalidates; `settle()` once | Opus | `check:speed` renders per action = 1; e2e: after a confirm the nav pill and Today count change |
| 1·6 | **Call 4:** optimistic rows. First prove frata-gotchas' open Next 15.5 problem (a transition around an action that never settles) in e2e; green → `useOptimistic`; red → a plain-state overlay cleared by the reply. Refusal rolls back with the toast | Sonnet | e2e orders: the row moves before the reply; a planted refusal rolls back |
| 1·7 | Reads in one `withTenant` + `Promise.all`: Settings, Home (one snapshot tx), product editor, order page risk, partner workspace (**the client from the membership, never the URL**), preview; `shopModules` keyed by tenant | Opus | `check:speed` pins |
| 1·7b | Round trips: at most 2 tenant transactions a page (7–11 today; ~60 % of statements are BEGIN / `set_config` / COMMIT); `set_config` sent without awaiting before the first read; reads repeated in one request (shop_trials, shop_domains, plan) read once. Pins: ≤ 20 statements a page; order confirm and Settings save ≤ 40 | Opus | `check:speed`; `pipeline.int.test.ts` |
| 1·8 | Admin layout: the 14 counts in parallel, streamed behind Suspense; no `select 1` per page | Opus | Admin click p75 in `npm run speed` |
| 1·9 | Connections: `fetch_types: false` with array types registered statically (int test over every array column); idle timeout set from measured reconnect cost **against the billed function hold** (`attachDatabasePool` keeps a function alive to the idle timeout) | Opus | new-connection count falls in production; `unit-economics-reviewer` if the hold grows |
| 1·10 | Products search through a rows GET like Orders; editor `memo`; product editor (176 kB) and Content (154 kB) under 150 kB by lazy panels | Sonnet | `check:storefront-build` with the pins lowered |
| 1·11 | Skills: `frata-architecture` § Speed (targets, one local Auth check, bulk = one transaction, narrow revalidation, `check:speed`; `src/lib/db/tenant.ts` is a `covers:` file); `frata-design-language` SKILL.md:197 and states.md:12 (loading, optimistic); versions bumped | Haiku | `check:skills` |

## SP·2 · Shopper taps at once — mockup none — the drawn screens don't change, only the wait
| # | Task | Model | Verify |
|---|---|---|---|
| 2·1 | `preconnect()` to the photo host in the shop shell; preload the shop's own face as `speed.md` says | Sonnet | LCP at 390 px, Slow 4G, 4× CPU in `npm run speed` (lab today: 892 ms first) |
| 2·2 | Razorpay: preconnect and load the script when "Pay online" is chosen; prefetch `checkout-place`/`checkout-pay` on mount; `setBusy` before any await | Sonnet | place-order mark (lab today: 618 ms Slow 4G, 1,820 ms Fast 3G); e2e checkout |
| 2·3 | Bag: lines seeded from the product page's data, quantity applied locally, quote debounced 150 ms and started at add; prefetch `/checkout` once the bag has a line | Sonnet | add-to-bag mark (lab today: 218 / 634 ms); e2e checkout |
| 2·4 | Purges: a variant's sell-out purges its product, the catalogue only when the product sold out; a product save purges only a live change, by product tag | Opus | `check:payload`; a test per writer's tag; ISR hit share in 0·8; `api-contract-reviewer` |
| 2·5 | Placement and payment: limiter writes folded into one statement; the counter row locked last; the payment return replies once the event is stored and applies in `after()` | Opus | e2e checkout and flash drop; `npm run load`; security-reviewer |
| 2·6 | Storefront API: explicit `s-maxage` + `stale-while-revalidate` on live responses and search | Sonnet | `scripts/verify/api-isr.mjs`; `api-contract-reviewer` |
| 2·7 | Limits: the /64 network bucket stays (a bag token is chosen by the client, so it never replaces it); a higher /64 ceiling with a per-bag-token sub-bucket for carrier NAT; EkCode replies before the WhatsApp call by sending it in `after()` (never the plaintext code or phone in `outbox`); the limiter sweep in `after()` | Opus | security-reviewer; e2e ekcode |

## SP·3 · Database and background at festive scale — mockup none — no screen
| # | Task | Model | Verify |
|---|---|---|---|
| 3·1 | D3: partial index for "stock not taken" | Opus | Orders list 93 → ≤ 5 ms at 10×; `verify:tenancy` |
| 3·2 | D1: `app_current_tenant()` as `BEGIN ATOMIC`, `pg_catalog.current_setting`, no `SET`, parallel-unsafe. An ADR-0002 amendment line; an accepted-findings row for Supabase lint 0011 (owner); `tenancy.sql` gains a catalog check of the function's shape and the hijack probe | Opus | the five D1 reads at their measured "after"; `verify:tenancy` (tenancy-auditor already ran it green with this SQL) |
| 3·3 | D4: restocked partial index; credit notes pre-aggregated once | Opus | `SPEED=1 analytics-speed` ≤ 1 s at 7 and 30 days |
| 3·4 | D5, D7: keyset paging for Customers and Orders | Sonnet | page 1000 ≤ 100 ms; e2e 13-paging |
| 3·5 | D6: risk median cached per shop per hour (tenant in the key) | Opus | Orders view statements −1 |
| 3·6 | D8: outbox batched claim, concurrent sends, drain after `enqueue`, prune sent rows | Opus | `npm run load`: ≥ 17 rows/s; P5 closed |
| 3·7 | D9, D10: fold only changed shops; async commit on analytics ingest; prune webhook rows after the reconciliation window | Opus | fold ≤ 1 s at 2M visitor-days |
| 3·8 | Dedicated pooler vs Supavisor from a bom1 function (`select 1`, a page's transactions); keep the faster (call 6) | Opus | numbers here |
| 3·9 | Foreign-key indexes the 10× seed shows on a hot path (not all 70) | Opus | EXPLAIN before/after |

## SP·4 · Platform, by measurement — owner calls 3 and 6
- Speed Insights Plus only as a cross-check. Vercel Performance CPU only if render time leads after SP·1. Supabase
  compute only if database time leads. `unit-economics-reviewer` on any purchase.
- Next 16 (Turbopack, `proxy.ts`, `revalidateTag` signature, Cache Components for shops): its own spec and plan.

## Deviations
| Mockup element | What was built | Reason | Owner seen |
|---|---|---|---|

## Practices recorded in skills (rule 6)
- `frata-architecture` § Speed: the target table; one local Auth check per request; a bulk action is one transaction;
  a write revalidates the narrowest path; a page opens at most 2 tenant transactions; `check:speed`.
- `frata-design-language`: the loading rule as call 1 decides; optimistic rows and their rollback.
- `frata-verify`: `npm run speed` and `npm run load` beside the Speed proof; the enriched seed.

## Repetitive work → agents and scripts
| Chore | Becomes |
|---|---|
| Counting statements, transactions and Auth calls per page by hand | `npm run speed` + `check:speed` |
| Reading production latency through MCP queries | Admin › Speed + the infra cron |
| A flash-drop rehearsal by hand | `npm run load` |
