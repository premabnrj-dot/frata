# Speed plan — paused 2026-11-29 (session limit). How to resume

Plan: `docs/plans/2026-11-29-speed.md` (approved). Done and on this branch: X1 pool fix (93ed9cd), X2 visits-database
shop check (5ec3ab3), e2e `E2E_PORT_OFFSET` (cde193c), owner confirmations (d9e53ec). X3 closed.

Wave 1 was running in four worktrees when the session paused. Each lane's work (its commits + uncommitted + untracked
files) is saved here as one patch against `7503be6`:

| Lane | Model | Tasks | Patch | Status |
|---|---|---|---|---|
| A | Opus | 1·7, 1·7b, 1·8, 1·9, 3·4 (Orders, Customers), 3·5 | `lane-A.patch` | `lane-A.status.md` if written |
| B | Opus | 1·3 local sign-in check (`AUTH_LOCAL_CLAIMS` default on, `off` = rollback) | `lane-B.patch` | `lane-B.status.md` |
| C | Sonnet | 1·1 Ekatan proof → 1·2 skeletons, staleTimes, nav prefetch; 1·10 | `lane-C.patch` | `lane-C.status.md` |
| D | Opus | 0·0 seed, 3·1 D3 index, 3·2 D1 shop check, 3·3 D4, 3·9 | `lane-D.patch` | `lane-D.status.md` |

`lane-*.commits.txt` lists each lane's commits at the pause. A patch is work in progress: it may not pass gates yet.

## Resume
1. For each lane: `git worktree add ../lane-X 7503be6 && cd ../lane-X && git apply --index ../frata/docs/research/2026-11-29-speed/wip/lane-X.patch`
   (`ln -s /home/user/frata/node_modules node_modules`), then hand it to a new agent with `lane-rules.md` + the lane's
   brief (the plan's task ids above) + its `lane-X.status.md` ("continue from here").
2. Migration numbers collide: B has `0192_session_live_access`; D has `0192`–`0194`. Renumber at merge
   (`scripts/merge-main.mjs --journal`), never by hand-editing applied ones.
3. Merge order: D (seed, indexes) → A (reads) → B (auth) → C (UI). After each: `npm test`, `npm run typecheck`,
   `npm run verify:tenancy`, then e2e for the flows it touched; `impact-reviewer` on each lane's diff; `tenancy-auditor`
   and `security-reviewer` on B and D.
4. Then wave 2: W (writes 1·4, 1·5, 1·6, F24; Opus), E (shop client 2·1–2·3, 2·6; Sonnet, add `performance.mark`
   names `frrata:add-to-bag:*`, `frrata:pay:*`), S (shop server 2·4 M1, 2·5, 2·7; Opus), M (measurement data path
   0·1–0·5, 0·7, 0·8, 0·10, 0·11; Opus; the shop beacon already keeps 64-bucket vitals histograms in `vitals_daily` —
   reuse its bucket scheme). Wave 3: G (3·6 outbox, 3·7, 0·9 load test; Opus), T (0·6 `npm run speed` + `check:speed`
   from `lab/`; Sonnet), U (0·12 Admin › Speed page as drawn; Sonnet).
5. Owner steps still open: paste `drizzle-analytics/0005` (X2) through `scripts/ops/analytics-paste.mjs`; a Vercel
   token with observability read for 0·8; production migrations at release (`release-agent`).

## What each lane reached (full detail: `lane-X.status.md`)
- **A** — committed 1·9 (`fetch_types: false` + static array types; reconnect 36.5 → 23.6 ms at 10 ms RTT) and
  1·7b's withTenant part (`set_config` pipelined; 6.5 → 4.3 round trips a transaction). Written, untested: shell read,
  Settings/Home/product/order folds, 3·5 risk median cache, 1·8 Admin counts. Not started: 3·4 keyset. Blocked: F16
  (needs `require-partner.ts` + a migration). **Finding:** with `prepare: false` a parameterised statement costs two
  round trips and nothing pipelines behind it, even under `Promise.all` in one transaction (4 reads: 12.9 round trips
  in one tx vs 6.6 as 4 parallel tx). Folding saves statements and pool slots, not wall time: speed.md's "postgres-js
  pipelines them" line is wrong for these reads and must be corrected; re-weigh 1·7 against parallel transactions.
- **B** — 1·3 written, not committed: `drizzle/0192_session_live_access.sql` (`app_session_live`,
  `app_access_for_v2`), `session.ts` rewrite, e2e flow 103-session-live (5/6 green, the 6th a selector fix), tenancy
  § 113. **Auth calls per console request 2 → 0; a page load with prefetches ~24 → 0.** To finish: tenancy proof
  (`scripts-laneB/`), full e2e on, flag-off set, `npm test`, commit, security-reviewer + tenancy-auditor. **Deploy
  order: production gets 0192 before the code, or every signed-in request fails.** Later: drop old `app_access_for`;
  step-up definers call `app_session_live` (security L2).
- **C** — committed 1·1 (Ekatan's failure is gone on Next 15.5.29) and 1·2 (loading.tsx per surface + 6 page
  skeletons, `staleTimes.dynamic 30`, `data-page-ready`/`data-loading`, design-language 10.10.0). Click → skeleton
  19–23 ms. **But click → content rose to 326–342 ms on fast pages** (Orders 200, Products 123, Settings 75 before):
  React appears to hold content ~300 ms after a fallback. Decide per page (delete a page's `loading.tsx` where the
  server answers under ~150 ms) once measured in production. 1·10 partly (products rows GET, memo, lazy panels;
  Content 154.8 → 128.5 kB, product editor 176.5 → 153.5, needs ≤ 149.5; pins not lowered).
- **D** — committed 0·0 (`seed-10x-more.sql`), 3·1 (`0192_order_lines_untaken`: Orders list 66 → 1.1 ms) and 3·2
  (`0193_tenant_fn_atomic`: Analytics 30 d 2,094 → 1,415 ms; proposed accepted-findings P4 for lint 0011, owner to
  accept; `check-tenant.mjs` gained a narrow exception: tenancy-auditor to review). 3·3 written (30-day statement 1,372
  → 589 ms; 92-day window still 1.3–1.5 s → needs the per-day rollup); 3·9 not started (`order_events (tenant_id,
  undoes)` 96 → 29 ms measured).

## Notes for whoever resumes
- **Builds in a worktree:** a symlinked `node_modules` breaks the postbuild `check:pdf-trace`; use a hard-link copy
  (`cp -al /home/user/frata/node_modules node_modules`) or `npx next build` without postbuild.
- Migration numbers: B `0192`, D `0192`–`0194` → renumber at merge.
- `order-risk.int.test.ts` fails on a reused database before any change (lane A): run it on a fresh one.

`lab/` holds the lab lane's scripts and raw results (`lab.md` explains them); `snap.sh` re-takes these snapshots.
