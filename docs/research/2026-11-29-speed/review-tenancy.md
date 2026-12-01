# Tenancy audit: speed programme draft (spec 2026-11-29-speed, phases, evidence) — 2026-11-29

**Verdict: FIX BEFORE MERGE (the plan).** No CRITICAL: nothing here is built yet, and no step as drawn makes a leak
reachable. Three HIGH: in each, the plan leaves a tenant boundary unstated, and the obvious way to build it is a leak.

Scope: `git diff main...HEAD` is docs only (spec, phases, mockup, research). There is no `drizzle/` change, so no
tables.sql gap on this branch.

## Gates and proofs
- `npm run check:tenant`: `check:tenant — clean (169 tables guarded, 10 in analytics)`
- `npm run check:actions`: `check:actions — clean`
- `npm run verify:tenancy` (throwaway PG 16.15, port 54331, /var/tmp, now stopped and deleted):
  - baseline: `tenancy proof — all checks passed (through § 112)` and `analytics tenancy proof — all 14 checks passed`.
- **D1 applied** (database.md:44's SQL, verbatim, on a fresh copy of all migrations), then `tenancy.sql` again:
  **all checks passed (through § 112)**. Probes as `frata_app`:
  - Catalog after the change: `prosqlbody` set, `proconfig` null, stable, parallel `u`, not a definer. The ACL is kept
    (`frata_app`, `frata_admin`, `frata_builder`), because CREATE OR REPLACE keeps grants.
  - Setting unset → null; `''` → null; after commit → null. Every policy matches nothing, as before.
  - `'garbage'` → `ERROR: invalid input syntax for type uuid`, on the function and on `select … from orders`. This is
    the same fail-closed error as before.
  - **Hijack closed.** A schema `evil` held `current_setting(text,bool)` returning another uuid, with
    `search_path = evil, pg_catalog, public`. The function still returned the set tenant. The policy was inlined as
    `Index Cond: tenant_id = (NULLIF(pg_catalog.current_setting('app.tenant_id', true), ''))::uuid`, so it binds the
    stored OIDs.
  - Parallel-unsafe survives inlining: the plan under the policy is a serial seq scan, while the owner gets Gather.
    The parallel hazard is computed before the function is inlined.
- **Same probe on the analytics database's own function** (`drizzle-analytics/0000_foundation.sql:46-47`, a string
  body with no pin): **hijacked**. It returned `22222222-…` with tenant `11111111-…` set, and also with nothing set
  (see M1).

## Findings

### HIGH
**H1 phases.md:41 / spec.md:59,155-156 (SP·1·3): the session-live check must gate the WHOLE `app_access_for` answer, and a null session must answer nothing.**
- Today revocation rests on `getUser()`, because:
  - `p_session` is null for plain members (`src/lib/auth/session.ts:84`);
  - `staffRole` is read by user id alone (`drizzle/0151_passkeys_switch.sql:218`);
  - while the passkeys-off switch is live, `staffConfirmedAt = now()` with no session (`0151:202-203`), and support
    sessions count on that (`0151:236`).
- With local claims, a signed-out staff member's unexpired JWT would keep Admin (cross-tenant) and support visits
  (writes as owner) until it expires. A signed-out member's JWT would keep its stores the same way.
- **Fix the plan carries:**
  - A new `app_access_for` version, expand-then-contract (frata-architecture § Definers).
  - Its first CTE checks `auth.sessions` (`id = p_session and user_id = p_user and (not_after is null or not_after > now())`).
    When it fails or the session is null, every key comes back empty: memberships, builds, `staffRole`,
    `staffConfirmedAt`, `partnerConfirmedAt`, `partnerHeld`.
  - `p_session` comes only from verified claims, with `sub = p_user`.
  - The legacy `getUser` path keeps the old version, so a null can never mean "skip the check".
  - `tenancy.sql` proof: after the session is deleted there are no memberships, no staffRole and no support tenant,
    with the passkeys-off switch both on and off.

**H2 phases.md:27,29 / spec.md:138-144 (SP·0·2, 0·4): the tenant on a perf row has no stated source.**
- The cheap ways to build a console beacon are the `frata_tenant` cookie or a body field. Both are CRITICAL sources
  under ADR-0002.
- **Fix:**
  - The browser record carries surface and route template only. It carries a tenant only if `/api/perf` resolves
    `requireMember()` itself.
  - The Zod schema is `.strict()` with no tenant field.
  - Admin, partner and signed-out rows carry tenant null.
  - The route takes the same-origin check as `src/lib/analytics/ingest.ts:72-75` and answers on the console host only.
  - The server record (0·2) takes the tenant the door returned (`membership.tenantId`, `shopIdForHost`, `ctx.shop`).
    That value is captured before `after()` and never re-read.

**H3 phases.md:28,30 / spec.md:145-155 (SP·0·3, 0·5): the plan names no role or connection for staff reading the visits database.**
- The only connection to that database is `frata_app` (`src/lib/env.ts:37`, `src/lib/db/analytics.ts:29`).
- If the cross-tenant perf reader is built on it, the definer becomes callable by the merchant role.
- The analytics proof would catch a `frata_app` grant (`scripts/verify/analytics-tenancy.sql:71-87`). That is why this
  is not CRITICAL. But that same check also forbids `frata_admin` any function or table, so the build must amend it,
  and the plan does not say how.
- **Fix:**
  - A new `ANALYTICS_ADMIN_DATABASE_URL` as `frata_admin`, read only in `src/lib/admin/speed.ts`.
  - The definer is granted to `frata_admin` alone.
  - Amend the proof by naming that one definer, never by loosening the rule.

### MED
- **M1 `drizzle-analytics/0000_foundation.sql:46-47`: the visits database's `app_current_tenant()` is hijackable (proved above).**
  - SP·0 puts perf rows under it.
  - Fix: SP·0·3 ports D1's `BEGIN ATOMIC` body there. `analytics-tenancy.sql` gains the hijack test and the catalog
    check.
  - The exploit needs a schema `frata_app` can resolve with attacker functions. Not checked on Supabase.
- **M2 phases.md:69 (3·1b): nothing will hold D1's shape.**
  - `tenancy.sql` § 18 (`:441-449`) checks definers only, and this function is an invoker.
  - A later `create or replace … as $$…$$` copied from `0001:37` silently reopens the hijack.
  - Fix:
    - The proof asserts `prosqlbody` not null, `proconfig` null, not a definer, stable, parallel `u`, and the
      three-role ACL.
    - `check:tenant` fails a string-body redefinition.
    - The lint 0011 row names that condition.
    - A rollback goes to 0003's pinned body, never 0001's.
- **M3 phases.md:28: the perf tables' policy shape is not stated.**
  - Tenant-less rows clash with `tenant_id not null` plus `with check (= app_current_tenant())`.
  - Fix:
    - `frata_app` gets INSERT only, through an invoker `ingest_perf` built like `ingest_events` (`0002:142-170`: it
      sets and restores the tenant and refuses another one).
    - No SELECT for `frata_app` on raw rows or rollups; rollups get a restrictive `definer_only false` policy.
    - Partitions live in `ev` with RLS enabled, made by `analytics_maintain`.
    - Rollups are grouped tenant first.
- **M4 phases.md:27 (0·2): per-request perf state must live in AsyncLocalStorage, never module scope.**
  - This covers the marks, the statement count (drizzle's logger is per client) and the record's tenant.
  - Under Fluid in-function concurrency, module-scope state gives request A's record tenant B, and a staff
    `Server-Timing` header could show another request's parts.
  - Int test: two concurrent requests from two tenants.
- **M5 phases.md:30 (0·5): `admin_db_speed()` must be fenced.**
  - Required: `set search_path = ''`; `extensions.pg_stat_statements` qualified; revoked from public, anon,
    authenticated, service_role, `frata_app` and `frata_builder`; granted to `frata_admin`.
  - It returns app roles only, top-level, plannable statements only, because utility statements keep their literals.
  - It never returns `pg_stat_activity.query` or `client_addr`; connections are counts by role and state.
  - The hourly snapshot table is unnamed in the plan: it needs no `frata_app` grant, RLS, a `check:tenant` entry and
    a proof row.
- **M6 phases.md:45 / signed-in.md F16 (1·7): the partner "one-client read" must take the client from the membership.**
  - The client comes from `requireMember` / `app_access_for` `prow`, never from an id in the URL.

### LOW
- **L1 phases.md:42 (1·4): bulk actions.**
  - Use one `asMember`, so the tenant comes from `auth.membership` once. Order ids only select (`actions.ts:153`) and
    are filtered by the `where` and the policy.
  - Risk is read with `riskFactsWith(tx)` in the same transaction, not `riskFactsFor` (`actions.ts:167`, which opens
    its own `withTenant`).
  - Keep one audit row per changed order in support mode.
- **L2 1·7/1·8: what folded and parallel reads may and may not do.**
  - Inside a folded transaction, only `xWith(tx, tenantId)`. Never `shopModules`, `shopCached`, `unstable_cache` or
    `riskFactsFor` (`modules.ts:56-60`, `order-risk.ts:21-24`) there.
  - Admin counts: keep the role filter before each read, the React `cache` keyed by user id (`today.ts:127`), no
    `unstable_cache` and no `withTenant`.
- **L3 phases.md:72 (3·1e): the risk median cache.**
  - `shopCached` already keys by `['sf', name, tenantId]` (`storefront.ts:53`), so the tenant is in the key.
  - The loader takes `tenantId` only, opens its own `withTenant`, runs outside the page transaction and returns a
    number.
  - The plan's own model rule says caching work is Opus, but this task is assigned to Sonnet.
- **L4 phases.md:57,59 (2·4, 2·6): purge tags and CDN headers.**
  - Product tags are already `shop:${tenantId}:product:${key}` (`storefront.ts:54`, `refresh.ts:94`). Build new
    purges from that same function, and purge both the id and the handle.
  - 2·6 keeps `private, no-store` on `t/`, `h/` and previews (`request.ts:85-87`). Add a test.
- **L5 phases.md:73 (3·1f): concurrent outbox sends.** Each send opens `withTenant(row.tenantId)` itself. Sends never
  share a transaction.
- **L6 D1 migration: name resolution at creation.** `::uuid` and `nullif`'s `=` resolve when the function is created.
  Create it under `set local search_path = pg_catalog`, or write `::pg_catalog.uuid`.
- **L7 1·3: email from claims.** Claims email can be stale. It is fine for display and audit only; invites already
  read `auth.users` (`0174:184`).

## Accepted
No row matches (1–4, P1–P3 unrelated).

## Not checked
- Supabase's real schema privileges for `frata_app` (whether M1 can be exploited there).
- Whether production signs with ES256.
- The mockup's contents.
- D1's speed numbers.
