# Speed audit: signed-in surfaces (Console, Admin, partner workspace, customizer), read from the code

Date 2026-11-29 · branch `claude/youthful-cannon-llzwp3` at 7c9f20e · method: reading code only (no build, no server, no
Postgres; the lab agent is measuring in parallel). Every count below is from the code at file:line. A time marked
"unmeasured" was not measured here and needs the lab numbers.

## Verdict: OVER BUDGET on the click path (likely; the lab must time it)

The budget is "Console page < 1 s p95" (speed.md). Its time is unmeasured here. What the code proves: before a signed-in
page sends its first byte it waits for **2 Supabase Auth requests in a row (3 for staff and partners)**, then the access
query, then the page's reads, which run in 1 to 5 stages one after another. Nothing is prefetched, and there is no loading
boundary. So the old screen stays up, unchanged, until the whole new page has been rendered on the server. Every write
that revalidates renders the whole console tree again (layout and page) inside its own response, and the 110
`router.refresh()` and 49 `settle()` calls add one or two more full renders on top.

| Budget | Measured / counted |
|---|---|
| Console page < 1 s p95 | unmeasured. Counted per soft navigation: 2 Auth requests + 1 access query + 1 to 5 stages of page reads in series (table in § 3) |
| Click shows a response at once | No. 2 `loading.tsx` in 96 signed-in pages (console 50, Admin 32, partner 11, customizer 1, preview 2). Prefetch is skipped for every route without one. `staleTimes.dynamic` = 0 (Next default, not overridden) |
| A page opens one `withTenant` (P8) | Home 11 tx (owner, store open), Settings 8 to 9, product editor 5, Orders 4 + layout 6. Layout opens 6 tx on every full render, refresh and action re-render |
| Query < 100 ms, no seq scan | unmeasured (no Postgres) |
| First-load JS ≤ 150 kB | not built here. Plan 2026-11-23 measured the product editor at 176.0 and Content at 155.8, both over 150 (proposed row P2, not ruled, so still a finding) |

## 1. Perceived latency on click

**F1 HIGH: no loading boundary, so every click waits for the whole server render with the old screen up.**
- What the code says:
  - Only two exist: `src/app/(console)/console/analytics/loading.tsx` and `settings/billing/loading.tsx`. There are none
    in Admin, the partner workspace or the customizer.
  - Next 15.5.29 cuts a prefetch short when no `loading` sits in the tree
    (`node_modules/next/dist/server/app-render/walk-tree-with-flight-router-state.js:46-64`). So nav links prefetch
    nothing usable.
  - A click fetches the full RSC payload. React holds the old UI inside the transition until the new page's tree is
    complete. The only feedback is the 2 px bar, which appears after 150 ms (`src/components/shell/nav-progress.tsx:35`).
  - `next.config.ts` sets no `experimental.staleTimes`, and Next's default `dynamic` is 0
    (`node_modules/next/dist/server/config-shared.js:202`). Going back to a page you just saw by a link is a full server
    round trip again; only browser Back/Forward reuses the cache.
- Conflict to settle first: `frata-design-language/SKILL.md:197` forbids `loading.tsx` in the console (Ekatan: "it
  made search-param navigation commit nothing in production"), and `reference/states.md:12` calls the two existing ones
  a finding.
- Fix, for the owner and design-language to decide:
  - (a) A `loading.tsx` per page segment with the page's skeleton. A shared layout is not rendered again in a prefetch
    from inside the console, so a prefetch costs one middleware run and a static fallback. The click then commits the URL
    and the skeleton with no wait. Re-prove the Ekatan failure on Next 15.5 with an e2e search-param flow first.
  - (b) `experimental.staleTimes: { dynamic: 30 }`. A page revisited within 30 s shows at once. A server action that
    revalidates already clears the router cache, so a person's own writes still show.
  - (c) Where loading.tsx stays banned: move `requireMember` and the reads into a child component under a page-level
    `<Suspense fallback={skeleton}>`. A new boundary shows its fallback inside a transition, so the URL commits once the
    layout's shell streams.
- Expected gain: with (a), the time from click to a visible change goes from the full server time to about one frame.
  With (b), a revisit within 30 s skips the server.

**F2 MED: prefetches that fetch nothing still cost a middleware run and a Supabase Auth request each.**
- Count of default-prefetch links:
  - The console nav renders 15 to 17 `<Link>` with default prefetch (`src/components/shell/nav.tsx:44,134,152`).
  - Several row lists also prefetch every row: Customers 50 rows (`customers/page.tsx:92`), Admin › Merchants 50
    (`admin/merchants/page.tsx:69`), plus `admin/offers/page.tsx:30`, `admin/staff/page.tsx:61`,
    `admin/billing/page.tsx:121,134`, `admin/costs/page.tsx:113`, `costs/_components/overview.tsx:56`,
    `payments-view.tsx:37` and `cashflow/_components/movements-view.tsx:41`. `data-table.tsx:6` says row links must
    carry `prefetch={false}`; these don't.
- Cost of each prefetch: one function invocation, plus a middleware `getClaims()`, which is a Supabase Auth request
  (see F3). It returns no data (F1).
- Fix: `prefetch={false}` on the rows listed. In `src/middleware.ts:47`, skip `updateSession` when the request carries
  `next-router-prefetch` (its answer only decides a redirect, and the page checks again). Or adopt F1(a), so the
  prefetches are worth what they cost.
- Expected gain: about 15 to 65 fewer Auth requests and invocations per page load on the pages named.

**F14 MED: after a confirm, the orders queue locks the next one until the full revalidation render returns.**
- `queue.tsx:91-96` sets `busy` until `confirmOrder` resolves. A second confirm gets "Still saving the last change…"
  (`queue.tsx:88`).
- Next runs server actions one at a time per client anyway (`api/console/tenant/route.ts:9` notes it). Each confirm's
  response renders the layout and the Orders page again (F9).
- The optimistic "Confirmed" mark is good; the next key press is not.
- Fix: drop `revalidatePath('/console','layout')` from the queue's single-order actions and move the pill on the client
  (or tag only the counts); queue the next confirm instead of refusing it.
- Gain: one confirm per action round trip instead of one per full render.

**F15 LOW: TenantCheck sends an extra request on every move, for staff and anyone with more than one place.**
- `tenant-check.tsx:15` fetches `/api/console/tenant` on each path change. That request runs middleware Auth, `getUser`,
  `getClaims` (when a cookie is present) and `app_access_for` (`api/console/tenant/route.ts:17`).
- Fix: carry the tenant id in a response header of the navigation, or check only on `visibilitychange`.

## 2. The critical path before the first byte

**F3 HIGH: two Supabase Auth requests in a row on every signed-in request, three for staff and partners.**
- Step by step:
  1. Middleware `updateSession` → `getClaims()` (`src/lib/supabase/middleware.ts:35`). With a symmetric (HS256) key,
     auth-js falls back to `getUser()`, a network request
     (`node_modules/@supabase/auth-js/dist/main/GoTrueClient.js:5599-5607`).
  2. The project is on the legacy secret. `docs/plans/2026-11-24-v3b-first.md:217` lists asymmetric keys as an optional
     owner step not yet done ("with the legacy secret, getClaims asks Supabase"); `session.ts:38-39` says the same. Not
     checked on the live project.
  3. The render: `currentStore` → `verifiedUser` → `getUser()` (`src/lib/auth/session.ts:31-35`), a second Auth
     request.
  4. With a staff or partner cookie: `accessOf` → `staffProof` / `partnerProof` → `sessionIdOf` → `getClaims()`
     (`session.ts:57-62`). With HS256 that is a third Auth request, in series before `app_access_for`
     (`session.ts:85-88`).
  5. Then `app_access_for` (`src/lib/db/platform.ts:105`): one DB round trip.
- P7 from the 2026-11-08 review is marked "Fixed: middleware getClaims". With a symmetric key that fix saves nothing.
  P7 is not met.
- Fix, step 1 (owner): switch Supabase to asymmetric signing keys (ES256). Middleware and `sessionIdOf` then verify
  locally against the cached JWKS. Saves 1 Auth request per request (2 for staff and partners).
- Fix, step 2 (needs security-reviewer): replace `getUser()` in `verifiedUser` with verified claims, plus a liveness
  check of `session_id` inside `app_access_for`. The query already runs, and the Studio poll uses this shape
  (`withClaimsOnly`, `session.ts:53`; bind checks `auth.sessions`).
- Gain: 0 Auth requests per page. Expected to be the largest single cut in TTFB; time each Auth request in the lab.

**F4 MED: database connections are dropped between clicks.**
- The app pool uses `idle_timeout: 20` (`src/lib/db/index.ts:32`). Admin uses `max: 2, idle_timeout: 5`
  (`src/lib/db/admin.ts:31`).
- A merchant who reads a page for more than 20 s, or staff for more than 5 s, pays a new TCP + TLS + SCRAM handshake to
  Supavisor on the next click. Console Home opens up to 9 transactions at once (§ 3), so up to 9 new connections.
- P12's reason for the 20 s (Supavisor client slots) still stands. Fix: measure connect time; consider 60 s for the app
  pool and 30 s for Admin, inside the slot arithmetic in the comment at `index.ts:27-28`.

**F5 LOW (fact): signed-in pages are always dynamic.** The CSP nonce (`middleware.ts:39-46`) makes every signed-in page
dynamic, along with `force-dynamic` in the layouts. That is accepted by design (S3). It is why F1 and F3 decide the
click time: nothing can be served from a cache.

Round trips in series before the page's own reads, per soft navigation:

| Who | Auth requests | DB before page reads | Source |
|---|---|---|---|
| Merchant | 2 (middleware, `getUser`) | 1 (`app_access_for`) | `middleware.ts:35`, `session.ts:33`, `platform.ts:105` |
| Partner in the workspace | 3 | 2 in series (`myPartner`, then `app_access_for`) | `require-partner.ts:28-35` |
| Staff in Admin | 3 | 2, then the layout's gather (F6) | `require-staff.ts`, `admin/layout.tsx:66,76` |

A full load, a refresh, or an action's re-render also runs the console layout: `shopModules` (one transaction), awaited
before AppShell at `console/layout.tsx:133,141`. `shopBrand` comes from the cache when warm.

## 3. The most-used pages, statements in order

**F6 HIGH: the Admin layout holds every Admin page until 14 nav-count reads have run one at a time (up to 1.5 s).**
- Order of work in `admin/layout.tsx`:
  - `:44` `requireStaff`.
  - `:66` `adminHealth`: a `select 1` on Admin's pool, on every page.
  - `:76` awaits `todayCounts` before rendering AppShell.
- `todayCounts` races `todayItems` against 1.5 s (`src/lib/admin/today.ts:160-166`). `gather` reads up to 14 sources
  strictly one after another (`today.ts:143-156`; `domains/admin/today.ts:21-35`, 14 kinds).
- So every Admin click pays the sum of up to 14 reads, capped at 1.5 s. Admin home and Merchants then wait for the whole
  gather, up to 4 s (`today.ts:143`; `admin/page.tsx:28`, `admin/merchants/page.tsx:34`).
- Fix:
  - Stream the counts the way the console does: a `<Suspense fallback={null}>` NavCount around `todayCounts`.
  - Drop the per-page `select 1`: `adminHealth` can run only when a real read fails.
  - Put Admin home's list behind Suspense with a skeleton.
- Gain: Admin TTFB loses the whole gather, up to 1.5 s on every page.

**F7 HIGH: Settings runs 5 stages of reads in series.**
- Order of reads in `settings/page.tsx`:
  1. `:45` `shopWithSettings` (tx).
  2. `:50` four in parallel: `paymentStatusFor`, `planLine`, `shopModules`, `policyOverrides`. That is 4 tx, and
     `shopModules` repeats the layout's read (F10).
  3. `:57` `mainHostFor` (tx).
  4. `:62` `liveNamesFor` (tx, only when live).
  5. `:80` `shipCostsSeenBy` (tx).
- Stages 3 and 5 need only the slug and the role, both known after stage 1. Stage 4 needs `pay`.
- Fix: one `withTenant` with `Promise.all` (`shipCostsIn`, `mainDomainIn`, `paymentStatus` and `policyOverrides` all
  have `*In(tx)` forms), then `liveNames` inside the same transaction.
- Gain: 5 stages become 2, and 8 to 9 tx become 1 or 2.

**F8 MED: Home runs 3 stages and 11 transactions.**
- Order of reads in `console/page.tsx`:
  1. `:44` `setupFor`: 3 separate `withTenant` in parallel (`queries/settings.ts:69`: `shopWithSettings`,
     `activeProductCount`, `paymentStatusFor`).
  2. Then `mainHostFor`, another tx in series (`settings.ts:71`).
  3. `:48` `todaySummary` (tx) in parallel with `shareFor`. `shareFor` chains 3 cache reads
     (`seo/share.ts:28-43`), including `shopCatalogue`, an entry of up to 880 kB, just to draw a card.
- The layout adds 6 tx for an owner: `shopModules`, `navCounts`, `billingBanner`, `shopTrial`, `shopPauseFor`,
  `failingMainFor` (`console/layout.tsx:133,113-115`; `_components/billing-banner.tsx:13`, `domain-banner.tsx:12`).
- Up to 9 tx are open at once against a pool of 10 (`index.ts:32`). `onePerConnection` holds one slot per tx
  (`one-per-connection.ts:47-51`), so two Home views on one instance queue.
- `queueCountsWith` sends its 3 counts one after another (`queries/orders.ts:90-94`).
- Fix:
  - `setupFor` in one tx, with `mainDomainIn` inside it.
  - `shareFor`'s card behind Suspense, or read when the sheet opens (rule O2a, speed.md:91).
  - The four banner reads as one `withTenant` (`bannersIn(tx)`).
- Gain: 11 tx become about 5.

**F9 HIGH: writes re-render the whole console, sometimes two or three times.**
- 36 calls are `revalidatePath('/console','layout')`, among them every order action (`orders/actions.ts:51,228`) and
  `edit-actions.ts` ×4 (all files: `apps/actions.ts`, `settings/*`, `domain-actions.ts` ×8, …).
- In Next 15 any revalidate inside an action makes the action's response render the current route again. For an Orders
  confirm that is about 3 Auth requests (middleware, the action's `requireMember`, the re-render's `currentStore`; React
  `cache` is not shared between them, `session.ts:17-19`), 2 `app_access_for` and about 11 tx.
- The order page then also calls `router.refresh()` after a successful action (`order-actions.tsx:87`, and `:83` on
  failure). That is a second full render. frata-gotchas row 73 counts 24 such double-render sites.
- `ActionForm` calls `settle(router)` by default (`components/ui/action-form.tsx:108`, used in 20 files): two more full
  renders, 700 ms apart (`lib/settle.ts`).
- Fix:
  - Drop `router.refresh()` where the action already revalidates (row 73's own fix).
  - In `ActionForm`, settle only when the action did not revalidate (return a flag).
  - Narrow `'/console','layout'` to the page that changed.
  - Make the nav pill's count a client value, or its own tagged read.
- Gain: one write costs 1 server render instead of 2 or 3.

**F10 MED: `shopModules` is read twice on a page.** Its `cache` key includes `at` (`queries/modules.ts:57`). The layout
passes its own `now.toISOString()` (`console/layout.tsx:133`), and the product editor (`products/[handle]/page.tsx:87`),
Settings (`settings/page.tsx:53`), `settings/[section]/page.tsx:59,61` and `settings/people/page.tsx:31` pass their own
`new Date()`. The keys never match, so each of those pages runs the same 4 reads in a second tx. Fix: key on the tenant
plus the minute, or take `now` from one per-request `cache(() => new Date())`. Gain: 1 tx on 5 pages.

**F11 MED: the product editor reads in 3 stages.**
- Order of reads in `products/[handle]/page.tsx`:
  1. `:53` `productIdByHandle` (tx).
  2. `:58` `productForEdit` (tx). Inside it, the product, then 10 reads in parallel, then the shop row in series
     (`queries/catalogue.ts:184`; it doesn't depend on the product).
  3. `:84` five reads in parallel: `productVideoOf` tx, a second `shopModules` tx (F10), `mainHostFor` tx, and
     `shareFor`, which loads the whole `shopCatalogue` entry to find one product (`seo/share.ts:30-32`).
- Fix: look up by handle inside `productForEdit`'s tx, put the shop row in its `Promise.all`, fold video and the main
  domain into the same tx, and put Share behind Suspense.
- Gain: 3 stages and 5 tx become 1 stage and about 2 tx.

**F12 MED: Orders is cheaper but still 4 tx, and its rows depend on a savepoint in series.**
- `orders/page.tsx:46` opens `queueCounts`, `ordersPage`, `countOrders` and `savedViewsFor`, each its own tx, plus
  `viewCounts` streamed. The header calls this deliberate (N1c).
- Inside `ordersPage` the risk read runs after the list (`orders.ts:113-117`). That one is needed.
- `:56` runs a second `ordersPage` when the page is past the end (rare).
- Its share of the layout's 6 tx and F3 is the larger cost.

**F13 MED: the order page's risk read opens a second tx after the first.**
- `queries/order-detail.ts:89` runs `riskFactsFor` after `withTenant` closes, as a new tx in series. Then
  `orders/[number]/page.tsx:103` reads `shopSettingsFor` in series for the pay link.
- Fix: run risk as a savepoint inside the detail tx, the way `ordersPage` does, and start the pay-link read together
  with `orderDetail`.
- Gain: 2 stages fewer.

**F16 MED: the partner workspace reads `myPartner`, then access, in series.**
- `require-partner.ts:28-35`: `getUser`, then `myPartner`, then `accessOf` and `partnerProof` together. `accessOf`
  needs only the user id.
- A partner opening a client's console adds `requirePartner` then `partnerClients` (all clients, to find one) in series
  in the console layout (`console/layout.tsx:110-112`).
- Fix: run `myPartner` alongside `accessOf`, and give the console layout a one-client read.

**F17 LOW: the customizer sends 123 SVG icons on every render.**
- `customize/page.tsx`: 3 libraries × 41 names of server-drawn SVG (`site-facts.ts:42`, `icons/names.ts:2`), plus every
  design's thumbnail, go into the RSC payload on every render. Bytes unmeasured.
- Themes are retiring (ADR-0014), so LOW. Autosave does not revalidate, which is good.

**F18 LOW: Offers re-reads everything to switch a tab.** The `?tab=` links re-read `listOffers` and `offerStats`
(30-day aggregates) only to filter rows the page already has (`offers/page.tsx:24-29`). Customers' `?id=` quick look
re-reads the whole list page with it (`customers/page.tsx:47-50,92`). Fix: switch tabs on the client, and fetch the
quick look on its own.

**F19 LOW: Make a link's targets load with the Analytics page.** `analytics/page.tsx:66` sends up to 200 products and
100 collections to the client for a popup (`queries/analytics.ts:246-247`). Rule O2a says read on open.

**F20 LOW: Preview store reads in 4 stages.** `preview/[[...path]]/page.tsx:32-38`: `previewShop`, then
look / src / content, then catalogue, then the page.

The customizer and Inbox: there is no Inbox page. The nearest is `apps/communication` (2 reads in parallel, fine).

## 4. Client side

- **F21 LOW: the product editor re-renders the whole editor on every key press.**
  - One `useState` draft at the root (`product-editor.tsx:90`), and no `memo` in `products/_components`.
  - Each key press re-renders the whole editor, the variant grid included (up to 100 variants × about 11 inputs,
    `domains/catalogue/variants.ts:15`).
  - It also runs `JSON.stringify` over every field and every cell (`product-editor.tsx:222-226`).
  - Fix: `memo` on `VariantGrid` and the panels, and compare cells by reference.
- **F22 LOW: Products search renders the whole page per pause.** `LiveSearchField` does a `router.replace` 250 ms after
  typing stops (`live-search-field.tsx:30,35`), so each pause is a full RSC render of the products page (F3 included).
  Orders already uses a rows GET with abort (`orders-list.tsx:58,71`). Do the same for products.
- Lists are paged at 50 (`PRODUCTS_PAGE`, `ORDERS_PAGE`, `CUSTOMERS_PAGE`, Admin `PAGE_SIZE`). Virtualization is not
  needed.

## 5. Server actions

- **F23 HIGH: bulk order actions repeat the full auth check for every order, one order at a time.**
  - `confirmMany` calls `requireMember`, then `confirmOrder(id)` in a `for … await` loop (`orders/actions.ts:165-171`).
    Each one runs `asMember`, then `requireMember` again. `holdMany` (`:188`) and `deliverMany` (`:246`) work the same
    way.
  - React `cache` does not dedupe in an action (`session.ts:17-19`), and `oncePerCall` is used only by Studio.
  - So 25 orders cost 26 `getUser` (+26 `getClaims` for staff and partners), 26 `app_access_for` and 25 tx, in series,
    plus 25 `revalidatePath`.
  - Fix: wrap the bulk action in `oncePerCall`, or read auth once and run all orders in one `asMember` tx with a
    savepoint each.
  - Gain: 26 Auth requests become 1.
- **F24 MED: a product save purges the whole catalogue, drafts included.**
  - `products/actions.ts:173` calls `refreshShop(tenantId, 'catalogue')` on every save, drafts included. Shoppers never
    see a draft.
  - That is 17 catalogue purges and 23 whole-shop purges across console writes. A merchant editing stock during a drop
    keeps the shop uncached.
  - Fix: purge only when a live product changed, and use the product tag (`catalogue:product`) when the list projection
    didn't change.
- **F25 LOW: the product save sends about 20 statements one after another** (`products/actions.ts:90-170`). Fine
  inside 1 s; worth a look while F24 is being fixed.

## Previous review (P1–P15)

- P7 is not met (F3).
- P8 is partly undone (F7, F8, F11; one `withTenant` per page holds nowhere in the console).
- P12's timeouts cost reconnects (F4).

## Accepted (docs/decisions/accepted-findings.md)

- Rows 1 to 4: outside this scope (tokens, offers, the bag link, cookies). Not raised.
- Proposed P2 (pins over 150 kB) is not ruled, so it still stands as a finding: product editor 176.0 kB and Content
  155.8 kB (plan 2026-11-23, measured; the lab must re-measure).
- Proposed P3: not applicable.
