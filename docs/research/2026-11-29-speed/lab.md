# Frrata click-to-response latency lab (local, production build)

Measured 2026-11-29 on a 4-core / 15 GB Linux box. Server (next start, port 3077), Postgres 16 (54340), the fake auth, headless Chromium and the load driver all share the same 4 cores, so every number carries a little contention. There is NO network latency to a remote DB or to Supabase Auth: add real round trips on top (see "Round trips").

## Method

- Stack: committed e2e stack (e2e/stack.mjs `up({build:true})`): `next build` + `next start` on 3077, throwaway Postgres, fake Supabase auth (replaced after boot by a byte-identical wrapper that also logs each request to a file), fake Razorpay etc. No file under src/, e2e/flows, scripts/ or config was edited; all lab scripts live in the scratchpad lab folder.
- Data (Kesar Studio, the e2e shop): e2e seed + a scaled copy of e2e/fixtures/ux-stress.sql: **5,010 orders** (5,000 across every state/payment mode with long and Indic names, plus 10 from my shop checkouts), 5,000 order lines, **602 products / 1,804 variants** (stress titles, no photos), 5,001 distinct customer phones, **61 tenants** (60 other merchants, so Admin lists are real), 2 platform/partner people. seed-10x.sql was NOT used (it builds its own separate 150k-order tenant, not the e2e shop). The analytics database is empty (Analytics shows an empty source list; its queries still run). ANALYZE was run after loading.
- Postgres: `ALTER SYSTEM SET log_statement='all'` + reload; the log (/var/tmp/frata-e2e/log) is read by byte offset around each request/click. "stmts" = every logged statement; "data" = those minus BEGIN/COMMIT/set_config. Windows are click -> heading + ~350 ms; prefetch requests that land inside a window are included.
- Browser: Playwright chromium, 1280x800 desktop, signed in with signedIn(). Full navigation: page.goto (load), PerformanceNavigationTiming (TTFB = responseStart, DCL, load), LCP via PerformanceObserver (buffered, read 500 ms after load). Click navigation: in-page capture-phase click listener sets t0 (so Playwright overhead is excluded) and a MutationObserver/rAF loop stamps (i) location change, (ii) first visual change = first of {#content aria-busy / nav progress bar, first DOM childList change inside #content, URL change}, (iii) a new, visible <h1> (not the previous page's node). 3 repetitions each from a fresh page.goto of the start page + 1.5 s idle (so prefetches are done); medians reported. "Revisit" = click away and click the same link again in the same session (router cache), 1 sample.
- RSC bytes: every `?_rsc=` response of the click (decoded body / on-the-wire body); wait = request start -> first byte.
- Server actions: click -> first `[data-toast]` in the DOM, 3 reps.
- "Inbox" has no page in this build: Notices (bell) is used as the inbox, and Communication (an app) is measured separately. Brand has no sidebar link in this shop (sidebar shows Look): Brand is document-load only; Look is click-measured. /console/look/customize answers 307 -> /console/look in this shop, so its numbers duplicate Look (not a separate page here).

## A. Full navigation (page.goto), 3 loads each (pass 1 = first hit since boot)

### Console (owner), 5,010 orders / 602 products

| page | path | TTFB 1st hit | TTFB med | DCL med | LCP med | doc req ms (curl-like) | HTML KB decoded / on wire | stmts per doc request (data/all) | repeated data stmts | auth calls per doc req | auth calls incl. sidebar prefetches (page load) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Home | / | 321 | 176 | 243 | 276 | 150 | 84.5 / 18.9 | 27/65 | 2 | 2 | 24 |
| Orders | /orders | 91 | 89 | 184 | 180 | 95 | 195.5 / 22.4 | 22/51 | 1 | 2 | 18 |
| Order | /orders/1008 | 89 | 79 | 169 | 148 | 73 | 91.4 / 21.8 | 37/64 | 3 | 2 | 19 |
| Products | /products | 63 | 43 | 131 | 148 | 54 | 158.7 / 22.6 | 20/45 | 1 | 2 | 20 |
| Product | /products/stress-product-1 | 210 | 80 | 153 | 200 | 68 | 118.1 / 21.9 | 36/69 | 6 | 2 | 20 |
| Customers | /customers | 39 | 36 | 103 | 124 | 46 | 77.1 / 18.2 | 15/36 | 1 | 2 | 18 |
| Notices (inbox) | /notices | 29 | 29 | 88 | 104 | 48 | 51.6 / 13.0 | 15/36 | 1 | 2 | 19 |
| Communication app | /apps/communication | 47 | 37 | 118 | 108 | 37 | 70.5 / 18.5 | 21/45 | 5 | 2 | 19 |
| Analytics | /analytics | 33 | 30 | 118 | 408 | 135 | 158.2 / 32.5 | 37/70 | 10 | 2 | 17 |
| Offers | /offers | 43 | 43 | 108 | 132 | 73 | 52.2 / 12.5 | 22/46 | 5 | 2 | 19 |
| Settings | /settings | 53 | 53 | 114 | 136 | 43 | 71.1 / 17.4 | 24/63 | 6 | 2 | 21 |
| Apps | /apps | 46 | 33 | 88 | 124 | 54 | 71.4 / 15.2 | 23/45 | 6 | 2 | 18 |
| Content | /content | 48 | 48 | 118 | 92 | 53 | 69.9 / 15.9 | 35/63 | 10 | 2 | 18 |
| Brand | /brand | 48 | 35 | 113 | 140 | 52 | 52.3 / 12.9 | 22/44 | 1 | 2 | 19 |
| Look customizer | /look/customize | 103 | 91 | 168 | 144 | 42 | 82.7 / 19.0 | 24/40 | 5 | 2 | 21 |
| Collections | /collections | 54 | 54 | 127 | 140 | 54 | 60.6 / 15.3 | 20/41 | 1 | 2 | 19 |
| Activity | /activity | 32 | 32 | 90 | 96 | 52 | 50.8 / 12.7 | 16/37 | 1 | 2 | 18 |
| Look | /look | 50 | 43 | 98 | 104 | 59 | 82.7 / 19.0 | 33/58 | 8 | 2 | 19 |

### Admin (Frata staff, passkey step-up seeded)

| page | path | TTFB 1st hit | TTFB med | DCL med | LCP med | doc req ms (curl-like) | HTML KB decoded / on wire | stmts per doc request (data/all) | repeated data stmts | auth calls per doc req | auth calls incl. sidebar prefetches (page load) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Admin Today | / | 165 | 165 | 339 | 332 | 62 | 89.4 / 21.4 | 19/19 | 1 | 3 | 19 |
| Merchants | /merchants | 170 | 122 | 209 | 208 | 95 | 219.0 / 50.7 | 28/28 | 2 | 3 | 48 |
| Merchant (Kesar) | /merchants/d7342b03-4f9e-45db-b5e0-3760967cb3c7 | 307 | 56 | 190 | 136 | 68 | 78.6 / 17.2 | 31/31 | 1 | 3 | 25 |
| Plans | /plans | 77 | 67 | 108 | 104 | 56 | 69.3 / 15.3 | 23/23 | 1 | 3 | 22 |
| Billing | /billing | 158 | 55 | 89 | 112 | 54 | 67.9 / 14.7 | 20/20 | 1 | 3 | 19 |
| Activity | /activity | 133 | 51 | 79 | 100 | 51 | 63.7 / 13.9 | 21/21 | 1 | 3 | 20 |
| Trials | /trials | 110 | 54 | 90 | 108 | 59 | 59.3 / 12.8 | 20/20 | 1 | 3 | 19 |
| Partners | s | 179 | 46 | 86 | 80 | 56 | 60.5 / 12.9 | 24/24 | 3 | 3 | 19 |

### Partner workspace (partner owner on Kesar)

| page | path | TTFB 1st hit | TTFB med | DCL med | LCP med | doc req ms (curl-like) | HTML KB decoded / on wire | stmts per doc request (data/all) | repeated data stmts | auth calls per doc req | auth calls incl. sidebar prefetches (page load) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Partner Clients | / | 39 | 31 | 63 | 80 | 37 | 53.6 / 15.0 | 5/5 | 0 | 3 | 9 |
| Client (Kesar) | /clients/83ba7917-0421-4b83-91cb-642a2c4411a8 | 47 | 27 | 59 | 80 | 38 | 70.1 / 17.8 | 5/5 | 0 | 3 | 9 |
| Your details | /details | 24 | 24 | 57 | 60 | 27 | 47.6 / 13.0 | 2/2 | 0 | 3 | 8 |
| Team | /team | 27 | 28 | 59 | 76 | 36 | 71.5 / 17.2 | 4/4 | 0 | 3 | 8 |
| Credits and billing | /credits | 31 | 27 | 59 | 72 | 41 | 62.1 / 16.0 | 3/3 | 0 | 3 | 8 |
| Developer | /developer | 26 | 25 | 63 | 64 | 28 | 46.9 / 13.0 | 3/3 | 0 | 3 | 8 |

All times in ms. "doc req ms" is one bare GET of the document through the same cookies (no browser): the pure server render + transfer. "auth calls" are GET /auth/v1/user hits on the fake auth server.

## B. In-app click navigation (desktop, sidebar or list link), median of 3, ms

### Console

| page | click->URL | click->first visual | click->heading (med) | heading min-max | RSC KB decoded per rep / on wire | RSC server wait (ms) | stmts data/all in window | auth calls in window | revisit click->heading | revisit work |
|---|---|---|---|---|---|---|---|---|---|---|
| Home | 178 | 154 | 178 | 136-200 | 17.8, 17.8, 17.8 / 5.3 | 7 | 14/34 | 8 | 186 | 1 req, 14 data stmts |
| Orders | 128 | 128 | 128 | 115-140 | 29.1, 29.1, 29.1 / 5.4 | 9 | 9/20 | 2 | 141 | 1 req, 9 data stmts |
| Order | 78 | 78 | 78 | 73-81 | 17.4, 17.4, 17.4 / 6.2 | 9 | 24/33 | 2 | 78 | 1 req, 24 data stmts |
| Products | 88 | 88 | 88 | 81-99 | 27.8, 27.8, 27.8 / 6.0 | 9 | 7/14 | 4 | 80 | 1 req, 7 data stmts |
| Product | 102 | 102 | 102 | 79-114 | 8.1, 8.1, 8.1 / 3.0 | 11 | 23/38 | 3 | 74 | 1 req, 23 data stmts |
| Customers | 60 | 60 | 60 | 48-60 | 16.6, 16.6, 16.6 / 4.9 | 8 | 2/5 | 2 | 44 | 1 req, 2 data stmts |
| Notices (inbox) | 41 | 41 | 41 | 36-44 | 3.3, 3.3, 3.3 / 1.6 | 7 | 2/5 | 3 | 39 | 1 req, 2 data stmts |
| Communication app | 49 | 49 | 49 | 40-50 | 12.7, 12.7, 12.7 / 5.0 | 7 | 8/14 | 2 | 44 | 1 req, 8 data stmts |
| Analytics | 21 | 21 | 21 | 19-23 | 56.2, 56.2, 56.2 / 11.2 | 8 | 24/39 | 2 | 19 | 1 req, 24 data stmts |
| Offers | 60 | 60 | 60 | 55-76 | 4.5, 4.5, 4.5 / 1.9 | 9 | 9/15 | 3 | 49 | 1 req, 9 data stmts |
| Settings | 59 | 59 | 59 | 46-60 | 13.4, 13.4, 13.4 / 4.8 | 8 | 11/32 | 5 | 44 | 1 req, 11 data stmts |
| Apps | 54 | 54 | 54 | 47-62 | 5.6, 5.6, 5.6 / 2.3 | 8 | 10/14 | 2 | 52 | 1 req, 10 data stmts |
| Content | 71 | 71 | 71 | 53-72 | 16.3, 16.3, 16.3 / 3.7 | 14 | 22/32 | 2 | 54 | 1 req, 22 data stmts |
| Brand | n/a (no link on /console) |  |  |  |  |  |  |  |  |  |
| Look customizer | n/a (no link on /console/look) |  |  |  |  |  |  |  |  |  |
| Collections | 119 | 119 | 119 | 97-138 | 8.0, 8.0, 8.0 / 3.2 | 11 | 7/10 | 3 | 84 | 1 req, 7 data stmts |
| Activity | 64 | 64 | 64 | 63-67 | 2.9, 2.9, 2.9 / 1.4 | 15 | 3/6 | 2 | 69 | 1 req, 3 data stmts |
| Look | 63 | 63 | 63 | 61-76 | 12.1, 12.1, 12.1 / 4.5 | 9 | 20/27 | 3 | 60 | 1 req, 20 data stmts |

### Admin

| page | click->URL | click->first visual | click->heading (med) | heading min-max | RSC KB decoded per rep / on wire | RSC server wait (ms) | stmts data/all in window | auth calls in window | revisit click->heading | revisit work |
|---|---|---|---|---|---|---|---|---|---|---|
| Admin Today | 102 | 102 | 102 | 97-108 | 19.5, 19.5, 19.5 / 8.6 | 9 | 16/16 | 3 | 74 | 1 req, 16 data stmts |
| Merchants | 123 | 123 | 123 | 122-124 | 91.3, 91.3, 91.3 / 31.0 | 12 | 25/25 | 32 | 108 | 1 req, 25 data stmts |
| Merchant (Kesar) | 211 | 154 | 211 | 196-269 | 14.9, 14.9, 14.9 / 4.5 | 8 | 15/15 | 53 | 22 | 0 req, 0 data stmts |
| Plans | 62 | 62 | 62 | 60-64 | 9.9, 9.9, 9.9 / 3.6 | 6 | 7/7 | 6 | 43 | 1 req, 7 data stmts |
| Billing | 80 | 80 | 80 | 69-82 | 8.0, 8.0, 8.0 / 3.2 | 8 | 17/17 | 3 | 67 | 1 req, 17 data stmts |
| Activity | 61 | 61 | 61 | 61-70 | 6.6, 6.6, 6.6 / 2.5 | 8 | 5/5 | 7 | 11 | 0 req, 0 data stmts |
| Trials | 45 | 45 | 45 | 44-60 | 4.4, 4.4, 4.4 / 1.8 | 8 | 3/3 | 3 | 41 | 1 req, 3 data stmts |
| Partners | 75 | 75 | 75 | 70-76 | 5.1, 5.1, 5.1 / 2.0 | 8 | 22/22 | 3 | 67 | 1 req, 22 data stmts |

### Partner

| page | click->URL | click->first visual | click->heading (med) | heading min-max | RSC KB decoded per rep / on wire | RSC server wait (ms) | stmts data/all in window | auth calls in window | revisit click->heading | revisit work |
|---|---|---|---|---|---|---|---|---|---|---|
| Partner Clients | 48 | 48 | 48 | 37-54 | 7.7, 7.7, 7.7 / 2.9 | 7 | 5/5 | 4 | 37 | 1 req, 5 data stmts |
| Client (Kesar) | 56 | 56 | 56 | 43-59 | 11.9, 11.9, 11.9 / 4.5 | 10 | 5/5 | 4 | 23 | 0 req, 0 data stmts |
| Your details | 37 | 37 | 37 | 35-38 | 4.7, 4.7, 4.7 / 1.8 | 8 | 2/2 | 3 | 36 | 1 req, 2 data stmts |
| Team | 52 | 52 | 52 | 45-57 | 14.5, 14.5, 14.5 / 4.0 | 10 | 4/4 | 3 | 46 | 1 req, 4 data stmts |
| Credits and billing | 55 | 55 | 55 | 54-64 | 10.4, 10.4, 10.4 / 3.4 | 9 | 3/3 | 3 | 46 | 1 req, 3 data stmts |
| Developer | 50 | 50 | 50 | 50-57 | 3.7, 3.7, 3.7 / 1.7 | 9 | 3/3 | 3 | 36 | 1 req, 3 data stmts |

Notes: no console/admin page has a loading.tsx, so nothing paints until the RSC response lands; the nav progress bar only appears after 150 ms, which is why "first visual" == "URL" == "heading" almost everywhere (Home 178 ms is the only click slow enough to show the bar). A revisit re-fetches (dynamic pages have no router-cache reuse) - "0 req" rows are revisits served from the router cache (instant, 11-22 ms).

### Prefetch requests that landed in a click window (page being left, link-in-viewport prefetches)

| surface | page left from / clicked | prefetch RSC requests | KB |
|---|---|---|---|
| console | Home | 6 | 1.2 |
| console | Products | 2 | 0.4 |
| console | Product | 1 | 0.2 |
| console | Notices (inbox) | 1 | 0.2 |
| console | Offers | 1 | 0.2 |
| console | Settings | 3 | 0.7 |
| console | Collections | 1 | 0.2 |
| console | Look | 1 | 0.2 |
| admin | Merchants | 29 | 8.1 |
| admin | Merchant (Kesar) | 50 | 14.0 |
| admin | Plans | 3 | 0.6 |
| admin | Activity | 4 | 0.7 |
| partner | Partner Clients | 1 | 0.2 |
| partner | Client (Kesar) | 1 | 0.3 |

Every prefetch is itself a full request through middleware (an auth call + layout). Admin Merchants lists 29-50 prefetchable links.

## E. Server actions (click -> toast), 3 reps

| action | click->toast ms (3 reps) | action POST wait ms (med) | toast | stmts data/all (action + the page re-render) | repeated data stmts | auth calls |
|---|---|---|---|---|---|---|
| Console: order page, Confirm -> toast | 86 / 42 / 59 | 30 | KS-1001 confirmed. | 84/141 | 47 | 5 |
| Console: /console/settings/store edit + Save -> toast | 48 / 58 / 45 | 28 | Saved. Your store shows it now. | 55/124 | 28 | 5 |
| Admin: send notice to one store -> toast | 65 / 47 / 45 | 31 | Sent to 1 store. | 23/23 | 3 | 7 |
| Partner: save client billing -> toast | 63 / 45 / 46 | 23 | Billing saved | 14/14 | 7 | 9 |

The stmts column includes the revalidation re-render of the page that follows every action, not just the write. Settings page used: /console/settings/store.

## C/D. Shop (kesar-studio.frata.test), document loads and taps

Load 1 of each profile = cold HTTP cache for that browser context (fresh context per profile); later loads reuse the browser cache for hashed chunks. Desktop load 1 of Home was the first shop request since server boot (cold ISR/data cache).

### desktop 1280, no throttle

| page | TTFB load 1 | TTFB repeat med | DCL 1 | DCL med | LCP 1 | LCP med | HTML KB | JS KB on wire | requests | data stmts load 1 / repeat (incl. quote API etc.) |
|---|---|---|---|---|---|---|---|---|---|---|
| Home | 7 | 5 | 45 | 30 | 104 | 60 | 66.3 | 125.7 | 34 | 40/0 |
| Collection | 7 | 5 | 34 | 21 | 56 | 36 | 29.6 | 127.2 | 37 | 0/0 |
| Product | 7 | 5 | 36 | 21 | 60 | 48 | 44.8 | 127.0 | 32 | 0/0 |
| Bag | 10 | 5 | 30 | 25 | 36 | 36 | 20.5 | 118.6 | 37 | 10/10 |
| Checkout | 5 | 5 | 22 | 30 | 56 | 52 | 42.3 | 129.9 | 35 | 10/10 |

| tap | ms to UI update | stmts data/all |
|---|---|---|
| add to bag -> bag drawer open | 32 | 10/13 |
| Checkout tap -> checkout form visible | 43 | 12/15 |
| tap Pay on delivery -> Place-order button reads COD | 8 | 0/0 |
| Place order tap -> order confirmation (/orders) | 84 | 72/106 |

Bare document requests (no browser): Home 30 ms / 10 ms, 66.3 KB, stmts 0 then 0, auth 0; Collection 15 ms / 8 ms, 29.6 KB, stmts 0 then 0, auth 0; Product 10 ms / 11 ms, 44.8 KB, stmts 0 then 0, auth 0.

### phone 390, 4x CPU, Slow 4G (150ms RTT, 1.6/0.75 Mbps)

| page | TTFB load 1 | TTFB repeat med | DCL 1 | DCL med | LCP 1 | LCP med | HTML KB | JS KB on wire | requests | data stmts load 1 / repeat (incl. quote API etc.) |
|---|---|---|---|---|---|---|---|---|---|---|
| Home | 152 | 151 | 716 | 295 | 892 | 328 | 66.3 | 125.7 | 32 | 54/0 |
| Collection | 151 | 151 | 296 | 208 | 264 | 260 | 29.6 | 127.2 | 37 | 15/0 |
| Product | 152 | 151 | 257 | 218 | 304 | 280 | 44.9 | 126.8 | 31 | 0/0 |
| Bag | 151 | 151 | 246 | 210 | 232 | 256 | 20.5 | 118.4 | 36 | 10/10 |
| Checkout | 151 | 151 | 216 | 213 | 260 | 256 | 42.3 | 129.9 | 35 | 10/10 |

| tap | ms to UI update | stmts data/all |
|---|---|---|
| add to bag -> bag drawer open | 218 | 10/13 |
| Checkout tap -> checkout form visible | 273 | 14/20 |
| tap Pay on delivery -> Place-order button reads COD | 18 | 0/0 |
| Place order tap -> order confirmation (/orders) | 618 | 43/58 |

### phone 390, 4x CPU, Fast 3G (562ms RTT, 1.6/0.75 Mbps)

| page | TTFB load 1 | TTFB repeat med | DCL 1 | DCL med | LCP 1 | LCP med | HTML KB | JS KB on wire | requests | data stmts load 1 / repeat (incl. quote API etc.) |
|---|---|---|---|---|---|---|---|---|---|---|
| Home | 569 | 564 | 1618 | 719 | 1616 | 708 | 66.3 | 125.7 | 32 | 0/0 |
| Collection | 563 | 564 | 712 | 618 | 684 | 672 | 29.6 | 125.5 | 31 | 0/0 |
| Product | 564 | 564 | 665 | 629 | 720 | 680 | 44.9 | 126.8 | 31 | 0/0 |
| Bag | 563 | 564 | 651 | 613 | 668 | 636 | 20.5 | 118.4 | 26 | 10/10 |
| Checkout | 564 | 563 | 633 | 629 | 680 | 676 | 42.3 | 129.9 | 34 | 14/10 |

| tap | ms to UI update | stmts data/all |
|---|---|---|
| add to bag -> bag drawer open | 634 | 10/13 |
| Checkout tap -> checkout form visible | 696 | 0/0 |
| tap Pay on delivery -> Place-order button reads COD | 17 | 0/0 |
| Place order tap -> order confirmation (/orders) | 1820 | 57/77 |

First-ever shop requests after boot (first run, desktop): Home TTFB 229 ms, 80 data stmts (then 0); Collection TTFB 6 ms, 30 data stmts (then 0); Product TTFB 6 ms, 0 data stmts (then 0). After that the cached pages cost 0 statements and 5-12 ms TTFB.

## F. Build output (next build, Next 15.5.29)

- Routes: 234 listed; ○ static/ISR 28, ● SSG 12, ƒ dynamic 194. Every /console/*, /admin/*, /partner/* page is ƒ (server-rendered per request). The shop (/s/[host]/*: home, bag, cart, checkout, collections, products, pages, policies, orders, drops) is ○ prerendered/cached per path; its ○ rows carry no Revalidate column here because they are cached per host+path at runtime. Only / (1h), /build-that-converts and /partners (1h) show ISR revalidate. Middleware 95.5 kB. Shared first-load JS 103 kB.
- Largest first-load JS (gz): /console/products/[handle] 178 kB, /console/content 156 kB, /console/settings/[section] 151 kB, /console/look/customize 150 kB, /console/fixtures/neel 148 kB, /console/orders 148 kB, /console/brand 146 kB, /console/collections/[handle] 146 kB.
- Console typical first load 108-150 kB; Shop: / 109, /[...rest] 104, /bag 109, /cart 111, /checkout 115, /collections/[handle] 109, /collections/[handle]/page/[n] 109, /email/drops 105, /icon/[...icon] 104, /og/[...card] 104, /orders 111, /pages/[handle] 107 (kB, shared 103 kB). check:storefront-build passes (checkout 118.5 / 120 kB budget).

### Full route table (first-load JS)

| type | route | own size | first-load kB |
|---|---|---|---|
| ○ | / | 463 B | 107 |
| ○ | /_not-found | 198 B | 104 |
| ƒ | /admin | 1.54 kB | 108 |
| ƒ | /admin/activity | 1.54 kB | 108 |
| ƒ | /admin/apps | 2.14 kB | 138 |
| ƒ | /admin/billing | 2.14 kB | 138 |
| ƒ | /admin/billing/export | 399 B | 104 |
| ƒ | /admin/billing/invoice/[id] | 2.14 kB | 138 |
| ƒ | /admin/billing/invoice/[id]/pdf | 399 B | 104 |
| ƒ | /admin/cashflow | 4.93 kB | 141 |
| ƒ | /admin/costs | 6.38 kB | 142 |
| ƒ | /admin/costs/export | 399 B | 104 |
| ƒ | /admin/ekcode | 2.14 kB | 138 |
| ƒ | /admin/email | 1.54 kB | 108 |
| ƒ | /admin/infrastructure | 1.54 kB | 108 |
| ƒ | /admin/merchants | 139 B | 132 |
| ƒ | /admin/merchants/[id] | 2.15 kB | 138 |
| ƒ | /admin/merchants/[id]/addresses | 139 B | 132 |
| ƒ | /admin/merchants/[id]/apps | 138 B | 132 |
| ƒ | /admin/merchants/[id]/modules | 169 B | 107 |
| ƒ | /admin/merchants/[id]/plan | 2.15 kB | 138 |
| ƒ | /admin/merchants/[id]/support | 5.05 kB | 133 |
| ƒ | /admin/merchants/new | 139 B | 132 |
| ƒ | /admin/modules | 169 B | 107 |
| ƒ | /admin/names | 2.15 kB | 138 |
| ƒ | /admin/notices | 2.15 kB | 138 |
| ƒ | /admin/offers | 1.54 kB | 108 |
| ƒ | /admin/offers/[tenantId] | 2.15 kB | 138 |
| ƒ | /admin/partners | 2.63 kB | 142 |
| ƒ | /admin/passkey | 399 B | 104 |
| ƒ | /admin/plans | 2.15 kB | 138 |
| ƒ | /admin/plans/[code] | 2.91 kB | 131 |
| ƒ | /admin/rate | 4.78 kB | 136 |
| ƒ | /admin/staff | 3.85 kB | 143 |
| ƒ | /admin/storefront-api | 4.5 kB | 131 |
| ƒ | /admin/themes | 1.54 kB | 108 |
| ƒ | /admin/themes/[key]/[version] | 2.14 kB | 138 |
| ƒ | /admin/trials | 1.54 kB | 108 |
| ○ | /api-docs | 399 B | 104 |
| ● | /api-docs/[guide] | 399 B | 104 |
| ○ | /api-docs/llms.txt | 399 B | 104 |
| ● | /api-docs/reference/[slug] | 399 B | 104 |
| ƒ | /auth/callback | 399 B | 104 |
| ƒ | /auth/confirm | 6.91 kB | 123 |
| ○ | /build-that-converts | 383 B | 107 |
| ƒ | /choose | 370 B | 107 |
| ƒ | /console | 5.61 kB | 139 |
| ƒ | /console/activity | 1.54 kB | 108 |
| ƒ | /console/analytics | 2.23 kB | 138 |
| ƒ | /console/analytics/[source] | 215 B | 136 |
| ƒ | /console/apps | 4.61 kB | 131 |
| ƒ | /console/apps/[app] | 1.74 kB | 132 |
| ƒ | /console/apps/communication | 8.2 kB | 138 |
| ƒ | /console/apps/delivery_zones | 12.2 kB | 143 |
| ƒ | /console/apps/delivery_zones/export | 399 B | 104 |
| ƒ | /console/apps/ekcode | 1.74 kB | 132 |
| ƒ | /console/apps/gst | 5.25 kB | 136 |
| ƒ | /console/apps/gst/export | 399 B | 104 |
| ƒ | /console/apps/true_profit | 1.74 kB | 132 |
| ƒ | /console/brand | 9.88 kB | 146 |
| ƒ | /console/brand/checkout | 8.1 kB | 144 |
| ƒ | /console/collections | 1.54 kB | 108 |
| ƒ | /console/collections/[handle] | 1.53 kB | 146 |
| ƒ | /console/collections/new | 200 B | 145 |
| ƒ | /console/content | 18.4 kB | 156 |
| ƒ | /console/customers | 3.01 kB | 129 |
| ƒ | /console/fixtures/neel | 18.7 kB | 148 |
| ƒ | /console/fixtures/ui | 8.76 kB | 135 |
| ƒ | /console/import | 10.4 kB | 144 |
| ƒ | /console/look | 8.16 kB | 134 |
| ƒ | /console/look/customize | 12.8 kB | 150 |
| ƒ | /console/look/history | 3.09 kB | 129 |
| ƒ | /console/notices | 2.58 kB | 129 |
| ƒ | /console/offers | 1.54 kB | 108 |
| ƒ | /console/offers/[id] | 3.11 kB | 144 |
| ƒ | /console/offers/new | 197 B | 141 |
| ƒ | /console/orders | 14.9 kB | 148 |
| ƒ | /console/orders/[number] | 13.3 kB | 145 |
| ƒ | /console/orders/[number]/peek | 399 B | 104 |
| ƒ | /console/orders/filter-values | 399 B | 104 |
| ƒ | /console/orders/pdf | 399 B | 104 |
| ƒ | /console/orders/print | 1.59 kB | 128 |
| ƒ | /console/orders/rows | 399 B | 104 |
| ƒ | /console/preview/[[...path]] | 2.27 kB | 130 |
| ƒ | /console/products | 7.7 kB | 137 |
| ƒ | /console/products/[handle] | 37.5 kB | 178 |
| ƒ | /console/products/import | 8.35 kB | 142 |
| ƒ | /console/products/new | 5.55 kB | 132 |
| ƒ | /console/products/photos | 7.75 kB | 139 |
| ƒ | /console/products/tax | 6.35 kB | 132 |
| ƒ | /console/search | 6.35 kB | 132 |
| ƒ | /console/settings | 1.54 kB | 108 |
| ƒ | /console/settings/[section] | 18.3 kB | 151 |
| ƒ | /console/settings/billing | 10 kB | 136 |
| ƒ | /console/settings/billing/invoice/[id] | 399 B | 104 |
| ƒ | /console/settings/emails | 2.34 kB | 119 |
| ƒ | /console/settings/emails/[kind] | 2.99 kB | 129 |
| ƒ | /console/settings/notifications | 2.49 kB | 119 |
| ƒ | /console/settings/online-payments | 7.3 kB | 133 |
| ƒ | /console/settings/people | 7.32 kB | 133 |
| ƒ | /console/settings/shipping-costs | 4.56 kB | 131 |
| ƒ | /console/settings/web-address | 11.6 kB | 138 |
| ƒ | /console/settings/website | 6.94 kB | 136 |
| ƒ | /console/setup | 1.08 kB | 132 |
| ƒ | /console/studio-preview/[[...path]] | 2.27 kB | 130 |
| ƒ | /console/theme-preview/[revision]/[[...path]] | 2.7 kB | 131 |
| ○ | /ek | 399 B | 104 |
| ○ | /ek/contact | 399 B | 104 |
| ƒ | /ek/continue | 4.51 kB | 108 |
| ○ | /ek/privacy | 399 B | 104 |
| ○ | /ek/terms | 399 B | 104 |
| ○ | /frrata-apple-icon | 399 B | 104 |
| ○ | /frrata-icon | 399 B | 104 |
| ƒ | /handover | 6.8 kB | 126 |
| ƒ | /join | 4.77 kB | 124 |
| ƒ | /login | 220 B | 125 |
| ƒ | /partner | 3.08 kB | 142 |
| ƒ | /partner/clients/[link] | 9.46 kB | 145 |
| ƒ | /partner/credits | 9.13 kB | 142 |
| ƒ | /partner/credits/invoice/[id] | 399 B | 104 |
| ƒ | /partner/credits/usage.csv | 399 B | 104 |
| ƒ | /partner/details | 1.54 kB | 108 |
| ƒ | /partner/developer | 4.93 kB | 140 |
| ƒ | /partner/fixtures/studio | 7.88 kB | 134 |
| ƒ | /partner/new | 4.02 kB | 137 |
| ƒ | /partner/passkey | 399 B | 104 |
| ƒ | /partner/passkeys | 2.79 kB | 138 |
| ƒ | /partner/sign-in | 7.63 kB | 124 |
| ƒ | /partner/studio | 8.28 kB | 135 |
| ƒ | /partner/studio/rows | 399 B | 104 |
| ƒ | /partner/team | 5.2 kB | 144 |
| ○ | /partners | 2.79 kB | 110 |
| ƒ | /partners/apply | 4.37 kB | 129 |
| ○ | /privacy-policy | 370 B | 107 |
| ○ | /s/[host] | 721 B | 109 |
| ○ | /s/[host]/[...rest] | 399 B | 104 |
| ○ | /s/[host]/bag | 822 B | 109 |
| ○ | /s/[host]/cart | 5.82 kB | 111 |
| ○ | /s/[host]/checkout | 2.21 kB | 115 |
| ○ | /s/[host]/collections/[handle] | 197 B | 109 |
| ○ | /s/[host]/collections/[handle]/page/[n] | 197 B | 109 |
| ○ | /s/[host]/email/drops | 1.63 kB | 105 |
| ƒ | /s/[host]/icon/[...icon] | 399 B | 104 |
| ƒ | /s/[host]/og/[...card] | 399 B | 104 |
| ○ | /s/[host]/orders | 5.52 kB | 111 |
| ○ | /s/[host]/pages/[handle] | 167 B | 107 |
| ○ | /s/[host]/policies/[page] | 1.78 kB | 111 |
| ○ | /s/[host]/products | 197 B | 109 |
| ○ | /s/[host]/products/[handle] | 203 B | 118 |
| ○ | /s/[host]/products/page/[n] | 197 B | 109 |
| ƒ | /s/[host]/robots.txt | 399 B | 104 |
| ƒ | /s/[host]/sitemap.xml | 399 B | 104 |
| ƒ | /start | 8.11 kB | 127 |

### `npm run weight` for the heaviest pages

(full output captured in weight-*.txt next to this report's lab folder)

- /console/products/[handle]: 176.0 kB gz script on first load (74.8 kB beyond React/Next/webpack): page chunk 34.4 kB (product-editor, video-panel, share-sheet), shell 9.9, tailwind-merge chunk 9.0.
- /console/content: 154.4 kB (53.2 beyond framework): page 12.3 kB + shared 5458 chunk 11.1 kB (bars, contact, faq, menus).
- /console/orders: 147.0 kB (45.8 beyond framework): page 12.2 kB (filter-panel, orders-list) + shared 5.2 kB.
- Next heaviest by route table: /console/settings/[section] 151 kB, /console/look/customize 150 kB, /console/brand 146 kB.
- Framework alone is 98.4 kB of every page (React + Next + webpack).

## G. Round trips per page view (what production pays for)

Per console document request (bare GET), measured from the Postgres log:

| page | stmts | selects | tenant transactions (BEGIN) | set_config | DB connections used | ms |
|---|---|---|---|---|---|---|
| /console | 65 | 27 | 11 | 11 | 8 | 131 |
| /console/orders | 51 | 22 | 9 | 9 | 8 | 77 |
| /console/orders/1008 | 64 | 34 | 9 | 9 | 8 | 83 |
| /console/products | 45 | 20 | 8 | 9 | 8 | 71 |
| /console/analytics | 70 | 28 | 9 | 11 | 9 | 90 |
| /console/content | 63 | 33 | 9 | 9 | 8 | 47 |
| /console/customers | 36 | 15 | 7 | 7 | 8 | 51 |

- Each tenant read runs inside its own transaction: BEGIN + set_config + the select(s) + COMMIT, so roughly half of all logged statements (38 of 65 on Home) are transaction control. Whether each is its own network round trip depends on postgres.js pipelining; with a remote pooler assume several ms each.
- The same shop_trials / shop_domains / plan lookups are repeated 2-3 times inside one request (the repeated-statement column).
- Auth: every request makes **2** GET /auth/v1/user calls to the fake auth server (middleware getClaims + requireMember getUser). In this lab that is because the test JWT is HS256 (a symmetric key makes getClaims call Supabase; see src/lib/supabase/middleware.ts and src/lib/auth/session.ts). With asymmetric signing keys in production getClaims is local, leaving ONE sequential network call (getUser) before any page query. The count is observable only as requests on the fake: the fake does not log, so a wrapper in the lab folder recorded them.
- Every prefetch (Link in viewport) is a full request with the same 2 auth calls: Console Home page load = ~24 auth calls, Admin Merchants = 32, Admin Merchant detail = 53 (50 prefetched links). Prefetches ran 0-1 DB statements each here (layout only) but still hit auth.

## H. Slowest 10 interactions (ms)

| # | interaction | ms | kind |
|---|---|---|---|
| 1 | shop Place order tap -> order confirmation (/orders) [phone 390 Fast 3G] | 1820 | shop tap |
| 2 | shop Checkout tap -> checkout form visible [phone 390 Fast 3G] | 696 | shop tap |
| 3 | shop add to bag -> bag drawer open [phone 390 Fast 3G] | 634 | shop tap |
| 4 | shop Place order tap -> order confirmation (/orders) [phone 390 Slow 4G] | 618 | shop tap |
| 5 | shop Checkout tap -> checkout form visible [phone 390 Slow 4G] | 273 | shop tap |
| 6 | shop add to bag -> bag drawer open [phone 390 Slow 4G] | 218 | shop tap |
| 7 | Merchant (Kesar) sidebar click -> heading | 211 | click nav (median of 3) |
| 8 | Home sidebar click -> heading | 178 | click nav (median of 3) |
| 9 | Orders sidebar click -> heading | 128 | click nav (median of 3) |
| 10 | Merchants sidebar click -> heading | 123 | click nav (median of 3) |

All interactions in one list (top 40):

| # | interaction | ms | kind |
|---|---|---|---|
| 1 | shop Place order tap -> order confirmation (/orders) [phone 390 Fast 3G] | 1820 | shop tap |
| 2 | shop Checkout tap -> checkout form visible [phone 390 Fast 3G] | 696 | shop tap |
| 3 | shop add to bag -> bag drawer open [phone 390 Fast 3G] | 634 | shop tap |
| 4 | shop Place order tap -> order confirmation (/orders) [phone 390 Slow 4G] | 618 | shop tap |
| 5 | shop Checkout tap -> checkout form visible [phone 390 Slow 4G] | 273 | shop tap |
| 6 | shop add to bag -> bag drawer open [phone 390 Slow 4G] | 218 | shop tap |
| 7 | Merchant (Kesar) sidebar click -> heading | 211 | click nav (median of 3) |
| 8 | Home sidebar click -> heading | 178 | click nav (median of 3) |
| 9 | Orders sidebar click -> heading | 128 | click nav (median of 3) |
| 10 | Merchants sidebar click -> heading | 123 | click nav (median of 3) |
| 11 | Collections sidebar click -> heading | 119 | click nav (median of 3) |
| 12 | Admin Today sidebar click -> heading | 102 | click nav (median of 3) |
| 13 | Product sidebar click -> heading | 102 | click nav (median of 3) |
| 14 | Products sidebar click -> heading | 88 | click nav (median of 3) |
| 15 | shop Place order tap -> order confirmation (/orders) [desktop 1280] | 84 | shop tap |
| 16 | Billing sidebar click -> heading | 80 | click nav (median of 3) |
| 17 | Order sidebar click -> heading | 78 | click nav (median of 3) |
| 18 | Partners sidebar click -> heading | 75 | click nav (median of 3) |
| 19 | Content sidebar click -> heading | 71 | click nav (median of 3) |
| 20 | Activity sidebar click -> heading | 64 | click nav (median of 3) |
| 21 | Look sidebar click -> heading | 63 | click nav (median of 3) |
| 22 | Plans sidebar click -> heading | 62 | click nav (median of 3) |
| 23 | Activity sidebar click -> heading | 61 | click nav (median of 3) |
| 24 | Offers sidebar click -> heading | 60 | click nav (median of 3) |
| 25 | Customers sidebar click -> heading | 60 | click nav (median of 3) |
| 26 | Console: order page, Confirm -> toast | 59 | server action click->toast |
| 27 | Settings sidebar click -> heading | 59 | click nav (median of 3) |
| 28 | Client (Kesar) sidebar click -> heading | 56 | click nav (median of 3) |
| 29 | Credits and billing sidebar click -> heading | 55 | click nav (median of 3) |
| 30 | Apps sidebar click -> heading | 54 | click nav (median of 3) |
| 31 | Team sidebar click -> heading | 52 | click nav (median of 3) |
| 32 | Developer sidebar click -> heading | 50 | click nav (median of 3) |
| 33 | Communication app sidebar click -> heading | 49 | click nav (median of 3) |
| 34 | Console: /console/settings/store edit + Save -> toast | 48 | server action click->toast |
| 35 | Partner Clients sidebar click -> heading | 48 | click nav (median of 3) |
| 36 | Admin: send notice to one store -> toast | 47 | server action click->toast |
| 37 | Partner: save client billing -> toast | 46 | server action click->toast |
| 38 | Trials sidebar click -> heading | 45 | click nav (median of 3) |
| 39 | shop Checkout tap -> checkout form visible [desktop 1280] | 43 | shop tap |
| 40 | Notices (inbox) sidebar click -> heading | 41 | click nav (median of 3) |

## Caveats

- Localhost: no TLS, no CDN, no Vercel cold starts, no remote Supabase (Auth and DB in ap-south-1 from bom1 would add ~1-3 ms per DB statement and tens of ms per auth call), no real image bytes (products have no photos; LCP is a text/placeholder element on most shop pages).
- The browser's CPU throttle and Slow 4G / Fast 3G emulation (CDP) apply to the shop profiles only; latency emulation adds its RTT to every request, including loopback, so TTFB = RTT + ~1-5 ms.
- Medians of 3 (4 for desktop shop loads, 3 for throttled). Sample sizes are small; ranges are in the click table.
- Prefetches in the Postgres windows can inflate the statements-per-click counts slightly; the bare-request columns are exact.
- Data volume is a few thousand orders, not the 150k festive volume; list queries are paged (Orders HTML is ~200 KB for one page of rows).
