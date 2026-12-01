# Storefront speed audit (code reading only, 2026-11-29)

Scope: shopper-facing paths. No build, server or Postgres run. Every number below is a COUNT from the code or says "unmeasured".
Accepted (docs/decisions/accepted-findings.md): rows 1-4 and P1-P3 are security or process rows; none covers a speed finding here, so nothing is skipped.

## Verdict
Server and cache design are sound: all 10 shop page files export revalidate=60, the layout forces static, every exported loader is `cache(unstable_cache)` (storefront.ts:52), no array args, no cached loader inside withTenant (quoteData reads collectionMembers after its tx, checkout.ts:159), beacon and /fe.js skip middleware. P3, P4, P6, P8, P11, P12, P15 hold. The gaps are on the CLIENT tap path and in two cross-origin/third-party loads. No lab proof of OVER BUDGET; the tap findings are structural (a network round trip sits between a tap and its feedback).

## Route table by reading
- Static/ISR: /, /products, /products/page/N, /products/[handle], /collections/[handle](/page/N), /pages/[handle], /bag, /cart, /checkout, /orders, /email/drops, /policies/[page], [...rest]. All revalidate=60 (page.tsx line ~10-19 each). Nothing reads cookies/headers/searchParams under src/app/s (grep), only /ek/continue does (dynamic by design).
- Dynamic by design: og (force-dynamic but `public, s-maxage=86400`, hash-named), icon (same), sitemap.xml and robots.txt (`s-maxage=300, swr=60`).
- Storefront API: live tree `k/` = ISR revalidate 3600 (13 routes), CDN HIT costs 0 statements and no auth work; search = dynamic `public, s-maxage=60`; `t/` and `h/` trees and previews `private, no-store` (uncached key read + 1-3 limiter UPSERTs each).
- Middleware matcher skips _next/static, fe.js, api/shop/e, versioned API paths, docs. It still runs on every shop HTML/RSC/API request (shop branch just calls next()).

## HIGH

### H1. No preconnect to the photo origin; photos are a second origin on the LCP path
- photo.tsx:24-25, product photos are `https://<store>.public.blob.vercel-storage.com/...` (sizes.ts storeHost). `grep preconnect|dns-prefetch|preload(|Link:` across src, next.config.ts, vercel.json = 0 hits.
- A cold shopper (Instagram in-app browser, mobile) pays DNS + TCP + TLS (3 RTT unmeasured, typically 150-400 ms on 4G) before the LCP image starts. fetchpriority=high is set correctly (photo.tsx:25), but it cannot start before the connection.
- Fix: `import { preconnect } from 'react-dom'; preconnect('https://'+storeHost(BLOB_STORE_ID))` in ShopShell (server component), or one `Link: <...>; rel=preconnect` header from next.config headers for shop paths. Files are `cacheControlMaxAge: 31536000` already (upload route.ts:49), good.
- Gain: 1-3 RTT off LCP on every cold visit (estimate; measure with WebPageTest).

### H2. Razorpay is fetched only AFTER the order is placed
- checkout.tsx:236 `await import('./checkout-pay')` then checkout-pay.ts:10-18 injects https://checkout.razorpay.com/v1/checkout.js. Nothing preconnects or preloads it (grep).
- Prepaid tap path today: POST /api/shop/orders (4 limiter round trips + ~22-statement tx + 2 more txs + Razorpay createOrder HTTP, place.ts:263-309) -> response -> chunk fetch -> third-party DNS+TLS+script -> open sheet. Script fetch is fully serial behind the server work.
- Fix: when the shopper picks "Pay online" (choose('prepaid'), checkout.tsx ~line 150) or on idle after mount: `preconnect('https://checkout.razorpay.com')`, inject the script tag with async, and `void import('./checkout-pay')`. openRazorpay already returns at once if window.Razorpay exists (checkout-pay.ts:11).
- Gain: removes the script's DNS+TLS+download (unmeasured; 1 RTT chunk + 3 RTT origin + transfer) from the post-place wait. Biggest single prepaid tap win.

### H3. First "Place order" tap shows nothing until a lazy chunk loads
- checkout.tsx:171 `await check()` (check() = `await import('./checkout-place')`, line 160), then another await import at :172, and only then `setBusy(true)` (:173). Offers/Stepper/Summary chunks are prefetched (lines 47-52, 3 s timer), checkout-place and checkout-pay are not.
- On a cold connection the button is dead for 1 RTT plus transfer (unmeasured, ~80-300 ms on 4G), more on a lost chunk.
- Fix: `const loadPlace = chunk(() => import('./checkout-place'))` fired on mount/idle (as summary is at :47); call `setBusy(true)` before any await in place().

### H4. Bag drawer and +/- wait for the server quote; nothing is optimistic
- bag-contents.tsx:40 draws lines only from `q?.lines` (server); until the POST returns the drawer says "Pricing your bag…" (bag.tsx:77). Quantity taps call bag.set (local) but the number on screen and the total come from the next quote (bag-quote.tsx:29, one POST per bag change, no debounce, stale answers dropped by `seq` but still served).
- The quote is limiter UPSERT (rate-limit.ts:235) + requireShop + withTenant (BEGIN, set_config, 5 pipelined reads, COMMIT) = about 5 sequential round trips (shop-api.ts:25, checkout.ts:154). The quote only starts when the drawer is mounted (BagContents mounts on open, bag.tsx:77), not when the item is added.
- Add to bag itself is local (buy-box.tsx:93) and the variant picker is local (buy-box.tsx:73-77): good.
- Fix: (a) seed the new line from data the PDP already holds (title, option values, price, photo base) so the drawer paints the line at tap time; (b) update qty/price locally (unit price x qty) and let the quote correct it; (c) debounce quote 150 ms and start it at `bag.add` time; (d) `router.prefetch(checkoutHref)` / a `<link rel=prefetch>` once the bag is non-empty: the Checkout button does `window.location.href` (bag.tsx:86), a full navigation to a page nothing prefetched.
- Gain: drawer and +/- respond in 0 ms instead of RTT + ~5 server round trips.

## MED

### M1. A sell-out purges the whole catalogue scope: every page goes cold
- storefront.ts:54: 'catalogue' scope tags `shop:<t>:catalogue`, shared by catalogue, announcement bar, handles, collection-members, best sellers and EVERY product row (scope 'catalogue:product' also carries the catalogue tag). place.ts:227, payment.ts:128/165/182/213/257/354 call refreshSoldOut on the LAST PIECE OF ONE VARIANT. Throttle holds it to one purge per shop per 30 s plus one trailer (refresh.ts:34-77), so a flash drop = up to 2 whole-shop cold starts a minute. Next 15.5 revalidateTag expires immediately, so the next visitor to each page waits for a full render (cold budget: ≤12 statements; catalogue entry up to 880 kB at 600 products).
- Fix: when a variant sells out but the product keeps other available variants, call refreshProduct(handle) (refresh.ts:~112) only; purge the catalogue only when the product itself becomes unavailable (a card changes). Needs the variant->product handle, already in `rows`.
- Gain: at a drop of one hot size, home, listings and the other products stay HIT.

### M2. Prepaid server path does 2 extra transactions around the Razorpay call
- place.ts:263-309 startPayment: tx A (order, keysFor, checkoutShop), HTTP createOrder, tx B (update + re-select). The data is all known inside the placement tx (shop name, keys). Fold the read into the placement tx (checkoutShop is already read there, place.ts:129) and drop the re-select in tx B (use returning). Saves 2 of the 3 withTenant (about 10 round trips); the Razorpay HTTP stays (ADR-0006 amendment).
- Also orders/route.ts:42-50: IP limiter (shopRequest), email-shop, email-global and phone limiter are 3-4 SEQUENTIAL autocommit writes before placeOrder. Email pair and phone limiter are independent: Promise.all them (fail-closed semantics unchanged). Saves 2-3 round trips on every order.

### M3. Payment confirmation: 4 sequential transactions before the shopper is redirected
- pay/route.ts:36-37 + payment.ts confirmPayment: tx (order+keys), storeRazorpayEvent (tx), withSlot tx (markPaid, takes a slot and up to 2 s lock wait at a drop), then processEvents (another pass). The shopper sits on the Razorpay close until all return, then a full page load of /orders, then a POST view (order-view.tsx:92) = waterfall.
- Fix: once the signed event is stored (durable, payment.ts ~120), answer ok and apply markPaid/processEvents in `after()`; the order page already says "Payment received · confirming" (paymentWaiting). Also hand the page its first view in the redirect state so it need not wait for the view POST.

### M4. Hot-row lock span inside placeOrder
- variantRows(lock:true) at place.ts:150 locks stock rows, and the tenant_counters upsert at :166 takes the shop-wide order-number row; both are held to COMMIT. Statements after the counter: unitCosts, insert orders, linkCustomer, linkPlacedOrder, enqueueOrderEmail, enqueuePaymentCheck, insert lines, insert discounts, takeStock = about 9 round trips with the counter row locked. About 20 statements in total (priorOf x2, takeSlot x2, advisory, shop+delivery, variants, code, offers, fit...). Per-shop order throughput is bounded by (round trip x ~9). Unmeasured in ms.
- Fix: read unitCosts before the counter (independent of it) and issue the order/lines inserts in one Promise.all; shortens the counter lock by 2-3 round trips. Only worth doing if the drop test shows the counter queueing.

### M5. Rate limits are per tenant+IP while Indian mobile traffic is CGNAT
- rate-limit.ts: quoteIp 300/10 min (also shared by /api/shop/pincode), placeOrderIp 30/hour, deliveryIp 120/10 min, keyed `tenant:ip` (shop-api.ts:25). One quote per bag change and per pincode: a drop with many shoppers behind a carrier IP can 429 genuine buyers ("Too many tries from here"); each quote also costs one rate_limits UPSERT (hot row per IP) in the path. Unmeasured; the 503 busy path already gives the try back (orders/route.ts:79).
- Fix: raise quote/pincode caps (read-only, cheap) or key by IP + a first-party visitor id; put the limiter write beside the read (Promise.all) rather than before it.

### M6. EkCode sign-in waits on Meta and on the shopper's CPU
- signin.ts:50-56: the WhatsApp Graph call and a 2 s sleep + retry (`retryOnce`) run inside the request that the shopper's "Send code" tap waits on. pow.ts header: proof of work "~1-15 s at 16-24 bits" on the shopper's device when asked.
- The attempt row is already committed first (ADR-0008) and a GET poll exists (code/route.ts:28 codeArrived). Fix: send in `after()` and answer `ok` at once; poll shows "arrived". Keep PoW only above an abuse signal; cap at 18 bits.

### M7. Storefront API: browsers cannot cache, search has no stale-while-revalidate
- request.ts:19-27: "Next owns Cache-Control" on the live tree. On Vercel an ISR response reaches a browser as `max-age=0, must-revalidate` (observed behaviour, UNMEASURED here: check with `curl -I` on a preview), so a browser client (CORS `*`) revalidates every call against the CDN. Search is `public, s-maxage=60` (request.ts:30) with no `stale-while-revalidate`: one caller a minute waits on a cold search.
- Fix: add `Cache-Control: public, max-age=60, s-maxage=3600, stale-while-revalidate=86400` for live-key paths via next.config headers (test that purge by tag still reaches the CDN), and `stale-while-revalidate=300` on search.

## LOW
- L1. Link prefetch is default on 48 cards per listing (card.tsx:37, no `prefetch` prop anywhere under components/storefront or app/s). Great for taps; each viewport card = one RSC request + one middleware run, and after a purge each is a cold ISR render of a page nobody opened. Consider prefetch on first 12 or on touchstart only after a purge-heavy period. Unmeasured.
- L2. Rate limiter's 1% sweep is awaited in the request (rate-limit.ts:240 `delete from rate_limits ...`): one shopper in 100 pays a delete scan. Move to the drain cron.
- L3. Cold-path serial reads: shopProduct awaits handles then the product row (storefront.ts:354, 2 serial txs); PDP runs shopTheme after shopProduct, then productExtras (page.tsx:66-70); coreCatalogue's `moved` read runs after the Promise.all (storefront.ts ~164) though independent. About 2-3 serial transactions on a cold PDP. Run theme and product in Promise.all.
- L4. Header circles/panel and Instagram strip themes read the WHOLE catalogue on every page (_frame.tsx:28, shellNeedsCatalogue): up to 880 kB JSON entry per cold page. Themes are retiring (ADR-0014): no work, note only.
- L5. Boundary sweep window is 6 min on a 5 min cron (drain/route.ts:41,50): a drop moment purges catalogue+settings twice. Use a watermark.
- L6. Fonts: none preloaded for a shop's display face (fonts.ts:3, matches the "no preloaded font" budget) and speed.md's rule "a shop preloads only its own face" disagrees with it; Inter latin preloads from the root layout. font-display swap with size-adjusted fallbacks, so no blocking. Reword the doc line.
- L7. Images: pre-made WebP ladder 400/800/1200/1600, no optimiser cost, no AVIF, srcset+sizes present, width/height set, one `priority` section per page (sections/index.tsx:28). No blur placeholder (a chip tile instead). Fine. AVIF would save an estimated 20-30% bytes; only if the owner wants it.
- L8. Middleware runs on every shop request including RSC prefetches (middleware.ts:85). Needed for the /s/ refusal; consider a `has: host` split only if invocations show in the bill.
- L9. Third parties: no Meta pixel or GA on shop pages (grep: only the console connect screen mentions them). The beacon is `async`, static, immutable-cached (next.config.ts, fe.ts ~6 kB source); `/api/shop/e` answers 204 and inserts in after(). Good.

## Bundles (from scripts/check-storefront-build.mjs and docs/plans/2026-11-23-page-weight.md; not re-measured)
Shop first load 120 kB gz budget; measured 2026-11-23: About/FAQ 108.75, product 117.2, checkout 118.27, CSS limit 15.9 kB. About 101.7 kB of that is Next 15 + React 19 + webpack runtime. The room is 1.5-2 kB on checkout/product; the H2/H3 preloads cost ~0 bytes of first load if done with dynamic import and an idle script tag.

## Order to do them
1. H1 (one line) and H2 (idle preload) and H3 (chunk prefetch + setBusy first): hours, no risk.
2. H4: seed the drawer and optimistic qty; prefetch /checkout.
3. M1 (narrower sell-out purge) before the next drop; M2/M3 after a measured drop test.
