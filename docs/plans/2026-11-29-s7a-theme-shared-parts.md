# S7a · Move the shared parts out of theme code (refactor, no visible change)
Status: draft · Date: 2026-11-29 · Phase S7a of the Studio core roadmap · Built with: Sonnet for pure moves, Opus for the
page engine, the gate, the look cache, the preview seam and the close; Opus reviews
**Mockup:** none — refactor with no visible change (frata-planning "When this applies": a refactor across modules)
**Approved:** owner, 2026-11-29 (spec call 9: "shared parts out now"; call 14: start S7a now, without accounts)
**Review:** architecture-reviewer pending
**Review:** impact-reviewer pending
**Review:** speed-reviewer pending (bundle budgets: Console › Content, the customizer, Settings, both previews, the shop pages)

Spec: [`docs/specs/2026-11-29-studio-core.md`](../specs/2026-11-29-studio-core.md) § Themes end (S7a now), § Phases (S7a:
no dependency, Sonnet, Opus review), § Design review (Modularity: `src/domains/sections` absorbs theme sections),
§ Reviews (theme coupling ~68 files, S7 split). ADR-0014 rule 5: no new theme work, so theme code changes only its
imports and re-exports, except the lines named in § Deviations.

## Goal
Ranked problem 5 (a premium storefront, built as code). S7b deletes themes by deleting folders; that is only possible
when nothing outside theme code imports theme code. **Measure:** `check:themes-imports` passes with an empty `ALLOW`
list, and every flow, baseline and budget in § Regression net reads the same before and after.

**What is theme code** (the gate's `THEME` list): `src/domains/themes/`, `src/lib/themes/`, `src/app/(lookeditor)/`,
`src/app/(lookpreview)/console/theme-preview/`, `src/app/(console)/console/look/`, `src/app/(admin)/admin/themes/`,
`src/components/storefront/{sections,blocks,shop-pages}/`, `src/components/storefront/{shell,headers,footers,nav,icon,
preview-body}.tsx`, `src/lib/db/schema-themes.ts`, `src/lib/queries/look.ts`, `src/lib/queries/shop-look.ts`,
`src/lib/admin/themes.ts`.

**Theme code's own users** (`SHOP_FRAME`, may import theme code; S7b deletes or rewrites each with the shared starter):
the shop frame for theme stores, `src/app/s/[host]/` `_frame.tsx`, `layout.tsx`, `(shop)/layout.tsx`,
`(checkout)/layout.tsx`, `(order)/layout.tsx`, `policies/[page]/page.tsx`, `(shop)/page.tsx`,
`(shop)/products/[handle]/page.tsx`, `(shop)/collections/[handle]/page.tsx`, `(shop)/collections/[handle]/page/[n]/page.tsx`,
`(shop)/pages/[handle]/page.tsx`, `og/[...card]/route.ts`, `icon/[...icon]/route.tsx`; and
`src/components/storefront/product-view.tsx`, `src/components/storefront/home-view.tsx` (new, S7a·12). The Look and
Admin › Themes pages are theme code already.

**The seam** (`src/lib/theme-seam/`, new): the one door from non-theme code to a theme store's look. Each export answers
in plain values (a hex, a boolean, `{ vars, display }`, a rendered frame), never a theme type; anyone may import it; it
may import theme code. Its bodies are what S7b rewrites (Brand record, the shared starter), so S7b touches one folder,
not forty callers. Every file starts `import 'server-only'`.

## Regression net (first; run on `main` before S7a·1 and again after every task that names it)
Before anything moves (S7a·0), record each of these into `/var/tmp/s7a/` (outside the repo; other lanes share this
checkout):

| What | Command | Expected (before = after) |
|---|---|---|
| Gates and unit tests | `npm test 2>&1 \| tee /var/tmp/s7a/test-<task>.log` | every gate passes; vitest "Test Files N passed", the same N (± the files a task moves, never fewer tests) |
| Types | `npm run typecheck` | exit 0, no output |
| Int tests (real roles) | throwaway Postgres per `frata-verify` § A throwaway Postgres, then `INT_DB_HOST=localhost:54330 INT_DB_NAME=frata_proof npx vitest run src/lib` | the same pass count; covers `edit.int` (order emails' accent), `design-video.int` (Look loop videos), `themes.int` (Admin themes), `look.int` |
| No schema change | `npx drizzle-kit generate` | `No schema changes, nothing to migrate`; `git status --short drizzle/` prints nothing |
| Build and its size gates | `npm run build 2>&1 \| tee /var/tmp/s7a/build-<task>.log` (postbuild: `check-client-bundle`, `check-storefront-build`, `check-pdf-trace`) | passes; every row of `check-storefront-build`'s table and `scripts/lib/app-budget.mjs`'s pins within 0.2 kB of before (Console › Content 157.6 pin, customizer `CUSTOMIZER_KB` 149.2, About/FAQ `TIGHT` 110.3, `BLOCK_CSS_KB` 1.0); any growth is a speed-reviewer finding, never a raised number |
| Page weight of the pages that change | `npm run weight -- /console/content`, `/console/look/customize`, `/console/settings/brand`, `/console/preview`, `/console/studio-preview`, `/s/kesar-studio/pages/about` | the same files and kB as before (± 0.2) |
| The visual gate | `npm run e2e -- --only shop-look` (no `UPDATE_BASELINES`) | 0 differing pixels on all 20 baselines in `e2e/baselines/` (shop home, product, collection, all, policy, bag × phone/desktop; console home, orders, products, look, settings, preview; public site, login). A baseline that changes is a failed task, never a new baseline |
| Flows that render theme stores, Content, Brand, emails, invoices, Studio's preview | `npm run e2e -- --only shop-look,look,themes-admin,themes-three,themes-v4,signal,video,product-video,designs,pages,commerce,content,brand,documents,email,seo,storefront-api,neel-settings,neel-editor,products-pr0,order-edit,builders,studio,studio-agent,studio-pentest,neel-admin,ux` | every flow green, the same steps; `90-ux` known list unchanged |
| The flows a diff touches | `npm run release:check` | names no flow outside the list above (if it does, add that flow to the run) |

Unit tests that pin what moves (they move with their code or stay, unchanged in what they assert):
`src/domains/themes/__tests__/{blocks,commerce-blocks,clean-images,section-search,sections-snapshot,site,layer,resolve,
resolved-looks,released-manifests}.test.ts` (+ `__snapshots__`, `fixtures/stored-sections-v*.json`),
`src/domains/pages/__tests__/pages.test.ts`, `src/domains/__tests__/browser-halves.test.ts`,
`src/domains/brand/__tests__/brand.test.ts`, `src/domains/content/__tests__/*`, `src/lib/seo/__tests__/{card,icon}.test.ts`,
`src/components/storefront/__tests__/sections-guard.test.ts`, `src/lib/themes/__tests__/*`. A snapshot that changes is a
failed task.

## Import map (verified 2026-11-29 on `main` fc180909)
Found by resolving every `import … from`, `import '…'`, `export … from`, `import('…')` and `vi.mock('…')` in `src/`
(comment lines skipped; `@/` and relative paths resolved to files) against the `THEME` list: **110 import lines in 56
files** (45 source, 11 tests), plus 4 files that reach theme code only through `src/components/storefront/pages.tsx`
(`s/[host]/not-found.tsx`, `(shop)/products/page.tsx`, `(shop)/products/page/[n]/page.tsx`, `(checkout)/layout.tsx`)
and 2 through `_frame.tsx`. The architecture review's "about 68" counted names in comments and SQL too; the SQL readers
are not imports (§ Open questions 6). `scripts/` and `e2e/` import no theme module (they name paths only: § S7a·4, ·16).

Destinations (all pure modules under `src/domains`, `check:layers`):
- **D1** `src/domains/brand/contrast.ts` — the whole of `themes/contrast.ts`.
- **D2** `src/domains/brand/pairings.ts` — `PAIRINGS`, `Pairing`, `PAIRING_NAMES` (out of `themes/types.ts`).
- **D3** `src/domains/sections/` — the whole section library: `sections.ts`, `sections-facts.ts` (`SHOP_PATH`, `shopPath`,
  `BLOCK_ID`, `FillSchema`, `SectionOf`, …), `blocks.ts` (`DesignSchema`, `resolveDesign`, `pruneFill`, `designsCheck`, …),
  `design-tree.ts` (`fillableOf`, …), `clean-images.ts` (`cleanImages`, `cleanFill`). Whole files: none of them imports
  any other theme file. The spec puts section values here (S4).
- **D4** `src/domains/content/menus-facts.ts` (zod-free: `MenuItem`, `Menus`, `MENU_LIMITS`, `menusOf`, `menuWarnings`) and
  `src/domains/content/menus.ts` (`MenusSchema`, re-exports the facts).
- **D5** `src/domains/content/json-bytes.ts` — `jsonBytes` (today `layerBytes`).
- **D6** `src/lib/db/schema-content.ts` gets `shopPages`, `PAGE_TEMPLATES`; `src/lib/db/schema-catalogue.ts` gets `videos`.
- **D7** `src/lib/pages/pages.ts`, `src/lib/pages/readiness.ts` — the whole of `lib/themes/pages.ts`, `page-readiness.ts`.
- **D8** `src/lib/themes/videos.ts` (theme code) — the Look's loop-video functions out of `src/lib/queries/videos.ts`.
- **D9** `src/components/designs/` — `controls.tsx`, `design-form.tsx` (whole), `form-ctx.ts` (the `FormCtx` type).
- **D10** `src/components/storefront/href.ts` (`Href`), `home-view.tsx` (`HomeView`), `CollectionTop` type.
- **D11** `src/lib/queries/shop-look.ts` (theme code) — the storefront loader's look block.
- **S** `src/lib/theme-seam/look.ts`, `colours.ts`, `preview.tsx`, `today.ts`.

| Importer file:line | Uses | Destination · task |
|---|---|---|
| `src/domains/brand/check.ts:7` | `contrast`, `luminance` | D1 · 2 |
| `src/domains/brand/seasons.ts:8` | `contrast` | D1 · 2 |
| `src/domains/documents/paper.ts:9` | `contrast` | D1 · 2 |
| `src/domains/brand/record.ts:8` | `PAIRING_NAMES`, `PAIRINGS` | D2 · 3 |
| `src/domains/brand/__tests__/brand.test.ts:10` | `PAIRINGS` | D2 · 3 |
| `src/domains/content/kinds.ts:3,4,5` | `SHOP_PATH`; `MENU_LIMITS`, `MenusSchema`, `MenuItem`; `layerBytes` | D3 · 4; D4 · 5; D5 · 6 |
| `src/domains/storefront-api/2026-12/content-map.ts:15,17` | `MenuItem`; `SHOP_PATH` | D4 · 5; D3 · 4 |
| `src/domains/content/bar.ts:3` | `MenuItem` | D4 · 5 |
| `src/app/(console)/console/content/_components/menus.tsx:16` | `MENU_LIMITS`, `MenuItem` | D4 · 5 |
| `src/domains/pages/page.ts:3,4,5` | `pruneFill`, `resolveDesign`, `RNode`; `fillableOf`; `Fill`, `SectionOf` | D3 · 7 |
| `src/domains/pages/templates.ts:3,4` | `DesignSchema`, `Design`, `DesignInput`; `BLOCK_ID`, `FillSchema`, `blockId`, `Fill` | D3 · 7 |
| `src/domains/pages/__tests__/pages.test.ts:2` | `designsCheck` | D3 · 7 |
| `src/lib/db/schema-catalogue.ts:11` | `videos` | D6 · 8 |
| `src/lib/video/process.ts:5` | `videos` | D6 · 8 |
| `src/lib/queries/content.ts:8` | `shopPages` | D6 · 8 |
| `src/lib/queries/pages.ts:5,6` | `shopPages`; `canon`, `draftOf`, `targetOf`, `LivePage` | D6 · 8; D7 · 9 |
| `src/app/(console)/console/content/actions.ts:13,24,25,31` | `shopPages`; `canon`, `draftOf`, `fixedHandle`, `MAX_LIVE_BYTES`, `targetOf`; `contactReadiness`, `pageReadiness`; `cleanFill` | D6 · 8; D7 · 9; D3 · 7 |
| `src/lib/queries/videos.ts:6` | `shopThemePublishes`, `shopThemeRevisions`, `videos` | D8 + D6 · 10, 8 |
| `src/lib/queries/__tests__/design-video.int.test.ts:18,20` | `lib/themes/look`, `videos` | moves to `src/lib/themes/__tests__/` · 10 |
| `src/app/(console)/console/content/_components/pages.tsx:15–19` | `Design`; `SectionOf`; `DesignForm`; `FormCtx`; `LibraryPhoto` | D3 · 7; D9 · 11 |
| `src/components/storefront/card.tsx:8` | `Href` | D10 · 12 |
| `src/components/storefront/product-stories.tsx:11` | `Href` | D10 · 12 |
| `src/components/storefront/pages.tsx:7,8,10,15,17` | `classicFromSettings`; `ResolvedTheme`, `ThemeSettings`; `LookVideos`; `Sections`; `Href` | `HomeView` → D10 `home-view.tsx` (SHOP_FRAME); `CollectionTop`, `Href` → D10 · 12 |
| `src/components/storefront/product-view.tsx:10,13` | `ThemeSettings`; `Href` | SHOP_FRAME (stays) · 1; `Href` D10 · 12 |
| `src/lib/queries/storefront.ts:17,20,269,270,319` | `publishCandidates`, `revisionBody`, `UUID`; `liveFromEntry`, `withdrawnKeys`; `StoredLook`; `previewLook`, `previewRevision` | D11 · 13 |
| `src/app/(console)/console/settings/[section]/page.tsx:14,15,16` | `resolveStored`, `schemeVars`; `codeSource`; `manifestsFor` (+ `previewLook` from storefront, :13) | S `look.ts` `lookReadFor`, `LOOK_READ_FALLBACK`, `settingsLookOf` · 14 |
| `src/app/(console)/console/content/page.tsx:11,12,25,27` | `manifestsFor`; `themeOf` (menu options: `bottomTabs`, `header === 'split'`); `draftOf`; `menusOf`, `MenuItem` | S `look.ts` `lookReadFor`, `menuOptionsOf` · 14; D7 · 9; D4 · 5 |
| `src/lib/queries/catalogue.ts:17,18` | `extrasOffered`; `manifestsFor` (product stories and pairs offered) | S `look.ts` `extrasSourceFor`, `productExtrasOffered` · 14 |
| `src/lib/email/order-sender.ts:9,10` | `themeOf`, `manifestsFor` (+ `shopLook`, :8) → the look's paper accent | S `colours.ts` `emailLookAccent` · 15 |
| `src/lib/email/preview.ts:3,4` | same | S `colours.ts` `emailLookAccent` · 15 |
| `src/lib/documents/brand.ts:4` | `shopTheme` → paper accent (invoices, slips) | S `colours.ts` `shopLookColours` · 15 |
| `src/lib/seo/share-image.ts:6` | `shopTheme` → tint (share cards) | S `colours.ts` `shopLookColours` · 15 |
| `src/lib/seo/card.ts:6`, `src/lib/seo/icon.ts:3` | `ResolvedTheme` (reads `schemes.tint`) | take `Tint = { bg, text, sub }` instead · 15 |
| `src/lib/seo/__tests__/card.test.ts:3`, `icon.test.ts:2` | `ResolvedTheme` fixtures | a `Tint` fixture, same assertions · 15 |
| `src/lib/orders/__tests__/edit.int.test.ts:40,41` | `vi.mock` of `page-look`, `manifests` | `vi.mock('@/lib/theme-seam/colours')` · 15 |
| `src/app/(console)/console/preview/[[...path]]/page.tsx:5,6,11,12` | `previewPage`, `ShopShell`, `shellNeedsCatalogue`, `shellPictures`, `themeOf`, `manifestsFor` | S `preview.tsx` `previewFrame` · 16 |
| `src/app/(lookpreview)/console/studio-preview/[[...path]]/page.tsx:3,4,8,9` | same | S `preview.tsx` `previewFrame` · 16 |
| `src/lib/admin/today.ts:13,16` | `themeVersions`, `codeSource` (Today's `theme_new` source) | S `today.ts` `themeNewItems` · 17 |
| `src/components/storefront/__tests__/sections-guard.test.ts:2,3` | `Guarded`, `SectionCtx`; `SectionSchema` | moves to `src/components/storefront/sections/__tests__/` · 18 |
| `src/domains/__tests__/browser-halves.test.ts:6–11` | the `themes/sections`, `themes/site`, `themes/layer` pairs | sections pair → D3 (4); menus pair added (5); site and layer pairs → `src/domains/themes/__tests__/browser-halves.test.ts` · 18 |
| `src/domains/catalogue/__tests__/sells-today.test.ts:5`, `src/lib/catalogue/__tests__/add-a-pack.test.ts:28` | `sampleSetFor` (a pack's theme sample set) | that one assertion moves to `src/lib/themes/__tests__/sample.test.ts`, reading the same rows · 18 |
| `src/lib/admin/__tests__/themes.int.test.ts:14,15,20,21,45` | `lib/admin/themes`, `lib/themes/look`, `shopThemePublishes` | moves to `src/lib/themes/__tests__/admin-themes.int.test.ts` · 18 |
| 13 shop-frame files (`src/app/s/[host]/…` above) | `ShopShell`, `shopTheme`, `shellPictures`, `LoopPlayer`, `PageView`, … | SHOP_FRAME: unchanged, listed in the gate · 1 |

## Tasks
Each task is one move, leaves the tree green, ends with `impact-reviewer` on its diff, and removes its files from the
gate's `ALLOW` (the gate fails an entry that no longer imports theme code, so the list can only shrink). **Whole-file
moves** are `git mv` plus a one-line shim at the old theme path (`export * from '<new path>'`), so theme code keeps
its imports and S7b deletes the shim with its folder; non-theme importers point at the new path. **Split moves** cut
the definitions out and leave `export { … } from '<new>'` (and an `import type` where the theme file still uses a
name). Every task: `npm test`, `npm run typecheck`, `node scripts/check-themes-imports.mjs` → `ALLOW <n>` as written.

**S7a·0 — Record the regression net** (Sonnet). What: run every row of § Regression net on `main`; keep the logs in
`/var/tmp/s7a/`; write the vitest file count and the build table into the task's commit message. Files: none. Verify:
the commands above, all green; `e2e -- --only shop-look` 0 differing pixels. impact-reviewer: n/a (no diff).

**S7a·1 — The gate `check:themes-imports`** (Opus). What: `scripts/check-themes-imports.mjs` with the `THEME`,
`SHOP_FRAME` and `SEAM` lists above and `ALLOW` seeded with the 44 files of § Import map that are not shop frame (each
with the task that removes it). Rules: (1) a file outside `THEME`, `SHOP_FRAME` and `SEAM` may not import a `THEME` or
`SHOP_FRAME` file unless it is in `ALLOW`; (2) an `ALLOW` entry that imports no theme code, or a `SHOP_FRAME` entry that
does not exist, fails ("remove it"); (3) tests are checked like source. Specifiers: `import … from`, `import '…'`,
`export … from`, `import(…)`, `vi.mock(…)`; `@/` and relative paths resolved to a file. Comment lines (`//`, `/*`, `*`)
skipped. Header's first lines `// Fails: …` (read by `npm run gates:list`). Exports `themeImportProblems(tree)` and
`readTree(root)` for the self-test; `--file <path>` checks one file as if it were in `src/`. Wired: `check:themes-imports`
in `package.json` and in `gates` after `check-layers.mjs`. Files: `scripts/check-themes-imports.mjs`,
`scripts/__tests__/check-themes-imports.test.ts`, `package.json`. Test first (`scripts/__tests__/check-themes-imports.test.ts`,
on the real tree with edits, as `check-packs.test.ts`): the real tree passes; planted `import { contrast } from
'@/domains/themes/contrast'` in a `src/domains/brand` file fails naming file:line; a relative `'../themes/site'`, an
`export { x } from '@/domains/themes/site'`, a bare `import '@/lib/themes/look'`, `await import('@/components/storefront/shell')`
and `vi.mock('@/lib/themes/page-look')` each fail; the same lines as comments pass; a non-theme file importing
`src/app/s/[host]/_frame.tsx` fails; a theme file, a shop-frame file and a seam file importing theme code pass; a
non-theme file importing the seam passes; a stale `ALLOW` entry fails. Verify: `npx vitest run scripts/__tests__/check-themes-imports.test.ts`
→ all pass; `node scripts/check-themes-imports.mjs` → `check:themes-imports: 0 new imports of theme code · ALLOW 44`;
`node scripts/check-themes-imports.mjs --file scripts/check-themes-imports.mjs` and `--file
docs/plans/2026-11-29-s7a-theme-shared-parts.md` → 0 findings (CLAUDE.md: a gate must not match its own documentation);
`npm run gates:list` shows its line. impact-reviewer on the diff.

**S7a·2 — Contrast → D1** (Sonnet). What: `git mv src/domains/themes/contrast.ts src/domains/brand/contrast.ts`; shim;
update `brand/check.ts`, `brand/seasons.ts`, `documents/paper.ts`. Test first: existing tests unchanged and passing
(`npx vitest run src/domains/brand src/domains/documents src/domains/themes`). Verify: gate `ALLOW 41`. impact-reviewer.

**S7a·3 — Font pairings → D2** (Sonnet). What: `PAIRINGS`, `Pairing`, `PAIRING_NAMES` to `src/domains/brand/pairings.ts`;
`themes/types.ts` re-exports them and imports `Pairing` as a type; update `brand/record.ts`, `brand.test.ts`. Existing
tests unchanged and passing (`npx vitest run src/domains/brand src/domains/themes`; `check:fonts` passes). Verify:
`ALLOW 39`. impact-reviewer.

**S7a·4 — The section library → D3 (`sections.ts`, `sections-facts.ts`)** (Sonnet). What: `git mv` both files to
`src/domains/sections/`; shims at both old paths (the facts shim stays zod-free, `check:layers` rule 5); `content/kinds.ts`
and `content-map.ts` take `SHOP_PATH` from `@/domains/sections/sections-facts`; `browser-halves.test.ts` names the
`sections/sections` pair; `scripts/check-words.mjs` `NOT` gains `'src/domains/sections/'` with the themes line's reason
(shopper-facing section words, moved unchanged). Move a theme test with it only when it then imports no theme code
(`section-search.test.ts`, `sections-snapshot.test.ts` with its `.snap` and `fixtures/stored-sections-v*.json`; the
gate decides). Existing tests unchanged and passing; the snapshot file byte-identical (`git diff --stat` shows a rename
at 100 %). Verify: `npx vitest run src/domains`; `node scripts/check-layers.mjs`; `node scripts/check-words.mjs`;
`ALLOW 39` (no file clears yet). impact-reviewer.

**S7a·5 — Menus → D4** (Sonnet). What: cut `MenuItem`, `Menus`, `MENU_LIMITS`, `menusOf`, `menuWarnings` out of
`themes/site-facts.ts` into `src/domains/content/menus-facts.ts`, and `item`, `depthOk`, `MenusSchema` out of
`themes/site.ts` into `src/domains/content/menus.ts`; both theme files re-export. Update `content/kinds.ts`,
`content/bar.ts`, `content-map.ts`, `content/_components/menus.tsx`, `content/page.tsx` (`menusOf`, `MenuItem`). Test
first: add the `['content/menus', menus, menusFacts]` pair to `browser-halves.test.ts`; it fails until the move.
Existing content and site tests unchanged and passing. If `check:words` now reads `menuWarnings`' sentences, add them to
`scripts/check-words.allow.json` as "moved unchanged (S7a)", never edit the words. Verify: `npx vitest run src/domains`;
`ALLOW 36`. impact-reviewer.

**S7a·6 — JSON bytes → D5** (Sonnet). What: `layerBytes`'s body to `src/domains/content/json-bytes.ts` as `jsonBytes`;
`themes/layer.ts` `import { jsonBytes as layerBytes }` and re-exports `layerBytes`; `content/kinds.ts` uses `jsonBytes`.
Test first: `src/domains/content/__tests__/json-bytes.test.ts` asserts `jsonBytes` equals today's `layerBytes` on a menu,
a Devanagari string and a nested object (the value a stored menu is capped by). Verify: `ALLOW 35`. impact-reviewer.

**S7a·7 — The page engine's design blocks → D3 (`blocks.ts`, `design-tree.ts`, `clean-images.ts`)** (Opus). What:
`git mv` the three files to `src/domains/sections/`; shims; `domains/pages/page.ts`, `templates.ts`, `pages.test.ts`
and `content/actions.ts` (`cleanFill`) import from `@/domains/sections/*`. `SectionOf<'design'>` is now non-theme, so
`prunePage`'s call to `pruneFill` is unchanged. `blocks.ts` keeps its trailing re-export of `design-tree`. Move
`blocks.test.ts`, `commerce-blocks.test.ts`, `clean-images.test.ts` with them where the gate allows. The customizer's
zod-free walk (`design-tree.ts`) stays zod-free (`check:layers`). Test first: existing tests unchanged and passing
(`npx vitest run src/domains/pages src/domains/sections src/domains/themes`); `resolvePage` in shop mode still never
yields a sample or an example (`pages.test.ts`). Verify: `ALLOW 32`; `npm run build`: About/FAQ page and customizer
rows unchanged; `npm run e2e -- --only pages,content,designs,look,shop-look`. impact-reviewer; speed-reviewer on the
build table.

**S7a·8 — Tables `shop_pages` and `videos` → D6** (Sonnet). What: move the `shopPages` and `PAGE_TEMPLATES` definitions
(with their doc comments) from `schema-themes.ts` to `schema-content.ts`, and `videos` to `schema-catalogue.ts` (drop
its import from `schema-themes`); no re-export from `schema-themes.ts` (drizzle-kit reads every schema file and must
see each table once). Update `content/actions.ts`, `lib/themes/pages.ts`, `queries/pages.ts`, `queries/content.ts`,
`video/process.ts`, `queries/videos.ts` (`videos` only), `design-video.int.test.ts`. No migration. Test first: existing
tests unchanged and passing. Verify: `npx drizzle-kit generate` → `No schema changes, nothing to migrate`;
`git status --short drizzle/` empty; `node scripts/check-tenant.mjs` passes (it reads every `schema*.ts`); `ALLOW 29`.
`verify:tenancy` is not needed (no `drizzle/` or policy change). impact-reviewer.

**S7a·9 — Content's page store → D7** (Sonnet). What: `git mv src/lib/themes/pages.ts src/lib/pages/pages.ts` and
`page-readiness.ts → src/lib/pages/readiness.ts` (no theme file imports them, so no shim); update `content/actions.ts`,
`content/page.tsx`, `queries/pages.ts`. Existing tests unchanged and passing. Verify: `ALLOW 27`;
`npm run e2e -- --only pages,content`. impact-reviewer.

**S7a·10 — The Look's loop videos → D8** (Sonnet). What: move `KEEP_PUBLISHES`, `referenced`, `SETTLED_MS`,
`releaseUnusedVideos`, `cleanVideos` (and their `UUID`) from `src/lib/queries/videos.ts` to `src/lib/themes/videos.ts`
(theme code: they read `shop_theme_revisions`), importing `ROW` and `removeVideo` from `queries/videos`; `console/look/actions.ts`
imports them from there; `design-video.int.test.ts` moves to `src/lib/themes/__tests__/`. Test first: the moved int
test unchanged and passing on the throwaway Postgres. Verify: `ALLOW 25`; `npm run e2e -- --only video,product-video`.
impact-reviewer.

**S7a·11 — The customizer's forms Content uses → D9** (Opus). What: `git mv` `controls.tsx` and `design-form.tsx` from
`src/app/(lookeditor)/console/look/customize/` to `src/components/designs/` (`'use client'` kept); shims at the old
paths; `FormCtx` (a type) to `src/components/designs/form-ctx.ts`, `section-form.tsx` re-exports it; `design-form.tsx`
loses its import of `LoopField` and takes an optional `Loop` component prop (rendered only where `c.video` allows the
design's loop, as today); `section-form.tsx` passes `Loop={LoopField}` (§ Deviations). `content/_components/pages.tsx`
imports `DesignForm`, `FormCtx`, `LibraryPhoto` from `@/components/designs/*`. The customizer still loads `DesignForm`
through `next/dynamic`; Content keeps its static import. Test first: existing tests unchanged and passing; the build
table: customizer within 0.2 kB of 149.2's measured value, Console › Content within 0.2 kB of before. Verify:
`ALLOW 24`; `npm run weight -- /console/content` and `-- /console/look/customize` (same files); `npm run e2e -- --only
pages,content,designs,look,signal`. impact-reviewer; speed-reviewer.

**S7a·12 — The shop's generic views off theme types → D10** (Sonnet). What: `Href` to `src/components/storefront/href.ts`
(`shell.tsx` re-exports it); `HomeView` out of `pages.tsx` into `src/components/storefront/home-view.tsx` (added to
`SHOP_FRAME`; `(shop)/page.tsx` and `preview-body.tsx` import it there); `CollectionView`'s `top` prop typed by
`CollectionTop` in `href.ts`, which `themes/types.ts`' `PageSettings.collectionTop` imports as a type (§ Deviations);
`card.tsx`, `product-stories.tsx`, `product-view.tsx`, `pages.tsx` import `Href` from `./href`. Test first: existing
tests unchanged and passing. Verify: `ALLOW 21`; `npm run e2e -- --only shop-look` 0 pixels. impact-reviewer.

**S7a·13 — The storefront loader's look block → D11** (Opus). What: move `LookEntry`, `coreLook`, `withdrawnList`,
`withdrawnNow`, `shopRevision`, `refreshThemeVersions`, `shopLookEntry`, `shopLook` from `src/lib/queries/storefront.ts`
to `src/lib/queries/shop-look.ts`, which imports `shopCached` and `Miss` from `storefront.ts` (storefront no longer
imports `shop-look`: no cycle). Cache names and tags unchanged (`look-v2`, `shop:<t>:look`, `sf-theme-withdrawn`, tag
`themes`, `['sf','revision',…]`), so no entry is orphaned by the deploy. `storefront.ts` drops the look re-exports and
its imports of `lib/themes/look` and `domains/themes/release`. Update `lib/themes/page-look.ts`, `theme-preview` page,
`admin/themes/actions.ts` (`refreshThemeVersions`), and, until the seam tasks, the `ALLOW`-listed `previewLook` and
`shopLook` importers (content page, settings page, both previews, both email files). Test first: existing tests
unchanged and passing (`look.int`, `look-p4.test.ts`). Verify: `ALLOW 20`; `npm run e2e -- --only shop-look,look,
themes-admin,themes-v4`. impact-reviewer; speed-reviewer (cache keys and tags read line by line).

**S7a·14 — The seam's look reads** (Sonnet). What: `src/lib/theme-seam/look.ts`: `lookReadFor(tenantId, wanted)`
(`Promise.all` of `previewLook` when wanted and `manifestsFor`, returned as an opaque `LookRead`), `LOOK_READ_FALLBACK`
(`{ live: null, src: codeSource }`, the settings page's fallback today), `settingsLookOf(read, shopSettings)` →
`{ vars, display }` (`resolveStored`, `schemeVars(…, 'paper')`, `displayFamily`), `menuOptionsOf(read, shop)` →
`{ tabsOn, splitHeader }`, `extrasSourceFor` (= `manifestsFor`, read before the transaction) and
`productExtrasOffered(tx, tenantId, src)` (= `extrasOffered`). The settings page and Content page put `lookReadFor` in
the slot their two reads held, in the same `Promise.all` (statements and order unchanged); `queries/catalogue.ts` uses the
extras pair. Test first: `src/lib/theme-seam/__tests__/look.test.ts`: `settingsLookOf` and `menuOptionsOf` return what
the inline code returned for Classic and for a Signal look (fixtures from `resolved-looks.test.ts`). Verify: `ALLOW 17`;
`npm run e2e -- --only neel-settings,content,neel-editor,signal,products-pr0`. impact-reviewer; speed-reviewer.

**S7a·15 — The seam's colours: emails, invoices, share cards** (Sonnet). What: `src/lib/theme-seam/colours.ts`:
`emailLookAccent(tenantId, shop)` (today's email path exactly: `shopLook(…).catch(() => null)` beside `manifestsFor`,
then `themeOf(…).schemes.paper.accent`), and `shopLookColours(shop)` → `{ accent, tint: { bg, text, sub } }` from
`shopTheme(shop)` (the documents and share-card path, cached once per request). `email/order-sender.ts`,
`email/preview.ts`, `documents/brand.ts`, `seo/share-image.ts` call them and keep `paperAccent`, `emailBrand`,
`accentOf` as today; `seo/card.ts` and `seo/icon.ts` take a `Tint` instead of `ResolvedTheme`; the og and icon routes
(shop frame) pass `theme.schemes.tint`. Test first: `card.test.ts` and `icon.test.ts` build a `Tint` fixture and keep
every assertion; `edit.int.test.ts` mocks `@/lib/theme-seam/colours` (`emailLookAccent: () => '#1C1917'`) and keeps its
assertions. Verify: `ALLOW 8`; `npm run e2e -- --only email,documents,seo,order-edit,brand`. impact-reviewer.

**S7a·16 — The seam's preview frame; Studio's preview off `preview-body`** (Opus). What: `src/lib/theme-seam/preview.tsx`
`previewFrame({ tenantId, shop, path, href, now, banner? })` → `{ frame, note }`: the reads both preview pages make today
(`previewLook`, `manifestsFor`, `previewContent` in one `Promise.all`; `previewCatalogue` only when the shell needs it),
`previewPage`, `ShopShell` with `shellContentOf`. `console/preview` and `studio-preview` keep their own gate
(`requireCapability('preview.read')`, `requireStudio` + `withStudio`), tenant, `BASE`, banner and metadata, and render
`frame`. `scripts/check-capabilities.mjs`: `PREVIEW_FILES` gains `src/lib/theme-seam/preview.tsx`; `PREVIEW_DATA` gains
`@/lib/theme-seam/preview` and `@/lib/queries/shop-look` (shopper read modules only; § Open questions 4). Test first:
existing tests unchanged and passing; `check:capabilities` passes. Verify: `ALLOW 6`; baselines `console-preview-desktop`
0 pixels; `npm run e2e -- --only shop-look,builders,studio,studio-agent,studio-pentest`. impact-reviewer;
security-reviewer reads the `check:capabilities` change.

**S7a·17 — Admin Today's theme source** (Sonnet). What: the `theme_new` source's body to `src/lib/theme-seam/today.ts`
`themeNewItems()` (reads `theme_versions` through `adminDb()`, as today); `lib/admin/today.ts` calls it. Test first:
existing tests unchanged and passing (`npx vitest run src/lib/admin src/domains/admin`, int on the throwaway Postgres).
Verify: `ALLOW 5`; `npm run e2e -- --only neel-admin,themes-admin`. impact-reviewer.

**S7a·18 — Tests that test theme code move into theme folders** (Sonnet). What: `sections-guard.test.ts` →
`src/components/storefront/sections/__tests__/`; `browser-halves.test.ts`' site and layer pairs →
`src/domains/themes/__tests__/browser-halves.test.ts`; the `sampleSetFor` assertion of `sells-today.test.ts` and
`add-a-pack.test.ts` → `src/lib/themes/__tests__/sample.test.ts` over the same `sells-today.rows.ts` rows (theme code
may import a non-theme fixture); `themes.int.test.ts` → `src/lib/themes/__tests__/admin-themes.int.test.ts`. The
vitest count of assertions is unchanged (compare `--reporter=verbose` before and after). Verify: `ALLOW 0`.
impact-reviewer.

**S7a·19 — Close** (Opus). What: the self-test gains `expect(ALLOW).toEqual([])` and the gate fails any entry from here
on; skills per § Practices; re-run every row of § Regression net and compare with S7a·0's logs (files, kB, pixels,
flows, test counts); mockup-parity n/a (no mockup); plan `Status: done`. Verify: the whole net green, 0 pixels,
`check:themes-imports: 0 new imports of theme code · ALLOW 0`. Reviews: architecture-reviewer, impact-reviewer and
speed-reviewer on the whole diff.

**Model split:** Opus 6 (S7a·1 the gate, ·7 the page engine, ·11 the forms, ·13 the look cache, ·16 the preview seam,
·19 close); Sonnet 14 (·0, ·2–·6, ·8–·10, ·12, ·14, ·15, ·17, ·18).

## Practices recorded in skills (landed in S7a·19, each with a version bump from what it reads then)
- `frata-architecture` SKILL.md § Layers — one bullet: "Theme code is fenced (`check:themes-imports`, S7a): nothing
  outside it imports `src/domains/themes`, `src/lib/themes`, the customizer, Look, Admin › Themes or the shop shell;
  it asks `src/lib/theme-seam/`, which answers in plain values and which S7b empties." Minor bump.
- `frata-architecture` `reference/modules-themes-sites.md` — the paths that moved: the section library, blocks, design
  tree and `cleanImages`/`cleanFill` in `src/domains/sections/`; menus in `src/domains/content/menus(-facts).ts`;
  `contrast` and `PAIRINGS` in `src/domains/brand/`; the look cache in `src/lib/queries/shop-look.ts`; the seam.
- `frata-architecture` `reference/catalogue-and-content.md` — `shop_pages` in `schema-content.ts`, `src/lib/pages/`;
  `videos` in `schema-catalogue.ts`.
- `frata-storefront-api` SKILL.md — `SHOP_PATH`'s home (`src/domains/sections/sections-facts.ts`). Patch bump.
- `frata-planning` § Theme blocks — the heading names `src/domains/sections` as the blocks' home. Patch bump.
- Every other skill line naming a moved path (grep for the old paths at S7a·19; `check:docs` fails a stale one).
- Testing practice (frata-architecture): a whole-file move from theme code leaves a one-line shim, never a copy.

## Repetitive work → agents and scripts
| Chore | Done by | Why |
|---|---|---|
| Finding every import of theme code (110 lines, 56 files, by hand today) | `check:themes-imports` (gate, S7a·1) | checkable; it also shrinks `ALLOW` task by task and fails a new import after S7a |
| Which flows a move touches | `npm run release:check` (`scripts/affected-flows.mjs`) | exists |
| Each task's callers, tests and debt | `impact-reviewer` | judgement, every task |
| Budgets after a client move (S7a·7, ·11, ·13, ·14) | `speed-reviewer` with `npm run weight` | judgement on chunks |

## Deviations (from "theme code changes only its imports")
| Where | What changes | Reason | Owner seen |
|---|---|---|---|
| `themes/site.ts`, `site-facts.ts`, `types.ts`, `layer.ts` | definitions cut out, re-exports added | a split move: the definition moves, the theme file re-exports it (no behaviour change) | no — with the plan |
| `(lookeditor)/…/section-form.tsx` | passes `Loop={LoopField}` to `DesignForm` (one line) | `LoopField` uploads through Look's own video actions; Content never offers a loop, so the form takes it as a prop rather than import theme code | no — with the plan |
| `themes/types.ts` | `PageSettings.collectionTop` typed by `CollectionTop` | one type, defined outside theme code | no — with the plan |
| `src/lib/themes/videos.ts`, `src/lib/themes/__tests__/` | theme code gains moved lines and tests | code that reads theme tables lives with theme code, so S7b deletes it with the folder | no — with the plan |
| Mockup | none | nothing a person sees changes; § Regression net proves it (0 pixels) | — |

## Open questions (for the reviewers; each with a recommendation)
1. **The seam as the one door** (`src/lib/theme-seam/`, 4 files) versus allowlisting each caller until S7b. Recommend
   the seam: callers depend on plain answers, and S7b changes one folder.
2. **The whole section library now** (`src/domains/sections/`, ahead of S4) versus cutting only `SHOP_PATH`, `Fill` and the
   design blocks out. Recommend whole files: no theme file is edited, and the spec already names this module.
3. **`contrast` in `src/domains/brand/`** versus a new `src/domains/colour/`. Recommend brand: Brand is the heir of the
   look's colours and documents already read Brand.
4. **`check:capabilities`' preview pin** gains `@/lib/theme-seam/preview` and `@/lib/queries/shop-look`. Both are shopper
   reads, but the pin exists for Builders (owner 2026-11-15): recommend `security-reviewer` reads S7a·16.
5. **Sample photos**: the About template's preview photos are `/themes/samples/*` (`src/domains/pages/templates.ts`), and
   Content's page photos sit in the Blob folder named `theme` (`acceptedBase(…, 'theme')`). Neither moves in S7a (no
   visible change); S7b must keep both, or move them with a data step. Recommend a line in S7b's plan.
6. **Reads of theme tables that are not imports** (`src/lib/catalogue/photos-in-use.ts:20`, `src/lib/db/platform.ts:194`
   `themeVersionRows`, `scripts/verify/tenancy.sql`, the `look` cache scope in `shopCached`, framing rules for
   `theme-preview` in `src/middleware.ts`, `next.config.ts`, `src/lib/security-headers.ts`): the gate cannot see them.
   Recommend S7b's list, not S7a.
7. **Shims**: eight one-line re-export files at old theme paths. Recommend them over editing every theme importer
   (56 theme files import one of the moved files); the gate treats them as theme code, so nothing outside can
   use them.

## Orchestrator's rulings (2026-11-29)
1. Yes: `src/lib/theme-seam/` is the one door non-theme code uses into theme code until S7b; the gate allows only it.
2. No: the section library moves into `src/domains/sections` in S4, not now.
3. `contrast` goes to a new pure `src/domains/colour/` (Brand and documents both use it).
4. Yes: `security-reviewer` reads S7a·16 (the preview pin) before it is built.
5. Yes: the `/themes/samples` photos and the `theme` Blob folder go on S7b's keep-list.
6. Yes: SQL reads of theme tables and the framing rules go on S7b's list.
7. Yes: one-line re-export files at the old theme paths are allowed; S7b deletes them.
