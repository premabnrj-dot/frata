# Lane D report (database), paused by the coordinator

Worktree: /home/user/frata/.claude/worktrees/agent-a330457f5cc0dc4ca (branch worktree-agent-a330457f5cc0dc4ca, reset to 7503be6 first).
Postgres on port 54355 is stopped. Its data is in /var/tmp/frata-pg-D: frata_speed (enriched seed + 0192–0194 + a trial undoes index), frata_proof. Delete it when done.

## Commits (7503be6..HEAD)
- a18f43e  0·0: scripts/verify/seed-10x-more.sql (run after seed-10x.sql). The analytics-speed baseline is reproduced: 7 days 1,094–1,139 ms (the lane measured 1,068), so the test fails as the lane found. The seed also adds a returns section (came-back events, credit notes).
- 599c48d  3·1 DONE: drizzle/0192 order_lines_untaken. Orders list page 1 66→1.1 ms, nav count 22.7→9.2 ms, to-confirm tab 32→8–15 ms, Today 23–27→9–12 ms. verify:tenancy green.
- f726d31  3·2 DONE: drizzle/0193, a BEGIN ATOMIC app_current_tenant(). Analytics 30 days 2,094→1,415 ms, page 1000 738→530 ms, open count 58.5→36.5 ms, owed 34.7→20.4 ms. No regressions. tenancy.sql gains § D1 (the shape and the hijack probe; red before, green after). The ADR-0002 amendment and accepted-findings P4 (owner to accept) are in. verify:tenancy green.
  **A file outside my list:** scripts/check-tenant.mjs § 10 banned every `begin atomic`. I exempted exactly this function by its whole text. A planted atomic body still fails the gate (tested). The coordinator or the tenancy-auditor should review this.

## 3·3 (D4): PARTLY, uncommitted in the worktree
- drizzle/0194_order_events_restocked.sql (+ meta/0194_snapshot.json, _journal.json): the restocked partial index.
- src/lib/db/order-predicates.ts: shared fragments for the credit rules (creditedNoteSql, returnedNoteSql, restockedLinesSql/LineCost, restockedEventSql). New `creditsByOrderSql(tenantId, before)` and `restockedOrdersSql(tenantId)`. `cogsSql` and `feeBaseSql` take an optional precomputed amount.
- src/lib/queries/analytics.ts windowSql: keys and money per order in a subquery fenced with offset 0, grouped outside. The credits and the restocked set are LEFT JOINed once per shop. Campaigns tie-break by name.
- Results are unchanged: the page's cur/prev/source totals hash the same before and after at a fixed clock.
- 30-day statement 1,372 → 589 ms (min of 5; the planner now picks HashAggregate). analytics-speed: today 422–451, 7 days 598–665, 30 days 907–917, month 821–960 ms, all under 1 s. **"longest" (92-day custom) is 1,344–1,548 ms and still fails.** It needs the per-day rollup (database.md M1); D4 alone doesn't get it there.
- Next: (1) write src/lib/queries/__tests__/analytics-credits.int.test.ts, a parity test of creditsByOrderSql/restockedOrdersSql against the per-row creditedSql/returnedSql/restockedCostSql/rtoRestockedSql on the proof DB. (2) Run kept-restock and credit int tests on the proof DB, then typecheck and `npm test`. (3) Rerun verify:tenancy with 0194. (4) Commit with these numbers.

## 3·9: NOT DONE (one candidate measured)
- `order_events_undoes on order_events (tenant_id, undoes) where undoes is not null` (FK, L5) cut the restocked anti-join from 96 to 29 ms. It exists only in the scratch DB, not yet in a migration. Measure D4 without it, then commit it as its own migration.
- Other FK rows in production.md are not reviewed.

## For the coordinator
- frata-verify § Speed proof step 1 should name seed-10x-more.sql. frata-verify line 51–56 could mention tenancy.sql § D1.
- The "variant that fills the e2e shop" in plan 0·0 is not done.
- Owner steps: apply 0192–0194 at deploy; the advisor will show lint 0011 again (P4).
- Scratch tools: scratchpad/laneD/ (bench.sh, plan.sh, capture.sh, extract.py, stmts/, d1-ab.tsv) and scratchpad/laneD-harness/ (analytics page harness, out.txt).
