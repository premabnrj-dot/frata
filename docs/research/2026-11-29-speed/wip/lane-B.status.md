# Lane B: task 1·3, the sign-in checked on our side. PARTLY DONE: everything is written, nothing is committed

The work is uncommitted in worktree `/home/user/frata/.claude/worktrees/agent-aefbbd2d277ff9158`. The branch was
fast-forwarded to 7503be6 (no commits since). I stopped my processes and both Postgres servers (54353 and the e2e one
on offset 400). The coordinator's change is in: AUTH_LOCAL_CLAIMS is ON unless it is set to `off`.

## What is written
- **Migration** `drizzle/0192_session_live_access.sql`. This expands only; v1 `app_access_for` is untouched.
  - `app_session_live(uid, sid)`: the auth.sessions row exists for this user, `not_after` has not passed, and the user
    is not banned, deleted or anonymous. No role can execute it.
  - `app_access_for_v2`: 0151's query behind that gate. It returns NULL for a null or dead session (staffRole, support
    visits and the passkeys-off branch included). When live it adds `email` from auth.users. frata_app only.
- **App code**
  - `src/lib/auth/session.ts` rewritten. Every door does `getClaims()` plus ONE v2 read, with the claims' session_id on
    every call. A dead session makes `signedInUser()` return null.
  - With the flag off, `getUser()` is also asked for asymmetric tokens.
  - `accessOf`, `sessionIdOf` and `staffProof`/`partnerProof` all derive from that one read.
  - `destinationAfterSignIn` now uses `accessOf`.
  - `platform.ts` `accessFor` now calls v2 (still 400 lines). `env.ts` gets `AUTH_LOCAL_CLAIMS`, and `.env.example` is updated.
- **getUser() is now needed nowhere.** The email comes from auth.users through v2, so it is fresh for
  start/handover claimKey, audit and test-send. getUser stays only as the `off` rollback.
- **Proof.** `tenancy.sql` § 113 is appended. `apply-migrations.sh` stub gains banned_until, deleted_at and is_anonymous.
- **e2e**
  - `e2e/fakes/auth.mjs`: ES256 signing and a JWKS. /verify writes auth.users and auth.sessions rows, /logout deletes
    them, and /user refuses a dead session. `/_test/sign` and `/_test/calls` are test hooks.
  - `e2e/lib.mjs`: `signedIn` mints ES256 tokens and upserts auth.users. New helpers `authToken` and `authCalls`.
  - New flow `e2e/flows/103-session-live.mjs`.
- **Docs.** frata-architecture Auth text (3.27.0), frata-gotchas (1.29.2), check:layers text, and docs/setup.md (new
  0192 section, rollback = `off`).
- **Unit tests.** `session-live.test.ts` and `local-claims-flag.test.ts` are new. `role-once`, `builder-door`,
  `once-per-call` and `admin.int.test.ts` are updated.

## Verified (numbers)
- `verify:tenancy` passes through § 113. I planted two bugs and § 113 caught both: dropping the gate fails "a null
  session answers", and dropping the deleted_at check fails "a deleted user answers".
- vitest for auth, studio and admin: 166 passed. The admin int test passes on real Postgres (4/4). typecheck is clean.
  `npm run gates` was clean before the last doc edits.
- **e2e 103-session-live with the flag on:**
  - 5 of 6 steps passed. Sign-in by code; sign-out; the replayed token is signed out on /console, /handover, /join and
    /start; banned and deleted users refused; staff Admin and the support visit end with the session, with the switch
    on and off.
  - **Auth calls per console request: 2 (lab) → 0. Page load with prefetches: ~24 → 0.**
  - The partner step failed only because a selector found the client name hidden in the switcher. It is fixed
    (`state: 'attached'`) but has not been rerun.
- **Full e2e with the default on was interrupted** after about 10 ok steps. One FAIL so far: shop-look's baseline
  screenshot, 6257 pixels. That one is probably not mine, but I have not checked it.

## Next steps to resume
1. `ln`: node_modules must be a hard-link copy (`cp -al /home/user/frata/node_modules node_modules`), already done. With
   a symlink, `check:pdf-trace` fails the build.
2. Recreate the DB and run `/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad/laneB-tenancy.sh`
   (restart PG 54353 first: `pg_ctl -D /var/tmp/frata-pg-B/data -o '-p 54353 -k /var/tmp/frata-pg-B' start`).
3. `E2E_PORT_OFFSET=400 npm run e2e` (full, default on). Then `AUTH_LOCAL_CLAIMS=off E2E_PORT_OFFSET=400 npm run e2e
   -- --no-build --only session-live,staff-passkeys,passkeys-off,partners,partner-team,signup,studio-pentest,builders,ux`.
4. `npm test`, then commit. Commit message numbers: Auth calls per request 2 → 0 (on) / 1 (off); page load ~24 → 0.
5. Run security-reviewer and tenancy-auditor on the diff.

## For the coordinator
- **Files outside the brief that I edited:** `scripts/verify/apply-migrations.sh` (stub columns), `.env.example`,
  `src/lib/env.ts`, `docs/setup.md`, `src/lib/admin/__tests__/admin.int.test.ts`, frata-gotchas.
- **Plan line 14** still says "stays off". It needs updating for the owner's call.
- **Stale "uid getUser()'s" comments** remain in actions files I could not edit, and in `src/lib/db/partners.ts:13`
  and `people.ts:11`.
- **Follow-up L2:** step-up creation definers should call `app_session_live`.
- **A later after-live migration** drops v1 `app_access_for(uuid,uuid,text,text)`.
- **Production:** apply 0192 before the push.
