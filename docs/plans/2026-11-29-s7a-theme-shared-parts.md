# S7a · Move the shared parts out of theme code (refactor, no visible change)
Status: draft · Date: 2026-11-29 · Phase S7a of the Studio core roadmap · Built with: Sonnet for pure moves, Opus for the
page engine, the gate, the look cache, the preview seam and the close; Opus reviews
**Mockup:** none — refactor with no visible change (frata-planning "When this applies": a refactor across modules)
**Approved:** owner, 2026-11-29 (spec call 9: "shared parts out now"; call 14: start S7a now, without accounts)
**Review:** architecture-reviewer 3 blockers, 5 major and 4 minor fixed (review-s7a-arch), 2026-11-29
**Review:** security-reviewer 3 MED and 2 LOW fixed (review-s7a-sec), 2026-11-29
**Review:** impact-reviewer and speed-reviewer stood in for by architecture-reviewer (review-s7a-arch), 2026-11-29
**Review:** tenancy-auditor 3 MED and 3 LOW fixed (the `check:tenant` 6d change, S7a·13, and the admin-import fence, S7a·17; review-tenancy-s5a-s7a), 2026-11-29

Spec: [`docs/specs/2026-11-29-studio-core.md`](../specs/2026-11-29-studio-core.md) § Themes end (S7a now), § Phases (S7a:
no dependency, Sonnet, Opus review), § Design review (Modularity: `src/domains/sections` absorbs theme sections),
§ Reviews (theme coupling ~68 files, S7 split). ADR-0014 rule 5: no new theme work, so theme code changes only its
imports and re-exports, except the lines named in § Deviations. The section library stays in theme code until S4
(orchestrator's ruling 2): S7a moves only the design parts the page engine and Content use, and leaves section-only
helpers behind (§ S7a·7, § Deviations).

**Where it is built** (orchestrator's ruling, 2026-11-29; architecture review 4). In its own git worktree and branch
(`git worktree add ../frata-s7a -b claude/s7a-theme-parts main`), never in the shared checkout: C1b is being built there
with uncommitted `drizzle/` and `src/` files, and builds, e2e runs, `.next` and ports would collide. The worktree uses
its own e2e port and `.next`. **The ·0 baseline is recorded again after each merge of `main` into the branch** (a merge
moves the figures; a task compares with the latest baseline, and the commit that merges `main` says which logs it
replaced).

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
`src/components/storefront/product-view.tsx`. `src/components/storefront/home-view.tsx` joins the list in S7a·12, the task
that creates it (the gate fails a `SHOP_FRAME` entry that does not exist). The Look and Admin › Themes pages are theme
code already.

**The seam** (`SEAM`, a list of files: `src/lib/theme-seam/` (new) and `src/lib/admin/theme-today.ts` (new, S7a·17)):
the one door from non-theme code to a theme store's look. Each export answers in plain values (a hex, a boolean,
`{ vars, display }`, a rendered frame), never a theme type; it may import theme code. Anyone may import it, with two
limits the gate holds: `src/lib/theme-seam/preview.tsx` (it reads drafts) only from the two preview pages, and
`src/lib/admin/theme-today.ts` only where `check:tenant` lets `src/lib/admin` be imported (ADR-0007; it reads through
`adminDb()`, which `check:tenant:111` allows only under `src/lib/admin/`). Its bodies are what S7b rewrites (Brand
record, the shared starter), so S7b touches one folder and one file, not forty callers. Every file starts
`import 'server-only'`.

## Regression net (first; run on `main` before S7a·1 and again after every task that names it)
Before anything moves (S7a·0), and again after each merge of `main` (§ Where it is built), record each of these into
`/var/tmp/s7a/` (outside the repo):

| What | Command | Expected (before = after) |
|---|---|---|
| Gates and unit tests | `npm test 2>&1 \| tee /var/tmp/s7a/test-<task>.log` | every gate passes; vitest "Test Files N passed", the same N (± the files a task moves, never fewer tests) |
| Types | `npm run typecheck` | exit 0, no output |
| Int tests (real roles) | throwaway Postgres per `frata-verify` § A throwaway Postgres, then `INT_DB_HOST=localhost:54330 INT_DB_NAME=frata_proof npx vitest run src/lib` | the same pass count; covers `edit.int` (order emails' accent), `design-video.int` (Look loop videos), `themes.int` (Admin themes), `look.int` |
| No schema change | `npx drizzle-kit generate` in the worktree | `No schema changes, nothing to migrate`; `git status --short drizzle/` in the worktree prints nothing |
| Build and its size gates | `npm run build 2>&1 \| tee /var/tmp/s7a/build-<task>.log` (postbuild: `check-client-bundle`, `check-storefront-build`, `check-pdf-trace`) | passes; no row of `check-storefront-build`'s table or `scripts/lib/app-budget.mjs`'s pins grows more than 0.2 kB (Console › Content 157.6 pin, customizer `CUSTOMIZER_KB` 149.2, About/FAQ `TIGHT` 110.3, `BLOCK_CSS_KB` 1.0). A drop is expected where a task cuts a page's static graph (·11 cuts `section-form.tsx` out of Content's, ·12 takes `Sections` out of `pages.tsx`): it is recorded and that pin is lowered in the same task. Growth is a speed-reviewer finding, never a raised number |
| Page weight of the pages that change | `npm run weight -- /console/content`, `/console/look/customize`, `/console/settings/brand`, `/console/preview`, `/console/studio-preview`, `/s/kesar-studio/pages/about`, `/s/kesar-studio/checkout`, `/s/kesar-studio/products`, `/s/kesar-studio/bag` | no growth over 0.2 kB; a drop recorded and its pin lowered in the task |
| Screens with no pixel baseline | `node` with Playwright (the e2e setup's browser): screenshots of Console › Content (a page open), the customizer, About and Studio's preview at 390 and 1280 px into `/var/tmp/s7a/shots-<task>/` | 0 differing pixels against ·0's shots at ·11, ·12, ·16 and ·19 |
| Email and document colours | a script in the worktree's scratch (not committed) that renders the order email's HTML (`previewOrderEmail`) and an invoice's colours for Classic and Signal stores and writes their sha256 to `/var/tmp/s7a/hashes-<task>.txt` | the same hashes at ·15 and ·19 |
| The visual gate | `npm run e2e -- --only shop-look` (no `UPDATE_BASELINES`) | 0 differing pixels on all 20 baselines in `e2e/baselines/` (shop home, product, collection, all, policy, bag × phone/desktop; console home, orders, products, look, settings, preview; public site, login). A baseline that changes is a failed task, never a new baseline |
| Flows that render theme stores, Content, Brand, emails, invoices, Studio's preview, checkout | `npm run e2e -- --only shop-look,look,themes-admin,themes-three,themes-v4,signal,video,product-video,designs,pages,commerce,content,brand,documents,email,seo,storefront-api,neel-settings,neel-editor,products-pr0,order-edit,builders,studio,studio-agent,studio-pentest,neel-admin,ux,announcement,checkout,order-page,speed,security` | every flow green, the same steps; `90-ux` known list unchanged |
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

Destinations (pure modules under `src/domains` are held by `check:layers`):
- **D0** `src/domains/content/paths.ts` (zod-free) — `SHOP_PATH`, cut out of `themes/sections-facts.ts:16`; and
  `src/domains/content/path-schema.ts` — `shopPath` (`z.string().regex(SHOP_PATH)`), cut out of `themes/sections.ts:23`, the
  one zod wrapper. Both theme files re-export (orchestrator's ruling 1: the one home that content, designs, the API and
  S5a import; never a copy, never a looser `z.string()`).
- **D1** `src/domains/colour/contrast.ts` — the whole of `themes/contrast.ts` (S7a ruling 3: a new pure module; Brand and
  documents both use it).
- **D2** `src/domains/brand/pairings.ts` — `PAIRINGS`, `Pairing`, `PAIRING_NAMES` (out of `themes/types.ts`).
- **D3** `src/domains/designs/` — **the design parts only, split out of theme files** (S7a ruling 2: the section library
  stays in theme code until S4; architecture review 1). They move:
  - `designs.ts`: `DesignSchema`, `Design`, `DesignInput`, `LeafBlock`, `Block`, `BlockKind`, `RNode`, `resolveDesign`,
    `pruneFill`, `designsCheck` and the constants and helpers those need (cut from `themes/blocks.ts`);
  - `design-tree.ts`: the whole of `themes/design-tree.ts` (`git mv`; it imports types only);
  - `fill.ts`: `FillSchema` and `Fill` with their leaf schemas (`ImageSchema`/`ThemeImage`, `DesignBodySchema`,
    `AccordionItemSchema`, `SourceSchema`, `productHandle`, `collectionHandle`), `blockId`, `fillText`, and
    `DesignSectionSchema` with `DesignSection = z.infer<typeof DesignSectionSchema>` (cut from `themes/sections.ts`);
  - `fill-facts.ts` (zod-free): `BLOCK_ID`, `GRID_PIECES`, `MAX_TILES` (cut from `themes/sections-facts.ts`);
  - `clean-fill.ts`: `cleanFill` (cut from `themes/clean-images.ts`).
  These stay in theme code: `SectionSchema` and every other section schema, `designsForSave`, `designProblems`,
  `loopsOf`, `keepDesignVideo`, `cleanImages` (they parse all 13 sections: `blocks.ts:251,256`, `clean-images.ts:19`).
  `SectionOf<'design'>` in non-theme code becomes `DesignSection`; theme code keeps `SectionOf` and
  `SectionOf<'design'>` stays equal to `DesignSection` (a type test pins it). The rule for a name not listed: it moves
  when a moved definition or a non-theme importer needs it, else it stays; the gate and `npm run typecheck` decide, and
  each name moved is written in the task's commit message.
- **D4** `src/domains/content/menus-facts.ts` (zod-free: `MenuItem`, `Menus`, `MENU_LIMITS`, `menusOf`, `menuWarnings`) and
  `src/domains/content/menus.ts` (`MenusSchema` with `link: shopPath` from D0, re-exports the facts).
- **D5** `src/domains/content/json-bytes.ts` — `jsonBytes` (today `layerBytes`).
- **D6** `src/lib/db/schema-content.ts` gets `shopPages`, `PAGE_TEMPLATES`; `src/lib/db/schema-catalogue.ts` gets `videos`.
- **D7** `src/lib/pages/pages.ts`, `src/lib/pages/readiness.ts` — the whole of `lib/themes/pages.ts`, `page-readiness.ts`.
- **D8** `src/lib/themes/videos.ts` (theme code) — the Look's loop-video functions out of `src/lib/queries/videos.ts`.
- **D9** `src/components/designs/` — `controls.tsx`, `design-form.tsx` (whole), `form-ctx.ts` (the `FormCtx` type).
- **D10** `src/components/storefront/href.ts` (`Href`), `home-view.tsx` (`HomeView`), `CollectionTop` type.
- **D11** `src/lib/queries/shop-look.ts` (theme code) — the storefront loader's look block.
- **S** `src/lib/theme-seam/look.ts`, `colours.ts`, `preview.tsx`; `src/lib/admin/theme-today.ts`.

| Importer file:line | Uses | Destination · task |
|---|---|---|
| `src/domains/brand/check.ts:7` | `contrast`, `luminance` | D1 · 3 |
| `src/domains/brand/seasons.ts:8` | `contrast` | D1 · 3 |
| `src/domains/documents/paper.ts:9` | `contrast` | D1 · 3 |
| `src/domains/brand/record.ts:8` | `PAIRING_NAMES`, `PAIRINGS` | D2 · 4 |
| `src/domains/brand/__tests__/brand.test.ts:10` | `PAIRINGS` | D2 · 4 |
| `src/domains/content/kinds.ts:3,4,5` | `SHOP_PATH`; `MENU_LIMITS`, `MenusSchema`, `MenuItem`; `layerBytes` | D0 · 2; D4 · 5; D5 · 6 |
| `src/domains/storefront-api/2026-12/content-map.ts:15,17` | `MenuItem`; `SHOP_PATH` | D4 · 5; D0 · 2 |
| `src/domains/content/bar.ts:3` | `MenuItem` | D4 · 5 |
| `src/app/(console)/console/content/_components/menus.tsx:16` | `MENU_LIMITS`, `MenuItem` | D4 · 5 |
| `src/domains/pages/page.ts:3,4,5` | `pruneFill`, `resolveDesign`, `RNode`; `fillableOf`; `Fill`, `SectionOf` (→ `DesignSection`) | D3 split · 7 |
| `src/domains/pages/templates.ts:3,4` | `DesignSchema`, `Design`, `DesignInput`; `BLOCK_ID`, `FillSchema`, `blockId`, `Fill` | D3 split · 7 |
| `src/domains/pages/__tests__/pages.test.ts:2` | `designsCheck` | D3 split · 7 |
| `src/lib/db/schema-catalogue.ts:11` | `videos` | D6 · 8 |
| `src/lib/video/process.ts:5` | `videos` | D6 · 8 |
| `src/lib/queries/content.ts:8` | `shopPages` | D6 · 8 |
| `src/lib/queries/pages.ts:5,6` | `shopPages`; `canon`, `draftOf`, `targetOf`, `LivePage` | D6 · 8; D7 · 9 |
| `src/app/(console)/console/content/actions.ts:13,24,25,31` | `shopPages`; `canon`, `draftOf`, `fixedHandle`, `MAX_LIVE_BYTES`, `targetOf`; `contactReadiness`, `pageReadiness`; `cleanFill` | D6 · 8; D7 · 9; D3 split · 7 |
| `src/lib/queries/videos.ts:6` | `shopThemePublishes`, `shopThemeRevisions`, `videos` | D8 + D6 · 10, 8 |
| `src/lib/queries/__tests__/design-video.int.test.ts:18,20` | `lib/themes/look`, `videos` | moves to `src/lib/themes/__tests__/` · 10 |
| `src/app/(console)/console/content/_components/pages.tsx:15–19` | `Design`; `SectionOf` (→ `DesignSection`); `DesignForm`; `FormCtx`; `LibraryPhoto` | D3 split · 7; D9 · 11 |
| `src/components/storefront/card.tsx:8` | `Href` | D10 · 12 |
| `src/components/storefront/product-stories.tsx:11` | `Href` | D10 · 12 |
| `src/components/storefront/pages.tsx:7,8,10,15,17` | `classicFromSettings`; `ResolvedTheme`, `ThemeSettings`; `LookVideos`; `Sections`; `Href` | `HomeView` → D10 `home-view.tsx` (SHOP_FRAME); `CollectionTop`, `Href` → D10 · 12 |
| `src/components/storefront/product-view.tsx:10,13` | `ThemeSettings`; `Href` | SHOP_FRAME (stays) · 1; `Href` D10 · 12 |
| `src/lib/queries/storefront.ts:17,20,269,270,319` | `publishCandidates`, `revisionBody`, `UUID`; `liveFromEntry`, `withdrawnKeys`; `StoredLook`; `previewLook`, `previewRevision` | D11 · 13 (`refreshThemeVersions` stays) |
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
| `src/lib/admin/today.ts:13,16` | `themeVersions`, `codeSource` (Today's `theme_new` source) | S `src/lib/admin/theme-today.ts` `themeNewItems` · 17 |
| `src/components/storefront/__tests__/sections-guard.test.ts:2,3` | `Guarded`, `SectionCtx`; `SectionSchema` | moves to `src/components/storefront/sections/__tests__/` · 18 |
| `src/domains/__tests__/browser-halves.test.ts:6–11` | the `themes/sections`, `themes/site`, `themes/layer` pairs | `designs/fill` pair added (7); menus pair added (5); sections, site and layer pairs → `src/domains/themes/__tests__/browser-halves.test.ts` · 18 |
| `src/domains/catalogue/__tests__/sells-today.test.ts:5`, `src/lib/catalogue/__tests__/add-a-pack.test.ts:28` | `sampleSetFor` (a pack's theme sample set) | that one assertion moves to `src/lib/themes/__tests__/sample.test.ts`, reading the same rows · 18 (`sells-today.test.ts` is C1's pinned test: needs the C1b build's agreement first) |
| `src/lib/admin/__tests__/themes.int.test.ts:14,15,20,21,45` | `lib/admin/themes`, `lib/themes/look`, `shopThemePublishes` | moves to `src/lib/themes/__tests__/admin-themes.int.test.ts` · 18 |
| 13 shop-frame files (`src/app/s/[host]/…` above) | `ShopShell`, `shopTheme`, `shellPictures`, `LoopPlayer`, `PageView`, … | SHOP_FRAME: unchanged, listed in the gate · 1 |

## Tasks
Each task is one move, leaves the tree green, ends with `impact-reviewer` on its diff, and removes its files from the
gate's `ALLOW` (the gate fails an entry that no longer imports theme code, so the list can only shrink). **Whole-file
moves** are `git mv` plus a one-line shim at the old theme path (`export * from '<new path>'`), so theme code keeps
its imports and S7b deletes the shim with its folder (S7a ruling 7); non-theme importers point at the new path. A shim
for a `'use client'` file does **not** carry the directive (Next refuses `export *` across a client boundary; the shim
is a plain re-export the client file's importers resolve through). **Split moves** cut the definitions out and leave
`export { … } from '<new>'` (and an `import type` where the theme file still uses a name). Every task: `npm test`,
`npm run typecheck`, `node scripts/check-themes-imports.mjs` → `ALLOW <n>` as written. All of it in the S7a worktree
(§ Where it is built).

**Order with S5a** (orchestrator's ruling, 2026-11-29): S7a·1–2 run and merge first; then S5a·7 (which imports `SHOP_PATH`
from `@/domains/content/paths`); S7a·12 starts only after S5a·9 has merged and rebases onto S5a's policy view
(`pages.tsx`'s `PolicyView`, which both lanes change). Files both lanes touch, re-read at the task's start:
`pages.tsx` (·12), `content/kinds.ts` (·2, ·5, ·6), `content-map.ts` (·2, ·5), `policies/[page]/page.tsx` (shop frame);
with C1b: `settings/[section]/page.tsx` (·14) and `check-packs`.

**S7a·0 — Record the regression net** (Sonnet). What: create the worktree and branch (§ Where it is built); run every row
of § Regression net there on `main`; keep the logs, shots and hashes in `/var/tmp/s7a/`; write the vitest file count and
the build table into the task's commit message. Repeat after each merge of `main`. Files: none. Verify: the commands
above, all green; `e2e -- --only shop-look` 0 differing pixels. impact-reviewer: n/a (no diff).

**S7a·1 — The gate `check:themes-imports`** (Opus). What: `scripts/check-themes-imports.mjs` with the `THEME`,
`SHOP_FRAME` (without `home-view.tsx`, which ·12 adds) and `SEAM` lists above and `ALLOW` seeded with the 44 files of
§ Import map that are not shop frame (each with the task that removes it). Rules: (1) a file outside `THEME`,
`SHOP_FRAME` and `SEAM` may not import a `THEME` or `SHOP_FRAME` file unless it is in `ALLOW`; (2) an `ALLOW` entry that
imports no theme code, or a `SHOP_FRAME` entry that does not exist, fails ("remove it"); (3) tests are checked like
source; (4) `src/lib/theme-seam/preview.tsx` may be imported only by the two preview pages (`console/preview` and
`studio-preview`). Files scanned: `.ts`, `.tsx`, `.mjs` only. Specifiers: `import … from`, `import '…'`, `export … from`,
`import(…)`, `vi.mock(…)`, `vi.doMock(…)`, `vi.importActual(…)`; `@/` and relative paths resolved to a file. Comment lines
(`//`, `/*`, `*`) skipped. Header's first lines `// Fails: …` (read by `npm run gates:list`). Exports
`themeImportProblems(tree)` and `readTree(root)` for the self-test; `--file <path>` checks one file as if it were in
`src/`. Wired: `check:themes-imports` in `package.json` and in `gates` after `check-layers.mjs`. Files:
`scripts/check-themes-imports.mjs`, `scripts/__tests__/check-themes-imports.test.ts`, `package.json`. Test first
(`scripts/__tests__/check-themes-imports.test.ts`, on the real tree with edits, as `check-packs.test.ts`): the real tree
passes; a planted named import of `contrast` from the themes folder in a `src/domains/brand` file fails naming file:line;
a relative import of the themes `site` module, an `export … from` of it, a bare import of `lib/themes/look`, a dynamic
import of the shop shell, a `vi.mock`, a `vi.doMock` and a `vi.importActual` of `page-look` each fail; the same lines as
comments pass; a non-theme file importing `src/app/s/[host]/_frame.tsx` fails; a theme file, a shop-frame file and a seam
file importing theme code pass; a non-theme file importing the seam passes, except `preview.tsx` from a page other than
the two previews, which fails; a stale `ALLOW` entry fails; a `.md` file is not scanned. Verify: `npx vitest run
scripts/__tests__/check-themes-imports.test.ts` → all pass; `node scripts/check-themes-imports.mjs` →
`check:themes-imports: 0 new imports of theme code · ALLOW 44`; `node scripts/check-themes-imports.mjs --file
scripts/check-themes-imports.mjs` and `--file scripts/__tests__/check-themes-imports.test.ts` → 0 findings (CLAUDE.md: a
gate must not match its own documentation; the self-test builds its planted lines from parts so its own text never
matches); `npm run gates:list` shows its line. impact-reviewer on the diff.

**S7a·2 — `SHOP_PATH` → D0** (Sonnet). What: cut `SHOP_PATH` out of `themes/sections-facts.ts:16` into
`src/domains/content/paths.ts` (zod-free) and `shopPath` out of `themes/sections.ts:23` into
`src/domains/content/path-schema.ts`; `sections-facts.ts` and `sections.ts` re-export them (§ Deviations);
`content/kinds.ts` and `content-map.ts` import `SHOP_PATH` from `@/domains/content/paths`. S5a·7 imports from there next.
Test first: `src/domains/content/__tests__/paths.test.ts`: `SHOP_PATH` and `shopPath` refuse `javascript:alert(1)`,
`//evil.example`, `https://evil.example/x` and accept `/products/kurta`; existing tests unchanged and passing
(`npx vitest run src/domains`). Verify: `node scripts/check-layers.mjs` (`paths.ts` stays zod-free: `sections-facts.ts`
is a browser half that now imports it); `ALLOW 44` (no file clears yet). impact-reviewer.

**S7a·3 — Contrast → D1** (Sonnet). What: `git mv src/domains/themes/contrast.ts src/domains/colour/contrast.ts`; shim;
update `brand/check.ts`, `brand/seasons.ts`, `documents/paper.ts`. Test first: existing tests unchanged and passing
(`npx vitest run src/domains/brand src/domains/documents src/domains/colour src/domains/themes`). Verify: gate
`ALLOW 41`. impact-reviewer.

**S7a·4 — Font pairings → D2** (Sonnet). What: `PAIRINGS`, `Pairing`, `PAIRING_NAMES` to `src/domains/brand/pairings.ts`;
`themes/types.ts` re-exports them and imports `Pairing` as a type; update `brand/record.ts`, `brand.test.ts`. Existing
tests unchanged and passing (`npx vitest run src/domains/brand src/domains/themes`; `check:fonts` passes). Verify:
`ALLOW 39`. impact-reviewer.

**S7a·5 — Menus → D4** (Sonnet). What: cut `MenuItem`, `Menus`, `MENU_LIMITS`, `menusOf`, `menuWarnings` out of
`themes/site-facts.ts` into `src/domains/content/menus-facts.ts`, and `item`, `depthOk`, `MenusSchema` out of
`themes/site.ts` into `src/domains/content/menus.ts`, whose links stay `shopPath` from D0 (never a copy, never a looser
`z.string()`; security review MED 3); both theme files re-export. Update `content/kinds.ts`, `content/bar.ts`,
`content-map.ts`, `content/_components/menus.tsx`, `content/page.tsx` (`menusOf`, `MenuItem`). Test first: add the
`['content/menus', menus, menusFacts]` pair to `browser-halves.test.ts`; it fails until the move.
`src/domains/content/__tests__/kinds.test.ts`: `readMenu` (`kinds.ts:76`, the render-time guard) and `menuForSave` refuse
an item linking to `javascript:alert(1)`, `//evil.example` or `https://…`, and the 40/12/5/3 caps hold. Existing content
and site tests unchanged and passing. If `check:words` now reads `menuWarnings`' sentences, add them to
`scripts/check-words.allow.json` as "moved unchanged (S7a)", never edit the words. Verify: `npx vitest run src/domains`;
`ALLOW 36`. impact-reviewer.

**S7a·6 — JSON bytes → D5** (Sonnet). What: `layerBytes`'s body to `src/domains/content/json-bytes.ts` as `jsonBytes`;
`themes/layer.ts` `import { jsonBytes as layerBytes }` and re-exports `layerBytes`; `content/kinds.ts` uses `jsonBytes`.
Test first: `src/domains/content/__tests__/json-bytes.test.ts` asserts `jsonBytes` equals today's `layerBytes` on a menu,
a Devanagari string and a nested object (the value a stored menu is capped by). Verify: `ALLOW 35`. impact-reviewer.

**S7a·7 — The design parts → D3, by splitting theme files** (Opus). What: the split of § Import map D3. `git mv
themes/design-tree.ts src/domains/designs/design-tree.ts` with a shim; cut the listed definitions out of
`themes/blocks.ts`, `themes/sections.ts`, `themes/sections-facts.ts` and `themes/clean-images.ts` into
`src/domains/designs/{designs,fill,fill-facts,clean-fill}.ts`, each theme file re-exporting what it lost (so theme code
and the section library keep their imports; § Deviations). `SectionSchema` keeps `DesignSectionSchema` in its union by
importing it from `designs/fill.ts`; `cleanImages` calls `cleanFill` from `designs/clean-fill.ts`; `designsForSave`,
`designProblems`, `loopsOf`, `keepDesignVideo` stay in `blocks.ts` and import what moved. `domains/pages/page.ts`,
`templates.ts`, `pages.test.ts` and `content/actions.ts` (`cleanFill`) import from `@/domains/designs/*`; `page.ts` types
the page's design section as `DesignSection`. `browser-halves.test.ts` gains `['designs/fill', fill, fillFacts]`.
`scripts/check-layers.mjs` `BROWSER_HALF` gains `src/domains/designs/design-tree.ts` (the customizer's zod-free walk is
then held by the gate; today it is not, architecture review 10). Tests: `blocks.test.ts`, `commerce-blocks.test.ts` and
`clean-images.test.ts` cases that test only moved names move to `src/domains/designs/__tests__/` where the gate allows;
the rest stay. Test first: a type test `SectionOf<'design'>` equals `DesignSection`; existing tests unchanged and passing
(`npx vitest run src/domains/pages src/domains/designs src/domains/themes`), the section snapshots
(`sections-snapshot.test.ts` and its `.snap`) byte-identical; `resolvePage` in shop mode still never yields a sample or an
example (`pages.test.ts`). Verify: `ALLOW 32`; `node scripts/check-layers.mjs`; `node scripts/check-words.mjs` (moved
refusal sentences go to `check-words.allow.json` as "moved unchanged (S7a)"); `npm run build`: About/FAQ page and
customizer rows not grown; `npm run e2e -- --only pages,content,designs,look,shop-look`. impact-reviewer; speed-reviewer
on the build table.

**S7a·8 — Tables `shop_pages` and `videos` → D6** (Sonnet). What: move the `shopPages` and `PAGE_TEMPLATES` definitions
(with their doc comments) from `schema-themes.ts` to `schema-content.ts`, and `videos` to `schema-catalogue.ts` (drop
its import from `schema-themes`); no re-export from `schema-themes.ts` (drizzle-kit reads every schema file and must
see each table once). Update `content/actions.ts`, `lib/themes/pages.ts`, `queries/pages.ts`, `queries/content.ts`,
`video/process.ts`, `queries/videos.ts` (`videos` only), `design-video.int.test.ts`. No migration. Test first: existing
tests unchanged and passing. Verify, in the worktree: `npx drizzle-kit generate` → `No schema changes, nothing to
migrate`; `git status --short drizzle/` empty; `node scripts/check-tenant.mjs` passes (it reads every `schema*.ts`);
`ALLOW 29`. `verify:tenancy` is not needed (no `drizzle/` or policy change). impact-reviewer.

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
`src/app/(lookeditor)/console/look/customize/` to `src/components/designs/` (`'use client'` kept in the moved files; the
shims at the old paths are plain re-exports without the directive); `FormCtx` (a type) to
`src/components/designs/form-ctx.ts`, `section-form.tsx` re-exports it; the moved files import design types from
`@/domains/designs/*` (D3), never the section library; `design-form.tsx` loses its import of `LoopField` and takes an
optional `Loop` component prop (rendered only where `c.video` allows the design's loop, as today); `section-form.tsx`
passes `Loop={LoopField}` (§ Deviations). `content/_components/pages.tsx` imports `DesignForm`, `FormCtx`, `LibraryPhoto`
from `@/components/designs/*` and `DesignSection` from D3. The customizer still loads `DesignForm` through `next/dynamic`;
Content keeps its static import. Test first: existing tests unchanged and passing; the build table: customizer not grown
past 149.2's measured value + 0.2 kB; Console › Content expected to drop (`section-form.tsx`, 22 kB of source and its
`dynamic()` stubs, leave its static graph): the drop is recorded and the 157.6 pin lowered to the new figure in this
task. Verify: `ALLOW 24`; `npm run weight -- /console/content` and `-- /console/look/customize`; screenshots of Content
and the customizer equal ·0's; `npm run e2e -- --only pages,content,designs,look,signal`. impact-reviewer; speed-reviewer.

**S7a·12 — The shop's generic views off theme types → D10** (Sonnet). Starts after S5a·9 has merged and rebases onto its
`PolicyView` change (§ Order with S5a). What: `Href` to `src/components/storefront/href.ts` (`shell.tsx` re-exports it);
`HomeView` out of `pages.tsx` into `src/components/storefront/home-view.tsx`, added to `SHOP_FRAME` in this task;
`(shop)/page.tsx` and `preview-body.tsx` import it there; `CollectionView`'s `top` prop typed by `CollectionTop` in
`href.ts`, which `themes/types.ts`' `PageSettings.collectionTop` imports as a type (§ Deviations); `card.tsx`,
`product-stories.tsx`, `product-view.tsx`, `pages.tsx` import `Href` from `./href`. Test first: existing tests unchanged
and passing. Verify: `ALLOW 21`; `npm run e2e -- --only shop-look,pages,checkout` 0 pixels; `npm run weight` for
not-found, `/products` and the checkout layout (all reach `pages.tsx`): no growth; a drop is recorded and its pin
lowered. impact-reviewer.

**S7a·13 — The storefront loader's look block → D11** (Opus). What: move `LookEntry`, `coreLook`, `withdrawnList`,
`withdrawnNow`, `shopRevision`, `shopLookEntry`, `shopLook` from `src/lib/queries/storefront.ts` to
`src/lib/queries/shop-look.ts`, which imports `shopCached` from `storefront.ts` (storefront no
longer imports `shop-look`: no cycle). `Miss` is **not** exported: `class Miss extends Error {}` is declared again
in `shop-look.ts` (`instanceof` works on a class local to it), and storefront's own stays private, so the host lookup's
"never cache" sentinel is not exported from the module the preview pin admits. `refreshThemeVersions` (a global `revalidateTag('themes')`) **stays in
`storefront.ts`** and out of `shop-look.ts` (security review LOW: the preview pin below admits the whole `shop-look`
module, so nothing a Builder-reachable render imports may purge every shop's look). Cache names and tags unchanged
(`look-v2`, `shop:<t>:look`, `sf-theme-withdrawn`, tag `themes`, `['sf','revision',…]`), so no entry is orphaned by the
deploy. **`check:tenant` 6d** (`scripts/check-tenant.mjs:170`, "one cache helper") fails on `withdrawnList` and
`shopRevision`, which call `unstable_cache` directly: the rule allows **exactly two `unstable_cache` calls in `src/lib/queries/shop-look.ts`**, pinned by key and tag, under a
comment saying it is theme code S7b deletes with this entry: one with key `['sf-theme-withdrawn']`, tag `themes` and a
body that reads only `themeVersionRows()` (`withdrawnList`: one platform list, no tenant, as today); the other with key
`['sf', 'revision', tenantId, …]` and first tag `` `shop:${tenantId}` `` (`shopRevision`: tenant in key and tags). A third
call, or one of these with another key, fails; S7b deletes the entry. The rule is exported as a pure
`cacheRuleFailures(file, text)` from `scripts/check-tenant.mjs` (as check-actions exports `exactExportProblems`), with
`scripts/__tests__/check-tenant-6d.test.ts`: `storefront.ts` and `shop-look.ts` pass as they are; a planted
`unstable_cache` in `src/lib/queries/pages.ts` fails; a third one in `shop-look.ts` fails; one keyed
`['sf','revision',revisionId]` (no tenant) fails. `tenancy-auditor`
reads the 6d change before this task is built. **`check:capabilities`**: the "both previews" now import
`@/lib/queries/shop-look`, so `PREVIEW_DATA` gains it in this task (not ·16), with its comment and this plan's security
review as the sign-off (else the commit hook stops ·13). The comments are rewritten: `shop-look.ts:7` ("uncached; the shop's cached look is in storefront.ts, the one home of
cached loaders") and `storefront.ts:41` ("The one cache wrapper (check:tenant 6d)"). `export type { StoredLook }` may stay
in `storefront.ts`; a value re-export (`:319`) would bring back the cycle. `storefront.ts` drops the look re-exports and its imports of
`lib/themes/look` and `domains/themes/release`. Update `lib/themes/page-look.ts`, `theme-preview` page,
`admin/themes/actions.ts` (still `refreshThemeVersions` from `storefront.ts`), and, until the seam tasks, the
`ALLOW`-listed `previewLook` and `shopLook` importers (content page, settings page, both previews, both email files).
Test first: existing tests unchanged and passing (`look.int`, `look-p4.test.ts`); the 6d self-test above (check-tenant had
none): an `unstable_cache` in any other `src/lib/queries/` file still fails. Verify: `ALLOW 20`; `node scripts/check-tenant.mjs`;
`node scripts/check-capabilities.mjs`; `npm run e2e -- --only shop-look,look,themes-admin,themes-v4`. impact-reviewer;
speed-reviewer (cache keys and tags read line by line); tenancy-auditor; security-reviewer (the pin entry).

**S7a·14 — The seam's look reads** (Sonnet). What: `src/lib/theme-seam/look.ts`: `lookReadFor(tenantId, wanted)`
(`Promise.all` of `previewLook` when wanted and `manifestsFor`, returned as an opaque `LookRead`), `LOOK_READ_FALLBACK`
(`{ live: null, src: codeSource }`, the settings page's fallback today), `settingsLookOf(read, shopSettings)` →
`{ vars, display }` (`resolveStored`, `schemeVars(…, 'paper')`, `displayFamily`), `menuOptionsOf(read, shop)` →
`{ tabsOn, splitHeader }`, `extrasSourceFor` (= `manifestsFor`, read before the transaction) and
`productExtrasOffered(tx, tenantId, src)` (= `extrasOffered`). The settings page (rebased onto C1b's change to it) and
Content page put `lookReadFor` in the slot their two reads held, in the same `Promise.all` (statements and order
unchanged; the settings page's `previewLook` import is on line 15); `queries/catalogue.ts` uses the extras pair. Test
first: `src/lib/theme-seam/__tests__/look.test.ts`: `settingsLookOf` and `menuOptionsOf` return what the inline code
returned for Classic and for a Signal look (fixtures from `resolved-looks.test.ts`). Verify: `ALLOW 17`;
`npm run e2e -- --only neel-settings,content,neel-editor,signal,products-pr0`. impact-reviewer; speed-reviewer.

**S7a·15 — The seam's colours: emails, invoices, share cards** (Sonnet). What: `src/lib/theme-seam/colours.ts`:
`emailLookAccent(tenantId, shop)` (today's email path exactly: `shopLook(…).catch(() => null)` beside `manifestsFor`,
then `themeOf(…).schemes.paper.accent`), and `shopLookColours(shop)` → `{ accent, tint: { bg, text, sub } }` from
`shopTheme(shop)` (the documents and share-card path, cached once per request). `email/order-sender.ts`,
`email/preview.ts`, `documents/brand.ts`, `seo/share-image.ts` call them and keep `paperAccent`, `emailBrand`,
`accentOf` as today; `seo/card.ts` and `seo/icon.ts` take a `Tint` instead of `ResolvedTheme`; the og and icon routes
(shop frame) pass `theme.schemes.tint`. Test first: `src/lib/theme-seam/__tests__/colours.test.ts`: `emailLookAccent` and
`shopLookColours` give today's values for a Classic and a Signal store (the int test mocks the seam, so this is the only
test of how the accent is worked out); `card.test.ts` and `icon.test.ts` build a `Tint` fixture and keep every
assertion; `edit.int.test.ts` mocks `@/lib/theme-seam/colours` (`emailLookAccent: () => '#1C1917'`) and keeps its
assertions. Verify: `ALLOW 8`; the email and invoice hashes equal ·0's; `npm run e2e -- --only
email,documents,seo,order-edit,brand`. impact-reviewer.

**S7a·16 — The seam's preview frame; Studio's preview through the seam** (Opus). What: `src/lib/theme-seam/preview.tsx`
`previewFrame({ tenantId, shop, path, href, now, banner? })` → `{ frame, note }`: it takes a tenant id only, never a
`StudioOk` or an `Actor`; the reads both preview pages make today (`previewLook`, `manifestsFor`, `previewContent` in
one `Promise.all`; `previewCatalogue` only when the shell needs it), `previewPage`, `ShopShell` with `shellContentOf`.
`console/preview` and `studio-preview` keep their own gate (`requireCapability('preview.read')`, `requireStudio` +
`withStudio`), tenant, `BASE`, banner and metadata, and render `frame`; **Studio's DB binding check
(`studio-preview/page.tsx:37`, `withStudio(...)` → 404) stays first, before `previewShop`/`previewFrame`**, and
`previewTenantOf` stays in the console page only. Studio's preview still renders `preview-body` through the seam: that is
how this plan reads the spec's "off preview-body" (the page no longer imports it; the seam does). Only the two preview
pages may import `preview.tsx` (gate rule 4, S7a·1). `scripts/check-capabilities.mjs` (security review MED 1):
`PREVIEW_FILES` gains `src/lib/theme-seam/preview.tsx`; `PREVIEW_DATA` gains `@/lib/theme-seam/preview` (shop-look joined
at ·13); the pin's matcher (`check-capabilities.mjs:85`, today only `from '@/lib/…'`) resolves relative specifiers to
`@/…` before the `PREVIEW_DATA` test and also reads `export … from` lines. Test first: `check-capabilities`' self-test: a
seam file importing `./today` (or `./look`) fails, an `export { x } from '@/lib/queries/orders'` in a preview file fails;
existing tests unchanged and passing; `check:capabilities` passes. Verify: `ALLOW 6`; baselines `console-preview-desktop`
0 pixels; Studio's preview screenshots equal ·0's; `npm run e2e -- --only shop-look,builders,studio,studio-agent,studio-pentest`.
impact-reviewer; security-reviewer reads the `check:capabilities` change before it is built (S7a ruling 4).

**S7a·17 — Admin Today's theme source** (Sonnet). What: the `theme_new` source's body to `src/lib/admin/theme-today.ts`
`themeNewItems(staff: StaffOk)` (frata-architecture § Admin: `src/lib/admin` functions take `StaffOk`; called only from
`READERS.theme_new`, after the `TODAY_SOURCES` role filter; `theme_versions` is platform data, so this is clarity, not a
leak; reads `theme_versions` through `adminDb()`, as today; inside `src/lib/admin/` so `check:tenant:111`
holds and `check:tenant:114` keeps it Admin-only; `import 'server-only'`); it is in the gate's `SEAM` list, so it may
import theme code; `lib/admin/today.ts` calls it. **The admin-import fence catches dynamic `import()`**: `ADMIN_LIB` and `ADMIN_DB`
(`scripts/check-tenant.mjs:54-55`) match only `from '…'` today, so a dynamic `import('@/lib/admin/theme-today')` passes;
they match `(?:from\s+|import\(\s*)` as `DATA_MODULE` (`:70`) does. Self-test: a dynamic import of
`@/lib/admin/theme-today` from `src/app/(console)/` fails. Test first: existing tests unchanged and passing (`npx vitest run
src/lib/admin src/domains/admin`, int on the throwaway Postgres). Verify: `ALLOW 5`; `node scripts/check-tenant.mjs`;
`npm run e2e -- --only neel-admin,themes-admin`. impact-reviewer.

**S7a·18 — Tests that test theme code move into theme folders** (Sonnet). What: `sections-guard.test.ts` →
`src/components/storefront/sections/__tests__/`; `browser-halves.test.ts`' sections, site and layer pairs →
`src/domains/themes/__tests__/browser-halves.test.ts`; the `sampleSetFor` assertion of `sells-today.test.ts` and
`add-a-pack.test.ts` → `src/lib/themes/__tests__/sample.test.ts` over the same `sells-today.rows.ts` rows (theme code
may import a non-theme fixture); `themes.int.test.ts` → `src/lib/themes/__tests__/admin-themes.int.test.ts`. **The edit
of `sells-today.test.ts` needs the C1b build's agreement first**: it is C1's characterization test, marked "unchanged
afterwards" (C1 plan line 29), and C1b is being built now (orchestrator's ruling 10; not otherwise changed here). The
vitest count of assertions is unchanged (compare `--reporter=verbose` before and after). Verify: `ALLOW 0`.
impact-reviewer.

**S7a·19 — Close** (Opus). What: the self-test gains `expect(ALLOW).toEqual([])` and the gate fails any entry from here
on; skills per § Practices; re-run every row of § Regression net and compare with the latest ·0 logs (files, kB, pixels,
shots, hashes, flows, test counts); mockup-parity n/a (no mockup); plan `Status: done`. Verify: the whole net green, 0
pixels, `check:themes-imports: 0 new imports of theme code · ALLOW 0`. Reviews: architecture-reviewer, impact-reviewer
and speed-reviewer on the whole diff.

**Model split:** Opus 6 (S7a·1 the gate, ·7 the design split, ·11 the forms, ·13 the look cache, ·16 the preview seam,
·19 close); Sonnet 14 (·0, ·2–·6, ·8–·10, ·12, ·14, ·15, ·17, ·18).

## Practices recorded in skills (landed in S7a·19, each with a version bump from what it reads then)
- `frata-architecture` SKILL.md § Layers — one bullet: "Theme code is fenced (`check:themes-imports`, S7a): nothing
  outside it imports `src/domains/themes`, `src/lib/themes`, the customizer, Look, Admin › Themes or the shop shell;
  it asks `src/lib/theme-seam/`, which answers in plain values and which S7b empties." Minor bump.
- `frata-architecture` `reference/modules-themes-sites.md` — the paths that moved: the design parts (`DesignSchema`,
  `resolveDesign`, `pruneFill`, `designsCheck`, the design tree, `FillSchema`, `cleanFill`) in `src/domains/designs/`, the
  section library still in `src/domains/themes/` until S4; `SHOP_PATH` and `shopPath` in
  `src/domains/content/paths.ts` and `path-schema.ts`; menus in `src/domains/content/menus(-facts).ts`; `contrast` in
  `src/domains/colour/`; `PAIRINGS` in `src/domains/brand/`; the look cache in `src/lib/queries/shop-look.ts`; the seam
  (`src/lib/theme-seam/` and `src/lib/admin/theme-today.ts`).
- `frata-architecture` `reference/catalogue-and-content.md` — `shop_pages` in `schema-content.ts`, `src/lib/pages/`;
  `videos` in `schema-catalogue.ts`.
- `frata-storefront-api` SKILL.md — `SHOP_PATH`'s home (`src/domains/content/paths.ts`). Patch bump.
- `frata-planning` § Theme blocks — the heading names `src/domains/designs` as the design blocks' home (sections follow
  in S4). Patch bump.
- Every other skill line naming a moved path (grep for the old paths at S7a·19; `check:docs` fails a stale one).
- Testing practice (frata-architecture): a whole-file move from theme code leaves a one-line shim, never a copy; a shim
  of a `'use client'` file carries no directive; a size pin that a move lowers is lowered in the same task, never left
  slack.
- `frata-verify`: a refactor lane that shares a checkout with another build runs in its own git worktree and records its
  baseline again after each merge of `main`. Patch bump.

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
| `themes/sections-facts.ts`, `themes/sections.ts` (S7a·2) | `SHOP_PATH` and `shopPath` cut out, re-exported from `src/domains/content/paths.ts` and `path-schema.ts` | ruling 1: one home content, designs, the API and S5a import; the section library keeps its names | no — with the plan |
| `themes/blocks.ts` (S7a·7) | `DesignSchema`, its types, `resolveDesign`, `pruneFill`, `designsCheck` cut out to `src/domains/designs/designs.ts`; `designsForSave`, `designProblems`, `loopsOf`, `keepDesignVideo` stay and import them | ruling 2 keeps the section library in theme code until S4; the page engine needs only the design parts (architecture review 1) | no — with the plan |
| `themes/sections.ts`, `themes/sections-facts.ts` (S7a·7) | `FillSchema` with its leaf schemas, `blockId`, `fillText`, `DesignSectionSchema` cut to `designs/fill.ts`; `BLOCK_ID`, `GRID_PIECES`, `MAX_TILES` to `designs/fill-facts.ts`; `SectionSchema`'s union imports `DesignSectionSchema` back | same; `SectionOf<'design'>` equals `DesignSection` (a type test) | no — with the plan |
| `themes/sections-facts.ts`, `themes/sections.ts` (S7a·7, impact review) | `ALL_SECTION_SCHEMES` and `SectionScheme`, `MAX_DESIGNS_PER_PAGE` (to `designs/fill-facts.ts`) and the field builders `sectionFields` (to `designs/fill.ts`) also moved, because `FillSchema` and the design section need them; both theme files re-export or import them back | the rule for a name not listed: it moves when a moved definition needs it | no — with the plan |
| `themes/sections-facts.ts` (S7a·11) | `ALL_PRODUCT_LAYOUTS` and `ProductLayout`, `PROMISES`, `VIDEO_KEYS` and `VideoKey` cut to `designs/fill-facts.ts` and re-exported | `FormCtx` (`components/designs/form-ctx.ts`) names them, and a file outside theme code may not import the section library; the rule for a name not listed | no — with the plan |
| `themes/clean-images.ts` (S7a·7) | `cleanFill` cut to `designs/clean-fill.ts`; `cleanImages` stays and calls it | same; Content's pages and the look's designs keep one photo rule | no — with the plan |
| `themes/design-tree.ts` (S7a·7) | `git mv` to `designs/design-tree.ts`, shim left | whole file, imports types only | no — with the plan |
| `(lookeditor)/…/section-form.tsx` | passes `Loop={LoopField}` to `DesignForm` (one line) | `LoopField` uploads through Look's own video actions; Content never offers a loop, so the form takes it as a prop rather than import theme code | no — with the plan |
| `themes/types.ts` | `PageSettings.collectionTop` typed by `CollectionTop` | one type, defined outside theme code | no — with the plan |
| `src/lib/themes/videos.ts`, `src/lib/themes/__tests__/` | theme code gains moved lines and tests | code that reads theme tables lives with theme code, so S7b deletes it with the folder | no — with the plan |
| `src/lib/queries/videos.ts` (S7a·10) | exports `ROW` and `UUID`, which `src/lib/themes/videos.ts` imports | one definition of each, rather than a second `UUID` in the moved file | no — with the plan |
| `scripts/check-tenant.mjs` 6d (S7a·13) | `src/lib/queries/shop-look.ts` may call `unstable_cache` | the look loaders move out of `storefront.ts` with their caches; tenancy-auditor reads it; S7b deletes the file and the entry | no — with the plan |
| `/console/look/customize` first load (S7a·11) | +0.4 kB, over the 0.2 kB tolerance; `CUSTOMIZER_KB` 149.2 unchanged | no module added: `section-form.tsx` and `controls.tsx` now sit in two chunks instead of one shared with Content, and gzip compresses them a little worse apart; Content fell 4.6 kB in the same task. Accepted by the orchestrator 2026-11-29; a chunk-splitting change in next.config is out of scope | no — with the plan |
| Mockup | none | nothing a person sees changes; § Regression net proves it (0 pixels) | — |

## Open questions (for the reviewers; each with a recommendation)
1. **The seam as the one door** (`src/lib/theme-seam/`, 4 files) versus allowlisting each caller until S7b. Recommend
   the seam: callers depend on plain answers, and S7b changes one folder.
2. **The whole section library now** (`src/domains/sections/`, ahead of S4) versus cutting only `SHOP_PATH`, `Fill` and the
   design blocks out. Ruled: the cut (ruling 2), built as the split in D3 and S7a·7.
3. **`contrast` in `src/domains/brand/`** versus a new `src/domains/colour/`. Ruled: `src/domains/colour/` (ruling 3).
4. **`check:capabilities`' preview pin** gains `@/lib/theme-seam/preview` and `@/lib/queries/shop-look`. Both are shopper
   reads, but the pin exists for Builders (owner 2026-11-15): recommend `security-reviewer` reads S7a·16.
5. **Sample photos**: the About template's preview photos are `/themes/samples/*` (`src/domains/pages/templates.ts`), and
   Content's page photos sit in the Blob folder named `theme` (`acceptedBase(…, 'theme')`). Neither moves in S7a (no
   visible change); S7b must keep both, or move them with a data step. Recommend a line in S7b's plan.
6. **Reads of theme tables that are not imports** (`src/lib/catalogue/photos-in-use.ts:20`, `src/lib/db/platform.ts:194`
   `themeVersionRows`, `scripts/verify/tenancy.sql`, the `look` cache scope in `shopCached`, framing rules for
   `theme-preview` in `src/middleware.ts`, `next.config.ts`, `src/lib/security-headers.ts`): the gate cannot see them.
   Recommend S7b's list, not S7a.
7. **Shims**: one-line re-export files at old theme paths (whole-file moves: `contrast.ts`, `design-tree.ts`,
   `controls.tsx`, `design-form.tsx`; the rest are re-export lines in split files). Recommend them over editing every theme importer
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

## Rulings on folding the reviews (orchestrator, 2026-11-29)
8. `SHOP_PATH`'s new home is `src/domains/content/paths.ts`, created by S7a·2 (`shopPath`, its one zod wrapper, in
   `path-schema.ts` beside it). S7a·1–2 run first, then S5a·7, then S7a·12 rebases onto S5a's policy view.
9. Ruling 2 stands and is built by the split the architecture review describes: the design parts move to
   `src/domains/designs/`, section-only helpers stay in theme code (§ Deviations rows; `ALLOW` recounted).
10. S7a builds in its own git worktree and branch; the ·0 baseline is recorded again after each merge of `main`.
11. S7a·18's edit of C1's pinned `sells-today.test.ts` needs the C1b build's agreement first.

## Build log
Each task's figures against the latest ·0 baseline. Logs, shots and hashes in `/var/tmp/s7a/` (outside the repo).

**S7a·0 — baseline** (2026-11-29, worktree branch `worktree-agent-a4a46b96ee16acecd` at `81accaf4`, the plan's commit on
`claude/wizardly-tesla-3sv2gw`: C1b·3b and earlier, not yet `ace080d5`; re-record after merging it).
- `npm test`: every gate clean; vitest **Test Files 322 passed | 78 skipped (400)**, **Tests 2514 passed | 288 skipped
  (2802)** (`test-0.log`). `npm run typecheck`: exit 0.
- Int tests (`src/lib`, own throwaway Postgres on :54350 with `max_connections = 500`; 100 runs out of slots):
  **Test Files 2 failed | 141 passed | 1 skipped (144)**, **Tests 10 failed | 604 passed | 2 skipped (616)**
  (`int-0.log`). The 10 are `imports.int` (5) and `import-rules.int` (5), all `[importChunk] Error`: already failing at the
  baseline, not theme code; compared as "the same 10" in later tasks. `verify:tenancy` passed (`tenancy-0.log`).
- `npx drizzle-kit generate`: `No schema changes, nothing to migrate`; `git status --short drizzle/` empty.
- `npm run build` passed (`build-0.log`); check:client-bundle clean; check:storefront-build clean, closest:
  checkout 118.5/120 kB (own 17.33/17.9), pages/[handle] 109.0/110.3 kB (own 7.82/8.4), partner/studio 132.2/133.4 kB;
  check:pdf-trace clean.
- `npm run weight` (gzipped first-load script, `weight-0.log`): /console/content 155.5 kB · /console/look/customize
  147.6 · /console/settings/brand 149.3 · /console/preview 148.4 · /console/studio-preview 128.1 · /s/…/pages/about
  109.0 · /s/…/checkout 118.5 · /s/…/products 109.0 · /s/…/bag 112.7.
- e2e, the regression net's 32 flows (`e2e-0.log`, `e2e-0-out/`; the stack on its own Postgres through `E2E_ADMIN_URL`,
  :54350, so the shared :54340 cluster is untouched; the app and fake ports are the fixed `PORTS`, so no other e2e run
  may overlap): **244 steps passed, 3 failed, all failing at the baseline**: `shop-look` › the console preview matches
  its baseline (`console-preview-desktop`, 6257 px: the console nav gained Customers and Analytics since the baseline
  was drawn; a failed step ends its flow, so the next step's 7 console, public-site and login baselines are not reached);
  `neel-settings` › O1·5 Pickup PIN code (waits for "Jaipur, Rajasthan"); `brand` › a theme shop keeps Look … Brand
  takes Look's place (a 15 s wait). The 12 shop baselines (6 pages × phone, desktop): 0 px. `ux` known list unchanged.
- Screens with no pixel baseline (`shots-0/`, by `/var/tmp/s7a/s7a-shots.mjs` on a fresh seeded stack, no build: Content
  with a page open, the customizer on Classic's draft, a page in the console preview, each at 390 and 1280 px; compare
  with `compare-shots.cjs`): a second run gave 0 px on all six. Studio's preview is not in the set (it needs Studio's
  staff and partner fixture): ·16 adds it, shot before its change.
- Email and document colours (`hashes-0.txt`, by `zz-s7a-hash.int.test.ts`, run from `/var/tmp/s7a/`, never committed;
  the clock fixed at 2026-11-29T06:30Z): the six order emails' preview and the documents' brand for the seeded Classic
  store (accent `#8A3B1F`); the same hashes from `81accaf4`'s tree and from S7a·4's. No Signal store in the seed: ·15
  publishes one before its change and hashes it then.

| Task | Commit | Vitest files · tests | Typecheck | ALLOW | Other |
|---|---|---|---|---|---|
| ·1 the gate | `c6f10fa6` | 323 · 2524 passed | 0 | 44 | `--file` on the gate and its test: 0 findings; a planted import fails |
| ·2 `SHOP_PATH` | `0d9d8027` | 324 · 2526 | 0 | 44 | check:layers follows `paths.ts` through `sections-facts.ts` (a planted zod import fails) |
| ·3 contrast | `b22e937a` | 324 · 2526 | 0 | 41 | |
| ·4 pairings | `1ec89680` | 324 · 2526 | 0 | 39 | build at ·4: storefront-build clean, no page grew (settings and Studio preview −0.1 kB); email and document hashes = ·0's |
| ·7 design parts | `d58e9c6a` | 329 · 2545 | 0 | 32 | build: storefront-build clean; against a build of ·6's tree, Content 154.6 → 154.3 (pin 157.6 → 156.3, measured + 2), customizer 148.0 → 147.7, settings 149.7 → 149.5; the rest = ·4's; section snapshots unchanged; check:layers holds `designs/design-tree.ts` (a planted zod import fails); e2e pages, content, designs, look, shop-look: 27 passed, 1 failed (`console-preview-desktop` 6257 px, as at ·0) |
| ·7b impact follow-ups | `8d3e47b6` | 330 · 2550 | 0 | 32 | |
| ·8 tables | `abf92e65` | 330 · 2550 | 0 | 29 | |
| ·9 page store | `79e57726` | 330 · 2550 | 0 | 27 | |
| ·10 loop videos | `49f02d5e` | 330 · 2550 | 0 | 25 | |
| ·11 design forms | `325f5560` | 330 · 2550 | 0 | 24 | build against ·10's tree: Content 154.3 → 149.7 (pin 156.3 → 151.7, measured + 2); customizer 147.6 → 148.0 (+0.4, over the 0.2 tolerance: `section-form.tsx` left the 11.1 kB chunk Content shared and joined the customizer's page chunk, now 17.5 + 6.5 kB where it was 12.5 + 11.1; the same modules, gzipped in two files; `CUSTOMIZER_KB` 149.2 unchanged, a speed-reviewer finding); the other seven pages unchanged; shots of Content, the customizer and the preview: 0 px against ·0's; e2e pages, content, designs, look, signal, video, shop-look: 37 passed, 1 failed (`console-preview-desktop` 6257 px, as at ·0) |
| ·13 look block | this commit | 334 · 2656 (S5a·1–2 merged since ·11; +1 file, the 6d self-test) | 0 | 23 (·12 waits on S5a·9: its 3 entries stay; 20 once ·12 lands) | storefront.ts imports no theme code (its `export type { StoredLook }` dropped too, since the gate counts type imports; `page-look.ts` takes it from `shop-look.ts`); cache names, keys, tags and revalidates unchanged, moved line for line; 6d as `cacheRuleFailures` (9 self-test cases; check-tenant reports only when run, so the test can import it); `PREVIEW_DATA` gains `@/lib/queries/shop-look`; int `src/lib` on a fresh database: the same 10 `[importChunk]` failures as ·0 plus `plan-change.int` and `order-risk.int` (1 each), which fail the same on `c0c35c05` without this change (clock-dependent); `look.int`, `edit.int`, `design-video.int`, `themes.int` pass; build: storefront-build clean, every weighed page = ·11's (customizer 148.0 → 147.9), no pin moves; shots of Content, the customizer and the preview: 0 px against ·0's; e2e shop-look, look, themes-admin, themes-three, themes-v4: 30 passed, 1 failed (`shop-policy-phone` 390×963 vs 937: S5a·2's legal lines in the footer; fails the same on `c0c35c05`; all 20 shop-look screens rendered from this tree and from `c0c35c05` match at 0 px); themes-v4 needs themes-three before it (themes-admin withdraws Bazaar) |
| ·13b review fixes | `b284c303` | 335 · 2661 | 0 | 23 | 6d pins the revision cache whole (body, key, both tags; 5 more self-test cases) and bans `revalidateTag(` in shop-look.ts; `cacheRuleFailures` and `callArgs` moved to `scripts/lib/cache-rule.mjs`, check-tenant reports unconditionally (a planted failure exits 1 through a symlinked path); `shopperRead` takes shop-look; the preview pin takes only the named `previewLook` (planted `previewRevision` fails); speed tests (`shop-look-cost.test.ts`: one entry, one withTenant, the withdrawn list once a request; `look-p4`: no action file imports shop-look or page-look) |
| ·14 seam look reads | this commit | 336 · 2665 (+1 file, `theme-seam/__tests__/look.test.ts`, 4 tests) | 0 | 20 (·12 still waits: 3 above the plan's 17) | `lookReadFor`, `LOOK_READ_FALLBACK`, `settingsLookOf`, `menuOptionsOf`, `extrasSourceFor`, `productExtrasOffered` in `src/lib/theme-seam/look.ts`; settings page, Content page and `queries/catalogue.ts` leave ALLOW; build clean; weights: Content 149.7, customizer 148.0 (+0.1 on ·13), settings 149.5 (+0.1), preview 148.4, Studio preview 128.1, about 109.0, checkout 118.5, products 109.0, bag 112.7 (none over 0.2); shots of Content, the customizer and the preview, 390 and 1280: 0 px against ·0's; e2e shop-look, neel-settings, content, neel-editor, signal, products-pr0: 28 passed, 1 failed (`shop-policy-phone`, the known S5a·2 height; the flow ends there, so its later baselines were not reached) |
| ·15 seam colours | this commit | 337 · 2669 (+1 file, `theme-seam/__tests__/colours.test.ts`, 4 tests) | 0 | 11 (·12 still waits: 3 above the plan's 8) | `emailLookAccent`, `shopLookColours`, `Tint` in `src/lib/theme-seam/colours.ts`; order-sender, email preview, documents brand and share-image call them; `card.ts` and `icon.ts` take a `Tint` (the og and icon routes and the shop layout pass `theme.schemes.tint`); `edit.int` mocks the seam. Hashes (`hashes-15.txt`, `hashes-15-signal.txt`): all six order emails and the invoice brand equal ·14's tree (`767d7700`) for Classic (`#8A3B1F`) and for a published Signal 1.5.0 chilli look (`#B8321C`; `hashes-15base-signal.txt`); against ·0 five of six Classic emails equal, `cancelled` differs, and it differs the same on ·14's tree (S5a words merged since ·0), so not this task. Build clean; weights = ·14's (Content 149.7, customizer 147.9, settings 149.5, preview 148.4, Studio preview 128.1, about 109.0, checkout 118.5, products 109.0, bag 112.7); shots: 0 px against ·0's; e2e shop-look, email, documents, seo, order-edit, brand: 49 passed, 2 failed, both failing the same on ·14's tree (`shop-policy-phone` 963 vs 937; `seo` S1·7 share dialog's QR image) |
| ·16 seam preview frame | this commit | 341 · 2697 (+1 file, `scripts/__tests__/check-capabilities-preview.test.ts`, 6 tests; S5a·2b–4 merged since ·15) | 0 | 9 (·12 still waits: 3 above the plan's 6) | `previewFrame` in `src/lib/theme-seam/preview.tsx` (tenant id only; the three reads in one `Promise.all`, `previewCatalogue` only when the shell needs it, `previewPage`, `ShopShell`); `banner` is a function of the note (`(note) => ReactNode`), since the console's banner shows the note and the note is known only inside the frame. Both preview pages keep their door, tenant, `BASE`, metadata and banner; Studio's `withStudio` binding check stays first. The preview pin moved to `scripts/lib/preview-pin.mjs` (pure `previewImportProblems`, so check-capabilities reports unconditionally, as 6d does): `PREVIEW_FILES` gains `preview.tsx`, `PREVIEW_DATA` gains `@/lib/theme-seam/preview`; relative specifiers resolve to `@/…` and `export … from` is read (planted `./look` in `preview.tsx` and `export … from '@/lib/queries/orders'` in the console page each fail the gate). **Hashes re-recorded** as the new email baseline (`hashes-15r.txt`, a fresh seeded database): equal to `hashes-15.txt` and to the base tree (`30c5af0b`, `hashes-15r-base.txt`); `cancelled` now reads `d23d688d…` (S5a·2b's words), replacing ·0's for ·19. Build clean; weights against a build of `30c5af0b`: Content 149.8 → 149.7, customizer 148.0, settings 149.7 → 149.8 (+0.1), preview 148.4, Studio preview 128.1, about 109.0, checkout 118.5, products 109.0, bag 112.7 (no growth over 0.2, no pin moves); shots (`shots-16/`, script `s7a-shots-16.mjs` adds Studio's preview, home and `/products`, 390 and 1280, on a fixed test store): the six ·0 shots 0 px against ·0's, all ten 0 px against `30c5af0b`'s (`shots-16base/`); e2e shop-look, builders, studio, studio-agent, studio-pentest: 56 passed, 1 failed (`console-preview-desktop` 6257 px, as at ·0; `shop-policy-phone` passes since S5a·2b) |
| ·17 Admin Today's theme source | this commit | 343 · 2703 (+2 files: `scripts/__tests__/check-tenant-admin-fence.test.ts` 4 tests, `src/lib/admin/__tests__/theme-today.test.ts` 2 tests) | 0 | 8 (·12 still waits: 3 above the plan's 5) | `themeNewItems(staff: StaffOk)` in `src/lib/admin/theme-today.ts` (the body moved line for line; `import 'server-only'`; reads `theme_versions` through `adminDb()`); `READERS.theme_new` in `today.ts` calls it; `today.ts` no longer imports theme code. The admin-import fence is `adminFenceFailures` in `scripts/lib/admin-fence.mjs` (check-tenant reports it unconditionally, as 6d does): `ADMIN_DB` and `ADMIN_LIB` match `(?:from\s+\|import\(\s*)`; self-test: a dynamic `import('@/lib/admin/theme-today')` from `src/app/(console)/` fails, as does one of `@/lib/db/admin` outside `src/lib/admin`. `SEAM` already lists the file; `check:tenant` keeps it Admin-only (111, and the fence above). `check:tenant` clean, `check:themes-imports` clean. Int `src/lib/admin` on a fresh throwaway Postgres (:54371, `max_connections = 500`): 8 files, 36 tests passed (the int files commit rows, so a second run on the same database fails: recreate it). e2e neel-admin, themes-admin: 8 passed, 0 failed |
| ·18 tests into theme folders | this commit | 344 · 2723 (+1 file, `src/domains/themes/__tests__/browser-halves.test.ts`; +20 tests: the 54 tests of the five files compared with `--reporter=verbose` before and after (`verbose-18-before.txt`, `verbose-18-after.txt`): every earlier test is still there, in the same files or its new one; `sample.test.ts` gains 19 rows + 1 for the `sampleSetFor` assertions) | 0 | 3 (the plan's 0 plus the 3 of ·12, which is skipped: ·12 waits on S5a·9) | `sections-guard.test.ts` → `src/components/storefront/sections/__tests__/` (import path only); `browser-halves.test.ts`' sections, site and layer pairs → `src/domains/themes/__tests__/browser-halves.test.ts` (the other pairs stay); `sampleSetFor` assertions of `sells-today.test.ts` and `add-a-pack.test.ts` → `src/lib/themes/__tests__/sample.test.ts` over `sells-today.rows.ts`'s `TODAY`, each `expect(sampleSetFor(…)…)` line byte for byte (both source files lose only that line and its import; an unused tuple name is renamed `_sample` or skipped in the destructuring, since `noUnusedParameters` is on); `themes.int.test.ts` → `src/lib/themes/__tests__/admin-themes.int.test.ts` (`'../themes'` → `'@/lib/admin/themes'`; `git mv`, history kept). **C1b's agreement (orchestrator, 2026-11-29):** C1b is built and released; the orchestrator agrees to the edit of C1's pinned `sells-today.test.ts` on C1's behalf, provided every assertion in it is kept byte for byte: kept (the one moved line is the `sampleSetFor` assertion, now in `sample.test.ts`). Int `src/lib/admin` + `src/lib/themes` on a fresh throwaway Postgres: 15 files, 78 tests passed. `check:themes-imports`: ALLOW 3 (the three entries of S7a·12) |
