# Starter 1: the universal shop — plan
Status: active · Date: 2026-12-04 · Spec: docs/specs/2026-12-04-starter-universal.md
**Mockup:** https://claude.ai/artifact/RdN8G4T2FKpdf8XoaaHPqv (docs/mockups/2026-12-04-starter-universal.html, v2)
**Approved:** owner, 2026-12-04 (mockup approved, then icons, white background and better type added; v2)
**Review:** architecture-reviewer 18 findings fixed below, 2026-12-04
**Review:** security-reviewer 11 findings fixed below (H1 by owner call 7), 2026-12-04
**Review:** speed-reviewer 10 findings fixed below, 2026-12-04
**Review:** words-reviewer 20 lines fixed below, 2026-12-04

## Review fixes (2026-12-04) — these override the task table below where they differ
Owner call 7 (2026-12-04): **a live key's search is counted per shop, not per network address** (security H1). Frrata side, task K·2.

**Frrata side (lane K, before the starter release):**
- K·1 Reseed without SQL (arch blocker, security H2): `openMount` (`src/lib/studio/mount.ts`) — when the recorded base
  commit's instruction files differ from kit/starter's and `main`'s match, mount `main` and log `reseeded`; never for the
  session's own branch. Tests in mount.test.ts. 2·2(3)'s production statement is dropped. Registered sites today: 1 (prod,
  2026-12-04), so call 4 holds by reseeding that one.
- K·2 Search per shop (owner call 7): `src/lib/storefront-api/request.ts` counts a live key's search per key, like G·1
  does for test keys. Tests; `security-reviewer` on the diff.
- K·3 One source for promise words (arch 6): `scripts/kit-sync.mjs` generates `kit/starter/lib/promises.ts` from
  `deliveryWindow`/`returnsWords` (`src/domains/brand/checkout.ts`), pinned in `kit.test.ts` like `cart-link.ts`.

**Starter (kit) changes to the tasks:**
- Reads (speed 4–5, arch 18): one `cache()`d `chrome()` reads `shop`, `content`, `offers` together for layout and
  metadata; every page's reads in one `Promise.all`. Reads per page are written into 0·1 (home ≈ 6, collection ≈ 5,
  product ≈ 4, search ≈ 4, bag 3). No 429 retry (security L1, arch 12): keep `lastGood`; search shows its own
  "Search is busy" state on 429.
- Bag (speed 1, arch 5, security M1): no product reads. At Add, `bag.v2` stores variant id, qty, handle, title,
  "Size · Colour", price, prior price, the smallest photo with width and height; `bag.v1` still read; caps from
  `shop.cart`. Checkout reprices. The spec's Security line is corrected.
- Client JS (speed 2, arch 9): menu, filter, sort, size guide and full-screen gallery are `popover`/`<dialog>`/`<details>`,
  GET forms and scroll-snap with anchors — server HTML, one shared ≤ 1 kB helper. Client JS only for the bag, Add and
  the header count. The bag drawer loads on first Add (`next/dynamic`). The menu is rendered once (no duplicate tree).
  Per-route JS budget in the `starter-pages` flow: product ≤ 108 kB, others ≤ 106 kB (owner 2026-12-04: Next and React alone are 104.4); 0·1 records today's baseline and
  each part's kB. Studio's pane runs no scripts, so every page must read right without them.
- Fonts (owner 2026-12-04, replacing speed 3 / security L4 / arch 15): **brand fonts only.** The built-in Fraunces and Inter Tight
  (`components/frrata/fonts.ts`, `next/font`) are removed; headings and body come only from the brand's fonts through
  `BrandStyle` (Google's stylesheet, preconnect to both hosts, weights 400, 500 and 600 so headings at 500 render); a shop with no
  brand record gets the system serif and sans-serif. The type scale stays. Deviation row: default fonts dropped (about 200 kB
  with the rupee sign, rarely applied). This also lets `next build` run with no route to Google (Studio's sandbox, an offline partner).
- White page contrast (arch 8): `BrandStyle` uses the defaults for text, secondary text or accent below 4.5:1 on white,
  control edge below 3:1. Tested.
- Links (arch 10, security L3): store paths kept as `/`, `/products`, `/collections`, `/pages`, `/faq`, `/search`;
  `/policies/<kind>` → that `shop.policies` URL; anything else → `checkoutOrigin` + path. Guard
  `^\/(?!\/)[a-z0-9/-]{0,199}$`. WhatsApp `https://wa.me/` + `^91\d{10}$`; Instagram handle `^[A-Za-z0-9._]{1,30}$` else
  hidden. `components/blocks.tsx` gains the same guard.
- Filters and search (security M2, L2): the API query is built only from allowed names with `URLSearchParams`; values only
  from `facets` ids; page 1–13; anything else 404 with no read. `q` trimmed, spaces collapsed, lowercased, 2–60; never in
  the title or metadata; `/search` and filtered URLs `noindex`. "Show N" shows the current total (no JS recount):
  Deviation row.
- Gate (arch 4): `app/robots.ts` and a `noindex` robots meta whenever `VERCEL_ENV !== 'production'`; 0·2 asserts each gate
  check item, not only the verdict.
- check.mjs (security M3, arch 13–14): keep `<header>` with `<Logo>` in `app/layout.tsx`; apply the no-raw-`<svg>` rule to
  the header and menu files too and drop the `<nav>` exemption; `components/icons.tsx` may hold only the mockup's symbols
  and no `<text>`, `<image>`, `<foreignObject>` (not KIT_OWN); `<Link` without `prefetch={false}` read across lines, and
  `router.prefetch` refused; `fetch(` only in `lib/frrata.ts`. Rule tests live in `src/lib/sites/__tests__/kit.test.ts`
  (or the kit test), never as fixtures inside kit/starter.
- Unchanged on purpose (arch 16): `next.config.mjs` (the push policy compares it) — so security L4's headers wait for the
  next config release, written as accepted for the pilot; `starter.ts` needs no change (hashes computed at run time).
- Product page (arch 7, 17): colour picks within the product (photos filtered by `image.colour`); breadcrumb's middle level
  from `menus.main`; only API facts drawn — `badge` (no invented "New"), the `howToMeasure` text and the chart's own columns
  (no drawn Bust/Waist/Hip labels), returns words from `shop.returns` (no "free pickup") — Deviation rows.
- States (arch 18): `global-error.tsx` for a root layout failure.
- Regression net (arch 11): flow 92-storefront-sale's starter step moves to a shared helper `starter-pages` reuses; 2·1
  runs `storefront-sale,studio-agent,studio-pentest` too.
- Words (words-reviewer): shop strings as reviewed — "Pay on delivery" never "COD" in starter words;
  "No results for “{q}”. Check the spelling or pick a category."; "You can add up to {n} items. Remove one to add this.";
  "Show {n} products"; Remove with an aria-label naming the item; "₹{x} extra" for the COD charge in the bag and
  "₹{x} charge" on the product page (as drawn). Owner parity review 2026-12-04 puts the mockup's own words back for these:
  "Something went wrong" (an error), "We’re taking a short break — back on {date}" (paused), "No products match" + "Clear all"
  (an empty list), one button "Checkout" (the bag), "Continue shopping" a link. Sample-data contradictions in the mockup are not built (data comes from the API).

**Release 2·2, replaced:** (1) stop open Studio sessions on the test store; (2) the owner makes one commit to the site's
`main` from a clean Starter 1 checkout (a script this session prepares; a one-time ruleset bypass named in the commit),
keeping only test-site files the starter lacks; (3) a check asserts `main`'s tree equals `starterBlobs()` and
`instructionDrift` is empty; (4) the release goes to main; K·1 makes the next chat start from `main`.

**Owner step for 2·2 (script: `scripts/site-reseed.mjs`).**
1. `git clone https://github.com/FrrataGit/site-d70576bf site && cd site` (a clean checkout of `main`).
2. From the Frrata repo at the release commit: `node scripts/site-reseed.mjs /tmp/starter1` (kit/starter's tracked files; no
   node_modules, build or env file).
3. In the site checkout, delete the files the starter has and copy `/tmp/starter1/.` over it, keeping only test-site files the
   starter lacks. One commit to `main` (the ruleset bypass, once, named in the message), push.
4. `node scripts/site-reseed.mjs --check FrrataGit/site-d70576bf` (read-only; needs `gh`) prints PASS when every starter file
   is on `main` with the same blob SHA and `instructionDrift` is empty, FAIL with the paths otherwise. `--strict` also fails on
   test-site files the starter lacks. Only after PASS does the release go to main.

## Owner calls (2026-12-04, all as recommended)
1. Home: the shop's `home` page leads, then automatic sections from data.
2. Bag: a drawer on Add; `/bag` stays.
3. Phase 2 order: delivery date by PIN code, legal declarations, more photos and video, notify me.
4. Existing sites keep their code. New sites get Starter 1. The test store is reseeded.
5. Page background always white (`#fff`); the brand colour for accents only.
6. Search suggestions come from collection and menu titles only.
Added with the approval: one line-icon set (inline SVG sprite); type is Fraunces for headings and Inter Tight for body,
scale 12/14/16/20/28/40 (56 for the desktop hero), weights 400/500/600, tabular figures for prices. The shop's own fonts
from its brand settings replace the two when set.

## Where the work happens
Only `kit/starter/**`, plus the Frrata side of shipping it:
- `src/domains/sites/instructions.ts` and its starter hashes (`src/lib/studio/starter.ts`);
- the 1·9 gate's fake;
- the docs.
No Storefront API change, no migration and no console screen in Phase 1.

**Rules that already bind the starter** (kit/starter/CLAUDE.md; `scripts/check.mjs`):
- the key stays on the server;
- no price arithmetic; availability words only from the API;
- the legal block in the layout;
- plain text content (`jsonLd` is the exception);
- `/products/<handle>` and `/collections/<handle>` paths kept;
- checkout only through `cartLink()`;
- colours and fonts only through `<BrandStyle>`;
- `<Logo>` in the header.

## Regression net first (rule 5)
| 0·1 | **Run the starter locally against the e2e stack.** Boot it (`npm run e2e` stack: seed shop, Storefront API on loopback) with `FRRATA_API_ORIGIN` pointed at it and a test key from the seed. Record: each page's HTML bytes, the first-load JS of `/products/<handle>` (gzip), screenshots of home, collection, product and bag at 390 and 1280. Write the recipe as `kit/starter/scripts/` nothing (the agent can't change scripts); put it in `e2e/` as flow `starter-pages` (next free number): it builds the starter, starts it on the stack, and asserts 200 on home, a collection, a product, `/bag`, `/search?q=kurta`, `/collections`, a 404 | `npm run e2e -- --only starter-pages` green on today's starter | Sonnet |
| 0·2 | **The gate against the starter.** The 1·9 gate's checks (`src/domains/sites/gate.ts` `judge`) run on that local starter in a unit-free script, `e2e/` helper: passes today; it must pass after every task | the flow asserts the gate's verdict `passed` | Sonnet |

### 0·1 and 0·2 recorded (2026-12-04, flow `starter-pages` = e2e/flows/107-starter-pages.mjs, helper e2e/starter.mjs)
The flow builds `kit/starter` against the stack (build 16 s), serves it with `VERCEL_ENV=preview`, and writes `e2e/.out/starter-pages.json`.
Its key is made in the Console as a brand makes one (a live key answers only while the Website runs on its own domain,
drizzle/0142). 92-storefront-sale's starter step uses the same `buildStarter`; two flow-only fixes beside it: the legal name is
read from the database (62-billing renames it, so `--only storefront-sale` alone failed), and its partner clean-up deletes the
rows that reference the partner first (the credits and billing tables had made it fail).

**Today's numbers** (the starter as it stands; the stack's seed shop):

| Route | HTML bytes (gzip) | First-load JS, gzip: a browser / the gate's count | API reads, cold server |
|---|---|---|---|
| `/` | 9,856 (2,932) | 104.4 kB / 143.1 kB | 2: `shop`, `products/page/1` |
| `/collections/kurtas` | 10,906 (3,037) | 104.4 / 143.1 | 2: `shop`, `collections/kurtas/page/1` |
| `/products/chanderi-kurta-set` | 13,343 (3,918) | 105.2 / 143.9 | 2: `shop`, `products/<handle>` |
| `/bag` | 9,998 (2,865) | 105.5 / 144.2 | 1: `shop` |

- Parts of the first load: Next and React's own runtime is 104 kB of it; the starter's code adds 0.4 to 1.1 kB. "The gate's
  count" adds the `nomodule` polyfills file (about 39 kB) that no current browser downloads, because the gate sums every `<script src>`.
- Reads are counted at the proxy on a freshly started server per page, with `.next/cache/fetch-cache` emptied first (that
  directory keeps answers across restarts) and a probe that renders no page (a probe through `/bag` warmed `shop`). Next also
  folds the layout's and the page's identical `shop` reads into one.
- `/collections`, `/search?q=kurta`, `/faq` (the seed has no FAQ page), an unknown product and an unknown path answer 404 today;
  1·3 and 1·5 flip the first two rows of the flow's `ROUTES`.

**Findings that change the plan:**
1. **The first-load budgets could not hold.** "Others ≤ 100 kB" is below Next and React's own 104.4 kB. **Owner 2026-12-04: the
   product page ≤ 108 kB gzip, every other route ≤ 106 kB**; the flow asserts both (1·10's bar and the starter-pages flow follow).
2. **The 1·9 gate fails today's starter on three checks, not none** (the plan said "passes today"): `noindex` on home and
   product, `robots.txt` (no `app/robots.ts`), and `first_load` (143.9 kB against its 120 by the gate's count). 1·1 fixes the first
   two. The third is the gate's counting: `scriptSources` in `src/domains/sites/gate.ts` should leave `nomodule` scripts out
   (a browser that runs modules never fetches them), or no Next site can pass; a change to Frrata's gate, outside Phase 1's
   files (owner to say).
3. **`next/font/google` cannot build without the network**: with no route to `fonts.googleapis.com` (a network namespace with no
   interface) `next build` exits 1 with "Failed to fetch `Fraunces` from Google Fonts". With the network it builds, and the font
   files are self-hosted in `.next/static/media`. Studio's sandbox reaches `api.frrata.shop` only and allows no package
   registry (`src/domains/studio/policy.ts`: `ALLOWED_HOSTS`, `allowPackageManagers: false`), so it cannot `npm ci` or
   `next build` in any case: the build is the host's (Vercel, with network) or a partner's computer. The font fallback in
   the plan's Fonts line is therefore not needed for Studio; it stays for a partner building offline.
4. `shop.brand` is "Frrata's neutral defaults until the brand saves its own" (Inter for both fonts), and null only in the API's
   edge cases; so the default fonts Fraunces and Inter Tight reach a shop only when `brand` is null. The plan's rule is built as
   written; the owner may want "the neutral default fonts" to mean the default pair too.

### 1·1 built (2026-12-04)
Built as the review fixes say: `BrandStyle` (white `--page`, the brand's background kept only as a variable, the contrast
fallback, the type scale `--t-12`…`--t-56` with `--lh-*`/`--ls-*`, brand fonts at 400 and 600 with both hosts preconnected,
default fonts through `components/frrata/fonts.ts`); `components/icons.tsx` (the mockup's 27 symbols, pinned path for path to
the mockup in `kit.test.ts`); `lib/frrata.ts` `shop()` and `chrome()` through `cache()`, no 429 retry; `check.mjs` rules 7 and 8 and the
header rule changes, each planted and watched fail in `src/domains/storefront-api/__tests__/kit.test.ts`; `app/robots.ts`
and `noindex` whenever `VERCEL_ENV` is not `production`; `starter-pages` expects the gate's robots and noindex items to pass.
- **`chrome()` has no caller yet**: the layout still calls `shop()` (a `chrome()` call now would add two reads to every page for
  nothing). 1·2 switches the layout to it.
- **The rule found three real bugs at once**: `ProductCard` and two links in `blocks.tsx` prefetched (each card prefetched its
  product on view). All three now say `prefetch={false}`.
- **After 1·1 the gate fails only `first_load`** (finding 2 above). First-load JS rose 0.1 kB (104.5 / 105.3 / 105.6 kB);
  HTML rose from 9.9 to 21.3 kB on home (the icon sprite and the font CSS), 4.9 to 5.3 kB gzip.
- **Fonts, measured at build** (default Fraunces and Inter Tight, `next/font`, latin, weight axis only, `preload: false`): the
  latin files are 36.6 kB and 44.9 kB, 81.5 kB for the pair, over the plan's 60 kB, and 2 files. `₹` (U+20B9) is in the
  latin-ext range, not latin, so a page with a price also downloads the latin-ext files, 33.6 kB and 89.8 kB: about 205 kB of
  fonts on a page with a price. By the `unicode-range` in the generated CSS; not measured in a browser, because the e2e shop
  has a brand record (Inter) and so never uses the defaults. Choices for the owner: static 400 and 600 files, system fonts for
  the default, or a trimmed font; until then the defaults are as the plan says. Headings are weight 500 as the mockup draws
  them; a brand's fonts load only 400 and 600, so its headings draw at 400.
- **A non-Vercel host never indexes**: `VERCEL_ENV` is unset there, so the site is `noindex` and robots disallows all. As the
  plan says (`!== 'production'`); a partner hosting elsewhere needs a switch (not built).

## Phase 1 tasks
Each task ends with: `npm run check` and `npm run build` inside `kit/starter`; the `starter-pages` flow; `impact-reviewer`
on the diff; screenshots at 390 and 1280 compared with the mockup section named.

| # | Task | Files | Verify | Lane |
|---|---|---|---|---|
| 1·1 | **Foundations.** (a) `components/frrata/brand-style.tsx`: page background fixed white (owner call 5) as `--page`, the brand's `background` no longer painted on the page; default fonts Fraunces and Inter Tight when the shop has no brand record; the type scale as variables (`--t-12`…`--t-56`, line heights, tracking). (b) `components/icons.tsx`: one sprite, `<Icon name>` (24 px, stroke 1.5, `currentColor`, `aria-hidden`; the button carries the label), the mockup's set. (c) `lib/frrata.ts`: `shop()` through React `cache()`; a 429 retried once after `Retry-After` (≤ 2 s), then thrown. (d) `scripts/check.mjs`: fail a `<Link` without `prefetch={false}`; fail a fetch in `lib/` without `revalidate` or `cache: 'no-store'`; allow `<Icon` in the header while still failing a raw `<svg>` there (the logo rule). Gate tests for each new rule, run against the file that describes it | brand-style, icons, frrata.ts, check.mjs, globals.css | check.mjs's own fixture test (kit/starter/scripts) passes and fails as written; the flow | Opus (check.mjs is the starter's gate) |
| 1·2 | **Site chrome** (mockup a, b): the announcement bar (`content.announcements` + `offers.bar`, one line, tap to see the next, no timer, no countdown); the sticky header with menu, logo, search and bag with count; the menu drawer (phone, three levels, "View all") and panel (desktop) from `content.menus.main` (no menus → collections); the footer from `content.menus.footer`, `content.contact`, `shop.social` (WhatsApp digits only), the legal block kept; phone tabs from `content.menus.tabs`; the paused or opening-soon banner from `shop.status`/`pause` (Add to bag hidden). Menu links: shop paths or https only | app/layout.tsx, components/header, menu, footer, announce | flow: menu opens, Escape closes, focus returns; a paused fixture hides Add | Sonnet |
| 1·3 | **Home and collections index** (mockup a): the `home` page's blocks first (`pages/home`, absent → skipped), then collection tiles, New in (`filter/page/1?sort=new`, 8), promises from `shop` (COD, delivery days, returns), the Instagram link. One priority image. `/collections` with tiles. Home keeps a link to a product and a collection (the gate's `firstLink`) | app/page.tsx, app/collections/page.tsx, components/tiles, promises | flow; the gate passes | Sonnet |
| 1·4 | **Collection** (mockup d): sort and filter as links (`filter/page/{n}` with the fixed query order), the phone filter sheet with "Show N" from `facets`, chips for applied filters with remove links, numbered pages, colour dots on cards, an empty state. No client JS for filtering (the sheet is `<dialog>` with a form that submits GET) | app/collections/[handle], components/filters, card.tsx | flow: a size filter narrows, chips remove, page 2 loads | Sonnet |
| 1·5 | **Search** (mockup c): `/search?q=` (≤ 60 characters, echoed as text), a form that works without JS; suggestions while typing from collection and menu titles already on the page (no extra reads); "No results for …" with the collections | app/search, components/search | flow: a query finds the seed kurta; an unknown query shows the empty state | Sonnet |
| 1·6 | **Product page** (mockup e, f): the gallery (swipe with scroll snap on phone, thumbnails on desktop, arrows so no drag-only control, tap for full screen); the breadcrumb; the price as given, MRP only when it differs, "Inclusive of all taxes" when `pricesIncludeGst`; offers; colour links; size buttons with the size guide sheet (chart, how to measure with a small SVG figure, the model line); availability words; Add to bag sticky on phone; delivery, COD (charge and limits) and returns rows from `shop`; description and details accordions (`<details>`); stories; "Wear it with"; `seo` and `jsonLd` | app/products/[handle], components/gallery, size-guide, buy-box | flow: size guide opens and closes; sold-out size disabled; first-load JS ≤ 108 kB gzip | Sonnet |
| 1·7 | **Bag** (mockup g): the drawer on Add (focus trapped, Escape closes); lines with photo, size, −/+ within `cart.maxQty`, remove, at most `cart.maxLines`; the delivery charge, "Free delivery above ₹X" and the COD charge as words from `shop` (no sums); "Total at checkout"; Checkout through `cartLink()`. `/bag` renders the same view. Photos and titles for bag lines come from `products/{handle}` reads on the server for the lines' handles (stored in localStorage beside the variant ids), capped at 20 | components/bag-drawer, bag-view, lib/bag.ts | flow: add, change quantity, reach the checkout link with the right `l=` | Sonnet |
| 1·8 | **States** (mockup h): `loading.tsx`, `error.tsx` (Try again), `not-found.tsx` at the root and per route that needs its own; empty bag, empty collection, no results, whole product sold out | app/** | flow: a missing handle gives the 404; a fixture error gives the error page with the legal footer | Sonnet |
| 1·9 | **Instructions and version.** kit/starter CLAUDE.md and `.claude/skills/frrata-site/SKILL.md`: add the new rules (prefetch off, white page, icons from `<Icon>`, the type scale, suggestions from titles only); `package.json` version 2026.12.1. Then `src/lib/studio/starter.ts`'s expected instruction hashes follow the starter (they are computed from kit/starter; confirm, and update the test fixtures) | kit/starter/CLAUDE.md, SKILL.md, package.json, src/lib/studio/starter.ts | `npm test` (mount tests) | Opus |
| 1·10 | **The starter bar** (kit-and-fleet § 3): every budget ≥ 10% under (first-load JS on the product page ≤ 108 kB gzip; home HTML ≤ 270 kB; one preloaded font pair; one priority image a page; CLS 0); screenshots of every page at both widths; the checkout handoff end to end on the stack; a keyboard and screen-reader pass (axe on each page plus a person's pass written down) | — | numbers in this plan; `mockup-parity-reviewer` passes | Sonnet + mockup-parity-reviewer |

## Release
| 2·1 | `npm test`, typecheck, `npm run e2e -- --only starter-pages,studio,site-preview`; push to main with the owner's go-ahead |
| 2·2 | **The test store reseeded** (owner call 4). The site repository's `main` must hold Starter 1, or every Studio mount is refused once 1·9's instruction hashes change (the drift check compares the site's instruction files with kit/starter's). Order: (1) the owner replaces `FrrataGit/site-d70576bf` main with Starter 1 (a zip this session prepares; GitHub › Add file › Upload, one commit), (2) the release goes to main, (3) with the owner's go-ahead, one production statement sets `canceled_at` on the site's earlier Studio rows, so a new chat starts from the reseeded `main`, not from the last Studio commit. Until (1) and (2) both land, Studio on the test store refuses to start: do them in one sitting |
| 2·3 | After: production errors for the Studio and site pages within the hour and the next day; one Studio chat on the test store reaches Ready with Starter 1 in the panel |

## Deviations
| Mockup element | What was built | Reason | Owner seen |
|---|---|---|---|
| Fonts: Fraunces for headings, Inter Tight for body (§ Type) | The shop's own fonts only (brand record), at 400/500/600; the system serif and sans-serif when it has none | Owner 2026-12-04: the pair weighed about 200 kB with the rupee sign and was rarely applied | Yes (owner decision) |
| Header: bottom tabs from `menus.tabs` (task 1·2) | Not built | The mockup does not draw them, and a fixed bar would sit under the product page's sticky Add; owner to draw them first | Pending |
| Menu footer: "Track order" | Shown only when the shop's menus carry such a link | The API gives no track-order address | Pending |
| Desktop mega panel: the "New in kurtas" feature image | Not drawn | The API gives no menu image | Pending |
| Announcement bar: tap shows the next | A tap opens the rest as a list (`<details>`); no auto-rotation | No script runs in Studio's pane; no timer (CCPA) | Pending |
| Menu levels: Escape or Close leaves the menu | Close leaves it; Escape closes one level at a time (a popover's own behaviour) | No script | Pending |
| Footer columns "Shop / Help / About" | The footer menu's own groups; with no footer menu, one "Shop" column from the main menu | The words are the shop's | Pending |
| Bag count 2 with two lines | The count is the number of lines, as drawn | — | Yes |
| Desktop search field | A link styled as the field that opens `/search` | Keeps the header free of scripts | Pending |
| Home hero: eyebrow line ("The festive edit") | Not drawn; the picture, heading, first words and button of the shop's `home` page | The API's page blocks have no eyebrow | Pending |
| Cards: "New" tag | The card's `badge` only | No invented "New"; the API gives the one offer tag | Pending |
| Home "View all" | Opens `/products` (a new page: every listed product, newest first) | The mockup draws the link, the starter had no such page | Pending |
| Promises: "7-day returns" | "7-day returns and exchanges" (the words Frrata's checkout uses, `lib/promises.ts`) | One source for promise words (K·3) | Pending |
| Home: Instagram @handle | Drawn only when the shop has a handle of Instagram's own alphabet | Link guard | Pending |
| Filter sheet and chips: several sizes or colours at once | One value of each filter (radio buttons) | The API's filter takes one value of each | Pending |
| Filter sheet: colour swatches | Colour name, count and tick, no swatch | `facets` gives no colour hex | Pending |
| Desktop filters change at once | A "Show N products" button under the side column | No script: a GET form needs a submit | Pending |
| Sort sheet: New, Price low to high, Price high to low | Featured (the shop's own order, the default) is listed first | The API's default sort is `featured`, not New | Pending |
| "Show 128" recounts as you pick | Shows the current total | No script (Review fixes) | Pending |
| Numbered pages on search results | Not built on `/search` | The search read has no pages | Pending |
| Search suggestions | A native `<datalist>` of collection and menu titles, not a live list with images | No script and no extra read | Pending |
| Search busy | "Search is busy. Try again in a minute." on a 429 (not drawn) | Reviewed words call for it; not covered by a flow step (the fixture cannot answer a 429) | Pending |
| Product: full-screen photo, inches toggle, "Bust/Waist/Hip" drawing | Not built | No full-screen view without script; the API gives centimetres only and the chart's own columns, so no drawn A/B/C figure | Pending |
| Product: colour change | A link to `?colour=` (a page load), not a script swap | No script on the product page beyond the bag | Pending |
| Product: "Metro cities 2–3 days" | "Metro cities N days" (one number: dispatch plus the metro days), only when quicker than the rest | The API gives one metro day count, not a range | Pending |
| Product: "Free pickup on eligible pieces" under returns | Not drawn | `shop.returns` gives a kind and days; nothing says a pickup is free | Pending |
| Product: sticky Add | The Add under the sizes is in the page; a phone also gets a second Add with the price (the drawn bar), shown only while the first is off screen (scroll-driven animation, no script); a browser without it draws no bar | The drawn bar sat over the Size label and the guide link at the top of the page | Pending |
| Product: gallery dots and thumbnails | Dots under the photo are the slide's own (decorative); the desktop thumbnail with the border is the one last linked to (`:target`), not the one a swipe or trackpad scroll reached | No script | Pending |
| Footer: the shop's contact hours line ("Mon to Sat, 10 to 6") | Not drawn | The mockup's footer has none; the footer draws Shop, the footer menu's columns and About (the shop's pages) | Pending |
| Filter sheet: colour names | Frrata's `facets` labels a colour family by its taxonomy id ("2", "10"), so a real shop's sheet reads numbers; the e2e fixture gives names | Frrata-side bug (`src/domains/storefront-api/2026-12/filter.ts` labels with `family`); the starter cannot know the names | Fixed on Frrata: `facetsOut` labels with `colourFamilyName` (filter.test.ts) |
| Bag: lines come from this browser | Title, size, price and photo are stored with the line when it is added (`bag.v2`), not read from `products/{handle}` | Plan row said server reads per handle; stored data needs no reads and the bag stays at 4 API reads | Pending |
| Bag: `/bag` view loads after the page | The view's code is a lazy chunk fetched right after hydration, so it is not in the page's first-load JS | Keeps `/bag` within 106 kB; the bag lives in the browser so the server has nothing to draw | Pending |
| Bag: no-script `/bag` | A "Loading your bag" line and a note that scripts are needed | The bag is browser state | Pending |
| Bag: the line total and quantity price | Unit price only; no sums | Prices are never worked out here (rule 2) | Pending |
| States: loading skeleton | Not built | A streamed loading state needs scripts to swap in (a page with none stays on the skeleton) and makes a missing page answer 200 instead of 404; the pages render whole on the server | Pending |
| States: `global-error.tsx` | Not built | Its script is in every page's first load (about 0.35 kB gzip) and the budget has no room; a failing root layout shows Next's own page | Pending |
| States: Try again | A link to the same address (a reload), not a button with a handler | No script beyond the error boundary | Pending |

## Practices recorded in skills (same commits)
- `kit/starter` SKILL.md: prefetch off; one `shop()` per request; white page; `<Icon>`; type scale; filters as links.
- frata-architecture `reference/studio.md`: a starter change that touches instruction files needs the sites reseeded in
  the same sitting (2·2).

## Repetitive work → agents and scripts
| Chore | Becomes |
|---|---|
| Building and screenshotting the starter against the stack | e2e flow `starter-pages` (0·1) |
| Checking prefetch and caching in every site | `check.mjs` rules (1·1), which bind Studio and partners too |
| Reseeding a site from a new starter | a script after the second time (signal: the next starter release) |
