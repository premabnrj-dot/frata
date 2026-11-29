# Studio is the core: how every store's website is planned, built, published and kept
Status: active (owner, 2026-11-29: "approve all, go with your recommendations. start with opus agents"; all 14 calls as recommended; four reviews folded in, § Reviews; nothing built) · Date: 2026-11-29 · Mockup: https://claude.ai/artifact/G7jWcWRG5Yd1terGfST2EA
(`docs/mockups/2026-11-29-studio-core.html`) · Approved: owner, 2026-11-29 (all 14 calls as recommended)
Builds on: ADR-0007, ADR-0014 (and amendments 2, 3, 6, 8, 9), ADR-0015, ADR-0016, ADR-0017, ADR-0018, ADR-0019, ADR-0020;
plans `2026-11-12-studio-build.md`, `2026-11-22-studio-workbench.md`, `2026-11-24-v2a-builds-and-previews.md` (draft),
`2026-11-24-domains.md` (draft), `2026-11-23-c1-category-packs.md` (C1b); spec `2026-11-23-merchant-onboarding.md`
(W1, W2, T, C2, C3, un-deferred here). **Amends, if approved:** ADR-0007 (the house partner), ADR-0014 am. 8.3 (section
order and show/hide), ADR-0014 am. 9 (an owner's rollback), ADR-0019 § 3 (a `down` state); one-address owner decision 19
(theme shops keep their look) as each store moves. **Needs a new record:** the shared starter (ADR to be written).

The owner, 2026-11-29: "plan what a store sells in settings, new category waves. website from a start, theme
retirement entirely, switching to partner led studio"; "studio is the core how our websites are built and maintained";
"Studio will be place for one thing, plan, designing, developing etc."; "ease of claude cloud coding, flexibility,
scalability, maintainability, ease of deploying, undeploying versions, content management for the merchant so he can make
adjustments to the files/words, for sections"; "pages like terms, refund, policy etc, should be able to use store data and
should be able to redesigned"; "cart, checkouts, order confirmation etc pages should be customizable on branded theme,
logo etc"; "simplicity, ease of ux, modularity being the core of the plan"; "use right model based on complexity".

This is a roadmap spec (frata-planning rule 1). Each phase gets its own plan, mockup section and reviews before it is built.

## In short
1. **One place, one model.** Studio is where a website is planned, designed, built, checked, published and rolled back,
   by a partner with Frrata's agent. The brand never opens Studio. It runs its store in the console and changes words,
   photos, sections, brand and policy facts there, live in a minute, with no build.
2. **Three layers, each changed in one place.** Content (data, console), Design (the Brand record, console), Structure
   (code, Studio). Checkout, bag, order and policy pages read only Content and Design, drawn by Frrata.
3. **A version is a deployment.** Every build has its own preview and checks. Live moves only on Publish (or Frrata's
   security patch lane). Roll back puts an earlier live version back in seconds. Take down serves a plain page in the
   brand while bag links, checkout, orders and policies keep working.
4. **Policies stay Frrata's pages, in the website's look.** They are built from the store's facts and drawn by Frrata in
   the Brand, with the website's own header and footer menus and a few layout choices. The API also serves them as
   structured data, so a website can show a returns summary and link to the page.
5. **Checkout, bag and order pages wear the brand.** Brand tokens plus named slots (links back to the website, the
   order-placed message and photo). No partner code ever runs on them.
6. **A starter website for every store, shared.** One deployment of the starter draws every store that has not been
   customised, from its own data. A store gets its own repository and hosting only when it is customised in Studio.
7. **Frrata is the house partner, by invitation.** A store with no partner can invite Frrata. Frrata's staff then work
   in Studio as Builders: they never see orders, shoppers or costs; every publish waits for the owner; the link ends
   when the work is done.
8. **Themes end, in a safe order.** Move the shared parts out of theme code now. Move each store to the shared starter
   once hosting is measured. Delete themes only when no store uses them and their upkeep is measured.
9. **Categories run beside it.** What you sell in Settings, words by category, typed product fields, then wave 1 after a
   CA's read and wave 2 after a lawyer's.

## Goal
Ranked problems 5 (a premium storefront, built as code) and 3 (catalogue operations). Measures: every open store on a
website (themes: 0); a partner's change-to-preview median under 120 s; a content change live within 60 s; rollback under
10 s; zero publishes that broke checkout; a website's first load within 120 kB; hosting per store within the gate; the
first open store outside fashion.

## Job
A partner (or Frrata, when invited) builds and keeps a brand's website in one screen with an agent, and the brand runs its
words, photos, sections, look and policy facts itself from the console, without waiting for a developer.

## What is there today (research 2026-11-29; production read the same day)
| Area | Built and live | Not built |
|---|---|---|
| Studio | Staff-only chat; the agent proposes brand tokens and logos; Apply (K1); credits (K3, K5); partners and Builders merged, switched off (K6, K7). Tabs as built: Design, Code, Checks, Versions (`src/domains/studio/layout.ts:113`) | Repositories, previews, checks, publish, versions, rollback. Code written in a session is lost when it ends (`src/lib/studio/starter.ts:7-11`) |
| Hosting | — | `sites`, `site_deployments`, `site_selections`, `src/lib/sites`; previews answer `not_available` (`src/lib/studio/hosting.ts:28-31`). V2a is a draft waiting on the owner's accounts and 8 answers |
| Content | Bars, menus, Contact line, About, FAQ; live in ≤ 60 s; served by the API | Placements (`frrata/fields.json`, ADR-0014 am. 8.3) not in code; Starter 0 ignores `content` |
| Brand | Colours, fonts, corners, density, logos, seasons, checkout design, for code-site stores (`hasCodeSite`, `src/domains/brand/code-site.ts:11`, counted twice: `src/lib/queries/brand.ts:51`, `src/lib/orders/paper-logo.ts:15`) | Theme stores keep the look's accent (`src/domains/brand/accent.ts:13`); invoices and share cards read the theme |
| Checkout, bag, order pages | Code-site stores: `BrandFrame`, the Brand record and a closed checkout design | Links back to the website, an order-placed photo |
| Policies | Built from Settings each read (`src/domains/policies/render.ts`); a merchant may rewrite a page; served at Frrata's reserved `/policies/*` (ADR-0019 § 2) | Structured policies in the API (links only today, `schemas.ts:158`); policy pages in the website's look |
| Themes | 5 of 7 stores; the only renderer for a store with no code website | — |
| Theme coupling | About 68 files outside theme folders import theme code: Content (`src/domains/content/kinds.ts:3-5`), the page engine (`src/domains/pages/page.ts:3-5`), the storefront loader, order emails, the catalogue's stories offer, Studio's own preview route | — |
| Categories | Pack registry (C1a), 9 packs | C1b; typed fields; taxonomy beyond apparel; HSN beyond W0/W1 (`caSigned: false`); weight written nowhere |
| Production | 7 stores, 3 open, 5 with a published look, 1 partner, 2 live links, 2 storefront keys, no proved site origin | — |

## Research (dates read from a search index are marked "index"; each is re-read with its date before its phase)
- **Vercel** (index): immutable deployments; rollback repoints production with no rebuild. **Taken:** versions as
  deployments, live as a pointer (V2a option C already moves live by our own row, never by the host's auto-assign).
- **Shopify Oxygen** (index): a preview per deployment. **Taken.**
- **Shopify checkout branding** (index): typed branding, a draft before publish, slots on order pages; Plus only.
  **Taken:** tokens and slots for every store. **Skipped:** code on checkout.
- **Shopify policies in the Storefront API** (index): each policy as data. **Taken:** policies served as structured
  data. **Skipped:** handing the canonical page to the site (ADR-0019 § 2 keeps it Frrata's).
- **Webflow, Framer** (index): undoable restore; a content editor cannot publish. **Taken.**
- **Builder.io, Makeswift, Sanity** (index): code registers typed inputs; the editor is drawn from them; edit beside the
  page. **Taken.** **Skipped:** drag and drop.
- **Lovable** (index): plan, then build. **Taken.**
- **E-Commerce Amendment Rules 2026** (in force 1 Jan 2027, secondary, index): returns and refunds before purchase.
  **Taken:** returns facts at checkout and on the order page. Scope for a brand's own store: for counsel.

## Design

### The three layers
| Layer | Who changes it | Where | How fast | Kept as |
|---|---|---|---|---|
| Content: words, photos, sections (order, show/hide, fields), menus, bars, About, FAQ, policy facts | Owner, Manager; the store's partner (owner told; after opening, anything that reaches checkout waits for the owner) | Console › Content, Settings | Live in ≤ 60 s by revalidation, no build | Rows in `site_content` and existing tables, each save undoable |
| Design: logos, colours, fonts, corners, density, seasons, checkout and policy page layout | Owner, Manager; the partner (owner approves after opening) | Console › Brand | Live in ≤ 60 s | `brand_tokens`, `checkout_design`, proposals |
| Structure: pages, layouts, components, what is editable | The partner, or Frrata when invited, with the agent | Studio | A build, then a publish | Git commits and immutable deployments |

### Studio, the one place (mockup § Studio)
- The approved workbench (2026-11-22): chat, the website preview, an inspector with the tabs as built: **Design, Code,
  Checks, Versions**. Side panels fold.
- **Plan, then build.** A request becomes a plan card in the chat: files it will touch, what the owner will be able to
  edit, the credit price. Nothing changes until the partner presses Build.
- **Versions.** Each build is a version with its preview, checks, who made it and when. Publish (or Send to the owner,
  under Ask me first) and Roll back sit on a version.
- **Checks.** The publish gate in words, including "every editable field is drawn" (placements).
- **Claude cloud coding.** Every customised website is a repository in Frrata's GitHub organisation. Frrata's server is
  its only writer to the branches that build (V2a). The agent works on a branch per session; each turn ends in a
  commit and a preview. A partner may push with their own tools only to `partner/*` branches, which never build: Frrata's
  server applies the path policy and lockfile allow-list and re-commits accepted changes to `studio/*`, and the publish
  gate checks both again on the deployed commit. `CLAUDE.md` and `.claude/**` are written only by Frrata's kit.
  Removing a partner revokes their repository access through the outbox, failing closed. **This changes V2a; V2a goes
  back for review with it (S1).**

### The brand's Website page (mockup § Website)
- Console › Website. Keys move to a Developer tab for partners.
- **Live now**, **Waiting for you** (Ask me first), **History** (versions ever live), **Take the website down**, **Put
  it back**, **Ask for a change** (to the store's partner, or an invitation to Frrata).
- **Who:** Publish, Decline, Roll back, Take down, Put back: owner and Manager. Staff read. Builder nothing. A partner
  publishes only under the store's ADR-0014 am. 9 mode. **No write during a support visit** (as `src/lib/content/save.ts`
  already refuses). One definer per action, keyed on `app_current_tenant()` and the caller's own member row, an audit row
  naming the version before and after, about 10 actions an hour per store, failing closed. "What changed" comes from
  Frrata's own diff, never from text a partner wrote.
- **Rollback rules.** Live moves only on Publish or Frrata's patch lane (ADR-0014 am. 2); a patch builds on the version
  that is live, so a rollback never undoes a security fix the target lacks: a rollback target must have been live and
  pass the current checks version. Roll back and am. 9.4's Undo are one action. An owner's rollback switches that
  partner to Ask me first until the owner switches back (amends am. 9). A partner's rollback counts as a publish, with
  am. 9.3's outside-host and policy comparison against the current live version; a version the owner declined or rolled
  back needs the owner's yes.
- **Take down.** A `down` state in `app_website_of` (ADR-0019 § 3), stored as its own row. Every path that is not
  reserved answers a plain page in the brand with 503 and Retry-After. Reserved paths keep working: `/cart?l=`, checkout,
  orders, policies. Partner publishes are blocked until Put back, which re-runs the checks. Routing fails closed to the
  plain page. The dialog says search rankings drop after about two weeks down. Staff use Admin's kill switch, never this.

### Sections (mockup § Sections)
- **Amends ADR-0014 am. 8.3:** a page's sections gain an order and a shown flag the owner sets; repeatable sections may
  be added and removed up to their cap. Values stay in `site_content` (a `placement` kind), never a new table.
  `src/domains/sections` absorbs `src/domains/themes/sections.ts`.
- The website's code declares sections and fields in `frrata/fields.json`; the publish gate validates and stores it with
  the version; the console's editor and every save are checked against the declaration stored with the **live**
  version, never fetched from the site.
- **Field types** (closed): text, long text, image (a Frrata media id, byte-checked), product, collection, link (a store
  path only, `SHOP_PATH`, moved out of theme code), list of items, choice (declared values only), on/off. **Refused:**
  html, rich text, markdown, url, embed, colour, CSS. Byte caps per field, sections per page, items per repeatable,
  per page; a size cap on `fields.json` before parsing. The gate flags `dangerouslySetInnerHTML` on API data.
- The editor's live preview runs in a sandboxed frame on the preview domain with `postMessage` pinned to exact origins.
- A save is live by the website's 60 s revalidation (Frrata holds no token in the sites team to purge it).
- About and FAQ move onto sections when S7a moves the page engine out of theme code.

### Policies (mockup § Policies)
- `/policies/*` stays Frrata's (ADR-0019 § 2), drawn in `BrandFrame` from the Brand record, with the website's own
  header and footer menus from Content and a few layout choices in Brand › Pages (heading style, width, a contents list).
  So the pages look like the website and need no word check.
- Settings › Policies keeps the facts and Frrata's wording, or the owner's own words (plain paragraphs and headings,
  capped; they then stop following the facts, as today). Changes stay the owner's after handover (PP1, am. 9.3).
- The Storefront API serves each policy as structured data (title, sections, paragraphs with facts filled in, the facts,
  last change), in a new API version, so a website can show a returns summary beside a product and link to the page.
- Returns and refund facts also show at checkout and on the order page (the 2027 rule).

### Checkout, bag and order pages (mockup § Checkout)
- Code-site stores now (S5a); every store as it moves to a website (S5b).
- Named slots added to the checkout design: links back to the website (Content's main menu, up to 4, store paths only),
  footer links (Content's footer menu), the order-placed message (exists, plain text, capped) and an order-placed photo
  (Frrata media only, byte-checked, `img-src` unchanged), the order page's Keep shopping link.
- After opening, a change that reaches these pages (including a menu a partner edits) waits for the owner's yes.
- Fixed: fields, steps, prices, payment, the pay button, the legal block. No partner code (ADR-0014 decision 3, ADR-0019 § 4).

### The shared starter, and a website for every store (mockup § Moving off themes)
- **One shared deployment** of Frrata's starter draws every store that has not been customised, from that store's own
  data through the Storefront API, by host. It holds no fleet-wide key (the kit spec's rule): the design of how it reads
  each store's public data goes in a new ADR, reviewed by `security-reviewer` and `tenancy-auditor`. Hosting is one
  deployment, not one per store.
- **Customise** in Studio makes the store its own repository forked from the starter, with its own hosting, inside the
  plan's hosting allowance.
- **New stores** get the shared starter at sign-up. **Theme stores** move to it when their owner reviews and publishes;
  their Brand is seeded from their look then (S5b), so no theme ever reads Brand (no new theme work, ADR-0014 rule 5).
- Start with **one** starter. A second when three brands ask for a different layout.

### Themes end
- **S7a now** (refactors, no visible change): move `SHOP_PATH`, the menus schema, contrast, font pairings, the page
  engine and the customizer's forms Content uses, the `videos` and `shop_pages` tables out of theme code; route Studio's
  preview off `preview-body`.
- **S7b later** (delete): only when no store renders a theme, the shared starter has served every store for 30 days,
  and themes' upkeep is measured (CI minutes of their 6 flows, engineer time, bugs) against the new fixed cost
  (₹2,570 a month). Deleting cannot be undone, so the shared starter is the fallback renderer. ADR-0012 retires.

### Categories (mockup § What you sell)
- **C1b** What you sell in Settings › Store details, as planned (C1 plan § C1b), including 0170-style `app_ask_owner`.
- **C1d** words and photo shape by category (`noun?`, `photo?` on the pack).
- **C2a** typed fields: `products.label` becomes fields each pack declares; `readiness()` takes one `packMissing`; the
  API's `details` rows come from one mapper; a typed `fields` member only in a new API version (`Product` is strict);
  weight means filling `variants.weight_grams` per variant.
- **C2b** wave 1: home and living (not furniture), handicrafts and art, stationery and books; taxonomy roots; HSN rows a
  CA reads first; shipping flags.
- **C3** wave 2: packaged food, supplements, toys and baby, electronics accessories; declarations; a lawyer reads each
  pack first; perishable packs default to prepaid (a ₹400 Pay on delivery food order loses money, review 2026-11-29).

## Phases (the critical path is the owner's accounts, then one address, then a month of live hosting)
| Phase | What | Depends on | Built with |
|---|---|---|---|
| **Now, in parallel, no accounts** | | | |
| C1b | What you sell in Settings | its mockup (here) | Sonnet; Opus review |
| C1d | Words and photo shape by category | C1b | Sonnet |
| S5a | Policies as structured API data; policy pages in the website's look; checkout slots, for code-site stores | — | Opus for the API version; Sonnet for screens |
| S7a | Move shared parts out of theme code (refactor, no visible change) | — | Sonnet; Opus review |
| S0 | Owner accounts; V2a's eight answers; the domains plan's seven; the hosting lines per plan | the owner | — |
| **Critical path** | | | |
| S1 | V2a phases 0–2 (repository, previews, checks, versions), revised for partner branches | S0 | Opus |
| S2 | Publish, rollback, take down; the Website page (with P3, P5 and the domains flip) | S1 | Opus |
| S4 | Sections (`fields.json`, the gate, Content › Sections) | S2 | Opus for gate and API; Sonnet for screens |
| S3 | Frrata as the house partner, by invitation | S4 | Opus |
| S6 | The shared starter (ADR first); every store on a website; S5b Brand for moved stores | S2, S4; 30 days of live hosting measured against the gate | Opus |
| S7b | Delete themes | S6 + 30 days; upkeep measured | Sonnet; Opus review |
| **Categories** | | | |
| C2a | Typed fields | C1d | Opus |
| C2b | Wave 1 | C2a; a CA | Sonnet; Opus review |
| C3 | Wave 2 | C2b; a lawyer per pack | Opus |
| W2 later | The agent answering the owner's requests | S3 measured; ADR-0020 owner bars | Opus |

Reviews per plan run on Opus (architecture, tenancy, security, unit economics, API contract); words and design-system
reviews may run on Sonnet.

## Design review
- **UI/UX** — Three readers: partner (Studio, desktop first), owner (console, phone first), shopper (website, Frrata's
  pages). One primary action each: Build, Publish or Put back, Save. States drawn per screen.
- **Tenancy** — `sites`, section values and the `down` state belong to the store. Studio sessions stay partner-bound
  (ADR-0020). The house partner is one partner row (partial unique index, seeded verified, no role may create it); its
  people are `builder` only (read as `frata_builder`, never orders, shoppers or costs) and always pass a partner
  step-up, never passkeys-off alone; a person's access ends when their `platform_staff` row goes (checked in
  `app_pm_live` / `app_studio_person`); a store is linked only on its owner's invitation and unlinked when the work is
  done; Ask me first is forced; anything else is a support visit (amends ADR-0007). `tenancy-auditor` on S1–S4, S6.
- **Modularity** — `src/domains/sites` (pure: versions, live, down, rollback rules), `src/lib/sites` (the one door to
  the host), `src/domains/sections` (absorbing theme sections), `src/domains/policies` (structured output).
- **SSOT / DRY** — Live is one row; "is this a code-site store" becomes `app_website_of`, and `hasCodeSite`'s two
  copies go; Brand is the one design source once a store is on a website; a policy's words are computed once
  (`renderPolicy`); section values live in `site_content`; product category facts come from one mapper.
- **YAGNI** — Not built: drag and drop; an owner-run agent (W2 later); code on checkout; per-section history;
  multi-language; A/B versions; more than one starter now.
- **KISS** — Three layers, one rule each; a version is a deployment; live is a pointer; one shared starter.
- **Scalability** — Uncustomised stores share one deployment; only customised stores add repositories and host projects.
- **Performance** — A website's first load ≤ 120 kB; content saves never build; the Website page and Sections editor
  read one `withTenant` each.
- **Reliability** — Builds and pushes through the outbox; a failed build leaves live untouched; take-down fails closed.
- **Security** — As § Website, § Sections, § Claude cloud coding, § Policies and § Checkout. New uploads (order-placed
  photo, section images, photos on a change request) get byte checks and a quota (S11); photos on a change request never
  reach the agent (ADR-0020). Passkeys are off today: the house partner needs step-up regardless (S5 reopens otherwise).
- **Unit economics** — **S6's gate:** the median measured variable cost per plan (first and repeat views, Blob,
  builds, the router) plus the fixed share at that day's store count, at or below a third of the plan's hosting line,
  judged once 16 or more stores are hosted; the owner sets the hosting lines (ADR-0017 decision 4, proposed ₹500 /
  ₹1,500 / ₹4,500) first. At ADR-0017's guesses a per-store deployment fails it at every store count (review 2026-11-29);
  the shared starter is the design answer. **House partner:** includes about 1 / 8 / 20 changes a month on Launch /
  Growth / Scale (a third of the 20 % partner share it avoids), then credits on the store's invoice at ₹20; its turns
  are recorded on a credit ledger. **Themes:** S7b weighs measured upkeep against ₹30,840 a year. Restate the skill's
  hosting line at ₹94 a dollar.
- **Storefront API** — Additive, in a new version: structured policies, section values, typed product fields.
  `api-contract-reviewer` on S4, S5a, C2a.
- **Blast radius** — Settings › Website moves; one address's reserved paths gain a `down` state; checkout slots;
  emails and invoices change colour as each store moves; V2a's write model; ADR-0007, am. 8.3, am. 9.

### Stress test
| Severity | What | Fix |
|---|---|---|
| High | The house partner would give staff orders and shoppers outside a support visit | Builder only, by invitation, step-up, Ask me first, ADR-0007 amended |
| High | A partner's own push could run build scripts or plant agent instructions | `partner/*` branches never build; the server re-checks and re-commits |
| High | A website could change policy words | Policies stay Frrata's pages, in the website's look |
| High | Per-store hosting fails the gate at every count | The shared starter; customise only when paid for by the plan |
| High | Deleting themes leaves no renderer | S7b only after every store runs on the shared starter for 30 days |
| Medium | A rollback could undo a security patch | Targets must pass the current checks version; patches build on live |
| Medium | A partner re-publishes right after the owner's rollback | The owner's rollback switches that partner to Ask me first |
| Medium | A partner's menu edit reaches checkout | After opening, it waits for the owner |
| Medium | Section fields could carry code | Closed field types; no html, url, embed or CSS |
| Low | Category facts are unverified | A CA, then a lawyer, per wave |

## Out of scope (and the signal that brings each back)
- An owner-run agent: W2, after the house partner's requests are measured.
- Drag-and-drop pages: three brands ask.
- Code on checkout, bag, order or policy pages: never.
- Multi-language websites: a brand outside one language asks.
- A second starter: three brands ask for a different layout.
- Furniture, pet food, hallmarked jewellery: three brands ask and a lawyer has read the pack.

## Owner calls (each with a recommendation; mockup § Your calls)
1. Frrata is the house partner by invitation only: staff work as Builders, every publish waits for the owner; ADR-0007
   is amended — yes.
2. Studio is the only way a website is customised; Look closes once a store's website is live — yes.
3. The Website page: owner and Manager publish, roll back, take down; an owner's rollback switches that partner to Ask me
   first — yes.
4. Taking the website down serves a plain page in the brand; bag links, checkout, orders and policies keep working — yes.
5. Policies stay Frrata's pages, drawn in the website's look with its menus; the API also serves them as data — yes.
6. Checkout stays bounded: brand colours and named slots, no partner code; after opening, changes that reach it wait for
   the owner — yes.
7. Sections: the owner fills, shows, hides and reorders what the code declares; a new kind is a Studio change — yes.
8. One shared starter website draws every uncustomised store; a new ADR for how — yes.
9. Themes end in order: shared parts out now; each store moves when its owner publishes; delete only after 30 days and
   measured upkeep — yes.
10. Answer the hosting plan's 8 questions as recommended there, approve its phases 0–1, and send it back for review with
    partner branches — yes.
11. Set the hosting lines per plan (proposed ₹500 / ₹1,500 / ₹4,500) — yes.
12. "Ask for a change" to Frrata: about 1 / 8 / 20 a month included, then credits on the invoice — yes.
13. Categories: C1b, C1d, C2a, wave 1 after a CA, wave 2 after a lawyer; perishables default to prepaid — yes.
14. Start now, without accounts: C1b, C1d, S5a, S7a — yes.

## Reviews (2026-11-29; every finding fixed above unless listed open)
- **architecture-reviewer** — CHANGES NEEDED: 2 blockers (policies vs ADR-0019 § 2; house partner vs ADR-0007), 11 major,
  3 minor. Fixed: policies stay Frrata's; house partner by invitation; rollback and take-down exact; `hasCodeSite`
  retires; S5 split; sections in `site_content` with am. 8.3 amended; Studio's tabs as built; partner branches; S6 gated
  on the shared starter and measured hosting; theme coupling ~68 files with S7 split; C2a shaped on the current model;
  one starter.
- **security-reviewer** (also tenancy) — FIX BEFORE MERGE: 2 high, 5 medium, 3 low. Fixed: house partner Builder-only
  with step-up; partner branches never build; Website actions refused during support visits, one definer each, audited,
  rate-limited; rollback as a publish; policies stay Frrata's; checkout slots wait for the owner after opening; closed
  section field types; take-down blocks publishes; change-request photos never reach the agent.
- **unit-economics-reviewer** — merchants HELPS, Frrata HURTS at today's guesses. Fixed: S6 gate restated; shared
  starter; house-partner allowance; S4 before S3; S7b weighs measured upkeep; perishables prepaid. Open: the hosting
  lines (call 11); the skill's hosting line at ₹94.
- **words-reviewer** (mockup) — fixed.
- Per phase, before build: `tenancy-auditor`, `security-reviewer`, `api-contract-reviewer`, `speed-reviewer`,
  `design-system-reviewer`, `mockup-parity-reviewer`.

## Facts used
| Fact | Source | Date |
|---|---|---|
| Studio, hosting, Content, Brand, checkout, policies, themes as built | research agents over `main` a9e03fd1 (file:line above) | 2026-11-29 |
| 7 stores, 3 open, 5 with a published look, 1 partner, 2 live links | production, aggregate counts | 2026-11-29 |
| Theme code about 8,400 lines, 4 tables, 6 flows, 3 build checks, ~68 importing files | research and architecture review | 2026-11-29 |
| Hosting guesses ₹345 / ₹3,451 / ₹11,473 a site a month; V2a fixed ₹2,570 | ADR-0017; V2a § Costs | 2026-11-15; 2026-11-24 |
| A change to Frrata about ₹150 (4 credits at ₹6.33 + 15 staff minutes at ₹500 an hour, hypothesis) | unit-economics review | 2026-11-29 |
| Products' patterns | search index only | re-read per phase |
