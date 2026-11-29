# Rules for every speed-plan lane (read before anything else)

You are one lane of the approved speed plan in the Frrata repo. You work in your own git worktree (a copy of branch
`claude/youthful-cannon-llzwp3`). The coordinator merges your branch; you never push and never touch `main`.

Read first: `CLAUDE.md`; `docs/plans/2026-11-29-speed.md` (your task ids are there, with each verify line); the spec
`docs/specs/2026-11-29-speed.md`; the evidence file(s) your brief names under `docs/research/2026-11-29-speed/`; the
skills CLAUDE.md names for what you touch (`frata-architecture` and `reference/speed.md` for anything server-side,
`frata-design-language` for UI, `frata-verify` for how to prove it). Read `docs/decisions/accepted-findings.md`.

1. **Production is off limits.** No Supabase or Vercel MCP calls that write; no deploy; no `git push`.
2. **Measure, don't guess.** Every claim in a commit message carries the number that proves it (before → after).
3. **One task, one commit** (or a few for a big task), on your worktree's branch, message ending with:
   ```
   Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
   Claude-Session: https://claude.ai/code/session_01SDQQsCM9XbVw1EdF1GdSv3
   ```
   (keep that trailer exactly, whatever model you are). The pre-bash hook runs `npm run gates` on commit and may name
   living docs: fix the doc in the same or next commit, or say "Docs: unaffected — why".
4. Before each commit: `npm run typecheck` and `npx vitest run <the files you touched or their tests>`; before your
   last commit, the full `npm test`. A gate failure is fixed, never skipped.
5. **Postgres:** start your own throwaway server on YOUR port (below) as `frata-verify` § "A throwaway Postgres" shows,
   directory `/var/tmp/frata-pg-<lane>`, and tear it down at the end. Never use 54330–54332, 54340 or another lane's.
   Integration tests: `INT_DB_HOST=localhost:<port> INT_DB_NAME=<db> npx vitest run <file>`.
6. **e2e:** only with `E2E_PORT_OFFSET=<your offset>` (below). `npm run e2e -- --only <flows>` builds once; reuse with
   `--no-build` when nothing in `src/` changed since. Never run e2e without your offset.
7. **New main-database migrations:** `npm run db:generate -- --custom --name <name>` (RLS-style SQL by hand). Number
   collisions with other lanes are expected; the coordinator renumbers at merge (`scripts/merge-main.mjs`). A changed
   `drizzle/` or policy → `npm run verify:tenancy` on your Postgres. Analytics-database migrations:
   `npx drizzle-kit generate --config drizzle.analytics.config.ts --custom --name <name>`; they are owner-pasted later.
8. **Stay in your lane's files.** If a task needs a file another lane owns (listed in your brief), stop and report it
   instead of editing it.
9. Follow every rule in CLAUDE.md (tenancy, paise, engines pure, rows before requests, words). UI: Rule 0, the Words
   rules, `check:words`, existing primitives only.
10. **Report** (your final message, ≤ 400 words): per task id — done / partly / not done and why; the verify output
    (numbers); your commits (`git log --oneline` of your branch since `7503be6`); anything the coordinator must do
    (owner steps, docs, a file you needed but didn't touch). Also write the same report to
    `/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad/lane-<lane>.md`.
11. **Shared machine: 4 CPUs, 15 GB, other lanes beside you.** Your worktree has no `node_modules`: link it
    (`ln -s /home/user/frata/node_modules node_modules`; links are gitignored, never commit it). Build or run e2e only
    when a task needs it; reuse a build with `--no-build`. Run vitest with `--maxWorkers=2`. Never `pkill` broadly:
    kill only processes you started (by your port).
12. Your branch starts at `7503be6` (or later). Summaries of your lane's evidence are in the plan; the full files are
    in `docs/research/2026-11-29-speed/`.
