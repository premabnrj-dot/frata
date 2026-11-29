# Architecture review: speed programme (spec + phases + SP·0 mockup)
Branch claude/youthful-cannon-llzwp3 · read-only · 2026-11-29

**Verdict: CHANGES NEEDED.** The diagnosis is strong and measured. The phase split (measure, signed-in, shopper, database,
platform-by-evidence) is right. But SP·0's server collector has no workable home, two safety-critical items are ordered
too late (D2, the Auth change's preconditions), and three SP·1 calls collide with written rules or an open bug.

Accepted findings (docs/decisions/accepted-findings.md): none matches. Row 1 (Vercel team token) is touched by M6 below;
P2 (page pins) is touched by L-items.

## HIGH

**H1. SP·0 server collector (spec § How it is measured 1; plan 0·2).** Three defects.
- A per-request record "written in after()" needs one emit point. A layout's `after()` does not fire on soft
  navigations (the shared layout is not re-rendered); 96+ pages cannot each wrap; middleware cannot see the parts.
- `Server-Timing` cannot be set from a Server Component. Headers are fixed before the body streams, so it can only
  carry what ran before first byte, and only from route handlers or middleware. "Render" is never in it.
- "Sampled at 10 % above 50 events/s per surface" cannot be implemented per instance (no shared rate without a write
  per request).
- Fix: cut SP·0 to what is cheap and sufficient: (a) Vercel pull for server p75/p95 per route (already answers);
  (b) browser vitals plus soft-nav mark (the click-to-content truth); (c) the deterministic lab (`npm run speed`) for the
  per-part breakdown (auth, access, statements). If per-request rows stay, name the emitter: a `timed()` ALS context
  opened in `accessFor`/`withTenant`/`requireMember` and flushed by one `after()` in a route-level helper that every
  surface's page wrapper calls; fixed rate per surface (100 % for staff and partner, which is tiny traffic; 0 % server
  rows for ISR shops, the beacon covers them); `Server-Timing` only on route handlers. `src/lib/db/tenant.ts` is a
  `covers:` file of frata-architecture: bump the skill version.

**H2. D2 (pool bug) is placed in SP·3 but must land first (plan 3·0).** SP·1 adds concurrency: streamed Suspense, 14 Admin
counts in parallel (1·8), Home snapshot, prefetch from every nav link. Each raises the odds that `withFreshPool` counts a
slot wait as a lost connection and `recyclePool` kills healthy transactions (`src/lib/db/index.ts:83-95`). Fix: make 3·0
the programme's task 0, own commit, before SP·0 UI work. It needs no sign-off and no mockup.

**H3. Call 4 (`useOptimistic`, plan 1·6) collides with frata-gotchas row 70.** `useOptimistic` must be set inside a
transition, and the gotcha says a transition around an action plus a refresh "never settles" on Next 15.5, reproduced
about 1 e2e step a run. The architecture skill's server-action rule also says "never a `useTransition` around the action".
Fix: add a 1·1-style proof task (useOptimistic plus action plus `settle()` on 15.5.29, 20 runs) or specify a plain
`useState` overlay (pending row set, rolled back on refusal) that needs no transition. Gate 1·6 on the result.

**H4. Call 2, the Auth change (1·3), has unwritten preconditions and a bigger blast radius than stated.**
- If the Supabase key is still HS256, `getClaims()` is a network call: zero gain, same risk (research § 4, session.ts:36).
  The owner's JWT-key migration (plus the 1 h 15 min wait, JWKS 10-minute cache) is a hard gate before 1·3. It is a
  "check" in the spec; make it an owner task with a done-test (`getClaims` timing locally).
- The session-live check must equal what GoTrue's `getUser()` enforces: session row exists, `not_after`/time-box,
  `auth.users.banned_until`, `deleted_at`. Copy the Studio bind (`drizzle/0186`) and extend it. Write the revocation window
  (a member removed is instant, from `members`; a signed-out or banned person is instant only through this check).
- Changing `app_access_for` in place breaks the O1 rule (a definer's new version is expand-then-contract). Add
  `app_access_for_v2`, move the app, drop the old after-live.
- Rules change with it: frata-architecture § Auth ("the member and staff checks always ask getUser()"), the `check:layers`
  message, and `sessionIdOf`'s comment. Plan 1·11 should name them. Env flag `AUTH_LOCAL_CLAIMS` needs `.env.example`,
  `check:config`. Run `security-reviewer` and `tenancy-auditor`, not "e2e first".

**H5. Rollups cannot answer the done-condition.** "p75 over 28 days" cannot be computed from hourly p50/p75/p95/p99
rows (percentiles do not merge). The spec also mixes two tests ("p75 over 28 days" and "95 % of events inside the limit").
Fix: roll up fixed log-spaced bucket counts (plus good/limit/poor counts) per route × surface × hour; compute any window's
percentile from merged buckets. Pick one verdict rule per target row. This is a one-column change now and a rebuild later.

## MED

**M1. Call 1 (loading boundaries, 1·2) design.** I agree the rule can change, provided 1·1 proves it. Tighten:
- KISS: one generic `loading.tsx` per surface root (4 files: Console, Admin, partner, customizer), a specific one for the
  ten hottest pages. About 96 drawn skeletons is 96 files to keep true to their pages (and CLS risk when they drift).
- A page-level Suspense (1·2b) has the same search-param property as `loading.tsx` (a mounted boundary does not re-show
  its fallback on a same-segment transition). Say what the user sees on a filter or page change.
- Removing the 23 `prefetch={false}` before call 2 lands adds one middleware plus one Auth call per visible link. Order:
  1·3 and 1·9 first; keep `prefetch={false}` on row lists (`data-table.tsx:6`); `check:speed` pins prefetch invocations.
- `staleTimes.dynamic: 30` is global. The Orders queue, inbox and payment states are live work surfaces; a 30 s stale
  view of another person's confirm is the cost. Name it, or exclude by revalidating on focus.
- Under a boundary a 404/redirect arrives after a 200; note it for pages that `redirect()` or refuse.
- The soft-nav "content" mark must wait for the real page (no `aria-busy`/skeleton), or SP·1 improves the metric by
  painting a skeleton. Update frata-design-language SKILL.md:197, states.md:12 and `NavProgress`'s header comment.

**M2. Narrow revalidation (1·5, F9) removes the layout's refresh.** `revalidatePath('/console','layout')` is also what
refreshes the nav pill and Today counts (stock-not-taken, D3). Narrowing without a counts plan leaves them stale. Fix:
tag the counts and revalidate that tag, or move the pill to a client read; add a test.

**M3. Bulk actions in one transaction (1·4).** 25 orders in one tx needs `lockVariants` on the union in id order before
the first order, orders processed in id order, and a batch cap so the tx stays under the 20 s statement budget. The skill
requires this for any tx that moves stock; the task does not say it.

**M4. `admin_db_speed()` duplicates `admin_db_health()`** (`drizzle/0091`: connections by role, cache hit, top
pg_stat_statements shapes, normalised, role-filtered). Extend it (or call it from a shared helper) instead of a second
definer with its own normaliser. State where the hourly snapshot lives (a main-DB platform table needs grants and
`check:tenant`; the analytics DB needs the admin connection of M5). Handle counter resets. The Database tab overlaps
Admin › Infrastructure's Supabase tab; link, do not duplicate.

**M5. Analytics-database plumbing is under-specified (ADR-0013).**
- Admin needs a `frata_admin` connection to that database (the role exists, drizzle-analytics/0000; no code or env var
  uses it). New env, `check:config`, `check:tenant` § 8, Admin pool arithmetic.
- Its migrations are pasted by the owner (ADR-0013); 0·3 needs that step, partition maintenance extended, and the 14-day
  retention noted as deliberate against ADR-0013's 90.
- `/api/perf` is unauthenticated by design ("no PII") yet writes a tenant and feeds a staff verdict: anyone can poison
  p75. Sign each report with a server-issued, per-page HMAC (route template plus time), or authenticate with the
  session's claims; say where the tenant comes from (never the body).
- The shop beacon has a 1.7 kB ceiling (`check:beacon`) and "no cookies, no DOM write". Five vitals plus two marks do not
  fit; state the new ceiling and where the marks come from (the `data-fe` marker rule).
- Merge `perf_requests` and `perf_vitals` into one `perf_events` with a kind column unless a reason is written.

**M6. Which Vercel token?** The infra cron's token is `VERCEL_BILLING_TOKEN`, refused if it can read env. An observability
query needs a different scope. Either a new token (name it, scope, Production only, Sensitive) or the domains token
(accepted-findings row 1, whose conditions then apply to a new use). Write it down; `security-reviewer`.

**M7. Connections (1·9).** Raising `idle_timeout` to 60 s lengthens `attachDatabasePool`'s hold, which the spec itself
measures as the billed ≈20 s wall time. Triple it and the bill grows; run the numbers (and
`unit-economics-reviewer`) before choosing. `fetch_types: false` risks array and custom types; the test must cover every
array column (planned) and the `bigint` money columns' parsing (ADR-0004).

**M8. D1 (3·1b) rewrites the function every RLS policy calls.** That is ADR-0002's lock. It needs an ADR-0002 amendment
line (ATOMIC resolves names at creation: it also removes the search_path attack the 0003 pin guarded; say so), the
`tenancy-auditor` agent, rollback SQL and the owner's accepted-findings row for lint 0011. "verify:tenancy" alone is not
the review.

**M9. Gaps in the plan itself.**
- `lab.md` is cited (spec header, plan 0·6) but not in `docs/research/2026-11-29-speed/`, and no lane script is in the
  repo. 0·6 "at the 10× seed" also needs 3·1h's enriched seed: move 3·1h into SP·0 before 0·6, and land it with 3·1c
  (the enriched seed turns `analytics-speed` red at baseline).
- 0·8 "a week of numbers before SP·1 merges" holds everything for a week. Make it per metric: server time already has
  two weeks (`production.md`); only vitals need the week. D2, D3's index and indexes need no baseline.
- No `impact-reviewer`, `speed-reviewer`, `security-reviewer`, `api-contract-reviewer` run is recorded as pending in a
  Review header (check:plans needs it on promotion).

**M10. PostgREST traffic is a security finding, not task 3·4.** `authenticator` is the biggest database user (59,920
calls) while CLAUDE.md says the Data API is off. Verify it this week (schema reloads and dashboard introspection are
the benign explanations), and tell the owner now.

**M11. M5/2·7 limits "per bag token".** A token is attacker-chosen: it can only be an inner bucket under the network
bucket, never replace it. "Measured" has no measurement: record 429 and 503 counts per limiter in SP·0.

**M12. Page-weight pins.** +1.5 kB in the shell lands on every console page whose pin is size + 2 kB (P2: six over 150 kB),
and 1·10 lowers two pins in the same programme. Measure with `npm run weight`; load the reporter after idle if it moves a pin.

## LOW
- Targets: the skill cannot "read" `targets.ts`. Add a gate that the skill's table equals it (like `sql-drift.test.ts`).
- Record `VERCEL_GIT_COMMIT_SHA` on every record so each deploy is a before/after.
- Slice shopper vitals by device class and connection type (`effectiveType`): India 4G is the claim.
- 2·5: replying before apply puts more shoppers on "Payment received · confirming"; the order page poll must be ready.
- D8: `drainSoon` after `enqueue` exists (`src/lib/outbox/drain.ts:108`); the gap is the serial send. Reword 3·1f.
- Server-Timing gives infrastructure detail: staff only, route handlers only (see H1).

## Missing from an enterprise speed programme
- A festive-peak load test (flash-drop against a production-like stack, Supavisor client slots, limiter, outbox): goal (7)
  has none; D8's simulation covers only the outbox.
- A target-missed signal where staff already look: a `TODAY_SOURCES` entry (reuses the mechanism) instead of "no alerts".
- Error and timeout rate per surface (5xx, 503 busy, failed saves) beside latency; ISR hit ratio from the Vercel pull
  (proves M1 and F24).
- Synthetic probes from an Indian mobile profile against production shop pages (the lab only runs on the e2e stack).
- Rollback per SP·1 change: only call 2 has a flag; list the one-line revert for `staleTimes` and each boundary.

## Deliberately out of scope, and I agree
Next 16 and Cache Components (blocked by the nonce CSP, own plan); multi-region (Enterprise only, same-region already);
replacing Supabase Auth; read replicas; buying Speed Insights Plus, Performance CPU or Supabase compute before SP·0
shows the lead; no alerts by message, replay or status page; no new theme work; dropping none of the 55 "unused"
indexes at three weeks of data.
