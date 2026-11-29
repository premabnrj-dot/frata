# S5a · Policies as data, policy pages in the website's look, checkout slots, for code-site stores (task plan)
Status: active (all eight reviews in, mockup approved 2026-11-29; S5a·11 WAITS for its own mockup)
**Mockup:** https://claude.ai/artifact/G7jWcWRG5Yd1terGfST2EA (`docs/mockups/2026-11-29-studio-core.html` § Policies `#policies` with its `PO`/`poGo` script, § Checkout `#checkout` with its `co`/`coRender` script; Brand › Pages is not drawn, § Deviations 1)
**Approved:** owner, 2026-11-29
**Review:** architecture-reviewer 9 findings and 8 minor fixed (review-s5a-arch), 2026-11-29
**Review:** security-reviewer 3 MED and 4 LOW fixed (review-s5a-sec), 2026-11-29
**Review:** api-contract-reviewer 1 blocker, 5 major and 4 minor fixed (review-s5a-api), 2026-11-29
**Review:** speed-reviewer 4 MED and 3 LOW fixed (review-s5a-speed), 2026-11-29
**Review:** design-system-reviewer 17 findings fixed (review-s5a-ds), 2026-11-29
**Review:** tenancy-auditor 1 HIGH, 3 MED and 4 LOW fixed (review-tenancy-s5a-s7a), 2026-11-29
**Review:** unit-economics-reviewer 2 rulings folded, and the return pickup charge dropped by the owner (review-ue-s5a), 2026-11-29
Spec: `docs/specs/2026-11-29-studio-core.md` § Policies, § Checkout, bag and order pages, § Phases (S5a), § Design review,
§ Stress test (rows 3 and 8), § Reviews; owner calls 5 and 6 (both "yes", 2026-11-29). Builds on ADR-0003, ADR-0014
decision 3, ADR-0018, ADR-0019 § 2 and § 4; P2 (`checkout_design`, `brand_proposals`) and PP1 (owner-only pages after
handover). **Migrations: two.** S5a·1 takes the next free number after C1b's 0191, generated with `npm run db:generate`
only after C1b has merged (never hard-coded; C1b holds 0191 and its snapshot). S5a·11's comes after its mockup.

**Scope (decided by the orchestrator, 2026-11-29; not redesigned here).** Code-site stores only (`brandLookFor` non-null,
`src/app/s/[host]/_brand.ts:21-32`); theme stores keep their look until they move (S5b). Policy WORDS are one rendering
for every store (`renderPolicy`), so the returns wording and the refund time change on theme stores' policy pages too
(words, not look; § Blast radius). Line numbers below were read on 2026-11-29 at `main` as checked out; a task re-reads
its files when it starts, because S7a, C1b and the store-import plans touch some of them in parallel.

**Depends on (named, not assumed):**
- **S7a·1–2** (orchestrator's ruling, 2026-11-29): S7a·2 moves `SHOP_PATH` out of `src/domains/themes/sections-facts.ts:16`
  into `src/domains/content/paths.ts` (zod-free) and leaves a re-export in theme code (S7a ruling 7 allows the shim; S7b
  deletes it with its folder). S5a·7 starts only after S7a·2 has merged and imports `SHOP_PATH` from
  `@/domains/content/paths`; S5a has no fallback and moves nothing itself. Order: S7a·1–2, then S5a·7, then S7a·12 rebases
  onto S5a·9's policy view (`pages.tsx`'s `PolicyView`).
- **C1b** (being built now, same checkout): it holds migration 0191 and its snapshot and changes the same files
  (`scripts/verify/tenancy.sql`, `settings/sections.ts`, `settings-form.tsx`, `settings/actions.ts`,
  `domains/settings/owner-only.ts`) and spends the same page-weight pin (Settings `settings/[section]/page`, 150.9 kB,
  `scripts/lib/app-budget.mjs:20`). S5a·1 and S5a·4 are rebased onto C1b once it merges, never built beside it.
- **The owner** adds `/2027-01/` to the API host's firewall path rule in the Vercel dashboard. The orchestrator asks the
  owner before S5a·5 is pushed (owner's ruling 8), and the owner makes the change just before **S5a·14's** push, never
  before (api-contract review 4: until release, `/2027-01/` and its `openapi.json` stay 403 at the edge, so a shape that
  can still change is never public). `ops/firewall.json:2` records that the dashboard holds "does not start with
  /2026-12/"; `docs/setup.md:557` gains the second condition in S5a·14. S5a·5 and S5a·6 are proved on previews and under
  `next start`, never on production.

## Regression net (S5a·0, before any change; all green on the tree as it stands)
```bash
npm test && npm run typecheck
npx vitest run src/domains/policies src/domains/brand src/domains/storefront-api src/domains/content src/domains/email src/domains/settings src/domains/tenancy
npx vitest run src/domains/storefront-api/__tests__/released-api.test.ts          # the released 2026-12 contract
npm run check:api && node scripts/check-client-bundle.mjs                          # closed schemas, no cost in the API or a browser chunk
INT_DB_HOST=localhost:54330 INT_DB_NAME=frata_proof npx vitest run src/lib/storefront-api src/lib/content "src/app/(console)/console/content" "src/app/(console)/console/settings"
ADMIN_URL=postgres://postgres@localhost:54330/frata_proof API_HOST=api.frrata.test DATABASE_URL=postgresql://frata_app:x@localhost:54330/frata_proof PERIOD=1 node scripts/verify/api-isr.mjs
npm run e2e -- --only checkout,order-page,brand,builders,storefront-api,storefront-sale,owner-only,content,pages,email,security,shop-look,seo,ekcode,themes-three,themes-v4,partners,speed
npm run weight -- /console/settings/policies /console/brand/checkout    # the before figures S5a·4 and S5a·10 compare with, taken AFTER C1b merges (it spends the same headroom; measured 2026-11-29 before C1b: Settings 149.5 kB, Brand › Checkout 142.7 kB)
```
Pinned or added now; each fails when its bug is planted (frata-verify: plant it, watch it go red, restore):
| What | Where | Pins |
|---|---|---|
| Policy words today | `src/domains/policies/__tests__/render.test.ts` (new cases) | every page × every `returnKind` × zones on/off × EkCode on/off: `renderPolicy` text and `missingFacts` as they are now (a snapshot per case, so S5a·2–3 show each word they change in the diff, on purpose) |
| FAQ answers follow the policy | `render.test.ts` (new case) | `boundAnswer` (`answers.ts:27-37`) for `returns`, `delivery`, `cod`; a rewritten page answers `{ policy }` |
| The checkout design's rules | `src/domains/brand/__tests__/checkout.test.ts` (new cases) | `renderDesign` falls back per part (`checkout.ts:69-80`); `readDesign` refuses a non-design (`:197-202`); `trustWords` per key (`:127-144`) |
| A waiting change stays readable | `checkout.test.ts` (new case) | a proposal record saved in today's shape reads back through `readDesign` (S5a·7 must keep this with the new parts defaulted) |
| The released API | `released-api.test.ts` | as it is; plus a new case: `API_VERSIONS` each has a snapshot file (S5a·5 generalises the test to every version) |
| API answers carry no cost | `src/domains/storefront-api/__tests__/map.test.ts` (new case) | `shopOut` with a planted `shipCostReturn` in its input never answers it (sentinels, `scripts/cost-sentinels.mjs`) |
| Policy pages per store kind | e2e `94-brand.mjs` (new step) | a code-site store's `/policies/returns` is inside `BrandFrame` (`[data-brand]`), a theme store's inside `ShopShell` (`policies/[page]/page.tsx:39-40`); `/policies/constructor` is a 404 (`:24`) |
| The checkout's words | e2e `10-checkout.mjs`, `94-brand.mjs:49,140` | "Place order · ₹…" on Pay on delivery, "Pay · ₹…" online (`checkout.tsx:276`) |
| The order page | e2e `50-order-page.mjs`, `94-brand.mjs:144` | "Order placed" shows once placed; the thank-you line shows only then (`order-view.tsx:130-132`) |
| Partner after opening | e2e `94-brand.mjs:202-245` | a partner's checkout save waits; nothing goes live |
| Who saves policies | `settings/__tests__/owner-only.int.test.ts` | PP1: a partner's own-words save after handover is refused (`settings/actions.ts:100`) |
| Content saves | `content/__tests__/actions.int.test.ts` | a partner's menu save after handover goes live and tells the owner (`app_content_partner_notice`, `content/actions.ts:110`) |
| Menu caps and paths | `src/domains/content/__tests__/kinds.test.ts` (new cases) | `readMenu`/`menuForSave` refuse `javascript:alert(1)`, `//evil.example`, `https://…`; the 40/12/5/3 caps hold (S5a·7 and S7a·5 both lean on it) |
| Refund words today | `src/domains/orders/__tests__/refund-literals.test.ts` (new) | a grep over all of `src/` pins today's list of refund-time literals and their files (the six in § S5a·2); S5a·2 empties the list on purpose |

## Tasks
Each task: the test first (watch it fail for the right reason), the change, its verify command run and read, `npm test`
and `npm run typecheck`, then **impact-reviewer on the diff**, then its commit. UI tasks also run `words-reviewer` and
`design-system-reviewer` on the diff; API tasks `api-contract-reviewer`; tasks that touch an action, a route, an upload or
merchant content `security-reviewer`. The tree is green after each; the app works against production after every push
(a migration is applied before the push that reads it, frata-architecture § Additive migrations).

**Models.** **Opus:** S5a·1, 2, 3, 5, 6, 7, 8 (schema, API version, the pure rules the API and the saves rest on, security).
**Sonnet:** S5a·0, 4, 9, 10, 11, 12, 13 (mechanical, screens, words), each with the Opus review its task names. S5a·14
runs the reviewers (Opus for architecture, security, API contract, speed; Sonnet for words and design-system).

### S5a·0 · Regression net  [Sonnet]
**What:** § Regression net. **Files:** the tests named there. **Verify:** every command green; each planted bug red.
**impact-reviewer** on the diff.

### S5a·1 · One migration: the refund time, the checkout slots, a third proposal kind  [Opus]
**What:** rebased onto C1b once it merges (§ Depends on). `npm run db:generate` for the columns, then a `--custom`
migration for grants and the definer; the number is the next free one after 0191, generated after C1b merges:
1. `shop_settings.refund_days_min smallint not null default 5`, `refund_days_max smallint not null default 7` (owner's
   ruling: a setting per store, default 5–7 working days); CHECK `1 <= refund_days_min and refund_days_min <=
   refund_days_max and refund_days_max <= 30`. The store's promise of when it SENDS a refund after getting the item back:
   what the policy, checkout's trust block, the emails and the API's `refundWorkingDays` read (§ S5a·2). Not Razorpay's
   bank time after a refund is sent (a separate, dated figure, § S5a·2). No pickup charge column: the owner dropped it
   (§ Owner's answers, 2026-11-29).
2. Grants for 1: `frata_app` needs none (its update on `shop_settings` is table-wide, `0008:57`); `frata_builder`: the two
   columns join the column grant of `drizzle/0161:60` (the Builder's preview words the returns block, the trust line and
   the policy). `frata_admin` reads both under 0008's table-level read with `admin_read using (true)` (`0008:62-64`; new
   columns fall under it, per 0046:7 and 0070:28): public facts the policy states, no change. It reads no
   `checkout_design` column and no `brand_proposals` row (the proof asserts `insufficient_privilege` on both).
3. `checkout_design` (`schema-brand.ts:121-143`): `site_links boolean not null default false` (links back to the website,
   header and footer); `placed_photo uuid null` (the order-placed photo: a Frrata media id only, never a URL; the file is
   derived as `tenants/<t>/brand/<uuid>-{400,800}.jpg`); `site_links_approved jsonb null` (**the menus the owner approved
   for Frrata's pages**: `{ main: { version, links } | null, footer: { version, links } | null }`, `siteLinks`' output for
   each menu at the version approved; CHECK `pg_column_size(site_links_approved) <= 4096` and `jsonb_typeof = 'object'`
   when not null; written only by `pinMenus`, S5a·8). The design's `previous` (Undo) does **not** carry it: Undo restores
   the links flag and the photo only and never the approved snapshot (S5a·8), so `previous`'s size CHECK is unchanged (speed
   review LOW 3). `trust`'s CHECK
   (`schema-brand.ts:140`) widens to the new key `freeship` (S5a·7). Grants: `frata_app` update on the three columns
   (`drizzle/0161:47` names columns); `frata_builder` select on all three (`0161:51`): the approved links are labels and
   store paths the live pages already show, and the Builder's preview draws what the live page draws.
   **`site_links_approved` stays out of `designColumns`, `DesignInput` and every proposal's `record`** (S5a·8): Postgres
   cannot hold "one writer" (the column grant is `frata_app`'s), so the code and a gate line do.
4. **Gate and proof for the Builder's grants** (tenancy finding HIGH: gate 7b, `scripts/check-tenant.mjs:386`, `:356`,
   `:358`, and proof § 82, `scripts/verify/tenancy.sql:4087-4088`, accept a `frata_builder` grant only in
   `0187_studio_builders.sql` or a file ending `_builders_access.sql`, `_brand_record.sql` or `_checkout_design.sql`, and
   only for columns in `BUILDER_COLUMNS`; without this item S5a·1 goes red, and the quick fix of a looser filename pattern
   would let any migration grant a Builder any column, with `ship_cost_return` beside the new ones):
   `BUILDER_COLUMNS.shop_settings` gains `refund_days_min refund_days_max` and `.checkout_design` gains `site_links
   placed_photo site_links_approved` (five Builder columns), each under a comment that names S5a and the date. Gate 7b's
   file test gains **this migration's exact file name**, never a looser pattern. `tenancy.sql` § 82's `allowed` JSON gains
   the same five names. Never `previous`, `updated_by` or `ship_cost_*`. Test: a planted `grant select (ship_cost_return)
   on shop_settings to frata_builder` in the new file fails 7b (plant it, watch it go red, restore). The Builder's Policy
   preview page keeps blank contact, grievance and own-words facts (`brand/_builder/checkout.tsx:25-26` passes `policy:
   null`): `shop_policies` and `support_*`/`grievance_*` are not granted to `frata_builder`, and any further column needs
   ADR-0015's owner sign-off.
5. `brand_proposals.kind` (`schema-brand.ts:62,85`): `'menus'` joins `PROPOSAL_KINDS`; the CHECK is dropped and re-added.
   `app_brand_notice(uuid)` (`0161:62-74`): same signature (`create or replace`, its grants stay), a `menus` change
   points to Brand › Checkout as a checkout change does.
6. `scripts/verify/tenancy.sql` (rebased onto C1b's section): a new § (next free number): `refund_days_min/max` readable by
   `frata_builder` only in its own store; `checkout_design`'s new columns updatable by `frata_app` only, readable by
   `frata_builder` only in its own store; a `menus` proposal visible only to its store; `frata_admin` reads
   `refund_days_min/max` (0008's table read) and gets `insufficient_privilege` on every `checkout_design` column and on
   `brand_proposals`.
**Test first:** the proof section (red before the migration); `src/lib/content/__tests__/save-checkout.int.test.ts`: a
row with `placed_photo` = a random uuid saves, a `trust` with `freeship` saves, `foo` is refused by the CHECK; a
`site_links_approved` over 4096 bytes is refused; `refund_days_min = 8, refund_days_max = 7` and `refund_days_max = 31`
are refused; the planted `ship_cost_return` grant (item 4).
**Verify:** `npm run verify:tenancy` (throwaway Postgres, frata-verify) green; `node scripts/check-tenant.mjs` clean;
`node scripts/merge-main.mjs --journal` clean; `node scripts/prod-migrate.mjs <file>` prints the SQL and the drizzle row,
applied by the release agent **before S5a·1's own push** (frata-architecture § Additive migrations). **impact-reviewer** on
the diff; **security-reviewer** (grants); **tenancy-auditor** (the new columns, the proposal kind, the proof).

### S5a·2 · The two refund times, fact keys (pure)  [Opus]
**What:**
1. **Two facts, never merged** (orchestrator's ruling, 2026-11-29). `src/domains/orders/refund-time.ts` (new, pure):
   - **The store's promise** (when the store SENDS the refund, orchestrator's ruling 2026-11-29): `refundTimeWords({ min,
     max })` ("5–7 working days"; "5 working days" when equal), worded from `refund_days_min/max` (S5a·1) and always set in
     a sentence about sending: "We send your refund within 5–7 working days of getting the item back." Read by: the returns policy (`policies/render.ts:97`, today "within 7 working
     days", S5a·3), Settings › Policies' facts (S5a·4), checkout's trust block (S5a·7), the API's `refundWorkingDays`
     (S5a·6), and the cancelled email's default message (`email/words.ts:45`, today "5–7 working days": the words gain a
     `[Refund time]` placeholder, "we send your refund within [Refund time]" filled from the setting, as `[Order number]` is; a store's own override stays as written).
   - `REFUND_RANGES` (the six ranges of § Words, default 5–7): the one list the Settings select, its parse and `refundTimeWords`
     read.
   - **Razorpay's bank time after a refund is sent**: `RAZORPAY_REFUND_DAYS = { min: 5, max: 10 }` with its source and the
     date it was checked in the comment beside it, rechecked first in `frata-integrations` § Razorpay refunds (older than
     90 days → `integration-researcher`); `bankTimeWords()`. Read only by the "on its way" rows: the order page
     (`order-view.tsx:162`), the order email's pay line (`lib/email/compose.ts:61`), the console's refund line
     (`domains/orders/refunds.ts:166`) and the order editor's refund row (`orders/_components/edit/what-changes.tsx:73`).
2. `PolicyFacts` (`render.ts:17-48`) gains `refundDays: { min; max }`.
   `coreShop` (`store-shop.ts:25-40`) selects `refund_days_min/max` and `shop_policies.updated_at`
   (`:42`); never `shop_settings.updated_at` (a cost save moves it, api-contract review 2). `StoreShop` carries
   `refundDays` and `policyUpdatedAt: Partial<Record<PolicyPage, string>>` (ISO). No cost column
   joins the select (the sentinel test from S5a·0 holds it). **Cache names change with the shape** (the entries outlive a
   deploy): `shop-v3` → `shop-v4` (`storefront.ts:326`) and `api-shop-v2` → `api-shop-v3` (`:362`), each with a comment
   saying what joined, as the EkCode change did.
3. A `Piece`'s fact becomes a key: `{ fact: FactKey; value }` (`render.ts:78-81`), `FACT_KEYS` a closed list
   (`return_window`, `refund_time`, `care_email`, `care_phone`, `grievance_officer`, `grievance_email`,
   `grievance_phone`, `legal_name`, `registered_address`, `shop_name`, `dispatch_time`, `metro_time`, `rest_time`,
   `delivery_zone`, `shipping_charge`, `free_above`, `delivery_time`, `cod_limit`, `cod_charge`; `cod_charge`, not
   `cod_fee`: `codFee` is the cost sentinel for the courier's fee; and the shopper words follow the key: `render.ts:107,115`
   say "charge" where they say "Pay on delivery fee" and " fee" today, as does § Words) and `FACT_LABEL` the console's words for each (today's
   strings: "return window", "customer care email", …). Callers move with it: `missingFacts` (`:146-148`), `policyState`
   (`:70-75`), `Pieces` (`policy.tsx:13-23`, "add your <label>"), `asText` (`policy-pages.tsx:18-19`), `boundAnswer` and
   `answerText` (`answers.ts:27-40`).
4. `TrustFacts` (`checkout.ts:86-97`) gains `refundDays`; `trustFactsOf` (`:101-105`) passes them.
**Test first:** `render.test.ts`: S5a·0's snapshots unchanged except the console label text routed through `FACT_LABEL`
(identical strings), the returns page's refund time now from the setting and worded as the store sending it, and the
shipping page's "fee" now "charge" (`render.ts:107,115`; both diffs on purpose); `FACT_KEYS` covers every fact
`renderPolicy` emits (a walk over every case); `refund-time.test.ts`: both words, min = max; `email.test.ts`: the cancelled
email fills `[Refund time]` from a store set to 3–4. `refund-literals.test.ts` (S5a·0) now pins an empty list: a grep over
**all of `src/`** finds no refund-time literal (`\d+(–\d+)? working days` beside "refund", "back" or "on its way", and
"within 7 working days") outside `refund-time.ts`.
**Verify:** `npx vitest run src/domains/policies src/domains/brand src/domains/orders src/domains/email`;
`node scripts/check-layers.mjs` clean; `node scripts/check-client-bundle.mjs` clean; `npm run e2e -- --only
order-page,pages,email,order-edit`. **impact-reviewer** on the diff (callers: Settings, the FAQ, the storefront policy
page, the Builder's preview, the emails, the order editor).

### S5a·3 · Policies as sections; the returns page as drawn; own words as sections (pure)  [Opus]
**What:**
1. `renderPolicy(page, f, inr)` returns `PolicySection[]` = `{ heading: string | null; paragraphs: Piece[][] }[]`, still
   the one rendering; `paragraphsOf(sections)` flattens for callers that need paragraphs only (`missingFacts`, `boundAnswer`,
   `asText`). Four pages keep one section with `heading: null` and their words as they are. **Returns** becomes, for the
   refund kinds (words final in § Words, mockup `PO.ours`): section 1 (no heading: the page's own title is the h1) the
   window and condition, how to start a return (the courier's pickup, no charge line), the refund, damaged items; section 2 "Questions", the
   grievance officer. `exchange_only` and `none` as § Words. "What can't be returned" is not drawn by S5a (§ Deviations 3).
2. `ownSections(body)` (new, `src/domains/policies/own.ts`, pure): the owner's words as sections of plain paragraphs. A
   blank line ends a paragraph; a paragraph of one line that starts with `# ` is a heading (≤ 60 characters after the
   mark, else it is a paragraph); a single newline inside a paragraph stays a line break, as today's `pre-line` keeps it
   (the paragraph's text carries the `\n`; the page draws it with `white-space: pre-line`, the API answers it in the
   run). Text is NFC; Cc characters and every Cf character except ZWNJ and ZWJ (bidi overrides, zero-width spaces) are
   removed, the rule `content/plain-rule.ts` applies, but `<` is kept as a character; never HTML (nothing is parsed as
   markup). Caps: 30 sections, 40 paragraphs a section, 20,000 characters in all (`savePolicyText`'s cap,
   `settings/actions.ts:140`). `PolicyBody` (`policy.tsx:26-30`) draws `ownSections` (a heading as `<h2>`), so the page,
   the Settings preview and the API read one parse. Before S5a·3 ships, a read-only count on production of
   `shop_policies` bodies that have a line starting `# ` (the orchestrator runs it); each such store's owner is told their
   line becomes a heading.
3. `policyDoc(page, f, override, inr)` (new, `src/domains/policies/doc.ts`): `{ words: 'settings' | 'own'; sections;
   updatedAt }`, the one value the storefront page, the Settings preview and the API map. `updatedAt`: the override's
   `shop_policies.updated_at` when the owner's words are used, else `null` (a page that follows the settings has no
   honest single date: a cost save moves `shop_settings.updated_at` and a zone edit does not; api-contract review 2).
**Test first:** `render.test.ts`: the returns page per kind × refund kinds gives § Words exactly; four
other pages equal S5a·0's snapshots; `own.test.ts`: `# Sizes` → a heading, `#Sizes` → a paragraph, a 61-character heading
→ a paragraph, `<script>` stays text, a single newline stays inside its paragraph, a U+202E and a U+200B are removed while a
ZWJ stays, 31 sections capped at 30, a 20,001-character body refused upstream.
`boundAnswer('returns')` gives the new first paragraph.
**Verify:** `npx vitest run src/domains/policies`; `npm run e2e -- --only pages,shop-look,themes-three,ekcode,seo`
(theme policy pages draw the new returns words; the FAQ answer follows). **impact-reviewer** on the diff.

### S5a·4 · Settings › Policies as drawn  [Sonnet; Opus security-reviewer on the action]
**What:** rebased onto C1b once it merges (same page, same files, same weight pin). `settings/[section]/page.tsx` and
`_components/policy-pages.tsx`, `settings-form.tsx:129-192` for `section.key === 'policies'`, built as drawn (mockup
`#policies`, `poGo`):
- The five pages stay a list to pick from (`POLICY_PAGES`); the picked page is the screen: crumb "Settings › Policies",
  its title, the chip "Follows your settings" (ok) or "Your own words" (warn); "Missing details" (warn) stays for a page
  with a gap (`policyState`), with "Needs: …" as today.
- Card "From your settings" with **Change**: a facts list per page (§ Words, now with **Refund time** on Returns), each
  value from `policyDoc`'s facts. "Grievance officer" carries the drawn (i) ("Set in Settings › Contact."), an `InfoTip`.
  **Change** moves focus to the page's fields block heading (`tabIndex={-1}`) and scrolls to it with `behavior: 'auto'`
  under `prefers-reduced-motion`, else smooth; nothing animates (design-system review 7).
- The Returns fields block gains **Refund time** (a closed
  select of the ranges in § Words, default "5–7 working days"; owner's ruling; not drawn, § Deviations 10), shown
  while refunds are offered (`returnKind` `refund_only` or `exchange_or_refund`); `sections.ts:92-101` and its parse
  (`check`: the select's value must be one of the listed ranges), saved with the section as today, purging **`refreshShop(t,
  'settings')`**, not `'shop'` (`settings/actions.ts:79`, and the two other policy and Settings saves at `:122` and `:154`;
  speed review M1: `'shop'` purges the whole catalogue; `apiShop` and the checkout look both carry `shop:<t>:settings`).
  It sits in the `policies` section, so PP1's whole-page lock (`owner-only.ts:14`,
  `save-locks.ts:55`) makes them owner or Manager only after handover, and a support visit is refused as today.
- **Primitives** (design-system review 3, 14, 15, 16; no hand-made look): the Refund time field is a native `<select>` in
  `FIELD` with a `FieldRow` label (`htmlFor`), its options from one `REFUND_RANGES` list in `refund-time.ts` (S5a·2) that
  the words, the parse and the select all read; the chips are `Badge` (ok "Follows your settings", warn "Your own words" and
  "Missing details"), never a hand-made `.chip`; the (i) is `ui/info-tip.tsx` (toggletip: Esc, outside click, "About
  <field>"), never the mockup's bare 24 px button; the card is `Section` + `dl` + `Button`; Save is `<Submit>`; the
  own-words warning is the `Banner` warn line; "Following your settings again." and Undo are `toast.ok` with an action.
  Amounts and day counts in the facts use `<Money>` and `font-num` (tabular, never mono).
- **Write your own words** opens "Your words" (textarea, prefilled with the page's words as text, `#` marks on headings)
  and the warning line "These words stop following your settings."; it joins the page's save bar. The textarea has a
  `<label htmlFor>` "Your words", a counter "n/20000" and a hint under it "Start a line with # for a heading." (not
  placeholder-only), both named by `aria-describedby` (the counter is not announced per keystroke). Focus moves to the
  textarea on "Write your own words" and back to that button on "Use my settings again". The chip change and "Following
  your settings again." are spoken once through the polite region (`announce()`). Over 20,000 characters, over 30
  sections, or a heading over 60 characters is a `FieldError` at the textarea with the "N fields need fixing" summary and
  Show (feedback rule 3); the toast "We couldn’t save the page. Nothing was changed." stays for server and rate-limit
  failures only; a refusal keeps what was typed. The reveal is instant (no animation; the Switch knob's `ease-snap` is
  the only motion here). Save calls
  `savePolicyText` (PP1 lock `:145`, audit, `refreshShop(t, 'settings')`). **Use my settings again** resets
  (`savePolicyText(kind, null)`) and toasts "Following your settings again." with Undo (saves the words back).
- `savePolicyText` (`settings/actions.ts:137-162`) is hardened (security review LOW 1): Zod `{ kind: z.enum(POLICY_KINDS),
  body: z.string().max(20000).nullable() }` parsed first (a non-string body is refused inside the `try`, never thrown);
  the body is NFC and its Cc/Cf characters (except ZWNJ, ZWJ) removed on save by the same function `ownSections` uses
  (`<` kept); a per-tenant rate limit (`rate-limit.ts`, a new bucket beside the existing ones; its subject is `auth.membership.tenantId`
  from `requireMember` before the transaction, the `saveCheckout` pattern, `withinLimit(…, true)`, never `kind`) that fails closed with
  "Too many saves. Try again in a minute. Nothing was changed."
- The preview beside it: a code-site store draws the page with `PolicyView`/`PolicyBody` (`pages.tsx:97`, already inside
  `BrandFrame` with Contact's line and its WhatsApp button; S5a·9 makes them draw sections for both kinds of store; no
  second component), the same header menus, footer and layout as the live page, facts marked by a dotted accent
  underline as drawn; a theme store keeps `PolicyPreview` (`settings-form.tsx:135`). The preview is `inert` and labelled "Preview of
  <page title>", with no live region (it redraws per keystroke) and links that do not navigate. **The policies form is
  extracted** from `settings-form.tsx:129-192` into its own file (`_components/policies-form.tsx`, form and preview
  together) loaded with `next/dynamic` and a fixed-height skeleton (no layout jump; the console has no `loading.tsx`;
  `error.tsx` already covers the page, `check:states`), so Settings' first load does not carry it (speed review M3: the
  page has 1.4 kB of headroom, 0.9 on Vercel's rule, and C1b spends the same). Desktop and phone as drawn (one column on a
  phone, the preview under the card).
- The page's reads: one `withTenant`, the policy overrides and `BrandFrame`'s brand look as `Tx` variants
  (`…In(tx, t)`) in the same `Promise.all` as the settings read; no cached loader inside the transaction. The
  statements and their order are written into the task's commit message.
- Locked (PP1, a partner after handover) and a support visit: the card and preview read only. **Nothing is hidden**
  (frata-design-language § PP1, design-system review 5): Refund time stays as a `Facts` row (label, value, its (i)) with
  the chip "Only the owner or a Manager can edit" beside the value, no select, no save bar, no editing links; **Ask the
  owner** (secondary) is the page header's one action for a partner, with the ok toast "Asked the owner." and Button's
  `reason` "Asked today"; a support visit sees the same facts with no Ask the owner. (S5a·10 does the same for Links, Photo
  and Message in the Builder's and a support visit's view.)
**Test first:** e2e `93-owner-only.mjs` (new steps): the owner writes own words with a `# Sizes` heading, the chip turns
"Your own words", the live page shows an `<h2>Sizes</h2>`; own words holding `<script>alert(1)</script>` show those
characters as text on the live page and in the preview, and no script runs (security review LOW 4); Use my settings again
→ Undo restores them; a partner after handover sees Refund time as a Facts row with the chip and Ask the owner, and no select, no Write button
and no save bar; a support visit sees the same row with no Ask the owner; own words over the cap show the error at the
textarea and keep the typed text; `88-neel-settings.mjs`:
Refund time "7–10 working days"
→ the returns page and the checkout's trust block say it; both hidden when "Exchanges only".
`settings/__tests__/policy-text.test.ts`: a number as body is refused with the field's words; the limit's eleventh save
in a minute is refused. A Policy or Settings save purges `shop:<t>:settings` and never `shop:<t>` (test the tag the
action calls; the catalogue entry stays warm), proved under `next start` with `api-isr.mjs`: the catalogue read stays a HIT
after a policy save, the `policies` read becomes a MISS.
**Verify:** `npm run e2e -- --only owner-only,neel-settings,pages,checkout`; `npm run check:words`; `npm run weight --
/console/settings/policies` against S5a·0's figure **taken after C1b merges** (the gate: weight ≤ that figure, because
the form is dynamic-imported; a measured drop lowers the `settings/[section]/page` pin from 150.9 kB to measured + 2 kB in
this same task, `scripts/lib/app-budget.mjs:20`);
`node scripts/check-mockup.mjs` not needed (no mockup change). **words-reviewer**, **design-system-reviewer**,
**security-reviewer** (the action), **speed-reviewer** (the weight), **impact-reviewer** on the diff.
**Build note (weight, from the Deviations table, 2026-11-29):** the Settings page's first load went 149.4 → 149.7 kB, over the gate
"≤ S5a·0's figure"; the pin stays 150.9. The plan assumed the policies form sat inline in the Settings form; on this tree it was
already loaded with next/dynamic, so extracting it freed nothing, and the Refund time options and the wrapper add 0.3 kB. Under the
pin by 1.2 kB. Accepted by the orchestrator 2026-11-29 (a gate exception, not a parity matter; S5a·4c's limit: never past 149.9).
S5a·4c: 149.8 kB. The loading lines are drawn inline in `settings-form.tsx`: `Skeleton` from `ui/empty` brought every
pictogram into the page's chunk (151.3 kB with it).

### S5a·5 · API version 2027-01, answering exactly what 2026-12 answers  [Opus]
**What:** a new dated version, additive (spec § Design review "Storefront API"; frata-storefront-api rule 6). This task
adds nothing to it: S5a·6 does. **Why a version and not a new resource on 2026-12** (rule 6 would allow that): the
owner's ruling on open question 1, so S4's section values and C2a's typed `fields` join one new version beside
`policies`; the cost is one more cached copy per key and resource, read by speed-reviewer below.
1. `scripts/api-version.mjs <new> --from <old>` (new, § Repetitive work): writes every route file of `<old>`'s `k/`, `t/`,
   `h/` and `openapi.json` under `src/app/api/storefront/<new>/` with the version literal replaced; `--check` fails when a
   version's tree differs from its source by anything but that literal plus the resources the new version names. Run:
   `node scripts/api-version.mjs 2027-01 --from 2026-12` (about 41 files, each the house shape: `faq/route.ts` in all three
   trees as read).
2. `versions.ts:9-11`: `API_VERSIONS = ['2026-12', '2027-01']`; `CURRENT_API_VERSION` stays `2026-12` until S5a·14
   releases 2027-01. `VERSION_RELEASED` (`admin-view.ts:39`) becomes `Record<ApiVersion, string | null>`, `'2027-01':
   null` until S5a·14 dates it. `host.ts:170-186` already maps every version (`host.test.ts:162-180` gains 2027-01 cases:
   the header tree first, the two key trees with `missing`, `openapi.json`).
3. `src/domains/storefront-api/2027-01/schemas.ts`: `export * from '../2026-12/schemas'` (2026-12's file is never
   edited for 2027-01), so both answer one shape; `2027-01/openapi.ts` from it. `docs.ts:9` reads `CURRENT_API_VERSION`'s
   description and `docs.ts:37` builds `/<CURRENT_API_VERSION>/<resource>` instead of the literal `/2026-12/`. `/docs` and
   `llms.txt` list a version only once `VERSION_RELEASED` has its date (so 2027-01 is not announced before S5a·14).
4. The lists that name 2026-12's keyless route: `check-tenant.mjs:64`, `check-actions.mjs:59` read the versions from
   `versions.ts` (as `check-api.mjs:20-23` does) instead of a literal; the gate fails when its parse finds no version, the
   entry stays the exact `<v>/openapi.json/route.ts` path, and 9's banned list still applies. `ops/firewall.json` is **not** changed here: it
   records the dashboard, which gains `/2027-01/` only before S5a·14's push (§ Depends on), so the path regex
   `(2026-12|2027-01)` and its dated `_why` land in S5a·14 with `waf.test.ts`'s case.
5. `released-api.test.ts`: one describe per version in `API_VERSIONS`, each against `released/<v>.json` and its own
   `RESOURCES` map. **A version with a `VERSION_RELEASED` date must have its snapshot, or the test fails** (deleting
   `released/2026-12.json` is red, never "unreleased"); a version with `null` is checked against its predecessor only (it
   must answer everything the predecessor answers, `narrowed(old, next)`). `UPDATE_API=<version>` writes only that
   version's file, so S5a·14 never rewrites `2026-12.json`.
**Test first:** `host.test.ts` cases for 2027-01 (red); `released-api.test.ts`: 2027-01 ⊇ 2026-12 (green by construction,
red when a field is planted out of 2027-01's Shop); deleting `released/2026-12.json` → red; `scripts/__tests__/api-version.test.ts`
(`.test.ts`: vitest includes only that pattern): `--check` red on a hand-edited route.
**Verify:** `npm run check:api`; `npx vitest run src/domains/storefront-api src/domains/tenancy scripts/__tests__/api-version.test.ts`;
`node scripts/api-version.mjs --check`; build with `NEXT_PUBLIC_API_HOST=api.frrata.test` and run under `next start`, then
`api-isr.mjs` against `/2027-01/k/<key>/shop` (a HIT on the second read, tags `skey:` and `shop:`), `t/` never cached,
`h/` no CORS; `npm run e2e -- --only storefront-api,storefront-sale` (the kit stays on 2026-12, owner's ruling 2). On
production the new paths stay 403 at the edge until S5a·14. **api-contract-reviewer**, **speed-reviewer** (one more copy
per key and resource: the hour and the tags unchanged), **impact-reviewer** on the diff.

### S5a·6 · Policies as structured data on 2027-01  [Opus]
**What:** a new resource `policies`, 2027-01 only:
1. Schema (`2027-01/schemas.ts`, strict, every field named, `.describe()`d):
   `Policies = { policies: Policy[] (≤ 10), returns: ReturnFacts }`;
   `Policy = { kind: enum(POLICY_KINDS) (may grow), title: text(80), url: https, words: enum(['settings','own']) (may grow),
   updatedAt: moment | null, sections: Section[] (≤ 30) }`; `Section = { heading: text(60) | null, paragraphs: Run[][] (≤ 40 paragraphs × ≤ 20 runs) }`;
   `Run = { kind: 'text', text: text(20000) } | { kind: 'fact', fact: enum(FACT_KEYS) (may grow), text: text(200) }`
   (one flat union on `kind`, as `StorePage`'s blocks, `2026-12/schemas.ts:203-217`: "Skip a kind you don't know");
   `ReturnFacts = { kind: enum(RETURN_KINDS) (may grow, `MAY_GROW` as 2026-12's enums, `schemas.ts:155`), days: int ≥ 0,
   refundWorkingDays: { min, max } | null }` ("for a returns summary beside a product;
   delivery, Pay on delivery and the legal facts are in shop"). `refundWorkingDays` is `null` for
   `exchange_only` and `none` (no refund is offered; never 0). It is the store's setting (`refund_days_min/max`: working
   days until the store sends the refund), never Razorpay's bank time. A fact the store has not filled is left out of the paragraph, as
   on the shopper's page (`Pieces` shopper mode); the owner's own words are text runs only, never HTML.
2. Mapper `policiesOut(m, s, origins)` in `2027-01/policies-map.ts` from `policyDoc` per page (S5a·3), field by field;
   `url` = `${checkout}/policies/<kind>`, as `shopOut` (`2026-12/map.ts:215`). **Every run is clipped to its schema's cap
   with `plain(…, cap)`** before the parse (`text(n)` refuses, `schemas.ts:18`, so an over-long fact such as a
   `registered_address` past 200 characters, uncapped at `schema.ts:238`, would otherwise answer 500 for that store). Its
   input is a named pick of `StoreShop` (`PoliciesIn`, naming `refundDays`), never the row; a test
   pins its keys.
3. `resources.ts`: `RESOURCES_2027_01 = { ...RESOURCES, policies }`, `policies.run` reads only `loaders(ctx).shop`
   (`resources.ts:39-41`: `apiShop` on the live tree, the hour, tags `shop:<t>` and `shop:<t>:settings`; on test and build
   keys `shopSettingsFor`, the 60 s entry purged by `shop:<t>`, `storefront.ts:326`). Routes
   `2027-01/{k/[key],t/[key],h}/policies/route.ts` in the house shape; `openapi.ts` a line; `api-version.mjs --check`
   knows `policies` is 2027-01's own. `ops/firewall.json` gains `policies` for 2027-01 in S5a·14 with the version (§ S5a·5).
4. **Freshness by purge, no new tag:** a Settings save and an own-words save purge `shop:<t>:settings`
   (`refreshShop(t, 'settings')`, `settings/actions.ts:79,122,154`, `savePolicyText`; S5a·4), which `apiShop` carries
   beside `shop:<t>`; the catalogue is not purged. A delivery-zone save already purges what `apiShop` reads (confirm at
   build by reading `refreshShop`'s tags against `apiShop`'s; else add `refreshShop(t, 'settings')` there: the security
   review left it unconfirmed); a refund time change is a Settings save. **Size** (speed review LOW 2): the worst-case
   answer was about 280 kB before the run cap of 20 per paragraph; `policies-map.test.ts` builds the largest allowed
   store (30 sections × 40 paragraphs, every run at its cap), measures the JSON and fails over 1 MB (Next stops caching an
   entry over 2 MB); the measured bytes are written into the commit message. Proof under `next start` (below).
**Test first:** `src/domains/storefront-api/__tests__/policies-map.test.ts`: a store with every fact → five policies, the
returns paragraphs as § Words with `fact` runs keyed; a missing grievance email → that run left out; own words with `#`
→ a heading and text runs; a `<b>` in own words is answered as the four characters; a planted 500-character
`registered_address` → the run clipped to 200 and the parse passes; `exchange_only` → `refundWorkingDays` null; a page that follows the settings → `updatedAt` null; a planted `shipCostReturn` in the input is
not answered (sentinels); `PoliciesIn`'s keys pinned. `storefront-api.int.test.ts`: `/2027-01/k/<pub>/policies` answers;
`/2026-12/k/<pub>/policies`: an address the version doesn't serve is refused at the edge (403), and is a plain 404 off it; another store's key never reads this store's words.
**Verify:** `npx vitest run src/domains/storefront-api`; `npm run check:api`; under `next start`, `api-isr.mjs`:
`/2027-01/k/<key>/policies` is a HIT on the second read; after `savePolicyText` (or a Settings save) the next read is a
MISS with the new words; `PERIOD=1` still a HIT 65 s later without a write; `npm run e2e -- --only storefront-api`.
**api-contract-reviewer** (required), **security-reviewer** (merchant content leaves the store), **speed-reviewer**,
**impact-reviewer** on the diff.

### S5a·7 · The checkout slots (pure)  [Opus]
**What:** starts after S7a·2 has merged (§ Depends on). `src/domains/brand/checkout.ts`:
1. `CheckoutDesign` (`:30-40`) gains `links: boolean` (default false) and `photo: string | null` (a uuid). `DEFAULT_DESIGN`
   (`:43`), `checkoutProblems` (`:51-60`: `photo` a lowercase uuid or null; `links` a boolean), `renderDesign` (`:69-80`:
   a bad part falls back), `designChanges`/`PART_NAMES`/`designChangeRows`/`designSummary` (`:155-194`, § Words), and
   `readDesign` (`:197-202`): **a record without the new keys reads with them defaulted** (a proposal waiting since before
   the deploy stays answerable), a record with a wrong type for one reads as null as today. The approved menus are not a
   design part the partner edits: they are written only by `pinMenus` (S5a·8).
2. Trust: `TRUST_KEYS` (`:22`) gains `freeship` ("Free delivery above ₹1,999": `shippingFlat > 0`, `freeShippingAbove > 0`,
   no zones; else not drawn); `TRUST_NAMES` "Free delivery above". The returns block (`:134-135`) adds the
   store's refund time (owner's ruling: checkout's trust block reads the setting; § Deviations 10): "7-day returns ·
   refund sent in 5–7 working days" for the refund kinds; `exchange_only` as today.
   `returnsWords(…, 'line')` (the order page's "7-day returns") unchanged.
3. `src/domains/brand/site-links.ts` (new, pure):
   - `siteLinks(menus, home)`: the header's links = the main menu's top-level items (children dropped), the first 4; the
     footer's = the footer menu (one level), without a path the policy links already draw; each link only a store path
     (`SHOP_PATH` from `@/domains/content/paths`); labels plain text (already `plainText` on save, `content/kinds.ts:31-34`).
     Its output, with each menu's version, is what `pinMenus` stores as `site_links_approved`.
   - `approvedLinks(stored, home, on)`: what the pages draw. Off (`on: false`) or no snapshot → none. The snapshot is
     re-parsed on read through the menu item schema and `SHOP_PATH` (≤ 4 header items, the footer one level; a bad item
     is dropped, never drawn), and each href is `${home}${path}` when `home` is the website's origin, else the path. The
     pages draw only from it, never from the live `site_content` row.
4. `placedPhotoUrls(host, tenantId, uuid)`: the 400 and 800 JPEG paths in the store's brand folder (`PATH_SHAPE`,
   `media/sizes.ts:59`), derived, never stored. It always gets the tenant of the row being rendered (`checkoutLook`'s entry;
   the outbox row's `tenantId` in `order-sender.ts:60`), never a payload field.
**Test first:** `checkout.test.ts`: old-shape record → defaults; `photo: 'https://x'` → refused and renders null;
`freeship` words; the returns block with refund 5–7 / 3–3 per kind; `designChangeRows` for each new
part; `site-links.test.ts`: 6 top-level items → 4; a child dropped; a `/policies/returns` footer item deduped;
`javascript:`/`//evil` never pass (`SHOP_PATH`); a stored snapshot with 6 header items or a `javascript:` path → 4 items, the
bad one dropped; links off → none.
**Verify:** `npx vitest run src/domains/brand src/domains/content src/domains/themes`; `node scripts/check-layers.mjs`.
**impact-reviewer** on the diff (`checkout.ts` callers: the editor, the preview, `_brand.ts`, the Builder's view, the
schema CHECKs generated from these constants).

### S5a·8 · Saving the slots, the photo and the approved menus  [Opus]
**What:** `src/lib/content/save.ts`:
1. `DesignInput` (`:296-301`) gains `links`, `photo` (uuid or null); `designColumns` (`:312`) and `heldDesign` map
   `site_links`, `placed_photo`. **`designColumns`, `DesignInput` and a proposal's `record` never carry
   `site_links_approved`, and `readDesign` drops it** (else approving a partner's `checkout` proposal, `record: next`,
   `save.ts:357`, would write the links the partner chose). A photo that changed is checked before the transaction, as logos are (`logoProblems`
   `:61-72`): the uuid's two JPEG sizes in this store's brand folder, read by `photosAreMade(…, 'brand')`
   (`lib/media/uploaded.ts:16-40`), **strictly** (the tenant whose brand folder `photosAreMade`, which calls its own `requireMember`, `uploaded.ts:17`,
   checked equals the `asMember` tenant that writes `placed_photo`; refuse if they differ): an unset storage host refuses (today `uploaded.ts:18` passes), each file's
   type is sniffed as JPEG and its size is within the upload's cap; a miss refuses with the field's words. The upload route
   (`api/console/upload/route.ts:41-45`) lets the checkout's savers upload to `brand/` (today `editorsOf('store')`; read it
   at build) and refuses a support visit (`route.ts:43` lets one upload to `brand/` today; this closes it). CSP `img-src`
   is unchanged: the photo is on the media host product photos use.
2. **One writer of the approved menus, `pinMenus(tx, t, keys, seen)`** in `save.ts` (orchestrator's ruling, 2026-11-29;
   architecture review 2, security review MED 2 and 3). It reads the named menus' `site_content` rows `FOR SHARE`, refuses
   with "The menu changed since. Reload to see it." when a row's version is not the version the approver saw (`seen`), and
   writes `siteLinks`' output with each version into `checkout_design.site_links_approved`, in the caller's transaction.
   Its rules (tenancy review): `t` is always `auth.membership.tenantId` of the same `asMember` transaction, never an
   input; `keys` ⊆ `['main','footer']` (never `tabs`, never a row id), and for Undo the key comes from the row `rowOf`
   read, not the input; rows are read `where tenant_id = t and kind = 'menu' and key = any(keys)`; a `menus` proposal's
   record `{ key, version }[]` is re-parsed on read (`z.enum(['main','footer'])`, int version) and refused when malformed.
   A gate line in `check:actions` names it the one writer: `siteLinksApproved` / `site_links_approved` appears in a
   `.set(` or `.values(` only inside `pinMenus` in `save.ts`. **A pin writes only `site_links_approved`** (orchestrator's ruling, 2026-11-29): no design version bump, no write of
   `previous`. It runs **only when `site_links` is on and the snapshot changed** (a menu save with links off pins nothing,
   so it purges nothing), and its purge is the checkout look's own tag (`shop:<t>:settings`, `brand.ts:107`) **through a
   throttled purge like `refreshContent`** (speed review M2): `refreshLinks` in `refresh.ts` on `throttledPurge` (its scope
   union gains `'settings'`; two new limiter rows `linksPurge` and `linksTrail`, beside `contentPurge`/`contentTrail`):
   the first pin in a 30 s window purges at once, repeats make one trailing purge, never one purge per menu save. **Worst
   case: about 2 minutes** (a trailing purge at the window's end, or the entry's 60 s backstop when a trailer cannot fire in
   time), which the words already cover ("Live in a minute."); the Test below measures it.
   Every menu writer calls it:
   - Content's menu save (`content/actions.ts:180-186` → `saveOne`) and Content's **Undo** (`content/actions.ts:220`) by the
     owner or a Manager, or by a partner before the store opens: pin the menu they just wrote (`seen` = the new version).
     An owner's or Manager's menu save settles an open `menus` proposal for that menu as `replaced`.
   - The same saves by **a partner after opening** (`brandSaver` → `'waits'`, `who.ts:16-21`): the menu goes live on the
     website as today (Content's rule, `domains/content/who.ts`), nothing is pinned, and **every such save opens a `menus`
     proposal**, whether `site_links` is on or off (the record holds `{ key, version }` for each menu changed, taken at
     proposal time; `replaced` an open one, as `saveCheckout` does `:349-352`) with its Notices line. Frrata's pages keep
     drawing the last approved snapshot.
   - `saveCheckout` turning `links` on: the form sends the menu versions its preview drew; the owner's or Manager's save
     pins them (approval covers the exact menu shown). A partner's checkout proposal after opening records the versions at
     proposal time in its record.
   - `decideBrand` (`:220-265`) branches on every kind by name (`menus` explicitly; an unknown kind is refused;
     `DecideInput.kind` gains `menus`), never falling through to the brand record: approving a `menus` proposal, or a checkout proposal that turns links on, calls `pinMenus`
     with the versions the proposal recorded; a moved menu refuses ("The menu changed since. Reload to see it.") and
     nothing changes; decline settles it.
   `undoCheckout` restores the links flag and the photo through the design's `previous` and **never restores the approved
   snapshot**: `previous` does not carry it, and `undoCheckout` neither calls `pinMenus` nor writes the column (a snapshot
   changed in the minute stays as it is; Undo of "links On" turns the flag Off, the pages draw no links, the snapshot waits
   unused).
3. **Cache name:** the checkout look entry changes shape, so `checkout-look-v1` (`brand.ts:107`) becomes `checkout-look-v2`
   (comment: links, photo and the approved menus joined).
4. A support visit is refused before any transaction for all of these (`saveCheckout` `:331-333` pattern); a Builder never
   saves (`BRAND_REFUSAL.preview`).
**SSOT:** `site_links_approved` is a new fact (what the owner approved for Frrata's pages, and when), not a second copy of
the menu: the website reads `site_content`, Frrata's checkout, order and policy pages read the approval; they differ only
while a partner's edit waits, which is the point.
**Test first:** `save-checkout.int.test.ts` (real Postgres): owner turns links on with the versions shown → pinned; the
menu moved between preview and save → refused, nothing pinned; partner before opening saves a menu → pinned; partner
after opening saves a menu with links off → website row live, nothing pinned, one `menus` proposal; with links on the
same; a second save replaces the proposal; partner after opening proposes links Off → On, then edits a menu → the owner's
approval of the checkout proposal refuses ("The menu changed since"), the `menus` proposal stays (the security review's
exploit); owner approves the `menus` proposal → pinned at its versions; an owner's Content Undo → re-pinned; a photo uuid
from another store's folder, a PNG renamed `.jpg`, an unset host → refused; a support visit → refused, no audit row;
Undo restores `links` and `photo` only and leaves `site_links_approved` as it was (a menu pinned meanwhile stays pinned); a menu save with
links off writes nothing and purges nothing; ten menu saves in a minute make one purge now and one trailing; a planted `site_links_approved` in a proposal's record is
not written on approval; the `check:actions` line fails a `.set(` of it outside `pinMenus`. `content/__tests__/actions.int.test.ts`: the existing notice still fires; a
partner's Undo after opening opens a proposal.
**Verify:** `INT_DB_HOST=localhost:54330 INT_DB_NAME=frata_proof npx vitest run src/lib/content "src/app/(console)/console/content"`;
`npm run verify:tenancy`; `npm run e2e -- --only brand,content,partners,builders`. **security-reviewer** (uploads, the
proposal path, a partner's reach), **tenancy-auditor** (the menus proposal), **impact-reviewer** on the diff.

### S5a·9 · The pages draw the slots  [Sonnet; Opus security-reviewer]
**What:**
1. `_brand.ts:21-36`: `BrandLook` gains `links` (`approvedLinks` from the design's `site_links_approved`, S5a·7) and
   `photo` (URLs), both in the `checkout-look-v2` entry already read. **No content read is added** to checkout, the order
   page or the policy page (the approved snapshot replaces comparing the `content-v1` and checkout caches, architecture
   review 3).
2. `brand-parts.tsx`: `BrandHeader` (`:38-53`) draws the header links when there are any (as drawn: the logo left, the links
   at the end, wrapping on a phone; the back link then not drawn, the logo leads home; `header: 'centre'` applies only
   with no links). `BrandFooter` (`:56-72`) draws the footer links before the policy links (one row or two as set); the
   legal block always.
3. Checkout (`checkout.tsx`): the trust words from S5a·7; the pay button's words unchanged ("Place order · ₹…" on Pay on
   delivery, "Pay · ₹…" online, `:276`).
4. Order page (`order-view.tsx:118-132`), code-site stores only (a `brand` prop; theme stores unchanged): the photo (`srcset` 400w and 800w with `sizes`, the 800 JPEG as `src`,
   so a phone fetches the 400; `width`/`height` set, lazy off, `alt=""`; speed review LOW 1), the heading "Order KS-5012 is placed" (replacing the tick line and
   "Thank you, <name>"), the order-placed message (the design's line, `ck-thanks`), a trust row ("7-day returns", and
   "Track on WhatsApp" only while the Communication app is connected: the fact is `coreShop`'s `moduleAccessIn`, already
   read, so no new statement), **Keep shopping** (a filled button to `home`: the website's home, else the store's), then
   the receipt as today (status, lines, totals, refunds, invoice, WhatsApp). The refunds row reads `bankTimeWords()`
   (Razorpay's dated figure, S5a·2), for every store.
5. Policy pages (`policies/[page]/page.tsx:39`, `pages.tsx:97-107`): `PolicyView`/`PolicyBody` draw `policyDoc`'s sections
   (h1 the page title, each heading an `<h2>`) for both kinds of store; inside `BrandFrame` for a code-site store, with
   Contact's line and its WhatsApp button as today. The same component is S5a·4's preview. No second policy component.
6. **Store-page accessibility and contrast** (design-system review 8, 9, 10; these pages read the shop's scale, not the
   console's): text is ≥ 12 px (the mockup's 10.5 px trust pills are a drawing size), and the trust line wraps at 390 px
   (Deviation 10 tests it). Header and footer links, Keep shopping and the photo's neighbours are ≥ 44 px targets on a
   phone and ≥ 24 px anywhere. The header menu is `<nav aria-label="Website">`, distinct from the footer's policy links
   `<nav aria-label="Policies">`; one `<h1>` per page (the order page's "Order KS-5012 is placed", the policy's title;
   sections are `<h2>`); the photo is `alt=""` with `width`/`height`; website links are plain anchors, no `target=_blank`.
   Colours: link text is `text` or `accent` on `bg`, never `muted` on a photo or `line`; a focus ring on a link, Keep
   shopping or the photo is `accent` on `bg` and `text` on `panel` (trust pills, footer), because `brandProblems`'
   `PAIRS` check text/bg, text/panel, muted/bg, muted/panel, accent/bg (4.5), on/accent (4.5) and edge/bg (3) only; the
   trust pills' dotted accent underline is a decoration, never the only sign; no text is laid over the order-placed
   photo; the email draws the same pairs for dark-mode clients. `PAIRS` gains accent/panel at 3:1 for the new slots, and
   `src/domains/brand/__tests__/contrast.test.ts` runs the new slot pairs over every brand fixture (Kesar's four swatches,
   Ink included). "A colour too light" stays refused on Logo, colours and type (Deviation 2): Brand › Checkout adds no
   error of its own and **links to Logo, colours and type** when its preview shows a record that fails.
**Test first:** e2e `94-brand.mjs` (new steps, Kesar as a code-site store): links on → the policy page and checkout show
the main menu's first 4 links to the website's origin; a partner's menu edit after opening → the website shows it, the
checkout and policy page keep showing the last approved links until the owner approves on Brand › Checkout, then show
the new ones; the order page shows the photo, "Order KS-… is placed", the message and Keep shopping; "Track on WhatsApp"
only with Communication connected; a theme store's order page still says "Thank you" (`50-order-page.mjs`).
the contrast test above; landmarks and heading levels asserted in `94-brand.mjs` (axe at 390 and 1280 px).
`95-speed.mjs`: checkout's first load within its budget (`check:storefront-build`); the order page's photo request is the
400 at 390 px.
**Verify:** `npm run e2e -- --only brand,checkout,order-page,pages,speed,security`; `node scripts/check-client-bundle.mjs`.
**words-reviewer**, **design-system-reviewer**, **security-reviewer** (links and a photo on Frrata's pages),
**speed-reviewer** (statements per page unchanged), **impact-reviewer** on the diff.

### S5a·10 · Brand › Checkout as drawn  [Sonnet]
**What:** `checkout-editor.tsx:124-147` and `checkout/page.tsx:56-61`, as drawn (mockup `#checkout`, `coRender`): the
existing cards (Header: Logo, back link; Footer: policy links, legal block; Trust blocks; Your words) keep their
controls; added in drawn order: the row **Links back to the website** with "Main menu, up to 4 links" and its switch;
**Order placed message** (the thank-you line relabelled, its counter "n/120"); **Order placed photo** with **Change photo**
(or **Add photo** when none) and **Remove photo** (§ Deviations 5); the uploader makes JPEG at 400 and 800 (the Safari
path, `media/sizes.ts`). **Primitives** (design-system review 3): the photo is `ui/drop-zone.tsx` (`multiple` off,
accept JPEG, PNG and WebP, a hint with the size cap) with Change and Remove as `Button size="sm"`; the Links switch is
`ui/switch.tsx` named by the row's title and `aria-describedby` its "Main menu, up to 4 links" line; chips are `Badge`
(ok, warn), "Missing details" a warn `Badge`; the (i) is `ui/info-tip.tsx`; the review card is `Section` + `dl` +
`Button`, Approve and Decline `<Submit>` (labels "Approve menu links" and "Decline", frata-design-language § Words rule
5); Undo toasts are `toast.ok` with an action; a warning line is `Banner` warn. **The photo's states** (finding 12): none
(Add photo); dragging; uploading (the file name, a bar, `role="status"` "62%"); failed ("That photo could not be used.
Upload it again." in the DropZone error slot at the field, the 7 MB case included); set (a thumbnail with `alt=""` and the
file name as text, Change and Remove ≥ 24 px); removed (toast "Removed" with Undo, focus to Add photo). The uploader is
disabled while a save is pending. **The preview's pages** (`PREVIEW_PAGES`, `checkout-sample.ts:12`): five choices,
**Checkout**, **Order placed**, **Email** (S5a·12's email), then Bag link and Policy (§ Deviations 4), as `ViewTabs`
(`Tabs`), never `Segmented` (two to four short words only); the preview draws the links, the photo and the message from
the draft. The preview is `inert` and labelled "Preview of your checkout", has no live region, its links do not
navigate, and its "Example", "Live" and "Waiting" labels are words, not colour only; the Email preview is an iframe with a
`title` and `sandbox` (no scripts) or an inert div. With links on and a store with no menu, a `Banner` "Your website has
no main menu yet." shows and the switch stays usable. After Approve or Decline settles, focus lands on the review card's
heading. The review card's rows read "Live" and "Proposed" as text in a labelled `<dl>`, not two colours, stacked on a
phone with live above proposed. **Motion** (finding 15): nothing in a list animates; the Switch knob uses `ease-snap`;
toasts per `toast.tsx`; all under `prefers-reduced-motion`. Toast on a live save "Saved. Live in a
minute." with Undo; a partner after opening "Sent to the owner." and the chip "Waiting for the owner"; a waiting `menus`
change shows on the review card with each changed menu's labels and paths, live beside proposed (rows in § Words; never
only "Changed"), with Approve and Decline for the owner and a Manager. The form sends the menu versions its preview drew
(S5a·8). **The page's reads** (speed review M4): `checkoutPage` runs ONE `withTenant` and one `Promise.all` holding the
design (with `site_links_approved`), the proposals, the shop's facts, and the menu rows (`site_content` for `main` and
`footer`, read as `rowsIn(tx, t)`, the `Tx` variant, inside that transaction; no cached loader inside it); the statements
and their order go in the commit message. The uploader, the Email preview and the live preview are loaded with
`next/dynamic` and a fixed-height skeleton (no layout jump; `error.tsx` covers a failed chunk, `check:states`; the page's first load does not carry them);
the Email preview renders through `previewOrderEmail` (or `lib/email/layouts.ts`), never `lib/email/compose.ts`, which is
server-only. The Builder's read-only view (`_builder/checkout.tsx`) and a support visit's view list the new parts as `Facts` rows,
never hidden (PP1; design-system review 5): Links back to the website "On" as text, Photo (its name, or "None"), Order
placed message (its words), beside the chip "Preview only" for a Builder; a support visit's saves are refused as in § States.
**Test first:** e2e `94-brand.mjs`: turn links on and save → toast, Undo restores; upload a photo → the preview shows it;
Remove photo; a 7 MB file → refused at the field; phone width: one column, the cards first and the preview after (the mockup's DOM order, as drawn; ruling 2026-11-29);
the review card lists a partner's menu change as labels and paths; `86-builders.mjs`: the Builder sees "Links back to the
website · On" and no switch.
**Verify:** `npm run e2e -- --only brand,builders`; `npm run check:words`; `npm run weight -- /console/brand/checkout`
against S5a·0's figure taken after C1b merges (≤ that figure); the page is **pinned in `scripts/lib/app-budget.mjs` at
measured + 2 kB in this task** (it was unpinned, budget 150 kB, measured 142.7 kB on 2026-11-29). **words-reviewer**,
**design-system-reviewer**, **speed-reviewer** (the weight), **impact-reviewer** on the diff.

### S5a·11 · Brand › Pages (WAITS: not built until its mockup addition is approved by the owner)  [Sonnet; Opus architecture review of the migration]
**What:** the drawn mockup names Brand › Pages ("heading style, width, a contents list") but draws no screen (§ Deviations
1). Step 1 is a mockup addition to § Policies (a third Brand tab "Pages": **Headings** Display face · Body face; **Width**
Narrow · Wide; **Contents list** switch, drawn on a returns page with its preview), published, words-reviewed and shown
to the owner. Nothing below is built before the owner's yes. Then: a migration (next free number at build time) adding
`page_heading text not null default 'display'`, `page_width text not null default 'narrow'`, `page_contents boolean not null
default false` to `checkout_design` with CHECKs and grants as S5a·1; the three parts in `CheckoutDesign` (same proposal
path, version and Undo); `BrandTabs` (`brand-tabs.tsx`) gains **Pages**; `PolicyView` applies them (Narrow 640 px, Wide
880 px; a contents list of the sections' headings at the top, only when a page has two or more).
**Test first:** `checkout.test.ts` for the three parts; e2e `94-brand.mjs`: Wide → the policy page's column is 880 px.
**Verify:** `npm run verify:tenancy`; `npm run e2e -- --only brand`. **mockup-parity-reviewer** on this screen too,
**words-reviewer**, **design-system-reviewer**, **impact-reviewer** on the diff.

### S5a·12 · The order email says "placed", with the photo and message  [Sonnet]
**What:** `src/domains/email/words.ts:14`: the default subject becomes "Order [Order number] is placed" (every store; a
store's own override in Settings › Emails to shoppers stays as written). For a code-site store the confirmed email
(`lib/email/compose.ts`, `order-sender.ts`) draws the order-placed photo (the 800 JPEG: mail clients read JPEG) above the
heading and the order-placed message in place of the default message when the design has one; `emailBrand`
(`lib/email/brand.ts:16-27`) is unchanged. The photo's `src` is built only from `placedPhotoUrls` (given the outbox row's `tenantId`) and passed through
`safeHref` (`html.ts:23`), as are the email's order links; the photo and message come from the live `renderDesign`
value, never a waiting proposal. Escaping holds as today (the `html` tagged template, `lines()`). The refund pay line reads
`bankTimeWords()` (S5a·2). The Settings › Emails preview and Brand › Checkout's Email preview read one composer through
`previewOrderEmail`.
**Test first:** `src/domains/email/__tests__/email.test.ts`: the subject; a code-site store's message and photo; a theme
store's email unchanged; a waiting proposal's message never reaches the email; a photo uuid that `placedPhotoUrls` cannot
place → no image; no "confirmed" left in shopper-facing defaults (grep test over `words.ts`).
**Verify:** `npx vitest run src/domains/email`; `npm run e2e -- --only email`. **words-reviewer**, **impact-reviewer**.

### S5a·13 · Practices recorded in skills  [Sonnet]
**What:** § Practices recorded in skills, each with its version bump (`check:skills`).
**Verify:** `npm run check:skills && npm run check:docs`. **impact-reviewer** on the diff.

### S5a·14 · Parity, reviews, release  [Opus orchestrates]
**What:** `mockup-parity-reviewer` screenshots `#policies` and `#checkout` and the build at 390 and 1280 px; each
difference fixed or written in § Deviations and shown to the owner. Release 2027-01: `UPDATE_API=2027-01 npx vitest run
released-api` writes only `released/2027-01.json` (reviewed in the diff), `VERSION_RELEASED['2027-01']` dated,
`CURRENT_API_VERSION = '2027-01'` (owner's ruling 1). `/docs` and `llms.txt` gain a **Versions** section: both versions,
what 2027-01 adds (`policies`), 2026-12's earliest end (its release date plus 12 months), and that the starter kit stays
on 2026-12 until S4. `ops/firewall.json`: the path regex `(2026-12|2027-01)` with its dated `_why` and `policies` for
2027-01, and `waf.test.ts`'s case; `docs/setup.md:557` gains the second dashboard condition. **The owner's dashboard step
is done just before this push** (§ Depends on). The app's second lock (S5a·6b, `src/lib/storefront-api/released.ts`):
on production (`VERCEL_ENV`), `apiRequest` and each version's `openapi.json` answer the one 404 for a version whose
`VERSION_RELEASED` is null, so dating 2027-01 here is what opens it in the app; check after the push that both the edge
and the app answer it (the curl below), and that a preview still reaches it before the date lands. `release-agent`: merge main, gates, `npm run release:check`, push. After
the push: `curl -s https://api.frrata.shop/2027-01/openapi.json` answers 200 with `policies`, and a live key's
`/2027-01/k/<key>/policies` answers. 8b: `get_runtime_errors` for `/policies/*`, checkout, `/orders`, Brand › Checkout,
Settings › Policies and the API host within the hour and the next day.
**Verify:** every command in § Regression net green; parity READY; the curl above.

## States
| Screen | State | What shows |
|---|---|---|
| Settings › Policies | follows settings | chip "Follows your settings"; From your settings with Change; preview with facts underlined |
| | a fact missing | chip "Missing details"; "Needs: grievance email"; the preview marks "add your grievance email"; the live page leaves it out |
| | own words | chip "Your own words"; Your words open; "These words stop following your settings."; Use my settings again |
| | own words saving / refused | the save bar's pending state; a server refusal toast "We couldn’t save the page. Nothing was changed." (`actions.ts:160`); over the cap, more than 30 sections or a heading over 60 characters: the error at the textarea, the typed text kept |
| | own words saved too often | "Too many saves. Try again in a minute. Nothing was changed." |
| | own words with `<script>` | the characters shown as text, on the live page and in the preview |
| | refunds off ("Exchanges only", "None") | Refund time not drawn (nothing to promise) |
| | Use my settings again | toast "Following your settings again." with Undo |
| | PP1 locked (a partner after handover) | facts and preview only: Refund time a Facts row with the chip "Only the owner or a Manager can edit", Ask the owner in the header, no select, no save bar, no editing links; a save opened before handover is refused in the owner-only words with Reload (`policy-pages.tsx:46`) |
| | support visit | the same Facts rows as locked, with no Ask the owner |
| | theme store | the theme's policy preview, as today |
| | phone | one column: title and chip, the card, Your words, the preview |
| Brand › Checkout | links on / off | the preview's header and footer gain or lose the menus |
| | links on, a partner's menu edit waiting | the preview draws the last approved links; the review card shows each changed menu's labels and paths, live beside proposed |
| | links on, nothing approved yet | the preview draws the live menus' links, the ones Save will approve |
| | photo none / dragging / uploading / set / refused / removed | Add photo; the drop state; name, bar and "62%" as a status; thumbnail with Change photo and Remove photo; "That photo could not be used. Upload it again." at the field; toast "Removed" with Undo and focus to Add photo |
| | message too long or with a phone, UPI ID or link | at the field, as today (`checkout.ts:57-58`, "This line has a UPI ID. Remove it to save.") |
| | Saved | toast "Saved. Live in a minute." with Undo (a minute) |
| | Undo expired | "That can’t be undone now. Nothing was changed." |
| | a partner before opening | saves live, as the owner |
| | a partner after opening | "Sent to the owner."; chip "Waiting for the owner"; a menu edit in Content toasts "Saved. Checkout waits for the owner." |
| | the owner with a change waiting | the review card with Approve and Decline; Live and Waiting on the preview |
| | the menu moved before Approve or Save | "The menu changed since. Reload to see it."; nothing changes |
| | a Builder | the chip "Preview only"; Links, Photo and Message as Facts rows beside the preview, never hidden |
| | Staff, Accountant | refused as today (Staff read only while a change waits) |
| | support visit | Facts rows, never hidden; every save refused "A support visit can’t change the brand. Nothing was changed." |
| | a colour too light for its text | Brand's own refusal on Logo, colours and type (`brandProblems`), not on this tab (§ Deviations 2) |
| | links on, no main menu | Banner "Your website has no main menu yet."; the switch stays usable |
| | phone | one column in the mockup's order: the cards first, the preview after |
| Checkout (shopper) | Pay on delivery / online | "Place order · ₹2,490" / "Pay · ₹2,490" |
| | trust facts missing | that block not drawn |
| | returns with refunds | "7-day returns · refund sent in 5–7 working days" (the store's setting) |
| Order page (shopper) | placed / not yet paid / cancelled | "Order KS-5012 is placed" with photo, message, trust, Keep shopping / "Your order" as today / no placed heading |
| | no photo, no message | those parts not drawn |
| | a refund sent | "Refund on its way · 5–10 working days" (Razorpay's dated figure, every store) |
| | Communication app not connected | no "Track on WhatsApp" |
| Policy page (shopper) | settings / own words / a fact missing | sections with facts filled / own sections / the run left out |
| | links off, or nothing approved yet | logo and Back to <store>, no menus |
| | a partner's menu edit waiting | the last approved links |
| | phone | the header links wrap under the logo; one column |
| API `policies` | live key / test or build key / 2026-12 path / another store | cached copy / drafts as they stand, never cached / the one 404 / the one 404 |
| | follows settings / own words / exchanges only | `updatedAt` null / the override's date / `refundWorkingDays` null |
| | before S5a·14 on production | 403 at the edge (the dashboard rule) |

## Words
Final. Console strings obey frata-design-language § Words (`check:words`); store strings obey the same rules though
outside the gate.

**Settings › Policies:** "Settings › Policies" · chips "Follows your settings", "Your own words", "Missing details" ·
"Needs: <facts>" · card "From your settings" · button "Change" · Returns facts: "Returns" → "Within 7 days of delivery"
(the kinds: "Returns or exchanges within 7 days of delivery", "Exchanges within 7 days of delivery", "Within 7 days of delivery", "None"), "Refund time" →
"5–7 working days" (the store's setting; drawn in the mockup), "Refund to" →
"The way they paid" (S5a·4c words review, owner 2026-11-29), "Grievance
officer" → the name, its (i) "Set in Settings › Contact." · Shipping facts: "Dispatch" → "Within 2 working days", "Delivery" →
"Up to 4 days to metros, 7 elsewhere", "Shipping" → "₹79 · free above ₹1,999", "Pay on delivery" → "Up to ₹3,000 · ₹49
charge" · Privacy facts: "Legal name", "Grievance officer", "Grievance email" · Terms facts: "Legal name", "Registered
address", "Prices" → "Include GST" or "GST added at checkout" · Contact facts: "Customer care", "Grievance officer" · field "Refund time", options "3–5 working days", "5–7 working days" (default),
"7–10 working days", "10–14 working days", "14–21 working days", "21–30 working days" · "Write your own words" · "Your words" (no (i): § Deviations 15) and the hint under the field "Start a line with # for a heading." · counter
"n/20000" · locked: chip "Only the owner or a Manager can edit", button "Ask the owner", toast "Asked the owner." · "These words stop following your settings." · "Use my settings again" ·
toasts "Saved.", "Following your settings again." (Undo) · refusals "We couldn’t save the page. Nothing was changed.",
"Too many saves. Try again in a minute. Nothing was changed.", "That page isn’t there. Reload and try again." · the
words' field errors "Too long. Keep it to 20,000 characters.", "That heading is too long. Keep it to 60 characters.", "You
have more than 30 sections. Join some under one heading." · a save whose Returns fields went in but whose words didn't:
"Your words weren’t saved. Your Returns settings were." (S5a·4c, owner 2026-11-29)

**The returns page (refund kinds; facts in braces):** title "Returns and exchanges" (§ Deviations 6) ·
"You can return an item within {7 days} of delivery. {condition}" (`exchange_or_refund`: "You can return or exchange an
item within …"; `exchange_only`: "You can exchange an item within …") · "Write to {care@…} with your order number. We collect
the item from your address where the courier serves your PIN code." · "We send your refund within {5–7 working days} of
getting the item back. It goes the way you paid. Pay on delivery orders are refunded by UPI or bank transfer." · "Damaged,
faulty or wrong items are always taken back, whatever the window." · heading "Questions" · "Write to our grievance
officer, {Meera Rathore}, at {grievance email}." · `none`: today's paragraph in two sentences ("… Write to {care@…} within
48 hours of delivery with a photo. We will replace the item or refund you in full."), then Questions. Shipping (S5a·4c
words review, owner 2026-11-29): "We dispatch within {2 working days}." · "Shipping is free." · "You can pay on delivery on
orders up to {₹3,000}. The {₹49} charge shows before you order." · zones: "Checkout shows the cost and the date for your
PIN code before you order." · Terms "This store is run by …" · Privacy "We count visits to this store …" (the rest
awaits counsel).

**Brand › Checkout:** "Links back to the website" · "Main menu, up to 4 links" · "Order placed message" · "Order placed
photo" · "Add photo" · "Change photo" · "Remove photo" · "That photo could not be used. Upload it again." · preview pages
"Checkout", "Order placed", "Email", "Bag link", "Policy" · "Saved. Live in a minute." · "Sent to the owner." · "Waiting
for the owner" · "Approve menu links" · "Decline" · "Removed" (Undo) · "Preview of your checkout" · "Your website has no main
menu yet." · "Live" and "Proposed" on the review rows · "Preview only" · review rows: "Links back to the website" "Off → On"; "Order placed photo" "Added" / "Changed" /
"Removed"; "Order placed message" "“…” → “…”"; "Main menu" and "Footer menu": each link's label and path, live beside
proposed ("Sale · /collections/sale" → "Festive · /collections/festive") · Notices line for a menus
change "The website’s menus on checkout and policy pages." · "The menu changed since. Reload to see it." · Content toast
"Saved. Checkout waits for the owner." · part names in `designSummary`: "the website links", "the order placed photo",
"the order placed message".

**Store pages:** "Place order · ₹2,490" · "Pay · ₹2,490" · trust "Free delivery above ₹1,999", "7-day returns ·
refund sent in 5–7 working days", "7-day exchange or returns · refund sent in 5–7 working days", "Pay on delivery" · order page "Order
KS-5012 is placed" (never "confirmed"), "7-day returns", "Track on WhatsApp", "Keep shopping" · refunds row "Refund on its
way. Your bank takes 5–10 working days." in the order view and the edited email alike (Razorpay's figure through
`bankTimeWords()`, `RAZORPAY_REFUND_DAYS`; S5a·4c, owner 2026-11-29) · the console's refund line "sent. Reaches the shopper
in 5–10 working days." · the email's pay line "Pay ₹x for the changes. Nothing changes until you do." · Delivery Zones'
field "Pay on delivery charge, ₹" · Settings' Shipping costs row "courier’s pay on delivery fee ₹…" (the courier's cost to
the store, never the shopper's charge) · cancelled email "If you paid online, we send your
refund within [Refund time]." (the store's setting) · email subject "Order [Order number] is placed", heading "Thank you, [First name]", button "See
your order".

**API descriptions (openapi):** Policies "The store’s policy pages as data, written from its settings or in the owner’s
own words. Show them as text. Link to url for the full page." · words "settings follows the store’s facts. own is the
owner’s own words." · Run "Skip a kind you don’t know." · fact "Which fact this text is. New values may appear." ·
updatedAt "When the owner last changed their own words. Null when the page follows the store’s settings." ·
refundWorkingDays "How many working days the store takes to send a refund once it has the item back. Null when it offers no refunds." · returns "For a returns summary beside a product.
Delivery, Pay on delivery and legal facts are in shop."

## Practices recorded in skills
| Skill | Practice | Bump |
|---|---|---|
| `frata-storefront-api` | Rule 6 grows: a new version is made by `scripts/api-version.mjs <new> --from <old>` and kept equal by `--check`; its schemas re-export the predecessor's; released only when its snapshot is written on purpose. New rule 17: `policies` (2027-01): one `policyDoc` rendering, runs keyed by `FACT_KEYS`, own words as text runs, freshness by the `shop:<t>` purge | minor |
| `frata-design-language` `reference/shop.md` § Checkout and order pages | the slots: links back to the website (main menu ≤ 4, footer menu, pinned until the owner says yes), the order-placed message and photo, Keep shopping to the website; "Order <n> is placed", never "confirmed"; policy pages in the brand with sections | minor |
| `frata-design-language` SKILL § Glossary | "Order placed" on shopper emails and pages; two refund times, never merged: the store's promise (its setting, when the store SENDS the refund) and Razorpay's bank time once a refund is sent ("on its way") | patch |
| `frata-architecture` | a menu reaches Frrata's pages only as the snapshot the owner approved (`checkout_design.site_links_approved`, one writer `pinMenus`, the versions the approver saw, `FOR SHARE`); a new fact, not a second menu; a media id, never a URL, for a photo on Frrata's pages; a cached entry whose shape changes gets a new name; a purge that a menu save can repeat goes through `throttledPurge` (`refreshLinks`), and a policy or Settings save purges `settings`, never `shop` | minor |
| `frata-integrations` | Razorpay's bank time after a refund is sent, dated and sourced (`RAZORPAY_REFUND_DAYS`, S5a·2) | patch |
| `frata-verify` | the 2027-01 lines in the API proofs (`api-isr.mjs`, the released test per version) | patch |

## Repetitive work → agents and scripts
| Chore | Done by |
|---|---|
| Copying a version's ~41 route files and keeping them in step | `scripts/api-version.mjs` (new, S5a·5), `--check` in `npm run gates` |
| A route list that names one version by hand (`check-tenant.mjs:64`, `check-actions.mjs:59`) | read from `versions.ts` (S5a·5) |
| The released contract for every version | `released-api.test.ts` loops `API_VERSIONS` (S5a·5) |
| Every fact a policy emits is keyed | a walk test in `render.test.ts` (S5a·2) |
| A refund time written as a literal | `refund-literals.test.ts`, a grep over all of `src/` (S5a·0, emptied by S5a·2) |
| Shopper words that say "confirmed" | a grep test over `src/domains/email/words.ts` and the store's order words (S5a·12) |
| Comparing the build with the mockup | `mockup-parity-reviewer` (S5a·14) |

## Deviations
| # | Mockup element | What is built | Reason | Owner seen |
|---|---|---|---|---|
| 1 | Brand › Pages (named in "How it works", not drawn) | Built only after a mockup addition is approved (S5a·11) | BUILT AS DRAWN: nothing undrawn is built | yes, 2026-11-29 |
| 2 | Brand › Checkout's Button colour swatches and Corners | Stay on Brand › Logo, colours and type (one writer, `saveBrand`); the Checkout tab's preview shows them | One field edited from two tabs would need two versions in one save; the brand record's contrast refusal lives there | yes, 2026-11-29 |
| 3 | "Not returnable: Sale items" and "What can't be returned" (the facts row "Not returnable" and the heading; the former row 14 merged here) | Not drawn: no setting holds what is excluded today | A fact the mockup got wrong (§ Open questions 4) | yes, 2026-11-29 |
| 4 | Preview pages Checkout · Order placed · Email | Those three, then Bag link and Policy | P2's approved previews would be lost | yes, 2026-11-29 |
| 5 | Order placed photo: Change photo only | Add photo, Change photo, Remove photo | A broken flow: a photo could never be taken off | yes, 2026-11-29 |
| 6 | Page title "Returns and refunds" | "Returns and exchanges" (`POLICY_PAGES`) | One title for every store, the API's `title`, the FAQ and links; renaming is its own words change | yes, 2026-11-29 |
| 7 | Returns words without "Write to … with your order number", the PIN code clause, the Pay on delivery refund line and the damaged-items line (the drawn refund line also reads "in 5–7 days after the item reaches us"; the facts row "Refund to" "in 5–7 days") | Kept (§ Words), and the refund line reads "We send your refund within 5–7 working days of getting the item back" (the store's setting) | A broken flow (how to start a return) and facts the mockup got wrong | yes, 2026-11-29 |
| 8 | Footers as one line ("Kesar Studio LLP · Jaipur, Rajasthan · GSTIN …") | The P2 legal block (Sold by, Customer care, Grievance officer) | The legal block is fixed by P2 and the law; the mockup abbreviates it | yes, 2026-11-29 |
| 9 | The order-placed page as photo, heading, message, trust, Keep shopping | Those, in that order, then the receipt as today | A broken flow: status, lines, totals, invoice and payment actions | yes, 2026-11-29 |
| 10 | Settings › Policies' Returns block draws the Refund time fact (the mockup now matches the trust line too) but no fields block at all | The Returns fields block under the card: What shoppers can ask for, Within, and a **Refund time** select (§ Words) | The owner's ruling (a setting per store, read by the policy, checkout's trust block, the emails and the API) needs a way to set it; words-reviewer checks the trust line at 390 px, and if it wraps past two lines the owner picks which part drops | yes, 2026-11-29 |
| 11 | The Brand › Checkout review card's menu row "Changed" | Each changed menu's labels and paths, live beside proposed | Security review MED 2: the owner approves the exact menu shown | yes, 2026-11-29 |
| 12 | Settings › Policies shows one page (Returns); the five pages are not drawn | The five pages as a "Policy pages" row of underline buttons above the title (S5a·4) | The plan keeps the five as a list to pick from; the mockup draws only the picked page | yes, 2026-11-29 |
| 13 | **Change** on the facts card | On Returns, focus and scroll to the Returns fields; on the other four, a link to the Settings page that holds their facts (Shipping, Business and GST, Contact) | Their facts are set on other pages; this page has no fields for them | yes, 2026-11-29 |
| 14 | Crumb "Settings › Policies" with the page title straight under it | "Settings › Store", the title "Policies", the group's tabs (`SettingsHead`), then the policy pages' tabs | The settings header approved 2026-11-15 (frata-design-language § Neel layout, Settings in five groups): every settings page opens with it | yes, 2026-11-29 |
| 15 | "Your words" as a label and the field only | The hint "Start a line with # for a heading.", the n/20000 counter under the field, and the save bar (no (i): the hint says it) | The hint and counter are in § S5a·4 (a limit a person must meet stays visible, Rule 0); the save bar is every settings page's one save | yes, 2026-11-29 |
| 16 | The store preview in the brand (header, footer) | Theme stores keep the old PolicyPreview (address bar, "Live preview", the theme's page) | § Scope: theme stores keep their look until they move (S5b); only code-site stores draw in the brand | yes, 2026-11-29 |
| 17 | The preview header's menu links ("New", "Kurtas") | The header draws the store name and "Back to …" only, in Settings' preview and on the live page | The main menu arrives in S5a·9 with the approved menu copy | yes, 2026-11-29 |
| 18 | The page title "Returns and refunds" at 22 px, its chip wrapping under it at phone width (`.ph` flex-wrap) | Below 768 px the title is the card size (`text-section`, 16/24); "Returns and exchanges" and its chip stay on one line at 390 (flow 88 asserts it) | The built title is longer than the drawn one (§ Words); at 20 px it and the chip need 388 px of the 358 a 390 screen has, and the brief was one line | no — show the owner |
| 19 | (plan § S5a·6, not drawn) "Every run is clipped … with `plain(…, cap)`" | A text run keeps its spaces: control and format characters out and cut at its cap, never trimmed (`policies-map.ts` `clip`) | A broken flow: a text run sits between facts ("Write to " · email · " with your order number"), so `plain`'s trim would join the words | no — show the owner |
| 20 | (plan § S5a·6, not drawn) the API's descriptions of `Policies`, `refundWorkingDays` and `returns` ("for a returns summary beside a product; delivery, Pay on delivery and the legal facts are in shop") | `Policies`: "The store's policy pages as data. Each follows its settings or the owner's own words. Show them as text. Link to url for the full page." `refundWorkingDays`: "Working days the store takes to send a refund once the item is back. Null when it offers no refunds." `returns`: "For a returns summary beside a product. Delivery, payOnDelivery and legal are in /k/{key}/shop." | The plan's words named fields as a person reads them, not as a partner's code finds them (the field names and the resource's path); `check:words` refuses a bare "shop" | no — show the owner |

## Open questions for the orchestrator
All ten are answered in § Owner's answers and orchestrator's rulings below; the body above follows those answers. Kept
here as asked: 1 the version's name and release; 2 the kit; 3 the refund time; 4 "Not returnable"; 5 the pickup charge
for exchanges (withdrawn: the owner dropped the charge, 2026-11-29); 6 "Track on WhatsApp"; 7 the menu pin; 8 the owner's firewall step; 9 `SHOP_PATH`; 10 headings in own
words.

## Owner's answers and orchestrator's rulings (2026-11-29)
- **Refund time (owner):** "A setting, default 5–7 days". Each store sets its refund time in Settings (default 5–7 working
  days); the policy, checkout's trust block and the order page all read that one value.
- **Owner 2026-11-29: pickup charge dropped from S5a; it comes back only with a real deduction mechanism, recorded
  reverse freight, and a CA answer on GST.** It replaces the earlier "Yes, from refunds only" (`return_pickup_charge`):
  no column, setting, words, checkout trust part, API field (`pickupCharge`) or test remains in this plan.
- **Refund wording (orchestrator, 2026-11-29, unit-economics review):** the store's promise is worded as when the store
  SENDS the refund ("We send your refund within 5–7 working days of getting the item back."). Bank time stays Razorpay's
  separate dated figure; the owner confirmed on 2026-11-29 that "on its way" rows show Razorpay's bank time.
- **`cod_fee` → `cod_charge` (orchestrator, 2026-11-29):** the fact key and the shopper words ("Pay on delivery charge",
  `render.ts:107,115`; § Words) say "charge"; `codFee` stays the cost sentinel.
- Open question 1: yes, the new version is `2027-01` and S5a releases it. 2: the starter kit stays on `2026-12` until S4.
  4: "Not returnable" waits (signal: three stores ask). 6: "Track on WhatsApp" shows only while the Communication app is
  connected. 7: no — after opening, Frrata's pages keep showing the last menu the owner approved until the owner approves
  the partner's edit. 8: the firewall step for `/2027-01/` joins the owner's checklist; the orchestrator asks the owner
  before S5a·5 is pushed. 9: S7a moves `SHOP_PATH` (its own task); S5a·7 depends on it. 10: yes, a line starting with
  `# ` is a heading in the owner's own words, explained in an (i) tip.
- **Brand › Pages** is not drawn: S5a·11 waits for a mockup addition and the owner's approval.
- **Folding the reviews (orchestrator, 2026-11-29):**
  - `SHOP_PATH`'s home is `src/domains/content/paths.ts`, created by S7a·2; S7a·1–2 run first, then S5a·7, then S7a·12
    rebases onto S5a's policy view. S5a has no fallback; the re-export in theme code stays until S7b (S7a ruling 7).
  - Refund: two separate facts. The store's promise (`refund_days_min/max`) is what the policy, checkout's trust block, the
    emails and the API's `refundWorkingDays` show. Razorpay's bank-transfer time after a refund is sent stays a separate,
    dated Razorpay figure on the "on its way" rows (the order page, the order email's pay line, the console's refund
    line, the order editor). This refines the owner's "the order page reads that one value": the order page's returns
    line reads the setting, its "on its way" row reads Razorpay's figure; the orchestrator confirms it with the owner
    before S5a·2 is built.
  - The approved menu is stored (`checkout_design.site_links_approved`), written by one writer `pinMenus` from every menu
    writer (Content's save and Undo, `saveCheckout`, `decideBrand`), with the versions recorded at proposal time.
  - The owner's firewall step is asked for before S5a·5's push and made just before S5a·14's push.
  - Every cache entry whose shape changes is renamed: `shop-v4`, `api-shop-v3`, `checkout-look-v2`.
  - Design-system and speed reviews folded (2026-11-29), with rulings: the phone order follows the mockup (cards first);
    locked fields are Facts rows with the chip and Ask the owner, never hidden; the preview page picker is `ViewTabs`;
    `pinMenus` writes only `site_links_approved` (no version bump, no `previous`), only when links are on and the snapshot
    changed, through a throttled purge (worst case about 2 minutes), and Undo never restores the snapshot; policy and
    Settings saves purge `'settings'`; the policies form is its own dynamic file and both pages are pinned at measured + 2.
  - S5a·1's migration takes the next free number after C1b's 0191, generated after C1b merges, applied before S5a·1's own push.
