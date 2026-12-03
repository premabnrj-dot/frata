---
name: frata-gotchas
description: Use when something in Frata fails in a way that makes no sense - a PDF download that saves as pdf.txt, MODULE_NOT_FOUND in production only, a page that runs behind a layout that refused, npm "Cannot read properties of null (reading 'edgesOut')", "invariant expected layout router to be mounted", a forged session accepted, rows missing or visible across tenants, a migration that drizzle skips, Meta CAPI rejecting a whole batch, a Razorpay signature that never matches, a Tailwind duration class that does nothing, a test that cannot import server-only.
metadata:
  version: 1.30.1
  owner: owner
  verified: 2026-12-02
---

# Frata gotchas

| Symptom | Cause | Fix |
|---|---|---|
| `malformed array literal` or `syntax error at or near ","` from a query with `${list}::text[]` or `any(${list})` | Drizzle's `sql` template spreads a JS array into a list of parameters (`($1, $2, $3)::text[]`), not one array parameter | Pass the list as ONE JSON parameter: `jsonb_array_elements_text(${JSON.stringify(list)}::jsonb)`, or rows via `jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as x(...)` (Delivery Zones, 2026-11-12) |
| A PDF download saves as `pdf.txt` (the route's text error), and the log says `Cannot find module …/pdfkit/js/standard-fonts/Helvetica.cjs`, in production only | pdfkit loads its standard fonts (and their chunks) through its package `imports` map (`#standard-fonts/…`); Next's file tracer does not follow it, so the files are on disk locally and absent from the function | List them in `next.config.ts` `outputFileTracingIncludes`; `scripts/check-pdf-trace.mjs` (postbuild) renders a PDF from the traced files alone. A new PDF route goes in its ROUTES; it also checks Studio's page ships every `kit/starter` file (Starter 0, read at run time). Never trust a local render for a dependency that loads files at run time |
| A share card shows Hindi as broken boxes or misplaced vowel signs | Satori (next/og) cannot shape Devanagari (satori#215, open in 2026) | Draw no Devanagari in an image: `drawable()` in `src/lib/seo/card.ts` drops it; Hindi goes in og:title/og:description, which the phone lays out. Noto Devanagari is loaded only for the ₹ sign |
| A crawler sees no og tags although the browser shows them | Next 15 streams metadata after `<head>` for user agents outside `htmlLimitedBots` when a route is dynamic (the default list lacks TelegramBot, Pinterest, meta-externalagent) | Shop pages stay ISR (force-static); if one ever turns dynamic, set `htmlLimitedBots` — it REPLACES the default list. 64-seo reads the raw head as each crawler |
| `npm install` → `Cannot read properties of null (reading 'edgesOut')` | npm 10's arborist crashes on vitest 4's optional peers | `.npmrc` has `legacy-peer-deps=true`; keep it (Vercel reads it too) |
| "invariant expected layout router to be mounted" | `redirect()` from a layout during render | Redirect in `src/middleware.ts`; a layout renders a `Panel` |
| A page runs (and errors, or reads data) although its layout refused | Next renders layout and page in parallel; a layout's check guards nothing below it | Every page and action calls `requireMember` itself; it never throws |
| A forged auth cookie is accepted | `getSession()` trusts the cookie | `signedInUser()` only: `getClaims()` then the session live in the database (`check:layers`) |
| A tenant query returns no rows | Not inside `withTenant`, or connected as a role whose policy does not match | Use `src/lib/queries/`; connect as `frata_app` |
| Rows of another tenant visible | Connected as `postgres` (bypasses RLS) or a table missing its policy | `DATABASE_URL` must log in as `frata_app.<ref>`; `npm run verify:tenancy` |
| One request sees another merchant's tenant id | A session-level `SET` on a pooled connection | `set_config(…, true)` — transaction-local — only, in `withTenant` |
| Console: "Something went wrong"; log `TypeError: Invalid URL` | `DATABASE_URL` password has `/`, `+`, `@` or `#` unencoded | Hex password (`openssl rand -hex 24`); `src/lib/db/url.ts` now fails without echoing the value. If a URL was ever logged, rotate the password |
| `[db] DATABASE_URL must log in as frata_app` | User part is `postgres.<ref>` or `postgres.frata_app.<ref>` | Exactly `frata_app.<ref>` |
| Every Admin page: "We could not load this screen"; log `(EAUTHQUERY) unsupported or invalid secret format` | `frata_admin` has no password (only frata_app was set), so Supabase's pooler refuses it | `alter role frata_admin with password '<hex>'`; same value in `ADMIN_DATABASE_URL`; Admin now shows this as a panel (`src/lib/admin/health.ts`) |
| `prepared statement "…" already exists` | Supabase pooler in transaction mode | `postgres(url, { prepare: false })` (already in `src/lib/db/index.ts`) |
| An Admin page that sends many reads at once hangs to Vercel's 60 s; Supavisor's log shows its connections idle until the client closed them | postgres.js pipelines parameterless queries on one connection, and Supavisor's transaction mode can lose a pipelined answer | Every pool is wrapped in `onePerConnection` (`src/lib/db/one-per-connection.ts`; `src/lib/db/__tests__/pipeline.int.test.ts`). Not `max_pipeline: 0`: it stops `begin` claiming its connection (UNSAFE_TRANSACTION). **Inside a transaction is a different case** (Supavisor keeps one server connection for its length): `withTenant` sends `set_config` ahead of the first read only with `DB_PIPELINE_TENANT=on` (default off; `src/lib/db/__tests__/tenant-pipeline.int.test.ts` records the wire both ways on Postgres); turn it on only after a watched check against the real pooler shows no lost answer (docs/setup.md) |
| drizzle-kit silently skips a migration | Journal `when` not increasing | Fix `drizzle/meta/_journal.json` order |
| Meta CAPI: every event in a batch rejected | One `event_time` older than 7 days, or in ms | Drop > 7 days before batching; seconds |
| Razorpay signature never matches | Verified a re-serialised body | Verify `await request.text()` exactly as received |
| `duration-200` / `duration-base` does nothing | Tailwind v4 reads `--transition-duration-*`, not `--duration-*` | Use the tokens in `base.css` (shared by both stylesheets since Signal S2-0) |
| vitest: `This module cannot be imported from a Client Component` | `server-only` throws outside Next | `vitest.config.ts` aliases it to its empty build |
| A date reads 5½ hours early | Formatted on Vercel (UTC) without a zone | `src/lib/format-date.ts` only (`check:dates`) |
| `drizzle-kit generate` → "Interactive prompts require a TTY" | It wants to ask whether a dropped column was renamed to a new one | Generate in two steps: the drop alone, then the additions |
| Local Postgres PANIC "could not open … pg_control: Permission denied" | Data directory under the scratchpad, whose parents' permissions get reset | Use `/var/tmp/frata-pg` (frata-verify) |
| A new definer function is callable over Supabase RPC | Postgres grants PUBLIC EXECUTE by default; drop+create resets grants | `revoke all on function … from public, anon, authenticated` every time (proof check 13) |
| A gate flags the comment explaining it | The gate matched its own documentation | Gates skip comment lines; test a new gate on its own docs |
| A count subquery returns 0 (or the wrong rows) | In a ONE-table select, drizzle prints `${table.id}` inside `sql` as a bare `"id"`; inside `(select … from other o where o.x = "id")` that is `o.id` | Write the outer column out in full: `"product_types"."id"` (`src/lib/queries/catalogue.ts`) |
| A bulk "Apply" fills only the last row | Many `onChange` calls in one event each spread the SAME stale state | Update with a function: `setD((x) => …)` |
| Phone page scrolls sideways though every table sits in `overflow-x-auto` | `sr-only` labels are `position: absolute` and escape a scroll box that is not positioned | Every scroll box is `relative overflow-x-auto` |
| React #418 "text" in production, now and then | A client component read `Date.now()`/`new Date()` while rendering; server and browser got different minutes ("just now" vs "1 min ago") | Render from `useNow()` (the page's time); `check:clock`; e2e with `page.clock.install` ahead of the server |
| An Undo toast vanishes the moment the action succeeds | The `<Toaster>` lived inside the row list or panel that `router.refresh()` removed (the tab emptied; the order left the panel's state) | The Toaster is AppShell's now, above every page (feedback F0, 2026-11-12): never mount another inside a panel or list. An ok toast's Undo therefore outlives its row, its panel and a move to another page; an error toast leaves on a page change |
| A form loses its "Saved" message right after saving | The page passed `key={version}`, so `router.refresh()` re-created the form | No `key` from data that a save changes |
| Local run tests an old build after a rebuild | `pkill -f "next start"` misses the `next-server` child; the new server hits EADDRINUSE | `pkill -f "next-server|next start"`, then check the log says Ready |
| A shop page renders on every request though it has `revalidate` | A `[param]` segment with no `generateStaticParams` is a dynamic route in Next 15 | `export const generateStaticParams = () => []` on every segment (`check:storefront-build`) |
| A scheduled drop never appears / a pre-order never ends | `unstable_cache` kept a value computed with the clock | Cache raw rows (ISO dates); run `visibility()`/`availability()` at render |
| `/s/<other shop>/x.png` reaches a shop page | The middleware matcher skipped image-looking paths | Matcher `/((?!_next/static|_next/image|fe\.js$|api/shop/e$|[0-9]{4}-[0-9]{2}/).*)` (the beacon and its ingest skip it by exact path, A·2; versioned Storefront API paths skip it on every host, V1 SA0: next.config's `apiRewrites` serve them); `routeFor` 404s `/s/` on non-shop hosts (`src/domains/tenancy/host.ts`). Next 15.5 is patched for the `x-middleware-subrequest` bypass (CVE-2025-29927) |
| Every API copy rebuilds every 30 s though the route says 3600 | An `unstable_cache` read while a cached route renders lowers the route's period to its own `revalidate` (Next 15.5) | Give a lookup a cached route reads the route's own period, and purge by tag on each change (`storefront-keys.ts`) |
| A background regeneration never wrote its bookkeeping | `after()` does not run on a background (stale-while-revalidate) regeneration | Write it inline during the render, guarded and memoised (`markKeySeen`) |
| Shop pages `private, no-store` though ISR and force-static | A MIDDLEWARE rewrite: Next matches the original path against the ISR routes | Rewrite the host in `next.config` (`shopRewrites`); root rule LAST, rules chain in order |
| A check that sends `Host:` with `fetch()` passes on the wrong page | undici drops a Host header silently | `node:http` request (`scripts/check-payload.mjs`), and assert the page names the host |
| `showModal` throws "already open" | The effect that opens a `<dialog>` depended on an `onClose` re-created each render | Open once (`[]` deps), keep the callback in a ref |
| A page with real data cannot answer 404 | `notFound()` renders `not-found.tsx`, which gets no props | Render the page with `robots: noindex` instead (archived products) |
| Local shop host in Playwright | Chromium resolves `*.frata.test` nowhere | `chromium.launch({ args: ['--host-resolver-rules=MAP *.frata.test 127.0.0.1:3077'] })`, build with `NEXT_PUBLIC_SHOP_DOMAIN=frata.test` |
| `The "string" argument must be of type string … Received an instance of Date` | A `Date` inside a drizzle `sql` template goes to postgres.js unserialised (column helpers like `eq()` are fine) | `${d.toISOString()}::timestamptz`. The rate limiter failed OPEN on this for every call until 2026-11-07 (`src/lib/db/rate-limit.ts`) |
| A Postgres error code check never matches (e.g. `55P03` lock timeout) | drizzle 0.45 wraps the driver's error; the code is on `cause` | Read `e.cause?.code ?? e.code` (`lockTimedOut` in `src/lib/orders/place.ts`) |
| Int tests pass alone and fail together | Every int test file runs at once on one Postgres: two files on proof shop A see each other's offers and locks, and many held connections run out of clients | A test that holds a shop's locks makes its own shop; hold many locks on one connection (session advisory locks) |
| An e2e flow's staff user sees "Add a passkey" or "Confirm it's you" instead of Admin | Staff passkeys (2026-11-12): Admin and support visits need a step-up on that browser session; `signedIn` seeds one only if the person is ALREADY in `platform_staff` when the context is made | Insert the `platform_staff` row before `signedIn(…)`, or call `seedStaffStepup(ctx, who)` after; `passkey: false` is for the passkey flow only |
| A route under `/admin` answers "Not here" (403) locally | The passkey route checks the console host (compared without a port) and the exact `Origin` | Call it from the console origin with the browser's own fetch; the e2e console host is `localhost` |
| A list page is slow, or a test's `goto` never reaches load | `<Link>` prefetches every row link in view: 50 rows = 50 server renders per visit | Row links (`data-row-link`) take `prefetch={false}` (orders, products, collections; 2026-11-07) |
| React error #418 (hydration) on a page with an (i) tip | A `div` popover inside a `<p>` or label: the HTML parser closes the paragraph | Popovers that sit in text are `span`s (`src/components/ui/info-tip.tsx`) |
| A dialog's safe button does not get focus | React's `autoFocus` runs at mount, and a `<dialog>`'s content mounts while it is closed | Mark it `data-autofocus`; `Dialog` focuses it after `showModal` |
| An e2e build "fails" with no reason | `execSync`'s 1 MB output buffer kills the child | `maxBuffer: 64 MB` and the error's code printed (`e2e/stack.mjs`) |
| A value put in `history.state` is gone after a save, or a `router.push` is undone | Next replaces the entry on a server action or `router.refresh()` without keeping custom state (`preserveCustomHistoryState: false`), and a `history.back()` that lands before a pending push is a traverse, which discards the push | Never push a history entry for a Console dialog: Android's Back already closes a modal `<dialog>` (a close request, `cancel`) — `src/components/ui/dialog.tsx` |
| An opacity or transform read in e2e is "wrong" now and then | It read the first frame of a 120–320 ms transition | `waitForFunction` on the value, or open the context with `reducedMotion: 'reduce'` |
| Every stored Razorpay key stops opening ("not connected") | The key-derivation salt in `src/lib/crypto/secret-box.ts` ('frata') was changed, e.g. by the rename to Frrata | Never rename it; a known-token test pins it, and `check:name` allows it by name |
| Shoppers' bags, saved checkout forms or shortcut settings vanish | A localStorage key (`frata.bag.v1` and the like) was renamed | Keys are internal: they keep the old spelling (`scripts/check-name.allow.json`) |
| After a server action the button stays on "Adding…" / "Checking with Razorpay…" for good and the page never shows the change (now and then; the action's POST returned 200 with the new tree; seen on Settings › Web address and Online payments) | Not found (Next 15.5, 2026-11-09). A `router.refresh()` started while the action's response still streams aborts it; without the refresh the action's own update still failed to commit now and then; a `useTransition` around it then never settles | On Settings › Web address: plain `pending` state (no `useTransition`), and after the action has resolved `settle(router)`, outside any transition (`src/lib/settle.ts`; since speed 1·5, 2026-11-30, it refreshes ONCE, 400 ms after the action resolved, and only if the reply's own draw never landed (lane W's lab, 2026-11-30: on Orders 1 confirm in 3 still never drew on its own): `<Drawn>` in AppShell counts each server draw; refreshes no action asked for keep their two, `refreshSettled` in `src/components/shell/drawn.tsx`; also Apps' buttons and Messages' Disconnect, and the shell's own refreshes, TenantCheck and ExpiryRefresh, since 2026-11-23, when lighter pages left the support banner up in 4 of 8 ux runs; 2026-11-11: a heavier console shell lost the race 2 runs in 3, the second refresh brought flow 52 to 6 green in 6 on a clean machine). e2e still meets it ~1 step a run there and elsewhere: an open problem, not solved. 2026-11-30 (e2e triage, 86-neel-order's note): under a `loading.tsx` the order page's own action reply never drew (the `<Drawn>` count stayed put in every logged run) and the refresh after it was lost too in 3 runs of 7 (the note stayed off the page for 40 s; a second refresh 700 ms later, or one at once, was lost the same way); with Orders' two `loading.tsx` removed the reply drew by itself in 8 runs of 8, with only the order's removed 2 of 7 still lost. The boundary is the trigger. **Fixed 2026-11-30: Orders and the order page carry no `loading.tsx`** (a merchant's own note going missing outweighs a skeleton); a page with an action whose reply must draw gets a skeleton only after e2e proves its reply still draws under it |
| An Admin page still times out after a fix is in production | The tab was opened on the earlier deploy and keeps calling the code it loaded with (runtime logs: the timeouts carry the OLD `dpl_` id, 2026-11-11) | Check the log line's deployment id before reopening a fixed bug; a hard reload moves the tab |
| A `<Submit>` button stays dimmed with the top bar running | Its action's transition never settled (the Next 15.5 problem above) | `Submit` gives the button back after 15 s and stops the bar when `pending` ends, even on a redirect to the URL already showing |
| After an action the page shows the OLD state for a while (e.g. "Closed." beside a checklist that still says open) | The action calls `revalidatePath` (which already re-renders the current page in its response) AND the component then calls `router.refresh()`: the two renders race and the stale one can land last | Rely on the action's redraw (`rerender()`, `src/lib/rerender.ts`); in place of `router.refresh()` call `settle(router)`, which refreshes only when that draw never landed (OpenShop, 2026-11-07: an e2e probe showed the DB closed and the UI open). Swept 2026-11-30 (speed 1·5): 71 console call sites; a `router.refresh()` is left only after a refusal, an action that draws nothing, or a flow of many writes (the photo matcher, the store importer); a write that follows no press passes `drawnNow()` |
| A sender's `row.tenantId` (or any camelCase field) is `undefined`; `withTenant` fails with Postgres 42601 | `db().execute(sql…)` returns rows as Postgres names the columns (`tenant_id`), whatever type it is cast to | Map raw rows explicitly: `claimDue` returns `fromRaw(r)` (`src/lib/outbox/index.ts`; found by e2e 66-video, 2026-11-09 — every outbox sender had it) |
| `permission denied for table` on an insert the role should be allowed | A column-level grant (`grant insert (a, b, c)`), and drizzle's insert names EVERY column, as `DEFAULT` — Postgres checks those too | Insert with `sql` naming only the granted columns (`startVideo`, `src/lib/queries/videos.ts`) |
| A muted loop never plays in e2e | The suite's contexts use `reducedMotion: 'reduce'`, and the loop player rightly stays still then | Open that flow's context with `reducedMotion: 'no-preference'` (`e2e/flows/66-video.mjs`) |
| `signup › TR1·7` fails: "Take 7 more days" never detaches, banner still says "6 days left" (`app_trial_extend`, `takeMoreDays`) | Open (release-agent, 2026-11-22): reproduced 4/5 isolated reruns against plain `main` (no drizzle change nearby); not this session's e2e Postgres holding a lock (checked `pg_stat_activity`) — root cause not yet found | Owner accepted it for now (2026-11-22) and this release went ahead with it unresolved; before trusting `signup` green again, rerun `npm run e2e -- --only signup` a few more times and, if it keeps failing, read `app_trial_extend` (`drizzle/0063_trials_access.sql`) and `takeMoreDays`'s caller against current `main` |

## A cached page's redirect loses the shopper's query (SA1b, 2026-11-16)
A shop page is an ISR copy (`force-static`): it never sees the URL's query, so a `redirect()` in it would send
`?utm_source=instagram&code=RIYA` nowhere, and every Instagram link would land on the brand's site untagged. Moving a
shopper whose link carries tags is done in the browser (`MovedTo` for old names; `siteMoveScript`, an inline head script
built from `siteMove`'s own source text, for the brand's website; the same script patches `history.pushState` and
listens for `popstate`, since a soft navigation never runs a head script again). The rejected alternative, a host lookup in the middleware, is a paid run on every CDN hit.

## e2e: a console baseline fails the day after it was taken (2026-11-11)
The console home baseline (`e2e/baselines/console-home-desktop.png`, flow 05 shop-look) includes the date line
("Tuesday 10 November"), so it differs by ~650 pixels on any other day. The diff image shows only the date in red. It is
not a regression: mask the date in that shot or freeze the clock for flow 05 when next touching it. The same full run
saw flow 46 messages stop at "Connecting…" twice at different steps, then pass 10/10 alone: the same class as the
open action-commit flake above.

## Build: "An error occurred in `next/font`. TypeError: Cannot read properties of null (reading '1')" (2026-11-11)
`next/font/google` fetched Google's stylesheet and files during every build; an answer it could not parse failed the
build at random (the same commit `964fdc0` built READY once and ERROR once on Vercel; local builds failed the same way).
Every face is now self-hosted in `src/components/fonts/<face>/` (OFL 1.1, from Fontsource 5.3.0) and loaded with
`next/font/local`, except a shop's eight theme faces, which are `store-fonts.css` written by `npm run build:store-fonts`
(next/font's own loader; no JS object on shop pages; page weight 2026-11-23): change a face in that script and regenerate; `check:fonts` refuses the Google loader. A face outside latin (₹ is U+20B9, latin-ext) needs its own
latin-ext file with a `unicode-range` declaration: Inter's two faces meet in `--font-inter` (`src/app/base.css`).

## e2e: a beacon sent while the page unloads never arrives (2026-11-11)
**Symptom.** `public/fe.js` sends its queue on `pagehide`. In the e2e browser, the beacon of a page left by a full
navigation never reaches `/api/shop/e`, though `pagehide` and `visibilitychange` both fire (checked with a
sessionStorage flag). A keepalive `fetch` from the same handler is lost too. A hand-dispatched `pagehide` sends at once.
**Why.** Headless Chromium in this sandbox, with host-resolver rules, doesn't deliver requests made while a document
unloads. Real phones do: web-vitals and GA rely on it.
**Do.** In a flow, hide the tab before a full navigation (`visibilityState` → hidden, then dispatch
`visibilitychange`), as `e2e/flows/72-traffic.mjs` does. Check the unload send by hand on a phone, never by turning the
beacon into per-event requests.

## The first shop page after a quiet spell fails on the database (2026-12-01)
**Symptom.** A shop home or the marketing home fails once after a quiet spell, often with a dozen errors from one
request: `write CONNECTION_CLOSED …pooler.supabase.com:6543`, `TypeError: Cannot read properties of null (reading
'write')`, `terminating connection due to idle-in-transaction timeout` (25P03), mostly under "revalidating cache with
key". The next request is fine.
**Why.** Vercel paused the instance with the main pool's sockets still open. Supavisor and Postgres closed them long
ago (25P03 is the FATAL the server sent while the instance slept, read on waking). postgres-js does not know until it
writes, so the first queries after waking land on dead connections.
**Fix.** `db()` (and the visits pool) drains the old pool and opens a fresh one once it has been silent past
`STALE_AFTER_MS` (idle timeout + 5 s; `STALE_BUSY_MS` 90 s while a slot is held, so live work is never dropped):
`idleWatch` in `src/lib/db/one-per-connection.ts`, logged `[db] pool silent N s`. Proof: a proxy that freezes the
sockets (`src/lib/db/__tests__/idle-pool.int.test.ts`) hangs a query without the guard. Do not shorten the busy bar
under the roles' timeouts (20 s statement, 30 s idle in transaction).
**Second half (2026-12-02).** The guard cannot save work already queued when the instance paused: a shop home starts
about ten background refreshes of its cached reads, they queue for the pool's slots, and `attachDatabasePool` held the
function only 20 s past the last query SENT. They woke hours later, errors logged under the next request ("revalidating
cache with key", a statement timeout on `set_config`). `onePerConnection`'s `keepAlive` hands each query's and
transaction's whole life, its wait for a slot included, to Vercel's `waitUntil` (`keepAlive` in src/lib/db/index.ts),
capped at 25 s (`HOLD_CAP_MS`) so a query lost on a dead socket cannot keep an instance billed to maxDuration.

## Admin pages hang until Vercel's 60 s limit, "sometimes it works" (root cause 2026-11-11)
**Symptom.** Admin pages (Merchants, Themes, Plans, Partners, Infrastructure) time out with "Task timed out after 60
seconds" and log nothing else. They come in bursts, across many deployments, and one fresh try may work.
**Evidence.**
- Each timeout matches, to the millisecond, a Supavisor line "Client socket closed while state was idle": the
  connection was healthy and idle the whole minute, and the request never sent a query.
- Auth answered (`/auth/v1/user` 200 at the request's start).
- Supavisor logs "Terminate received from client" 5 s after each Admin connect: the Admin pool's `idle_timeout: 5`.
**Why.** A postgres-js pool kept across requests, on Admin's traffic (a few clicks seconds apart, then a pause): a new
query lands on a connection as its idle close fires, or on one left open across an instance pause, and is never sent
(Supabase KB "hanging queries in Serverless Functions").
**Fix.**
- `src/lib/db/admin.ts` opens one connection per request (React `cache`) and `after()` ends it.
- `adminHealth` has a 4 s deadline.
- The main pool's first query of each request (`accessFor`) runs under `withFreshPool`: 3 s after its query is
  granted a slot (`slotWatch`), or 15 s still queued, the pool is recycled and the query retried once. The old pool
  drains for 30 s (never killed: ending it in 1 s destroyed healthy transactions, speed X1 2026-11-29), and an instance
  recycles at most once every 30 s.
**Don't.** Don't lengthen `maxDuration` or add retries around whole pages: the query never left, so waiting longer
doesn't help.
