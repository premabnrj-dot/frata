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

`lab/` holds the lab lane's scripts and raw results (`lab.md` explains them); `snap.sh` re-takes these snapshots.
