# Studio is the core: how every store's website is planned, built, published and kept
Status: draft (awaiting the owner's calls; nothing built) · Date: 2026-11-29 · Mockup: MOCKUP_LINK
(`docs/mockups/2026-11-29-studio-core.html`) · Approved: pending
Builds on: ADR-0014 (and amendments 3, 8, 9), ADR-0016, ADR-0017, ADR-0018, ADR-0019, ADR-0020; plans
`2026-11-12-studio-build.md`, `2026-11-22-studio-workbench.md`, `2026-11-24-v2a-builds-and-previews.md` (draft),
`2026-11-24-domains.md` (draft), `2026-11-23-c1-category-packs.md` (C1b); spec `2026-11-23-merchant-onboarding.md`
(W1, W2, T, C2, C3 — un-deferred here).

The owner, 2026-11-29: "plan what a store sells in settings, new category waves, website from a starter, theme
retirement entirely, switching to partner led studio"; "studio is the core how our websites are built and maintained";
"Studio will be place for one thing, plan, designing, developing etc."; "ease of claude cloud coding, flexibility,
scalability, maintainability, ease of deploying, undeploying versions, content management for the merchant so he can make
adjustments to the files/words, for sections"; "pages like terms, refund, policy etc, should be able to use store data and
should be able to redesigned"; "cart, checkouts, order confirmation etc pages should be customizable on branded theme,
logo etc"; "simplicity, ease of ux, modularity being the core of the plan".

This is a roadmap spec (frata-planning rule 1). It names the phases, their order and the owner's calls. Each phase gets
its own spec or plan, mockup section and reviews before it is built.

## In short
1. **One place, one model.** Studio is where a website is planned, designed, built, checked, published and rolled back,
   by a partner with Frrata's agent. The merchant never opens Studio: they run their store in the console and change
   words, photos, sections, brand and policies there, live in a minute, with no build.
2. **Frrata is the house partner.** A store with no partner gets Frrata's own partner row. Frrata's staff build its
   website in Studio exactly as a partner would. No new "owner runs the agent" path, no new tenancy model.
3. **Every store gets a website from a starter.** Sign-up makes the store; setup's Website step makes its website from
   a starter with the brand applied, no agent turn. Themes then have nothing left to do and are deleted.
4. **Three layers, each changed in one place.** Content (words, photos, sections, policies) is data the merchant edits
   in the console. Design (colours, fonts, logos, corners) is the Brand record, read by the website, checkout, emails,
   invoices and share cards alike. Structure (pages, layouts, components) is code, changed only in Studio.
5. **A version is a deployment.** Every build is an immutable deployment with its own preview. Publishing moves the live
   pointer; rolling back moves it to an earlier live version, with no rebuild; after a rollback nothing goes live by
   itself until someone publishes. Unpublishing puts up a plain page in the brand; checkout and orders keep working.
6. **Policies are data a website can design.** The API serves each policy as structured text with the store's facts
   filled in. The website draws it in its own layout. Frrata keeps the same text at the checkout address, and the publish
   check refuses a version whose policy page changes the words.
7. **Checkout, bag and order pages wear the brand.** Brand tokens plus a few named slots (header, confirmation message
   and image, trust blocks, footer links from Content). No partner code ever runs on them.
8. **Categories run beside it.** "What you sell" in Settings first, then the words and photo shape by category, then a
   typed-fields engine and wave 1 (home, handicrafts, stationery) after a CA's read, then wave 2 after a lawyer's read.

## Goal
Ranked problem 5 (a premium storefront, built as code by partners or the agent) and 3 (catalogue operations). Measures:
every open store on a code website (themes: 0); a partner's change-to-preview under 120 s (median); a merchant's content
change live within 60 s with no build; rollback under 10 s; zero publishes that broke checkout (the gate); a website's
first load within its budget (120 kB); the first open store outside fashion.

## Job
A partner (or Frrata, as the house partner) builds and keeps a brand's website in one screen with an agent, and the
brand runs its words, photos, sections, look and policies itself from the console, without ever waiting for a developer.

## What is there today (research 2026-11-29; production read the same day)
| Area | Built and live | Not built |
|---|---|---|
| Studio | Staff-only chat (`STUDIO_OPEN=staff`); the agent proposes brand tokens and logos; Apply (K1); turns paid in credits (K3, K5); partners and Builders merged but switched off (K6, K7) | Repositories, previews, checks, publish, versions, rollback, unpublish. Code written in a session is lost when it ends (`src/lib/studio/starter.ts:7-11`) |
| Hosting | — | `sites`, `site_deployments`, `site_selections`; `src/lib/sites`; previews answer `not_available` (`src/lib/studio/hosting.ts:28-31`). V2a phases 0–3 are a draft waiting on the owner's accounts and 8 open questions |
| Content | Announcement bars, menus, Contact line, About and FAQ pages; live in ≤ 60 s; the API serves them | Placements (`frrata/fields.json`): designed (ADR-0014 am. 8), not in code. Starter 0 never reads `content`. No section controls for a code site |
| Brand | Colours, fonts, corners, density, logos, seasons, checkout design; code-site stores only | Theme stores, invoices (theme accent), share cards and icons (theme tint) do not read it |
| Checkout, bag, order pages | Code-site stores: drawn by Frrata in `BrandFrame` from the Brand record and a closed checkout design | Confirmation image, header links to the website, order-page slots |
| Policies | Generated from Settings each read (`src/domains/policies/render.ts`); an edited policy stops following settings | The API serves links only (`schemas.ts:158`): a website cannot draw them |
| Themes | 5 of 7 stores render a theme; the only renderer for a store with no code website | — |
| Theme coupling | Content's page engine, menus schema, Brand's font list, email and invoice accent, share cards, the shop's frame all import theme code (about 25 import sites) | — |
| Categories | Pack registry (C1a), 9 packs; C1b planned, needs a mockup | Typed product fields, taxonomy beyond apparel, HSN beyond W0/W1 (`caSigned: false`), weight written nowhere |
| Production | 7 stores, 3 open, 5 with a published look, 1 partner, 2 live partner links, 2 storefront keys, no proved site origin | — |

## Research (current sources only; dates read from a search index are marked "index")
- **Vercel** (instant rollback, promoting a deployment, index): deployments are immutable; rollback moves the production
  pointer with no rebuild; after a rollback, new pushes do not go live until promoted; only previously live
  deployments are rollback targets. **Taken:** all four.
- **Shopify Oxygen** (manage deployments, index): a preview per deployment; env frozen per version. **Taken:** a preview
  per version. **Skipped:** environments as a merchant concept.
- **Shopify checkout branding and Thank-you / Order status** (index): a typed branding object, a draft before publish,
  extension slots on order pages; Plus-only. **Taken:** tokens and named slots, the same for every store.
  **Skipped:** paid gating; app code on checkout.
- **Shopify Storefront API `Shop` policies** (index): refund, shipping, privacy, terms each as body, title, handle, url,
  with a default when unset. **Taken:** policies served as data. **Skipped:** one HTML body; ours is structured.
- **Webflow and Framer** (index): a restore first saves the current state; a content editor role edits words on the page
  but cannot publish. **Taken:** both.
- **Builder.io, Makeswift, Sanity Presentation** (index): code registers typed inputs per component; the editor is
  generated from the registration; the editing view loads the real site in draft mode. **Taken:** the site declares, the
  console draws; edit beside a live preview. **Skipped:** drag-and-drop page assembly.
- **Lovable** (index): a plan mode that changes no code; every version kept; revert of the whole project only.
  **Taken:** plan, then approve, then build. **Skipped:** whole-project revert as the merchant's undo.
- **Consumer Protection (E-Commerce) Amendment Rules, 2026** (notified 9 Sep 2026, in force 1 Jan 2027; secondary
  sources, index): return, refund, exchange and return-shipping terms shown before purchase. Scope for a brand's own
  store unverified. **Taken:** returns and refunds as structured facts, shown at checkout and on the policy page.
- Every point above needs its page re-read with a date before its phase is built (the session's search quota ran out).

## Design

### The three layers (one rule, read by everything)
| Layer | Who changes it | Where | How fast | Kept as |
|---|---|---|---|---|
| Content: words, photos, sections on/off and order, menus, bars, pages, FAQ, policies | Owner, Manager; the partner (owner told) | Console › Content, Settings › Policies | Live in ≤ 60 s, no build | Rows, each save undoable |
| Design: logos, colours, fonts, corners, density, seasons, checkout design | Owner, Manager; the partner (owner approves after opening) | Console › Brand | Live in ≤ 60 s, no build | `brand_tokens`, one level of Undo, proposals |
| Structure: pages, layouts, components, what is editable | The partner or Frrata in Studio, with the agent | Studio | A build, then a publish | Git commits and immutable deployments |

### Studio, the one place (mockup § Studio)
- One screen, as approved on 2026-11-22: chat on the left, the website in the middle, an inspector on the right, both
  side panels fold. Four inspector tabs: **Plan**, **Versions**, **Checks**, **Editable**.
- **Plan, then build.** A request becomes a plan (pages and files it will touch, what the merchant will be able to edit,
  the credit price). Nothing changes until the partner presses Build. A plan turn costs a fraction of a build turn.
- **Versions.** Each build is a version with its own preview link, its checks, who made it and when. Publish (or Send to
  the owner, when the store asks to approve first) and Roll back sit on the version. Live, Previous and Draft are chips.
- **Checks.** The publish gate's results in words: pages load, bag reaches checkout, the legal block, policy text
  unaltered, no outside script, first load in budget, every declared editable field drawn.
- **Editable.** What the merchant will be able to change, read from the code's declaration: each page's sections and
  each section's fields. A section the code declares but does not draw fails the check.
- **Claude cloud coding.** Every website is a repository in Frrata's GitHub organisation, made from a starter. The agent
  works on a branch per session; every turn ends in a commit and a preview. A partner may also work in the repository
  with their own tools; the same checks gate what goes live. The starter carries its own instructions for agents
  (what the Storefront API gives, the legal and checkout rules, how to declare editable fields).
- Built on V2a phases 0–3 (draft), P3 and P5 (one address); this spec does not change their design.

### The merchant's Website page (mockup § Website)
- Console › Website (replaces Settings › Website for the merchant; keys move to a Developer tab for partners).
- **Live now:** the version, who published it, when, a preview link, the store address.
- **Waiting for you** (only when the store asks to approve first): the version, what changed in words, Preview, Publish,
  Decline.
- **History:** every version that was ever live. **Roll back** puts one back in seconds; it says that new versions will
  wait for a publish.
- **Take the website down:** the store shows a plain page in the brand (logo, a line, contact, legal block). Products,
  checkout links and order pages keep working. **Put it back** restores the last live version.
- **Ask for a change:** a request to the store's partner (or to Frrata, the house partner), with photos attached. No
  agent runs for the merchant.
- Who: owner and Manager act; Staff see Live and History; a partner sees all and acts on drafts.

### Sections and fields (mockup § Sections)
- The website's code declares, per page, its **sections** and each section's **fields** (text, long text, image,
  product, collection, link, list of items, choice, on/off), capped and validated by the publish gate
  (`frrata/fields.json`, ADR-0014 am. 8.3).
- Console › Content › Sections draws the editor from the live version's declaration: each page's sections in order,
  each one **shown or hidden**, **moved up or down**, **edited** in a popup of its fields, beside a live preview of
  the page.
- **Adding a new kind of section** is a Studio change. A section the code declares as **repeatable** (a banner, a
  testimonial) can be added and removed by the merchant up to its cap.
- Saved values live in one table keyed by store, page and section; the Storefront API serves them; the starter reads
  them; a save is live in ≤ 60 s and has Undo.

### Policy pages (mockup § Policies)
- Settings › Policies keeps each page's **facts** (from Settings) and its **words** (Frrata's wording, or the merchant's
  own, which then stops following the facts, as today).
- The Storefront API serves each policy as **structured text**: title, sections with headings, paragraphs whose facts
  are already filled in, the facts themselves, its last change, and a hash of its words (an additive API version).
- The website draws `/policies/<kind>` in its own design. The publish check fetches each policy page of the version and
  refuses it if the words differ from the API's. Frrata's own copy stays at the checkout address and is the one linked
  from checkout and emails.
- Returns and refunds also feed checkout's trust block and the order page (the 2027 rule's "before purchase").

### Checkout, bag and order pages (mockup § Checkout)
- Every store, not only code-site stores, wears its Brand record on bag, checkout, payment, order confirmation, order
  status, emails, invoices and share cards. Fixed: fields, steps, prices, payment, the pay button, the legal block.
- **Named slots** added to today's checkout design: the header's links back to the website (from Content's main menu, up
  to 4), the footer's links (Content's footer menu), the confirmation message (exists) plus a confirmation image, and the
  order page's "Keep shopping" link. All data, set in Brand › Checkout and order pages, previewed beside the form.
- No partner code runs on these pages (ADR-0014 decision 3, ADR-0019 § 4).

### A website for every store; themes end (mockup § Moving off themes)
- **New stores:** setup's Website step makes the website from a starter with the brand applied (W1), hosted by Frrata,
  no agent turn. It goes live when the store opens.
- **The 5 stores with a theme:** Frrata, as the house partner (or the store's partner), builds each one's website in
  Studio from its look by hand; the owner reviews it on the Website page and publishes it. Look closes to edits once a
  store's website is live.
- **Then delete:** move the shared parts out of theme code first (the page engine, menus schema, contrast, font
  pairings, the videos and pages tables), point emails, invoices, share cards and icons at Brand, then remove themes,
  the customizer, Theme Studio, their 4 tables, 6 flows and 3 build checks (about 8,400 lines). ADR-0012 retires.
- **Starters:** three by Frrata (Quiet, Story, Mela, working names), each reading Content, Brand, sections and
  policies; Frrata's patch lane keeps every website on a supported starter.

### Categories (mockup § What you sell)
- **C1b** "What you sell" in Settings › Store details, as planned (`2026-11-23-c1-category-packs.md` § C1b).
- **C1d** words and photo shape by category (`noun?`, `photo?` on the pack): "piece", "model" and 4:5 leave shared code.
- **C2a** the typed-fields engine: a pack declares fields (number with unit, date, choice, text, licence number) and
  which are required to go Active; one generic panel in the product editor, readiness from the pack, the import, the
  Storefront API (additive), JSON-LD. Weight is written at last.
- **C2b** wave 1: home and living (not furniture), handicrafts and art, stationery and books: taxonomy roots, HSN rows
  read by a CA, shipping flags (fragile, volumetric).
- **C3** wave 2: packaged food, supplements, toys and baby, electronics accessories: declarations (licence or mark
  number, batch, dates), shipping limits, each pack's list read by a lawyer first.

## Phases
| Phase | What | Depends on | Model to build (owner's rule: right model for the job) |
|---|---|---|---|
| S0 Accounts and answers | The owner's accounts (GitHub Team and App keys, `frrata-sites`, `frratapreview.online`, `studio` workspace), V2a's eight answers, the domains plan's seven | the owner | — |
| S1 Sites | V2a phases 0–2: repository per site, push, previews, checks, versions (as drafted) | S0 | Opus (tenancy, runtime, webhooks) |
| S2 Live | V2a phase 3, P3, P5: publish, the live pointer, rollback, unpublish; the merchant's Website page | S1; the domains flip | Opus |
| S3 House partner | Frrata's partner row; staff act as it in Studio; a store's "Ask for a change" reaches it | S1 | Opus (tenancy) |
| S4 Sections | `frrata/fields.json`, the gate, Content › Sections, the API resource, the starter reads them | S2 | Opus for the gate and API; Sonnet for the editor screens |
| S5 Brand everywhere | Brand for every store; emails, invoices, share cards, icons read it; checkout slots; policies as data | — (can start now) | Sonnet for the token moves; Opus for the API version |
| S6 A website for every store | W1 in setup; three starters; the 5 theme stores moved by hand | S2, S4, S5; hosting cost measured | Opus for W1; staff in Studio for the 5 moves |
| S7 Themes end | Move shared parts out, then delete | S6 | Sonnet for the moves and deletions, Opus to review |
| C1b | What you sell in Settings | its mockup (this one) | Sonnet; Opus for 0-numbered migration review |
| C1d | Words and photo shape by category | C1b | Sonnet |
| C2a | Typed-fields engine | C1d | Opus |
| C2b | Wave 1 categories | C2a; a CA's read of the HSN rows | Sonnet; Opus review |
| C3 | Wave 2 categories | C2b; a lawyer's read per pack | Opus |
| W2 later | "Ask for a change" answered by the agent for owners | S3 measured; ADR-0020 owner bars | Opus |

Reviews run on every plan as frata-planning rule 3 requires, with Opus (architecture, tenancy, security, unit
economics); words and design-system reviews may run on Sonnet.

## Design review
- **UI/UX** — Three readers: the partner (Studio, one screen, desktop first), the merchant (console, phone first) and the
  shopper (the website and Frrata's pages). One primary action per screen: Build (Studio), Publish or Roll back
  (Website), Save (Sections). States are drawn per screen in the mockup. Norman: the version's chip is the signifier;
  rollback is undoable; publish names what changes.
- **Tenancy** — `sites` and section values belong to the store (`tenant_id`), never to a partner; Studio sessions stay
  partner-bound (ADR-0020). The house partner is an ordinary partner row: no new subject, no owner-run turns. The
  Website page reads through `src/lib/queries` with `withTenant`; publish and rollback are definers keyed on
  `app_current_tenant()` and the caller's member row. Run `tenancy-auditor` on S1, S2, S3, S4.
- **Modularity** — `src/domains/sites` (pure: version state, what a rollback means, the gate's rules), `src/lib/sites`
  (hosting adapter, the only door to the host), `src/domains/sections` (the declaration's schema and validation),
  `src/domains/policies` (structured output). Studio's UI never calls the host directly.
- **SSOT / DRY** — The live version is one row (`site_selections kind='live'`); "is this store a code-site store" becomes
  "has a live site". Brand is the one design source. A policy's words are computed once (`renderPolicy`) and served,
  hashed and checked from that. Section values are one table, read by the API only.
- **YAGNI** — Not built: drag-and-drop page assembly; a merchant-run agent (W2 later); custom checkout code; per-section
  version history (the version and Content's Undo cover it); multi-language sites; A/B versions.
- **KISS** — The whole model is three layers and one rule each. A version is a deployment; live is a pointer.
- **Scalability** — One repository and one host project per store; builds are queued per team (V2a); a content save is a
  row and a purge, never a build. At 500 stores: 500 repositories (GitHub Team has no repo cap), host projects per
  team within limits (to confirm in S1's spike).
- **Performance** — The website's first load ≤ 120 kB (the gate). A content save purges only its tag. The Website page
  and Sections editor read one `withTenant` each.
- **Reliability** — Builds and pushes go through the outbox; a failed build leaves the live version untouched; a failed
  rollback says so and changes nothing.
- **Security** — Publish, rollback and unpublish: owner or Manager (or the partner where the store allows), a definer per
  action, Zod on the inputs, an audit row each. No secret in a repository; build keys as today. The publish gate refuses
  outside scripts without the owner's yes (ADR-0014 am. 9). Partners' previews behind share links (V2a). Run
  `security-reviewer` on S1, S2, S4, S5.
- **Motion and visuals** — Existing patterns only. A diagram of the three layers and a version's life replaces prose.
- **Unit economics** — Hosting per site must meet the gate before W1 (₹167 / ₹500 / ₹1,500 a month on Launch, Growth,
  Scale; ADR-0017's guesses of ₹345 / ₹3,451 / ₹11,473 fail it). The house partner's turns are Frrata's cost; a starter
  website costs no turn. Run `unit-economics-reviewer` on S1, S3, S6.
- **Storefront API** — Grows: sections, structured policies, typed product fields. All additive in a new version.
  `api-contract-reviewer` on S4, S5, C2a.
- **Blast radius** — Settings › Website moves; Look closes then goes; the shop frame changes for every theme store; 05
  shop-look baselines; emails and invoices change colour for theme stores (to their Brand); the domains flip.

### Stress test
| Severity | What | Where | Fix (in this spec) |
|---|---|---|---|
| High | Retiring themes leaves a store with no renderer | `src/app/s/[host]/` frames | S7 waits for S6: every store has a live website first |
| High | Content and Brand import theme code | ~25 import sites (research § themes) | S7 moves shared parts out before deleting |
| High | Hosting cost fails the gate at today's guesses | ADR-0017; V2a | S6 waits for a measured month (S1's pilot) |
| High | Everything waits on the owner's accounts | V2a, K6 | S0 first; S5 and C1b need none and start at once |
| Medium | A website could redraw a policy with changed words | — | The publish check compares the words; Frrata's copy stays canonical |
| Medium | A rollback could be overwritten by the next build | Vercel's auto-assignment | Live moves only on Publish; after a rollback the next build waits |
| Medium | A store with no partner can't ask for a change | — | The house partner (S3) |
| Medium | Section values outlive a version that no longer declares them | — | Values are kept; the editor shows only what the live version declares |
| Low | Category facts are unverified | research 2026-11-23 | A CA and a lawyer read each wave's list before it is built |

## Out of scope (and the signal that brings each back)
- A merchant running the agent: W2, after the house partner's change requests are measured.
- Drag-and-drop page building: three merchants ask for it.
- Code on checkout, bag or order pages: never (ADR-0014).
- Multi-language websites: a brand outside one language asks.
- Furniture, pet food, hallmarked jewellery: three brands ask and a lawyer has read the pack.

## Owner calls (each with a recommendation; mockup § Your calls)
1. Frrata is the house partner for stores with no partner — yes.
2. Studio is the only way a website is made; Look closes once a store's website is live — yes.
3. The merchant's Website page: roll back and take down (owner, Manager), approve when the store asks to — yes.
4. Taking the website down shows a plain page in the brand; checkout and orders keep working — yes.
5. Policies: the website may redesign them; the words come from the API unaltered; the publish check enforces it — yes.
6. Brand becomes every store's one design source (emails, invoices, share cards, icons) — yes.
7. Sections: the merchant fills, shows, hides and reorders what the code declares; a new kind of section is a Studio
   change — yes.
8. Checkout stays bounded: tokens and named slots, no partner code — yes.
9. Themes end in order: Brand for all, a website for each of the 5 stores by hand, then delete — yes.
10. Answer V2a's eight questions as recommended there (e–l) and approve its phases 0–1 — yes.
11. Category order: C1b, C1d, C2a, then wave 1 after a CA's read, wave 2 after a lawyer's — yes.
12. Start now, without accounts: S5 (Brand everywhere, policies as data) and C1b — yes.

## Facts used
| Fact | Source | Date |
|---|---|---|
| Studio, hosting, Content, Brand, checkout, policies as built | research agents over `main` a9e03fd1, cited file:line in `/tmp/…/research-*.md` (not kept) | 2026-11-29 |
| 7 stores, 3 open, 5 with a published look, 1 partner, 2 live links | production, aggregate counts | 2026-11-29 |
| Theme code about 8,400 lines, 4 tables, 6 flows, 3 build checks | research (themes) | 2026-11-29 |
| Hosting guesses ₹345 / ₹3,451 / ₹11,473 a site a month; gate ₹167 / ₹500 / ₹1,500 | ADR-0017; onboarding spec § W1 | 2026-11-15; 2026-11-23 |
| Products' patterns (Vercel, Shopify, Webflow, Framer, Builder, Sanity, Lovable) | search index only | to re-read per phase |
