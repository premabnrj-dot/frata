# S5a · Policies as data, policy pages in the website's look, checkout slots, for code-site stores (task plan)
Status: draft
**Mockup:** https://claude.ai/artifact/G7jWcWRG5Yd1terGfST2EA (`docs/mockups/2026-11-29-studio-core.html` § Policies `#policies` with its `PO`/`poGo` script, § Checkout `#checkout` with its `co`/`coRender` script; Brand › Pages is not drawn, § Deviations 1)
**Approved:** owner, 2026-11-29
**Review:** architecture-reviewer pending
**Review:** security-reviewer pending
**Review:** api-contract-reviewer pending
**Review:** speed-reviewer pending
**Review:** design-system-reviewer pending
Spec: `docs/specs/2026-11-29-studio-core.md` § Policies, § Checkout, bag and order pages, § Phases (S5a), § Design review,
§ Stress test (rows 3 and 8), § Reviews; owner calls 5 and 6 (both "yes", 2026-11-29). Builds on ADR-0003, ADR-0014
decision 3, ADR-0018, ADR-0019 § 2 and § 4; the one-address plans P2 (`checkout_design`, `brand_proposals`) and PP1
(owner-only pages after handover). **Migrations: two**, each "the next free number at build time" (main moves fast; never
hard-code one): S5a·1 (settings, checkout slots, a third proposal kind) and S5a·11 (Brand › Pages, after its mockup).

**Scope (decided by the orchestrator, 2026-11-29; not redesigned here).** Code-site stores only (`brandLookFor` non-null,
`src/app/s/[host]/_brand.ts:21-32`); theme stores keep their look until they move (S5b). Policy WORDS are one rendering
for every store (`renderPolicy`), so the returns wording and the refund time change on theme stores' policy pages too
(words, not look; § Blast radius). Line numbers below were read on 2026-11-29 at `main` as checked out; a task re-reads
its files when it starts, because S7a, C1b and the store-import plans touch some of them in parallel.

**Depends on (named, not assumed):**
- **S7a** moves `SHOP_PATH` out of `src/domains/themes/sections-facts.ts:16`. If S7a has merged when S5a·7 starts, S5a
  imports from S7a's module. If not, S5a·7 moves it to `src/domains/content/paths.ts` and leaves a one-line re-export in
  `sections-facts.ts` for theme code; S7a then deletes the re-export and does not move it again. The orchestrator tells
  both plans which happened (§ Open questions 9).
- **The owner** adds `/2027-01/` to the API host's firewall path rule in the Vercel dashboard before S5a·5 is pushed
  (`ops/firewall.json:2` records that the dashboard holds "does not start with /2026-12/"). Without it the new version
  answers 403 at the edge: safe, but unreachable.

## Regression net (S5a·0, before any change; all green on the tree as it stands)
```bash
npm test && npm run typecheck
npx vitest run src/domains/policies src/domains/brand src/domains/storefront-api src/domains/content src/domains/email src/domains/settings src/domains/tenancy
npx vitest run src/domains/storefront-api/__tests__/released-api.test.ts          # the released 2026-12 contract
npm run check:api && node scripts/check-client-bundle.mjs                          # closed schemas, no cost in the API or a browser chunk
INT_DB_HOST=localhost:54330 INT_DB_NAME=frata_proof npx vitest run src/lib/storefront-api src/lib/content "src/app/(console)/console/content" "src/app/(console)/console/settings"
ADMIN_URL=postgres://postgres@localhost:54330/frata_proof API_HOST=api.frrata.test DATABASE_URL=postgresql://frata_app:x@localhost:54330/frata_proof PERIOD=1 node scripts/verify/api-isr.mjs
npm run e2e -- --only checkout,order-page,brand,builders,storefront-api,storefront-sale,owner-only,content,pages,email,security,shop-look,seo,ekcode,themes-three,themes-v4,partners,speed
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

### S5a·1 · One migration: the return pickup charge, the checkout slots, a third proposal kind  [Opus]
**What:** `npm run db:generate` for the columns, then a `--custom` migration for grants and the definer, both "the next
free number at build time":
1. `shop_settings.return_pickup_charge bigint not null default 0` (paise; CHECK `between 0 and 100000`; ADR-0004). What the
   SHOPPER's refund loses for a return pickup, shown before purchase. It is **not** `ship_cost_return`
   (`schema.ts:304`, a merchant cost and a sentinel); the schema comment says so beside `codCharge`'s (`schema.ts:265`).
   `frata_app`: covered by the table's grants (read them at build: if `shop_settings` update is column-granted, add it);
   `frata_builder`: add it to the column grant of `drizzle/0161:60` (the Builder's preview words the returns block).
2. `checkout_design` (`schema-brand.ts:121-143`): `site_links boolean not null default false` (links back to the website,
   header and footer); `placed_photo uuid null` (the order-placed photo: a Frrata media id only, never a URL; the file is
   derived as `tenants/<t>/brand/<uuid>-{400,800}.jpg`); `menu_main_version integer null`, `menu_footer_version integer
   null` (the `site_content` row versions the owner let reach these pages, S5a·8). `trust`'s CHECK
   (`schema-brand.ts:140`) widens to the new key `freeship` (S5a·7). Grants: `frata_app` update on the four columns
   (`drizzle/0161:47` names columns); `frata_builder` select on `site_links`, `placed_photo` (`0161:51`), never the two
   versions (the Builder's preview draws what the live page draws, read through `builderCheckoutWith`).
3. `brand_proposals.kind` (`schema-brand.ts:62,85`): `'menus'` joins `PROPOSAL_KINDS`; the CHECK is dropped and re-added.
   `app_brand_notice(uuid)` (`0161:62-74`): same signature (`create or replace`, its grants stay), a `menus` change
   points to Brand › Checkout as a checkout change does.
4. `scripts/verify/tenancy.sql`: a new § (next free number): `return_pickup_charge` readable by `frata_builder` only in its
   own store; `checkout_design`'s new columns updatable by `frata_app` only, the two versions unreadable by
   `frata_builder`; a `menus` proposal visible only to its store; `frata_admin` reads none of them.
**Test first:** the proof section (red before the migration); `src/lib/content/__tests__/save-checkout.int.test.ts`: a
row with `placed_photo` = a random uuid saves, a `trust` with `freeship` saves, `foo` is refused by the CHECK.
**Verify:** `npm run verify:tenancy` (throwaway Postgres, frata-verify) green; `node scripts/merge-main.mjs --journal`
clean; `node scripts/prod-migrate.mjs <file>` prints the SQL and the drizzle row (applied by the release agent before the
push of S5a·2). **impact-reviewer** on the diff; **security-reviewer** (grants).

### S5a·2 · One refund time, the pickup fact, fact keys (pure)  [Opus]
**What:**
1. `src/domains/orders/refund-time.ts` (new, pure): `REFUND_WORKING_DAYS = { min: 5, max: 7 }` and `refundTimeWords()`
   ("5–7 working days"). Read by the returns policy (S5a·3), Settings › Policies' facts (S5a·4), the API (S5a·6) and the
   order page's refund row, which says "5–10 working days" today (`order-view.tsx:162`): one number, derived once (§ Open
   questions 3 confirms the number; the fact is rechecked and dated in `frata-integrations` § Razorpay refunds first).
2. `PolicyFacts` (`render.ts:17-48`) gains `returnPickupCharge: number` (paise). `coreShop` (`store-shop.ts:25-40`)
   selects `return_pickup_charge`, `shop_settings.updated_at` and `shop_policies.updated_at` (`:42`), and `StoreShop`
   carries `returnPickupCharge`, `settingsUpdatedAt`, `policyUpdatedAt: Partial<Record<PolicyPage, string>>` (ISO). No
   cost column joins the select (the sentinel test from S5a·0 holds it).
3. A `Piece`'s fact becomes a key: `{ fact: FactKey; value }` (`render.ts:78-81`), `FACT_KEYS` a closed list
   (`return_window`, `return_pickup`, `refund_time`, `care_email`, `care_phone`, `grievance_officer`, `grievance_email`,
   `grievance_phone`, `legal_name`, `registered_address`, `shop_name`, `dispatch_time`, `metro_time`, `rest_time`,
   `delivery_zone`, `shipping_charge`, `free_above`, `delivery_time`, `cod_limit`, `cod_fee`) and `FACT_LABEL` the console's
   words for each (today's strings: "return window", "customer care email", …). Callers move with it: `missingFacts`
   (`:146-148`), `policyState` (`:70-75`), `Pieces` (`policy.tsx:13-23`, "add your <label>"), `asText`
   (`policy-pages.tsx:18-19`), `boundAnswer` and `answerText` (`answers.ts:27-40`).
4. `TrustFacts` (`checkout.ts:86-97`) gains `returnPickupCharge`; `trustFactsOf` (`:101-105`) passes it.
**Test first:** `render.test.ts`: S5a·0's snapshots unchanged except the console label text routed through `FACT_LABEL`
(identical strings); `FACT_KEYS` covers every fact `renderPolicy` emits (a walk over every case); `refund-time.test.ts`:
the words. `order-view` reads `refundTimeWords()` (a grep test: no "working days" literal left in `src/components`).
**Verify:** `npx vitest run src/domains/policies src/domains/brand src/domains/orders`; `node scripts/check-layers.mjs`
clean; `node scripts/check-client-bundle.mjs` clean; `npm run e2e -- --only order-page,pages`. **impact-reviewer** on the
diff (callers: Settings, the FAQ, the storefront policy page, the Builder's preview).

### S5a·3 · Policies as sections; the returns page as drawn; own words as sections (pure)  [Opus]
**What:**
1. `renderPolicy(page, f, inr)` returns `PolicySection[]` = `{ heading: string | null; paragraphs: Piece[][] }[]`, still
   the one rendering; `paragraphsOf(sections)` flattens for callers that need paragraphs only (`missingFacts`, `boundAnswer`,
   `asText`). Four pages keep one section with `heading: null` and their words as they are. **Returns** becomes, for the
   refund kinds (words final in § Words, mockup `PO.ours`): section 1 (no heading: the page's own title is the h1) the
   window and condition, how to start a return and the pickup, the refund, damaged items; section 2 "Questions", the
   grievance officer. `exchange_only` and `none` as § Words. "What can't be returned" is not drawn by S5a (§ Deviations 3).
2. `ownSections(body)` (new, `src/domains/policies/own.ts`, pure): the owner's words as sections of plain paragraphs. A
   blank line ends a paragraph; a paragraph of one line that starts with `# ` is a heading (≤ 60 characters after the
   mark, else it is a paragraph); text is NFC, control characters removed, never HTML (a `<` stays a character; nothing
   is parsed as markup). Caps: 30 sections, 40 paragraphs a section, 20,000 characters in all (`savePolicyText`'s cap,
   `settings/actions.ts:95`). `PolicyBody` (`policy.tsx:26-30`) draws `ownSections` (a heading as `<h2>`), so the page,
   the Settings preview and the API read one parse.
3. `policyDoc(page, f, override, inr)` (new, `src/domains/policies/doc.ts`): `{ words: 'settings' | 'own'; sections;
   updatedAt }`, the one value the storefront page, the Settings preview and the API map. `updatedAt`: the override's
   `updated_at` when the owner's words are used, else `settingsUpdatedAt`.
**Test first:** `render.test.ts`: the returns page per kind × pickup 0 / 8000 × refund kinds gives § Words exactly; four
other pages equal S5a·0's snapshots; `own.test.ts`: `# Sizes` → a heading, `#Sizes` → a paragraph, a 61-character heading
→ a paragraph, `<script>` stays text, 31 sections capped at 30, a 20,001-character body refused upstream (unchanged).
`boundAnswer('returns')` gives the new first paragraph.
**Verify:** `npx vitest run src/domains/policies`; `npm run e2e -- --only pages,shop-look,themes-three,ekcode,seo`
(theme policy pages draw the new returns words; the FAQ answer follows). **impact-reviewer** on the diff.

### S5a·4 · Settings › Policies as drawn  [Sonnet; Opus security-reviewer on the action]
**What:** `settings/[section]/page.tsx` and `_components/policy-pages.tsx`, `settings-form.tsx:129-192` for
`section.key === 'policies'`, built as drawn (mockup `#policies`, `poGo`):
- The five pages stay a list to pick from (`POLICY_PAGES`); the picked page is the screen: crumb "Settings › Policies",
  its title, the chip "Follows your settings" (ok) or "Your own words" (warn); "Missing details" (warn) stays for a page
  with a gap (`policyState`), with "Needs: …" as today.
- Card "From your settings" with **Change** (scrolls to and focuses the page's fields block): a facts list per page
  (§ Words), each value from `policyDoc`'s facts. "Grievance officer" carries the drawn (i) ("Set in Settings › Contact.").
- The Returns fields block gains **Return pickup, ₹** (`kind: 'rupees'`, hint "0 for free"), shown while refunds are
  offered (`returnKind` `refund_only` or `exchange_or_refund`); `sections.ts:92-101` and its parse (`check`), saved with the
  section as today (`refreshShop(t, 'shop')`, `settings/actions.ts:79`).
- **Write your own words** opens "Your words" (textarea, prefilled with the page's words as text, `#` marks on headings)
  and the warning line "These words stop following your settings."; it joins the page's save bar; Save calls
  `savePolicyText` (unchanged rules: PP1 lock `:100`, audit, `refreshShop(t, 'shop')` `:109`). **Use my settings again**
  resets (`savePolicyText(kind, null)`) and toasts "Following your settings again." with Undo (saves the words back).
- The preview beside it: a code-site store draws the page in its brand (S5a·9's `BrandPolicy`, same header menus,
  footer and layout as the live page; facts marked by a dotted accent underline as drawn); a theme store keeps
  `PolicyPreview` (`settings-form.tsx:135`). Desktop and phone as drawn (one column on a phone, the preview under the card).
- Locked (PP1, a partner after handover) and a support visit: the card and preview read only; no Change, no Write.
**Test first:** e2e `93-owner-only.mjs` (new steps): the owner writes own words with a `# Sizes` heading, the chip turns
"Your own words", the live page shows an `<h2>Sizes</h2>`; Use my settings again → Undo restores them; a partner after
handover sees no Write button; `88-neel-settings.mjs`: Return pickup ₹80 → the returns page says "₹80 is taken from your
refund for the pickup."; hidden when "Exchanges only".
**Verify:** `npm run e2e -- --only owner-only,neel-settings,pages`; `npm run check:words`; `node scripts/check-mockup.mjs`
not needed (no mockup change). **words-reviewer**, **design-system-reviewer**, **impact-reviewer** on the diff.

### S5a·5 · API version 2027-01, answering exactly what 2026-12 answers  [Opus]
**What:** a new dated version, additive (spec § Design review "Storefront API"; frata-storefront-api rule 6). This task
adds nothing to it: S5a·6 does.
1. `scripts/api-version.mjs <new> --from <old>` (new, § Repetitive work): writes every route file of `<old>`'s `k/`, `t/`,
   `h/` and `openapi.json` under `src/app/api/storefront/<new>/` with the version literal replaced; `--check` fails when a
   version's tree differs from its source by anything but that literal plus the resources the new version names. Run:
   `node scripts/api-version.mjs 2027-01 --from 2026-12` (about 41 files, each the house shape: `faq/route.ts` in all three
   trees as read).
2. `versions.ts:9-11`: `API_VERSIONS = ['2026-12', '2027-01']`; `CURRENT_API_VERSION` stays `2026-12` until S5a·14
   releases 2027-01 (§ Open questions 1). `admin-view.ts:39` gains `'2027-01'` (its release date set at S5a·14).
   `host.ts:170-186` already maps every version (`host.test.ts:162-180` gains 2027-01 cases: the header tree first, the
   two key trees with `missing`, `openapi.json`).
3. `src/domains/storefront-api/2027-01/schemas.ts`: `export * from '../2026-12/schemas'` (2026-12's file is never
   edited for 2027-01), so both answer one shape; `2027-01/openapi.ts` from it. `docs.ts:9` reads `CURRENT_API_VERSION`'s
   description (and lists both versions on `/docs`).
4. The lists that name 2026-12's keyless route: `check-tenant.mjs:64`, `check-actions.mjs:59` read the versions from
   `versions.ts` (as `check-api.mjs:20-23` does) instead of a literal. `ops/firewall.json:21`: the path regex for both
   versions (one alternation `(2026-12|2027-01)`), `_why` dated; `waf.test.ts` fails until it is there.
5. `released-api.test.ts`: one describe per version in `API_VERSIONS`, each against `released/<v>.json` and its own
   `RESOURCES` map; a version with no snapshot is "unreleased" and only checked against its predecessor (it must answer
   everything the predecessor answers, `narrowed(old, next)`), until S5a·14 writes its file on purpose (`UPDATE_API=1`).
**Test first:** `host.test.ts` and `waf.test.ts` cases for 2027-01 (red); `released-api.test.ts`: 2027-01 ⊇ 2026-12 (green
by construction, red when a field is planted out of 2027-01's Shop); `scripts/__tests__/api-version.test.mjs`: `--check`
red on a hand-edited route.
**Verify:** `npm run check:api`; `npx vitest run src/domains/storefront-api src/domains/tenancy`; `node
scripts/api-version.mjs --check`; build with `NEXT_PUBLIC_API_HOST=api.frrata.test`, then `api-isr.mjs` against
`/2027-01/k/<key>/shop` (a HIT on the second read, tags `skey:` and `shop:`), `t/` never cached, `h/` no CORS;
`npm run e2e -- --only storefront-api,storefront-sale` (the kit stays on 2026-12, § Open questions 2). The owner's
dashboard step is done before this push (§ Depends on). **api-contract-reviewer**, **speed-reviewer** (one more copy per
key and resource: the hour and the tags unchanged), **impact-reviewer** on the diff.

### S5a·6 · Policies as structured data on 2027-01  [Opus]
**What:** a new resource `policies`, 2027-01 only:
1. Schema (`2027-01/schemas.ts`, strict, every field named, `.describe()`d):
   `Policies = { policies: Policy[] (≤ 10), returns: ReturnFacts }`;
   `Policy = { kind: enum(POLICY_KINDS) (may grow), title: text(80), url: https, words: enum(['settings','own']) (may grow),
   updatedAt: moment, sections: Section[] (≤ 30) }`; `Section = { heading: text(60) | null, paragraphs: Run[][] (≤ 40 × ≤ 80) }`;
   `Run = { kind: 'text', text: text(20000) } | { kind: 'fact', fact: enum(FACT_KEYS) (may grow), text: text(200) }`
   (one flat union on `kind`, as `StorePage`'s blocks, `2026-12/schemas.ts:203-217`: "Skip a kind you don't know");
   `ReturnFacts = { kind: enum(RETURN_KINDS), days: int ≥ 0, pickupCharge: paise, refundWorkingDays: { min, max } }`
   ("for a returns summary beside a product; delivery, Pay on delivery and the legal facts are in shop"). A fact the store
   has not filled is left out of the paragraph, as on the shopper's page (`Pieces` shopper mode); the owner's own words
   are text runs only, never HTML.
2. Mapper `policiesOut(m, s, origins)` in `2027-01/policies-map.ts` from `policyDoc` per page (S5a·3), field by field;
   `url` = `${checkout}/policies/<kind>`, as `shopOut` (`2026-12/map.ts:215`). Its input is a named pick of `StoreShop`
   (`PoliciesIn`), never the row; a test pins its keys.
3. `resources.ts`: `RESOURCES_2027_01 = { ...RESOURCES, policies }`, `policies.run` reads only `loaders(ctx).shop`
   (`resources.ts:39-41`: `apiShop` on the live tree, the hour, tags `shop:<t>` and `shop:<t>:settings`; the uncached
   `shopSettingsFor` on test and build keys). Routes `2027-01/{k/[key],t/[key],h}/policies/route.ts` in the house shape;
   `ops/firewall.json` gains `policies` for 2027-01; `openapi.ts` a line; `api-version.mjs --check` knows `policies` is
   2027-01's own.
4. **Freshness by purge, no new tag:** a Settings save and an own-words save purge `shop:<t>` (`settings/actions.ts:79,109`);
   a delivery-zone save already purges what `apiShop` reads (confirm at build; else add `refreshShop(t, 'settings')` there);
   a pickup charge change is a Settings save. Proof under `next start` (below).
**Test first:** `src/domains/storefront-api/__tests__/policies-map.test.ts`: a store with every fact → five policies, the
returns paragraphs as § Words with `fact` runs keyed; a missing grievance email → that run left out; own words with `#`
→ a heading and text runs; a `<b>` in own words is answered as the four characters; a planted `shipCostReturn` in the input
is not answered (sentinels); `PoliciesIn`'s keys pinned. `storefront-api.int.test.ts`: `/2027-01/k/<pub>/policies` answers;
`/2026-12/k/<pub>/policies` is the one 404 body; another store's key never reads this store's words.
**Verify:** `npx vitest run src/domains/storefront-api`; `npm run check:api`; `api-isr.mjs`: `/2027-01/k/<key>/policies`
is a HIT on the second read; after `savePolicyText` (or a Settings save) the next read is a MISS with the new words;
`PERIOD=1` still a HIT 65 s later without a write; `npm run e2e -- --only storefront-api`. **api-contract-reviewer**
(required), **security-reviewer** (merchant content leaves the store), **speed-reviewer**, **impact-reviewer** on the diff.

### S5a·7 · The checkout slots (pure)  [Opus]
**What:** `src/domains/brand/checkout.ts`:
1. `CheckoutDesign` (`:30-40`) gains `links: boolean` (default false) and `photo: string | null` (a uuid). `DEFAULT_DESIGN`
   (`:43`), `checkoutProblems` (`:51-60`: `photo` a lowercase uuid or null; `links` a boolean), `renderDesign` (`:69-80`:
   a bad part falls back), `designChanges`/`PART_NAMES`/`designChangeRows`/`designSummary` (`:155-194`, § Words), and
   `readDesign` (`:197-202`): **a record without the new keys reads with them defaulted** (a proposal waiting since before
   the deploy stays answerable), a record with a wrong type for one reads as null as today.
2. Trust: `TRUST_KEYS` (`:22`) gains `freeship` ("Free delivery above ₹1,999": `shippingFlat > 0`, `freeShippingAbove > 0`,
   no zones; else not drawn); `TRUST_NAMES` "Free delivery above". The returns block (`:134-135`) adds the pickup:
   "7-day returns · ₹80 pickup" or "· free pickup" for the refund kinds; `exchange_only` as today. `returnsWords(…, 'line')`
   (the order page's "7-day returns") unchanged.
3. `siteLinks(menus, pins, home)` (new, `src/domains/brand/site-links.ts`, pure): the header's links = the main menu's
   top-level items (children dropped), the first 4; the footer's = the footer menu (one level), without a path the policy
   links already draw; each only when its menu row's live version equals its pin (S5a·8), each link only a store path
   (`SHOP_PATH`, moved as § Depends on says), its href `${home}${path}` when `home` is the website's origin, else the path;
   labels plain text (already `plainText` on save, `content/kinds.ts:31-34`). Off (`links: false`) → none.
4. `placedPhotoUrls(host, tenantId, uuid)`: the 400 and 800 JPEG paths in the store's brand folder (`PATH_SHAPE`,
   `media/sizes.ts:59`), derived, never stored.
**Test first:** `checkout.test.ts`: old-shape record → defaults; `photo: 'https://x'` → refused and renders null;
`freeship` words; the returns block with pickup 0 / 8000 per kind; `designChangeRows` for each new part;
`site-links.test.ts`: 6 top-level items → 4; a child dropped; a pin behind the live version → no links; a
`/policies/returns` footer item deduped; `javascript:`/`//evil` never pass (`SHOP_PATH`).
**Verify:** `npx vitest run src/domains/brand src/domains/content src/domains/themes`; `node scripts/check-layers.mjs`.
**impact-reviewer** on the diff (`checkout.ts` callers: the editor, the preview, `_brand.ts`, the Builder's view, the
schema CHECKs generated from these constants).

### S5a·8 · Saving the slots, the photo and the menus' pins  [Opus]
**What:** `src/lib/content/save.ts`:
1. `DesignInput` (`:296-301`) gains `links`, `photo` (uuid or null); `designColumns` (`:312`) and `heldDesign` map
   `site_links`, `placed_photo`. A photo that changed is checked before the transaction, as logos are (`logoProblems`
   `:61-72`): the uuid's two JPEG sizes in this store's brand folder, read by `photosAreMade(…, 'brand')`
   (`lib/media/uploaded.ts:16-40`); a miss refuses with the field's words. The upload route
   (`api/console/upload/route.ts:41-45`) lets the checkout's savers upload to `brand/` (today `editorsOf('store')`; read
   it at build, and a support visit never). CSP `img-src` is unchanged: the photo is on the media host product photos use.
2. Pins: when `links` turns on, or the owner or a Manager saves a menu (`content/actions.ts:180-186` → `saveOne`), the save
   sets `menu_<key>_version` to the menu row's new version in the same transaction (one writer: a `pinMenus(tx, t, …)` in
   `save.ts`, called by both). Before the store opens, the partner's menu save pins too (as its checkout saves go live).
3. **A partner after opening** (`brandSaver` → `'waits'`, `who.ts:16-21`): its menu save goes live on the website as today
   (Content's rule, `domains/content/who.ts`) and, while `site_links` is on, opens a `menus` proposal (record
   `{ main, footer }` versions; `replaced` an open one, as `saveCheckout` does `:349-352`) with its Notices line; the pages
   keep drawing no menu at the unpinned version until the owner answers. `decideBrand` (`:220-265`) applies `menus`:
   approve pins the record's versions if they are still the live rows' versions, else "The menu changed since. Reload to
   see it." and nothing changes; decline settles it. `undoCheckout` covers `links` and `photo` (the design's `previous`).
4. A support visit is refused before any transaction for all three (`saveCheckout` `:331-333` pattern); a Builder never
   saves (`BRAND_REFUSAL.preview`).
**Test first:** `save-checkout.int.test.ts` (real Postgres): owner turns links on → pins = live versions; partner before
opening saves a menu → pinned; partner after opening saves a menu → website row live, pins unchanged, one `menus`
proposal, a second save replaces it; owner approves → pinned; menu moved before approve → refused, nothing pinned; a
photo uuid from another store's folder → refused; a support visit → refused, no audit row; Undo restores `links`.
`content/__tests__/actions.int.test.ts`: the existing notice still fires.
**Verify:** `INT_DB_HOST=localhost:54330 INT_DB_NAME=frata_proof npx vitest run src/lib/content "src/app/(console)/console/content"`;
`npm run verify:tenancy`; `npm run e2e -- --only brand,content,partners,builders`. **security-reviewer** (uploads, the
proposal path, a partner's reach), **impact-reviewer** on the diff.

### S5a·9 · The pages draw the slots  [Sonnet; Opus security-reviewer]
**What:**
1. `_brand.ts:21-36`: `BrandLook` gains `links` (`siteLinks` from `shopContent`'s menus, `content.ts:35`, the 60 s entry
   tagged `content`, and the design's pins) and `photo` (URLs). One read more per page (content), already made by
   `policies/[page]/page.tsx:37`; checkout and the order page read it in the same `Promise.all`.
2. `brand-parts.tsx`: `BrandHeader` (`:38-53`) draws the header links when there are any (as drawn: the logo left, the links
   at the end, wrapping on a phone; the back link then not drawn, the logo leads home; `header: 'centre'` applies only
   with no links). `BrandFooter` (`:56-72`) draws the footer links before the policy links (one row or two as set); the
   legal block always.
3. Checkout (`checkout.tsx`): the trust words from S5a·7; the pay button's words unchanged ("Place order · ₹…" on Pay on
   delivery, "Pay · ₹…" online, `:276`).
4. Order page (`order-view.tsx:118-132`), code-site stores only (a `brand` prop; theme stores unchanged): the photo (800
   JPEG, `width`/`height` set, lazy off, `alt=""`), the heading "Order KS-5012 is placed" (replacing the tick line and
   "Thank you, <name>"), the order-placed message (the design's line, `ck-thanks`), a trust row ("7-day returns", and
   "Track on WhatsApp" when § Open questions 6 says), **Keep shopping** (a filled button to `home`: the website's home, else
   the store's), then the receipt as today (status, lines, totals, refunds, invoice, WhatsApp).
5. Policy pages (`policies/[page]/page.tsx:39`, `pages.tsx:97-107`): `BrandPolicy` draws `policyDoc`'s sections (h1 the
   page title, each heading an `<h2>`), in `BrandFrame` with the links. The same component is S5a·4's preview.
**Test first:** e2e `94-brand.mjs` (new steps, Kesar as a code-site store): links on → the policy page and checkout show
the main menu's first 4 links to the website's origin; a partner's menu edit after opening → the website shows it, the
checkout shows no links until the owner approves on Brand › Checkout, then shows the new ones; the order page shows the
photo, "Order KS-… is placed", the message and Keep shopping; a theme store's order page still says "Thank you"
(`50-order-page.mjs`). `95-speed.mjs`: checkout's first load within its budget (`check:storefront-build`).
**Verify:** `npm run e2e -- --only brand,checkout,order-page,pages,speed,security`; `node scripts/check-client-bundle.mjs`.
**words-reviewer**, **design-system-reviewer**, **security-reviewer** (links and a photo on Frrata's pages),
**speed-reviewer**, **impact-reviewer** on the diff.

### S5a·10 · Brand › Checkout as drawn  [Sonnet]
**What:** `checkout-editor.tsx:124-147` and `checkout/page.tsx:56-61`, as drawn (mockup `#checkout`, `coRender`): the
existing cards (Header: Logo, back link; Footer: policy links, legal block; Trust blocks; Your words) keep their
controls; added in drawn order: the row **Links back to the website** with "Main menu, up to 4 links" and its switch;
**Order placed message** (the thank-you line relabelled, its counter "n/120"); **Order placed photo** with **Change photo**
(or **Add photo** when none) and **Remove photo** (§ Deviations 5); the uploader makes JPEG at 400 and 800 (the Safari
path, `media/sizes.ts`) and shows its states (uploading, refused with the reason). The preview's pages (`PREVIEW_PAGES`,
`checkout-sample.ts:12`): **Checkout**, **Order placed**, **Email** (S5a·12's email), then Bag link and Policy (§ Deviations
4); the preview draws the links, the photo and the message from the draft. Toast on a live save "Saved. Live in a
minute." with Undo; a partner after opening "Sent to the owner." and the chip "Waiting for the owner"; a waiting `menus`
change shows on the review card (rows in § Words) with Approve and Decline for the owner and a Manager. The Builder's
read-only view (`_builder/checkout.tsx`) lists the new parts as facts.
**Test first:** e2e `94-brand.mjs`: turn links on and save → toast, Undo restores; upload a photo → the preview shows it;
Remove photo; a 7 MB file → refused at the field; phone width: one column, preview first (four-screens § 4 order kept);
`86-builders.mjs`: the Builder sees "Links back to the website · On" and no switch.
**Verify:** `npm run e2e -- --only brand,builders`; `npm run check:words`. **words-reviewer**, **design-system-reviewer**,
**impact-reviewer** on the diff.

### S5a·11 · Brand › Pages (blocked until its mockup is approved)  [Sonnet; Opus architecture review of the migration]
**What:** the drawn mockup names Brand › Pages ("heading style, width, a contents list") but draws no screen (§ Deviations
1). Step 1 is a mockup addition to § Policies (a third Brand tab "Pages": **Headings** Display face · Body face; **Width**
Narrow · Wide; **Contents list** switch, drawn on a returns page with its preview), published, words-reviewed and shown
to the owner. Nothing below is built before the owner's yes. Then: a migration (next free number at build time) adding
`page_heading text not null default 'display'`, `page_width text not null default 'narrow'`, `page_contents boolean not null
default false` to `checkout_design` with CHECKs and grants as S5a·1; the three parts in `CheckoutDesign` (same proposal
path, version and Undo); `BrandTabs` (`brand-tabs.tsx`) gains **Pages**; `BrandPolicy` applies them (Narrow 640 px, Wide
880 px; a contents list of the sections' headings at the top, only when a page has two or more).
**Test first:** `checkout.test.ts` for the three parts; e2e `94-brand.mjs`: Wide → the policy page's column is 880 px.
**Verify:** `npm run verify:tenancy`; `npm run e2e -- --only brand`. **mockup-parity-reviewer** on this screen too,
**words-reviewer**, **design-system-reviewer**, **impact-reviewer** on the diff.

### S5a·12 · The order email says "placed", with the photo and message  [Sonnet]
**What:** `src/domains/email/words.ts:14`: the default subject becomes "Order [Order number] is placed" (every store; a
store's own override in Settings › Emails to shoppers stays as written). For a code-site store the confirmed email
(`lib/email/compose.ts`, `order-sender.ts`) draws the order-placed photo (the 800 JPEG: mail clients read JPEG) above the
heading and the order-placed message in place of the default message when the design has one; `emailBrand`
(`lib/email/brand.ts:16-27`) is unchanged. The Settings › Emails preview and Brand › Checkout's Email preview read one
composer.
**Test first:** `src/domains/email/__tests__/email.test.ts`: the subject; a code-site store's message and photo; a theme
store's email unchanged; no "confirmed" left in shopper-facing defaults (grep test over `words.ts`).
**Verify:** `npx vitest run src/domains/email`; `npm run e2e -- --only email`. **words-reviewer**, **impact-reviewer**.

### S5a·13 · Practices recorded in skills  [Sonnet]
**What:** § Practices recorded in skills, each with its version bump (`check:skills`).
**Verify:** `npm run check:skills && npm run check:docs`. **impact-reviewer** on the diff.

### S5a·14 · Parity, reviews, release  [Opus orchestrates]
**What:** `mockup-parity-reviewer` screenshots `#policies` and `#checkout` and the build at 390 and 1280 px; each
difference fixed or written in § Deviations and shown to the owner. Release 2027-01: `UPDATE_API=1 npx vitest run
released-api` writes `released/2027-01.json` (reviewed in the diff), `VERSION_RELEASED['2027-01']` dated,
`CURRENT_API_VERSION = '2027-01'` (§ Open questions 1). `release-agent`: merge main, gates, `npm run release:check`, the
two migrations applied by `scripts/prod-migrate.mjs` before their pushes, push. 8b: `get_runtime_errors` for
`/policies/*`, checkout, `/orders`, Brand › Checkout, Settings › Policies and the API host within the hour and the next day.
**Verify:** every command in § Regression net green; parity READY.

## States
| Screen | State | What shows |
|---|---|---|
| Settings › Policies | follows settings | chip "Follows your settings"; From your settings with Change; preview with facts underlined |
| | a fact missing | chip "Missing details"; "Needs: grievance email"; the preview marks "add your grievance email"; the live page leaves it out |
| | own words | chip "Your own words"; Your words open; "These words stop following your settings."; Use my settings again |
| | own words saving / refused | the save bar's pending state; refusal toast "We couldn’t save the page. Nothing was changed." (`actions.ts:115`) |
| | Use my settings again | toast "Following your settings again." with Undo |
| | PP1 locked (a partner after handover) | facts and preview only; no Change, no Write; a save opened before handover is refused in the owner-only words with Reload (`policy-pages.tsx:46`) |
| | support visit | read only, as locked |
| | theme store | the theme's policy preview, as today |
| | phone | one column: title and chip, the card, Your words, the preview |
| Brand › Checkout | links on / off | the preview's header and footer gain or lose the menus |
| | links on, a menu not yet approved | the preview draws no menu links; the review card shows the menus change |
| | photo none / uploading / set / refused | Add photo; the uploader's progress; Change photo and Remove photo; "That photo could not be used. Upload it again." at the field |
| | message too long or with a phone, UPI ID or link | at the field, as today (`checkout.ts:57-58`, "This line has a UPI ID. Remove it to save.") |
| | Saved | toast "Saved. Live in a minute." with Undo (a minute) |
| | Undo expired | "That can’t be undone now. Nothing was changed." |
| | a partner before opening | saves live, as the owner |
| | a partner after opening | "Sent to the owner."; chip "Waiting for the owner"; a menu edit in Content toasts "Saved. Checkout waits for the owner." |
| | the owner with a change waiting | the review card with Approve and Decline; Live and Waiting on the preview |
| | the menu moved before Approve | "The menu changed since. Reload to see it." |
| | a Builder | "Preview only"; facts beside the preview |
| | Staff, Accountant | refused as today (Staff read only while a change waits) |
| | support visit | facts; every save refused "A support visit can’t change the brand. Nothing was changed." |
| | a colour too light for its text | Brand's own refusal on Logo, colours and type (`brandProblems`), not on this tab (§ Deviations 2) |
| | phone | one column: review card, preview, then the cards |
| Checkout (shopper) | Pay on delivery / online | "Place order · ₹2,490" / "Pay · ₹2,490" |
| | trust facts missing | that block not drawn |
| Order page (shopper) | placed / not yet paid / cancelled | "Order KS-5012 is placed" with photo, message, trust, Keep shopping / "Your order" as today / no placed heading |
| | no photo, no message | those parts not drawn |
| Policy page (shopper) | settings / own words / a fact missing | sections with facts filled / own sections / the run left out |
| | links off or unpinned | logo and Back to <store>, no menus |
| | phone | the header links wrap under the logo; one column |
| API `policies` | live key / test or build key / 2026-12 path / another store | cached copy / drafts as they stand, never cached / the one 404 / the one 404 |

## Words
Final. Console strings obey frata-design-language § Words (`check:words`); store strings obey the same rules though
outside the gate.

**Settings › Policies:** "Settings › Policies" · chips "Follows your settings", "Your own words", "Missing details" ·
"Needs: <facts>" · card "From your settings" · button "Change" · Returns facts: "Returns" → "Within 7 days of delivery"
(the kinds: "Returns or exchanges within 7 days", "Exchanges within 7 days", "Returns within 7 days", "None"), "Return
pickup" → "₹80, taken from the refund" or "Free", "Refund to" → "The way they paid, in 5–7 working days", "Grievance
officer" → the name, its (i) "Set in Settings › Contact." · Shipping facts: "Dispatch" → "Within 2 days", "Delivery" →
"Up to 4 days to metros, 7 elsewhere", "Shipping" → "₹79 · free above ₹1,999", "Pay on delivery" → "Up to ₹3,000 · ₹49
fee" · Privacy facts: "Legal name", "Grievance officer", "Grievance email" · Terms facts: "Legal name", "Registered
address", "Prices" → "Include GST" or "GST added at checkout" · Contact facts: "Customer care", "Grievance officer" · field
"Return pickup, ₹", hint "0 for free" · "Write your own words" · "Your words" with its (i) "A blank line starts a
paragraph. A line starting with # is a heading." · "These words stop following your settings." · "Use my settings again" ·
toasts "Saved.", "Following your settings again." (Undo) · refusal "We couldn’t save the page. Nothing was changed."

**The returns page (refund kinds; facts in braces):** title "Returns and exchanges" (§ Deviations 6) ·
"You can return an item within {7 days} of delivery. {condition}" (`exchange_or_refund`: "You can return or exchange an
item within …"; `exchange_only`: "You can exchange an item within …") · "Write to {care@…} with your order number. We pick
it up from your address where the courier serves your PIN code." then, with a charge, "{₹80} is taken from your refund for
the pickup." or, with none (and always for `exchange_only`), "The pickup is free." · "We refund the way you paid, in
{5–7 working days} after the item reaches us. Pay on delivery orders are refunded by UPI or bank transfer." · "Damaged,
faulty or wrong items are always taken back, whatever the window." · heading "Questions" · "Write to our grievance
officer, {Meera Rathore}, at {grievance email}." · `none`: today's paragraph, then Questions.

**Brand › Checkout:** "Links back to the website" · "Main menu, up to 4 links" · "Order placed message" · "Order placed
photo" · "Add photo" · "Change photo" · "Remove photo" · "That photo could not be used. Upload it again." · preview pages
"Checkout", "Order placed", "Email", "Bag link", "Policy" · "Saved. Live in a minute." · "Sent to the owner." · "Waiting
for the owner" · review rows: "Links back to the website" "Off → On"; "Order placed photo" "Added" / "Changed" /
"Removed"; "Order placed message" "“…” → “…”"; "Main menu" "Changed"; "Footer menu" "Changed" · Notices line for a menus
change "The website’s menus on checkout and policy pages." · "The menu changed since. Reload to see it." · Content toast
"Saved. Checkout waits for the owner." · part names in `designSummary`: "the website links", "the order placed photo",
"the order placed message".

**Store pages:** "Place order · ₹2,490" · "Pay · ₹2,490" · trust "Free delivery above ₹1,999", "7-day returns · ₹80
pickup", "7-day returns · free pickup", "7-day exchange or returns · ₹80 pickup", "Pay on delivery" · order page "Order
KS-5012 is placed" (never "confirmed"), "7-day returns", "Track on WhatsApp", "Keep shopping" · refunds row "Refund on its
way · 5–7 working days" · email subject "Order [Order number] is placed", heading "Thank you, [First name]", button "See
your order".

**API descriptions (openapi):** Policies "The store’s policy pages as data, written from its settings or in the owner’s
own words. Show them as text. Link to url for the full page." · words "settings follows the store’s facts. own is the
owner’s own words." · Run "Skip a kind you don’t know." · fact "Which fact this text is. New values may appear." ·
updatedAt "When these words or the store’s settings last changed." · returns "For a returns summary beside a product.
Delivery, Pay on delivery and legal facts are in shop."

## Practices recorded in skills
| Skill | Practice | Bump |
|---|---|---|
| `frata-storefront-api` | Rule 6 grows: a new version is made by `scripts/api-version.mjs <new> --from <old>` and kept equal by `--check`; its schemas re-export the predecessor's; released only when its snapshot is written on purpose. New rule 17: `policies` (2027-01): one `policyDoc` rendering, runs keyed by `FACT_KEYS`, own words as text runs, freshness by the `shop:<t>` purge | minor |
| `frata-design-language` `reference/shop.md` § Checkout and order pages | the slots: links back to the website (main menu ≤ 4, footer menu, pinned until the owner says yes), the order-placed message and photo, Keep shopping to the website; "Order <n> is placed", never "confirmed"; policy pages in the brand with sections | minor |
| `frata-design-language` SKILL § Glossary | "Order placed" on shopper emails and pages; the refund time is one number | patch |
| `frata-architecture` | a menu reaches Frrata's pages only at a version the owner let through (`menu_*_version`), one writer `pinMenus`; a media id, never a URL, for a photo on Frrata's pages | minor |
| `frata-integrations` | Razorpay refund timing, dated and sourced (S5a·2) | patch |
| `frata-verify` | the 2027-01 lines in the API proofs (`api-isr.mjs`, the released test per version) | patch |

## Repetitive work → agents and scripts
| Chore | Done by |
|---|---|
| Copying a version's ~41 route files and keeping them in step | `scripts/api-version.mjs` (new, S5a·5), `--check` in `npm run gates` |
| A route list that names one version by hand (`check-tenant.mjs:64`, `check-actions.mjs:59`) | read from `versions.ts` (S5a·5) |
| The released contract for every version | `released-api.test.ts` loops `API_VERSIONS` (S5a·5) |
| Every fact a policy emits is keyed | a walk test in `render.test.ts` (S5a·2) |
| Shopper words that say "confirmed" | a grep test over `src/domains/email/words.ts` and the store's order words (S5a·12) |
| Comparing the build with the mockup | `mockup-parity-reviewer` (S5a·14) |

## Deviations
| # | Mockup element | What is built | Reason | Owner seen |
|---|---|---|---|---|
| 1 | Brand › Pages (named in "How it works", not drawn) | Built only after a mockup addition is approved (S5a·11) | BUILT AS DRAWN: nothing undrawn is built | no |
| 2 | Brand › Checkout's Button colour swatches and Corners | Stay on Brand › Logo, colours and type (one writer, `saveBrand`); the Checkout tab's preview shows them | One field edited from two tabs would need two versions in one save; the brand record's contrast refusal lives there | no |
| 3 | "Not returnable: Sale items" and "What can't be returned" | Not drawn: no setting holds what is excluded today | A fact the mockup got wrong (§ Open questions 4) | no |
| 4 | Preview pages Checkout · Order placed · Email | Those three, then Bag link and Policy | P2's approved previews would be lost | no |
| 5 | Order placed photo: Change photo only | Add photo, Change photo, Remove photo | A broken flow: a photo could never be taken off | no |
| 6 | Page title "Returns and refunds" | "Returns and exchanges" (`POLICY_PAGES`) | One title for every store, the API's `title`, the FAQ and links; renaming is its own words change | no |
| 7 | Returns words without "Write to … with your order number", the PIN code clause, the Pay on delivery refund line and the damaged-items line | Kept (§ Words) | A broken flow (how to start a return) and facts the mockup got wrong | no |
| 8 | Footers as one line ("Kesar Studio LLP · Jaipur, Rajasthan · GSTIN …") | The P2 legal block (Sold by, Customer care, Grievance officer) | The legal block is fixed by P2 and the law; the mockup abbreviates it | no |
| 9 | The order-placed page as photo, heading, message, trust, Keep shopping | Those, in that order, then the receipt as today | A broken flow: status, lines, totals, invoice and payment actions | no |

## Open questions for the orchestrator
1. **The version's name and release.** `2027-01` is proposed. Does S5a release it (snapshot written, `CURRENT_API_VERSION`
   moved) at S5a·14, so S4's section values and C2a's typed `fields` join it as additive optional fields, or does it stay
   unreleased until S4 and C2a land? The plan assumes S5a releases it.
2. **The kit.** The starter stays on 2026-12 in S5a; the shared starter (S6) moves it and shows a returns summary. Agree?
3. **The refund time.** One number for the policy, Settings, the API and the order page (today "7 working days" and
   "5–10 working days"). Proposed 5–7 working days, after `frata-integrations` rechecks Razorpay's normal refund time with
   its date. COD refunds by UPI or bank transfer are the store's own; is the same range right for them?
4. **"Not returnable".** Add a closed setting in S5a (sale items, customised pieces, innerwear and swimwear), or leave it
   out (§ Deviations 3)? It needs a column, a field and words; recommended: a later small change.
5. **Pickup charge for exchanges.** The plan takes the charge only from a refund; an exchange's pickup is free. Right?
6. **"Track on WhatsApp"** on the order page: shown when the store sends order updates on WhatsApp (which setting is the
   fact: the messaging channel connected and order updates on)? Else drop the pill (a Deviations row).
7. **The menu pin** (S5a·8, option B): a partner's menu edit after opening goes live on the website and Frrata's pages
   draw no menu links until the owner approves. The alternative (the menu save itself waits) would change Content's
   rule that a partner manages content after handover. B is recommended; confirm with the owner?
8. **The owner's firewall step** for `/2027-01/` in the Vercel dashboard (§ Depends on): who asks the owner, and when?
9. **SHOP_PATH:** has S7a merged its move? If not, S5a moves it to `src/domains/content/paths.ts` with a re-export; tell the
   S7a plan.
10. **Headings in own words** use a leading `# `. Acceptable to the owner, or a different mark?

## Owner's answers and orchestrator's rulings (2026-11-29)
- **Refund time (owner):** "A setting, default 5–7 days". Each store sets its refund time in Settings (default 5–7 working
  days); the policy, checkout's trust block and the order page all read that one value.
- **Return pickup charge (owner):** "Yes, from refunds only". A new shopper-facing setting `return_pickup_charge`, ₹0 by
  default, taken from a refund only; exchanges stay free. Never derived from `ship_cost_return` (the store's own cost).
- Open question 1: yes, the new version is `2027-01` and S5a releases it. 2: the starter kit stays on `2026-12` until S4.
  4: "Not returnable" waits (signal: three stores ask). 6: "Track on WhatsApp" shows only while the Communication app is
  connected. 7: no — after opening, Frrata's pages keep showing the last menu the owner approved until the owner approves
  the partner's edit. 8: the firewall step for `/2027-01/` joins the owner's checklist; the orchestrator asks the owner
  before S5a·5 is pushed. 9: S7a moves `SHOP_PATH` (its own task); S5a·7 depends on it. 10: yes, a line starting with
  `# ` is a heading in the owner's own words, explained in an (i) tip.
- **Brand › Pages** is not drawn: S5a·11 waits for a mockup addition and the owner's approval.
