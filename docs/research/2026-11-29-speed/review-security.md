# Security review: speed programme (draft), 2026-11-29

Scope: `docs/specs/2026-11-29-speed.md`, `docs/specs/2026-11-29-speed-phases.md`, `docs/research/2026-11-29-speed/`
(commits ec7a6c7, 4ac65c2). This covers a plan and docs only. The diff changes no code. I read the code each task touches.

## Verdict: FIX THE PLAN BEFORE EXECUTION

The direction is sound. Local claims plus a session-live check in the database is the right shape, and so are
BEGIN ATOMIC, the pool fix and replying after storing the event. The plan does not yet say enough to keep revocation
closed. As written, SP·1·3 reopens "a signed-out token is dead" on five entry points. Its rollback either locks every
member out or leaves a bypass. Several SP·0 collectors are missing the rules every other ingest here already follows.

## Gates (run 2026-11-29 on HEAD 4ac65c2)
- `npm run check:actions`: `check:actions — clean`
- `npm run check:tenant`: `check:tenant — clean (169 tables guarded, 10 in analytics)`
- `npm run check:config`: `check:config — clean (83 settings, one reader each)`
- `npm audit`: not run. No dependency changed (the diff is docs plus one mockup).

## Last review (2026-11-08, S1–S14)
- **S2:** cookie options are untouched.
- **S3:** CSP is touched by call 3. Speed Insights would be the first Vercel script on the console origin.
- **S4:** trimmed payloads still hold if apply moves to after().
- **S5:** aal2 for staff stays open and accepted.
- **S8:** M5 touches IPv6 /64.
- **S10:** the new after() writes and the drizzle-logger counter must log names only.
- **S13:** a body cap is needed on /api/perf.
- **S1:** closed (`docs/setup.md` § Previews off production: DB URLs are Production only).
- Nothing in this programme reopens an S finding. H1 below reopens the revocation property that `getUser()` gives today.

## Accepted (docs/decisions/accepted-findings.md)
- **Row 1 (Vercel team token):** does not apply. The infra cron uses `VERCEL_BILLING_TOKEN`, not row 1's token (see M5).
  If SP·0·5 reaches for `VERCEL_API_TOKEN` instead, row 1's conditions must hold: Production only, read only in env.ts,
  fixed base URL, never logged.
- **Rows 2–4 and P1–P3:** not touched.

---

## HIGH

### H1. SP·1·3: the session-live check does not reach every caller, and members never send a session id
Evidence:
- `src/lib/auth/session.ts:86-88`: `accessOf` passes `staff?.sessionId ?? partner?.sessionId ?? null`. A member with no
  step-up cookie calls `app_access_for(uid, NULL, …)`.
- `src/lib/auth/after-sign-in.ts:16` calls `accessFor(userId)` with no session.
- `requireUser()` (`src/lib/auth/require-user.ts:22`) never calls `app_access_for`. Its callers are:
  - `src/app/start/actions.ts` (createShop, ×4)
  - `src/app/handover/actions.ts:24` (accept a store as owner)
  - `src/app/join/actions.ts:22` (join a partner team)
  - `src/app/partners/apply/actions.ts:31`
  - the sign-out action
  - `requirePartner`, which calls `myPartner()` before `accessOf`.
- Today `getUser()` refuses a deleted session at GoTrue for all of these.

Exploit: someone holds an access token after the session was signed out or revoked (a leaked log, malware, a copied
cookie). Until `exp` (≤ 1 h) they can create shops and trial-claim them, accept a pending handover and become owner of
a store, or join a partner team. Members' Console pages stay open too, unless the check also runs when no session id
is passed.

The plan must say:
1. `session_id` comes from the verified claims (`/^[0-9a-f-]{36}$/`, `sub` equal to the user) on every signed-in path,
   not only when a step-up cookie is present.
2. A missing or dead session makes `signedInUser()` itself answer null ("signed_out"). It must not return an Access with
   empty memberships, because the Console then offers /start.
3. The check is one gate in front of the whole result. It sits outside the `app_passkeys_off()` CASE
   (`drizzle/0151:200-203` counts staff as confirmed with no session at all). Support visits ride on `conf`, so this
   check is the only thing that ends them for a dead session while passkeys are off.
4. `requireUser`, `destinationAfterSignIn` and `requirePartner` (before `myPartner`) run the same check. One definer,
   e.g. `app_session_live(uid, sid)`, or `requireUser` goes through `accessOf`.
5. The predicate is Studio's (`drizzle/0186:48`: `auth.sessions` by id + user_id + `not_after`), plus
   `auth.users.banned_until` (null or past) and `deleted_at is null`. Whether GoTrue's ban and soft-delete remove
   sessions is **unconfirmed**; checking it ourselves costs one primary-key join. If the owner turns on Supabase
   session time-box or inactivity limits, enforce them here or accept them up to `exp`.
6. Tests in verify:tenancy: a session deleted → no access and no staff; a banned user; a deleted user; passkeys-off staff
   with a dead session → no support visit. In e2e: after sign-out, the replayed old access token is refused on
   /console, /start, /handover, /join and Admin.

---

## MED

### M1. SP·1·3: the flag and rollback need a new definer name
If the new `app_access_for` refuses a NULL session, a Vercel instant rollback to a pre-change build sends NULL for every
member and locks everyone out. If it accepts NULL (to keep old builds working), the claims path has a bypass whenever
the session id is missing.

The plan must say:
- Ship `app_access_for_v2` (the repo's `_v3` pattern) and refuse NULL there. The old function stays for one release,
  then a migration drops it, and verify asserts it is gone (as `tenancy.sql:3562` does for old signatures).
- Both flag states call v2. Flag off means `getUser()` is added back, nothing else changes.
- `AUTH_LOCAL_CLAIMS`: server-only, one reader (`check:config`), absent means off.
- Flip it only after the owner confirms ES256 is the *current* signing key. `signed-in.md:90` says legacy, and
  `production.md:9` says ES256 is published.

### M2. SP·1·3: the e2e proofs would test the getUser fallback, not local verification
`lab.md:398`: the e2e auth fake signs HS256, so `getClaims()` falls back to `getUser()`
(`GoTrueClient.js:5599-5607`). "Revoked session" would pass because GoTrue refuses the token, and
`check:speed` cannot reach 0 Auth calls.
The plan must make the e2e stack sign ES256 with a JWKS endpoint. The fake must also write and delete `auth.sessions`
rows, so the revocation test passes only through the database check.

### M3. SP·1·2: `staleTimes.dynamic = 30` and the tenant switch
Pages are kept on the client for 30 s. In a staff tab, a cached page from the store whose support visit just ended
(shopper PII) renders again. A form submitted from it, such as Settings, writes into the cookie's *current* store.
`TenantCheck` (`tenant-check.tsx`, tenancy audit U·2a MEDIUM 1) is the guard, and F15 proposes cutting it.
The plan must:
- keep `TenantCheck`, or its replacement, at least as strong;
- add `staleTimes.dynamic: 0` for Admin and for a support visit, or invalidate on any tenant change;
- give whole-form Console actions an "expected store" guard (refuse a mismatch; it never chooses the store);
- have `tenancy-auditor` review call 1.

### M4. SP·0·2: how "staff only" is decided for `Server-Timing` is not stated
Middleware cannot know a person is staff without the database. The obvious shortcut (a cookie, query or header flag)
gives timings to anyone. A header on an ISR or Storefront API response would be cached for everyone.
The plan must say:
- set only from a verified `StaffOk` (live step-up);
- only on the console host, on `private, no-store` dynamic responses;
- never on shop hosts, api.frrata.shop or ekcode;
- durations and counts only (no tenant or user id, no SQL);
- tests: a signed-in *merchant* response and a cached shop response carry none.

### M5. SP·0·4 `/api/perf` and the shop beacon
Missing from the plan:
- **Origin.** The route takes cookie POSTs, so it checks Origin itself, as `ingest.ts:73-75` does.
- **Host.** Console host only. `requireShop`-style host refusal elsewhere. Shops use `/api/shop/e`.
- **Tenant.** Never from the body (ADR-0002). Take it from `requireMember` under claims, or record no tenant.
- **Route.** The server maps the sent route to an allowlist of templates and drops unknown ones. A client string can
  carry ids, a phone or a search query.
- **Values.** Clamp them (ms 0–60 000, CLS 0–10). Send no web-vitals attribution strings (selectors, URLs).
- **Limiter.** Never on the main database: in-memory per instance like `ingest.ts`, or in the visits DB. Over the
  limit, drop. List the route in `check-actions` ENTRY_POINTS.
- **Pay and bag marks.** No order ref or bag token.

### M6. SP·2·7 / M5: a bag token is a subject the client mints
If "per bag token" replaces "per tenant+IP" on quote or placement, rotating the token removes the limit.
The plan must say:
- the bag token is an *inner* bucket;
- the IP or /64 bucket stays as the ceiling (raised for carrier NAT, with a /48 net bucket as for `addressOpenNet`);
- tokens count only when server-issued and existing;
- placement stays fail-closed;
- the folded limiter statement counts every bucket atomically and refuses if any one is over.

### M7. SP·2·7 / M6: "EkCode replies at enqueue" must not put the code in the outbox
`signin.ts:41-46` sends a plaintext OTP and phone. Today the code is stored only as an HMAC. A tenant `outbox` row
would put a shopper's EkCode OTP and phone in rows that staff read. Admin › Speed's Background tab would show them, and
D10 says the rows are never pruned. Anyone reading such a row could sign in as that shopper.
The plan must say:
- `after()` with the code held only in memory (the attempt row already exists, ADR-0008);
- or EkCode's own queue with the code sealed (`ekSeal`, per-row AAD) and deleted on send;
- the Background tab shows counts and ages, never payloads.

### M8. SP·3·0: the drain fix can cause a connection storm
`index.ts:75-79` kills the old pool in 1 s, so pools never pile up. With `end({ timeout: 30 })`, a stuck pooler and a
recycle every 3 s leave up to 10 draining pools × 10 connections per instance. That exhausts Supavisor and
`max_connections` 60 for every merchant.
The plan must say:
- one recycle per instance per ≥ 30 s;
- at most one draining pool;
- a cap on queue wait that answers 503 and does not recycle, so a full slot queue cannot hang a request to 60 s.
The int test also proves "busy is not dead". Today the bug lets one shop's slow analytics kill another shop's in-flight
placements on a shared instance, so fixing it first is right.

### M9. SP·0·5: which Vercel token reads observability (unconfirmed)
The spec's p75/p95 came through MCP, not the app's token. `VERCEL_BILLING_TOKEN` is refused if it can read project env
(`billing.ts:20-27`). If it cannot query observability, the easy fixes are to widen it or to use `VERCEL_API_TOKEN`,
and either exposes a token that can read DATABASE_URL and other secrets.
The plan must:
- name the token;
- keep the `tooWide` env-read refusal for it;
- if a new token is needed, add it Production only and Sensitive, with the same check.

---

## LOW

- **L1. Stale email in the JWT (≤ exp).** Affected:
  - `claimKey('email', auth.email)` in `start/actions.ts:65` and `handover/actions.ts:28` (`claims.ts:8` says "the email
    from getUser()");
  - audit `actorEmail`;
  - the test-send recipient (`settings/emails/actions.ts:68`).
  The plan's "getUser kept for sign-in, email change" names flows the app does not have (sign-in already uses
  verifyOtp/exchange; there is no `updateUser`). Fix: read the email in the definer from `auth.users`, as most definers
  already do, or keep `getUser` on these two actions. Reject `is_anonymous` claims.
- **L2. Step-up creation.** Staff and partner passkey checks and recovery definers bind to a claims session id without
  checking `auth.sessions`. Today `getUser` was that check (`session.ts:56-58`). Add the same predicate there.
- **L3. Signing key revoked.** The JWKS is cached 10 min in-process (`GLOBAL_JWKS`, `JWKS_TTL`) plus 10 min at
  Supabase's edge. A revoked key keeps verifying for up to 20 min. Write this in the runbook: on key compromise, also
  delete sessions.
- **L4. `admin_db_speed()`:**
  - `extensions.pg_stat_statements` fully qualified;
  - `userid` restricted to `frata_app`/`frata_admin`/`frata_builder` (never postgres, authenticator or
    supabase_auth_admin);
  - from `pg_stat_activity`, counts only (never `query` or `client_addr`);
  - EXECUTE to `frata_admin` only, revoked from public and the API roles; Admin page `ADMIN_ONLY`;
  - snapshot table retention stated.
  No `%L` or `quote_literal` dynamic SQL was found in drizzle/. `sql.raw` is used only on constants.
- **L5. SP·3·1b BEGIN ATOMIC closes what 0003 guarded.** The attack: a role with CREATE on a schema, search_path
  `evil, pg_catalog`, `evil.current_setting()` returning another shop's id inside every policy. A BEGIN ATOMIC body is
  parsed at creation (`prosqlbody`, OIDs bound, `pg_catalog.current_setting` qualified, the cast and `nullif` resolved),
  and inlining uses the stored tree. Gap: `tenancy.sql` §18 checks only *definers*, so nothing asserts this function
  today. Add assertions:
  - `prosqlbody is not null`, `proconfig is null`, not `prosecdef`, `proparallel = 'u'`;
  - no app role has CREATE on any schema;
  - the shadowing attack run as a test role.
  Make those the accepted-findings condition for lint 0011. Same for the visits DB copy if it changes.
- **L6. SP·2·5 payment return.**
  - Keep the signature check before the reply and before storing.
  - `after()` takes only primitives (tenantId, hash, paymentId).
  - The stored `checkout.signed` event is the backstop: drain cron every 5 min, so not lost but it can miss the 30 s
    target.
  - The reply must not say "confirmed" before markPaid.
  - Trimming stays in `processEvents` (S4).
- **L7. 1·2 prefetch.** Keep `prefetch={false}` on print (`/console/orders/print`, audited for support visits through
  asMember) and on any page whose render writes. Never `prefetch={true}` on an audited page.
- **L8. 0·2 statement counter.** It must not keep drizzle's `params`, which hold shopper PII (S10). Insert errors are
  logged by `errName` only.
- **L9. 2·6.** `s-maxage`/SWR only on the live tree. Test that `t/`, `h/` and preview stay `private, no-store`
  (`request.ts:85-87`). SWR keeps serving a withdrawn product for its window; state the window.
- **L10. 1·9 `fetch_types: false`.** A mis-parsed array arrives as a string, and `.includes()` then matches
  substrings (`discounts.target_products uuid[]`, `ekcode items text[]`). The planned test covers every array column;
  include raw `execute` results.
- **L11. Call 3, Speed Insights.** It is the first Vercel-served script on Console and Admin. If bought, keep it off
  Admin and add its origin to the CSP deliberately.
