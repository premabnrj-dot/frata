# Starter 1: the universal shop
Status: active · Date: 2026-12-04 · Mockup: https://claude.ai/artifact/RdN8G4T2FKpdf8XoaaHPqv · Approved: owner, 2026-12-04 (all six calls as recommended; icons, white background and type added)

## Goal
Ranked problems (5) a premium storefront, built as code, and (4) mobile checkout conversion; also (1) COD/RTO and (2) size
and fit, because the product page is where those decisions are made. Every Studio site and every partner site starts from
`kit/starter` (ADR-0016), so a plain starter means every shop starts plain and Studio spends credits rebuilding the same
basics. Measures:
- A new Studio site looks finished before the first chat: home, menu, search, collections with filters, a full product
  page and the bag, all from the shop's own data.
- Studio's first-turn credits fall, because a first "redesign the home page" stops rebuilding the header, cards and grid.
- Starter bar (docs/specs/2026-11-12-kit-and-fleet.md § 3): every budget ≥ 10% under, both widths screenshotted, the
  checkout handoff end to end, accessibility pass.
- The 1·9 gate passes on a fresh site: first-load JS on the product page ≤ 120 kB gzipped.

## Job
A shopper arriving from Instagram on a mid-range Android phone finds the piece, picks a size with confidence, sees when it
arrives and that COD is open, and reaches Frrata's checkout. The shop owner never wrote code for any of it.

## Research
Full notes: this session's research report (2026-12-04). Sources dated in the last 12 months; anything older is marked.
- **Shopify Horizon 4.5.0 (2026-11-10).** Table stakes now: slide-out bag, quick add, swatches on cards and in filters,
  size chart, shipping info on the product page, mega menu, sticky header, recommendations, recently viewed.
  Taken: that element list as the checklist. Skip: 41 sections and 94 blocks. Customisations lost on Horizon 4.5 upgrades
  (reviews, Nov 2026) are why our starter stays plain code a site owns, with data-driven content, not a block system.
- **Bewakoof (fetched 2026-12-04).** A utility row (offers, track order, contact), three top categories, a "shop for" split,
  social proof counters. Taken: top categories as the first thing in the menu; track order and contact in the footer.
  Snitch, The Souled Store, COS: pages refused automated reads; no current source found.
- **Baymard.**
  - Product List UX 2025 (2025-09-09): 78% of mobile sites mediocre or worse. Rules: colour swatches on the card, applied
    filters shown as chips, several values of one filter at once, sorts price, newest and best-selling.
  - Mobile filters (2026): a separate filter screen with a sticky "Show N results" button.
  - Product Page 2026 (2026-03-18) and apparel and returns notes (Nov 2026): size buttons, not a dropdown; the size
    guide link beside the sizes; a specific delivery estimate on the product page; thumbnails for extra photos.
  - Search 2026: 56% mediocre or worse. Rules: suggestions that help write the query; a visible submit; tolerate typos.
  - Cart abandonment 2026: unexpected costs are the top cause. Rule: show delivery charge and COD charge before checkout.
  Taken: every rule above that the API can already feed (Design, Phase 1).
- **India.**
  - CCPA dark-pattern guidelines (2023; June 2025 self-audit advisory): no false urgency, no drip pricing. Taken: no
    countdown in the announcement bar; an offer's end date shown only from `offers[].endsAt`, never invented.
  - Legal Metrology (Packaged Commodities) Amendment Rules 2026 (notified 2026-02-13, in force 2026-07-01):
    country-of-origin search and sort for imported goods. The older declarations (MRP "inclusive of all taxes", maker,
    month and year) are unverified as current: Phase 2 runs `integration-researcher` on the gazette text.
  - COD is about 45% of Indian D2C orders in 2026 (vendor reports). Taken: COD, its charge and its limits on the product
    page and in the bag.
- **Speed.** Core Web Vitals (web.dev 2025-05-07): LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1. Taken: the one LCP image
  eager with `fetchpriority=high`; width and height on every image; no client JS for filters (links, not state).
- **Code (audit 2026-12-04).** The starter is 15 files, about 670 lines. Home is a bare grid. It has no menu, search,
  filters, collections index, loading, error or 404 page. The API already answers about 30 fields the starter never shows
  (below).

## What the API already answers that the starter does not show
| Resource | Unused today |
|---|---|
| `content` | announcements, menus (main, footer, phone tabs; 3 levels), contact, pages list |
| `offers` | the live offer bar |
| `shop` | status and pause, delivery (charge, free above, days, zones), returns, prices include GST, social (Instagram, WhatsApp), SEO, jsonLd, cart limits |
| `collections` | the index, with images |
| `facets` + `filter/page/{n}` | sizes, colour families, price bands, in-stock; sort new and price |
| `search?q=` | everything |
| product | size chart and how to measure, model height and size worn, stories, "wear with" pairs, offers, breadcrumb, colours, MRP, availability words (only 2 left, ships by), SEO, jsonLd |
| lists | page 2 and on |

## Design (mockup: docs/mockups/2026-12-04-starter-universal.html)
**Phase 1: everything the API already answers. No API change; the starter only.**

The site chrome:
- **Announcement bar** from `content.announcements` and the `offers.bar`. One line. Several rotate only on tap, never on
  a timer. No countdown.
- **Header.** Logo, search, bag with a count. A menu button on phone; the main menu across the top on desktop, with a
  drawer on phone and a panel on desktop for the second and third levels. Sticky, and it never covers focus (WCAG 2.4.11).
- **Footer** from `content.menus.footer`, contact, WhatsApp and Instagram from `shop.social`, and the legal block (kept;
  `check.mjs` requires it).
- **Paused and opening-soon banner** from `shop.status` and `shop.pause`.
- **Phone tabs** from `content.menus.tabs`, when the shop has set them.

The pages:
- **Home.** If the shop has a page with handle `home`, its blocks lead. Then automatic sections built from data:
  - collection tiles from `collections`;
  - "New in" (`filter` sorted new);
  - promises from shop facts: COD, delivery days, returns;
  - an Instagram link.
  Nothing on the home page is text Frrata wrote for the shop.
- **Collections index** (`/collections`): tiles with images.
- **Collection** (`/collections/<handle>`):
  - Sort, and Filter on phone as a full-screen sheet with "Show N" (N from `facets`).
  - Filters: size, colour, price and in stock, several values each, applied filters as chips.
  - Numbered pages with plain links.
  - Filters are links and server rendering, so no client JS.
- **Search** (`/search?q=`). A form that works with no JS, and suggestions from collection and menu titles typed in. The
  results grid, "No results for …" with the collections below it, and a query capped at 60 characters.
- **Product page.**
  - Gallery: swipe on phone, thumbnails on desktop, tap to open full screen. No pinch library.
  - Title, then price and struck prior price as the API gives them. MRP shown only when it differs, with "Inclusive of
    all taxes" when `pricesIncludeGst`.
  - Offers, if any.
  - Colour links between products, from `colours`.
  - Size buttons, and "Size guide" beside them opening a sheet: the chart, how to measure, the model's height and size worn.
  - The availability words: only 2 left, ships by.
  - Add to bag, sticky at the bottom on phone.
  - Delivery: "Delivered in 3–5 days" from `shop.delivery`, with each zone's days when the shop has zones; no PIN code
    field until Phase 2. COD with its charge and its limits. Returns from `shop.returns`.
  - Description and details in accordions, then stories and "Wear it with" (`pairs`).
  - Breadcrumb, SEO and jsonLd.
- **Bag.** A drawer opens on Add, and the `/bag` page stays. Each line shows its photo, size, and quantity −/+ within
  `cart.maxQty`; lines are capped at `cart.maxLines`. The delivery charge, "free above ₹X" and the COD charge are words
  from `shop`, never computed (rule 2). Checkout goes through `cartLink()`.
- **Policies, FAQ, About** from `pages` and `faq`; `policies` when 2027-01 is released.
- **States.** `loading.tsx`, `error.tsx` and `not-found.tsx` on every route. Empty bag, empty collection, no results.
  Sold out as a whole product. A paused shop.

Speed and caching, which the starter enforces because the agent cannot change `scripts/`:
- `next/link` with `prefetch={false}` everywhere. Seen 2026-12-04: a redesigned home that prefetched every card spent the
  test key's 300 reads a minute in two views, and the preview answered 500.
- `check.mjs` fails a `<Link>` without `prefetch={false}`, and a fetch without `revalidate`.
- One `shop` read per request, through React `cache()`.

**Phase 2: what needs the API first** (additive, a new version, `frata-storefront-api`, `api-contract-reviewer`).
Ordered by the ranked problems:
1. **Delivery date by PIN code** (problems 1 and 4): a PIN field on the product page and in the bag, "Arrives by Tue
   9 Dec", COD yes or no for that PIN. Needs a serviceability read from Shiprocket, cached.
2. **Legal declarations** on the product page: country of origin, maker or importer, net quantity. Needs the fields in
   the catalogue and the API, and the gazette rechecked first.
3. **More photos on the card** (second photo on hover or swipe) and **product video**.
4. **Notify me when back**, which needs a shopper contact and consent: EkCode.

**Phase 3: later, each with its signal.** Reviews and ratings (no reviews module exists; signal: the reviews module is
planned); wishlist and account (EkCode sign-in on the site); Instagram feed (Meta's API terms); blog and lookbook (page
`kind` grows); store locator (a brand with stores asks).

## Design review
- **UI/UX.**
  - Primary actions: phone, Add to bag; desktop, Checkout.
  - Each page's states are listed above.
  - Keyboard: the drawer and sheets trap focus and close on Escape; skip link.
  - Labels on every control.
  - 44 px targets (the starter's own rule; WCAG 2.5.8 asks 24).
  - No drag-only control (WCAG 2.5.7): the gallery has arrows.
  - Norman: the size guide sits where the size is chosen; constraints over refusals (sold-out sizes disabled, not an
    error after Add); feedback after Add (the drawer).
- **Tenancy.** n/a in the site: one read-only key from env (ADR-0014, ADR-0018). No new table. The API is unchanged in
  Phase 1.
- **Modularity.** Starter files only: `app/`, `components/`, `lib/`. Partners and Studio can edit the same directories
  (`ALLOWED_DIRS`). `components/frrata/` stays kit-owned.
- **SSOT/DRY.**
  - Prices, availability words, delivery and returns come from the API as given; never computed (rule 2).
  - Brand colours and fonts come from `shop.brand` via `<BrandStyle>`.
  - The menu comes from `content.menus`; nothing hard-coded.
- **YAGNI.** No block engine, no theme settings, no client state library, no carousel library, no new dependencies.
- **KISS.** Server components and links. Client JS only for the bag (localStorage), the drawer and sheets, and the
  gallery's swipe.
- **Scalability.** A shop with 5000 products:
  - lists are paged (48 a page), search returns 48, facets are one call;
  - with `prefetch={false}` and 60 s caching, a page view costs 2–4 reads, under the key's limit.
- **Performance and speed.**
  - Budgets: first-load JS on the product page ≤ 108 kB gzipped (10% under the gate's 120); the home page's HTML ≤
    270 kB; one preloaded font; one priority image a page (the home hero or the first product photo); CLS 0 from
    width and height on every image.
  - Measured on the built starter in the plan's task 0, against the House of Ayuda test key.
- **Reliability.**
  - An API error gives `error.tsx` with a retry, and the legal footer still renders from cached `shop`.
  - A 429 is retried once after `Retry-After` on the server, then the error page.
- **Security.**
  - The key stays on the server.
  - No `dangerouslySetInnerHTML` except jsonLd.
  - Search `q` is capped and echoed as text.
  - Menu links are shop paths or https only; others are dropped.
  - WhatsApp links are built from `shop.social.whatsapp` digits only.
  - The bag in localStorage holds variant ids and quantities only.
- **Motion and visuals.** One drawer and sheet slide; the sheet fades in under reduced motion. Pictures: the size guide's
  how-to-measure diagram as SVG in `components/`; promise icons as inline SVG (the starter's own, no icon font).
- **Unit economics.** Fewer credits per first Studio chat and fewer build minutes (fewer rebuilds of basics). No change to
  what a merchant pays.
- **Theme blocks.** n/a: themes retire. The old section list (hero, tiles, rails, promises, shop the look) is only a
  checklist.
- **Storefront API.** Phase 1: no change. Phase 2: a new version, additive; `api-contract-reviewer`.
- **Blast radius.**
  - `kit/starter` is copied into new sites only; existing sites keep their code (ADR-0016). House of Ayuda (a test store)
    is reseeded from Starter 1.
  - The instruction files (CLAUDE.md, SKILL.md) change, so `src/domains/sites/instructions.ts` SHAs change, and the mount
    check must be updated in the same release.
  - The gate's `firstLink` needs home to link a product and a collection; it still does.
- **Stress test** (to finish after the mockup is drawn). Each control against the API answer it reads:
  - filters with no facets: hidden;
  - a product with no size chart: no link;
  - a shop with no menus: the collections become the menu;
  - a shop with zones but no PIN field (Phase 1): each zone's days listed;
  - a paused shop: Add to bag hidden, and the banner shown.

## Out of scope
Reviews, wishlist, account, Instagram feed, blog, store locator, Hindi toggle (no current usage source), video,
back-in-stock. Each signal is in Phase 2 or 3 above.

## Facts used
Research report 2026-12-04 (Baymard 2025-09-09, 2026-03-18, Nov 2026; Shopify Horizon 4.5.0 2026-11-10; web.dev
2025-05-07; Legal Metrology Amendment Rules 2026 via SCC Online 2026-02-21; CCPA advisory June 2025; vendor COD reports
2026). Starter audit 2026-12-04.
