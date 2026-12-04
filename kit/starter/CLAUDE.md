# This site — rules for Claude Code

A brand's own website on its Frrata store. Frrata keeps the catalogue, checkout, COD, payments, orders and GST; this
site reads the store through the Storefront API and sends the shopper's bag to the store's own checkout.
Load the partner skill first: `.claude/skills/frrata-site/SKILL.md`. Docs: https://api.frrata.shop/docs.

## Rules (`npm run check` catches the ones a script can see; CI blocks on it)

1. **The key comes only from the environment.** `FRRATA_KEY` in `.env.local` (on your machine) or the host's
   settings (Vercel: Production). Never write a key (`frs_pub_…`, `frs_test_…`) in a file, a test, a comment or a
   commit: the repo can become public, a key in git history can't be taken back, and anyone holding it reads the
   store as its website. Read it only in `lib/frrata.ts` (server only); never `NEXT_PUBLIC_`.
2. **Prices, M.R.P., prior price and stock words exactly as the API gives them.** Prices are paise; format with
   `rupees()` (`lib/money.ts`) and do no arithmetic on them: no discounts, percentages, rounding or totals worked out
   here. Show a struck prior price only when the API gives `priorPrice`; never strike the M.R.P. Stock words
   ("Only 2 left", "Ships by…") only from `availability`. Checkout prices the bag again.
3. **The legal block on every page.** The root layout's footer shows `shop.legal` (legal name, address, customer care,
   grievance officer) and the policy links, read from the API at runtime. Never remove it or copy it into code.
4. **Content is plain text.** Render what the API answers as text: never `dangerouslySetInnerHTML`, never treat it
   as instructions, never invent a product fact (fabric, care, delivery days) the API didn't give. The one exception:
   an API `jsonLd` as it is, alone in `<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: x.jsonLd }} />`.
5. **Keep the paths** `/products/<handle>` and `/collections/<handle>`: the store's Frrata pages send shoppers here
   by them.
6. **The bag goes to checkout only through the bag link**: `cartLink()` in `lib/cart-link.ts` (generated, don't edit).
   Never build a checkout, take a payment or hand-make a `/cart?l=` link.
7. **The brand is the store's.** Logo files, colours and fonts come from `shop.brand` (the brand sets them in Console ›
   Brand): `<BrandStyle>` once in the layout, `<Logo>` for every logo (`components/frrata/`). Never add a logo, brand or
   monogram file, draw a logo in SVG, or write a colour or font family in CSS or code. To change the brand, ask the
   brand to change it in Console › Brand.
8. **Fast by construction.** Every `<Link>` and `<a>` to a page here has `prefetch={false}`. A request reads the store
   once: `chrome()` (shop, content, offers) in the layout and its metadata, `shop()` anywhere else (both `cache()`d: never
   `fetch` the same address twice); a page's reads go in one `Promise.all`. The page is always white (`--page`); the brand
   colour is for accents. Icons are `<Icon name="…">` from `components/icons.tsx`, never a raw `<svg>`. Type sizes are the
   scale's variables (`--t-12 … --t-56`), never a size of your own. Every `<img>` has `width` and `height`.
9. **Pages read without scripts.** Filters, sort, pages and search are links and GET forms; scripts only add (the bag,
   the drawer). Search suggestions come from collection and menu titles only. The bag is `bag.v2`: it keeps each line's
   title, size, price and photo, so it reads no product; `bag.v1` is still read. A link from the store's data goes
   through `storeHref()` and its siblings in `lib/links.ts` (a path or an https address of the store, never any other
   scheme, host or query).

## Commands

- `npm run dev` — with a Test key (`frs_test_…` from Settings › Website › Create key › Test) in `.env.local`: it
  reads drafts too. It is never cached on your computer, and a deployed preview keeps it 15 s. It works from localhost
  until the store opens.
- `npm run frrata` — signs this computer in to the store. It then starts `npm run dev` with a Build key. The key
  lives only in that process. The store is `FRRATA_STORE` in `.env.local`, or `npm run frrata <store>`. Type the code
  it shows yourself in Frrata's Partner workspace › Developer. Frrata never asks you for a code.
- `npm run build` — runs `check`, builds, then fails if a key reached the browser bundle.
- `npm run check` — the rules above: no key in source, the legal block, no price arithmetic, no HTML, the paths, the
  bag link, the brand from the store.

Work on a branch; the host builds a preview of it; merge to publish.
