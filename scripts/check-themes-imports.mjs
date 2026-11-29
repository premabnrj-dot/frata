#!/usr/bin/env node
// Fails: a file outside theme code, the shop frame and the seam importing theme code (unless ALLOW names it), an ALLOW entry that no longer imports theme code, a SHOP_FRAME entry that does not exist, or the seam's preview imported by a page other than the two previews.
//
// check:themes-imports — theme code is fenced (plan docs/plans/2026-11-29-s7a-theme-shared-parts.md, S7a·1; ADR-0014).
// S7b deletes themes by deleting folders, which works only when nothing outside theme code imports it. Rules:
//   1  a file outside THEME, SHOP_FRAME and SEAM may not import a THEME or SHOP_FRAME file unless ALLOW names it
//   2  an ALLOW entry that imports no theme code, or a SHOP_FRAME entry that does not exist, fails: remove it (the list
//      only shrinks, task by task, to empty at S7a·19)
//   3  tests are checked like source
//   4  src/lib/theme-seam/preview.tsx (it reads drafts) may be imported only by the two preview pages
// Scanned: src/**/*.{ts,tsx,mjs}. Read: static imports and re-exports, bare imports, dynamic imports, and vitest's
// mock, doMock and importActual. The alias and relative paths are resolved to a file. Comment lines are skipped, so
// this header never trips the gate.
// =============================================================================
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, posix, relative } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Theme code: a folder ends in '/', anything else is one file. S7b deletes all of it. */
export const THEME = [
  'src/domains/themes/',
  'src/lib/themes/',
  'src/app/(lookeditor)/',
  'src/app/(lookpreview)/console/theme-preview/',
  'src/app/(console)/console/look/',
  'src/app/(admin)/admin/themes/',
  'src/components/storefront/sections/',
  'src/components/storefront/blocks/',
  'src/components/storefront/shop-pages/',
  'src/components/storefront/shell.tsx',
  'src/components/storefront/headers.tsx',
  'src/components/storefront/footers.tsx',
  'src/components/storefront/nav.tsx',
  'src/components/storefront/icon.tsx',
  'src/components/storefront/preview-body.tsx',
  'src/lib/db/schema-themes.ts',
  'src/lib/queries/look.ts',
  'src/lib/queries/shop-look.ts',
  'src/lib/admin/themes.ts',
]

/** Theme code's own users: the shop frame for theme stores. They may import theme code; S7b deletes or rewrites each. */
export const SHOP_FRAME = [
  'src/app/s/[host]/_frame.tsx',
  'src/app/s/[host]/layout.tsx',
  'src/app/s/[host]/(shop)/layout.tsx',
  'src/app/s/[host]/(checkout)/layout.tsx',
  'src/app/s/[host]/(order)/layout.tsx',
  'src/app/s/[host]/policies/[page]/page.tsx',
  'src/app/s/[host]/(shop)/page.tsx',
  'src/app/s/[host]/(shop)/products/[handle]/page.tsx',
  'src/app/s/[host]/(shop)/collections/[handle]/page.tsx',
  'src/app/s/[host]/(shop)/collections/[handle]/page/[n]/page.tsx',
  'src/app/s/[host]/(shop)/pages/[handle]/page.tsx',
  'src/app/s/[host]/og/[...card]/route.ts',
  'src/app/s/[host]/icon/[...icon]/route.tsx',
  'src/components/storefront/product-view.tsx',
]

/** The one door from other code to a theme store's look: plain answers, never a theme type. Anyone may import it. */
export const SEAM = ['src/lib/theme-seam/', 'src/lib/admin/theme-today.ts']

/** Rule 4: the seam's preview frame reads drafts, so only the two preview pages import it. */
export const PREVIEW_SEAM = 'src/lib/theme-seam/preview.tsx'
export const PREVIEW_PAGES = [
  'src/app/(console)/console/preview/[[...path]]/page.tsx',
  'src/app/(lookpreview)/console/studio-preview/[[...path]]/page.tsx',
]

/** Files that still import theme code, each with the S7a task that moves it off. Only ever shrinks. */
export const ALLOW = [
  ['src/domains/brand/check.ts', 'S7a·3 contrast'],
  ['src/domains/brand/seasons.ts', 'S7a·3 contrast'],
  ['src/domains/documents/paper.ts', 'S7a·3 contrast'],
  ['src/domains/brand/record.ts', 'S7a·4 pairings'],
  ['src/domains/brand/__tests__/brand.test.ts', 'S7a·4 pairings'],
  ['src/domains/content/kinds.ts', 'S7a·2, ·5, ·6 paths, menus, json bytes'],
  ['src/domains/storefront-api/2026-12/content-map.ts', 'S7a·2, ·5 paths, menus'],
  ['src/domains/content/bar.ts', 'S7a·5 menus'],
  ['src/app/(console)/console/content/_components/menus.tsx', 'S7a·5 menus'],
  ['src/domains/pages/page.ts', 'S7a·7 design parts'],
  ['src/domains/pages/templates.ts', 'S7a·7 design parts'],
  ['src/domains/pages/__tests__/pages.test.ts', 'S7a·7 design parts'],
  ['src/lib/db/schema-catalogue.ts', 'S7a·8 videos table'],
  ['src/lib/video/process.ts', 'S7a·8 videos table'],
  ['src/lib/queries/content.ts', 'S7a·8 shop_pages table'],
  ['src/lib/queries/pages.ts', 'S7a·8, ·9 shop_pages table, page store'],
  ['src/app/(console)/console/content/actions.ts', 'S7a·7, ·8, ·9 cleanFill, shop_pages, page store'],
  ['src/lib/queries/videos.ts', 'S7a·8, ·10 videos table, loop videos'],
  ['src/lib/queries/__tests__/design-video.int.test.ts', 'S7a·10 moves to src/lib/themes/__tests__/'],
  ['src/app/(console)/console/content/_components/pages.tsx', 'S7a·7, ·11 design types, design forms'],
  ['src/components/storefront/card.tsx', 'S7a·12 Href'],
  ['src/components/storefront/product-stories.tsx', 'S7a·12 Href'],
  ['src/components/storefront/pages.tsx', 'S7a·12 HomeView, CollectionTop, Href'],
  ['src/lib/queries/storefront.ts', 'S7a·13 look block to shop-look'],
  ['src/app/(console)/console/settings/[section]/page.tsx', 'S7a·14 seam look reads'],
  ['src/app/(console)/console/content/page.tsx', 'S7a·5, ·9, ·14 menus, page store, seam look reads'],
  ['src/lib/queries/catalogue.ts', 'S7a·14 seam extras'],
  ['src/lib/email/order-sender.ts', 'S7a·15 seam colours'],
  ['src/lib/email/preview.ts', 'S7a·15 seam colours'],
  ['src/lib/documents/brand.ts', 'S7a·15 seam colours'],
  ['src/lib/seo/share-image.ts', 'S7a·15 seam colours'],
  ['src/lib/seo/card.ts', 'S7a·15 Tint'],
  ['src/lib/seo/icon.ts', 'S7a·15 Tint'],
  ['src/lib/seo/__tests__/card.test.ts', 'S7a·15 Tint fixture'],
  ['src/lib/seo/__tests__/icon.test.ts', 'S7a·15 Tint fixture'],
  ['src/lib/orders/__tests__/edit.int.test.ts', 'S7a·15 mock the seam'],
  ['src/app/(console)/console/preview/[[...path]]/page.tsx', 'S7a·16 seam preview'],
  ['src/app/(lookpreview)/console/studio-preview/[[...path]]/page.tsx', 'S7a·16 seam preview'],
  ['src/lib/admin/today.ts', 'S7a·17 theme-today'],
  ['src/components/storefront/__tests__/sections-guard.test.ts', 'S7a·18 moves into sections/__tests__/'],
  ['src/domains/__tests__/browser-halves.test.ts', 'S7a·18 theme pairs to themes/__tests__/'],
  ['src/domains/catalogue/__tests__/sells-today.test.ts', 'S7a·18 sampleSetFor (C1b agrees first)'],
  ['src/lib/catalogue/__tests__/add-a-pack.test.ts', 'S7a·18 sampleSetFor'],
  ['src/lib/admin/__tests__/themes.int.test.ts', 'S7a·18 moves to src/lib/themes/__tests__/'],
]

const SCANNED = /\.(ts|tsx|mjs)$/
const isComment = (line) => /^\s*(\/\/|\/\*|\*)/.test(line)
const under = (file, list) => list.some((p) => (p.endsWith('/') ? file.startsWith(p) : file === p))
export const isTheme = (file) => under(file, THEME)
export const isFrame = (file) => SHOP_FRAME.includes(file)
export const isSeam = (file) => under(file, SEAM)
const fenced = (file) => isTheme(file) || isFrame(file)

/** Every module a line names: from-clauses, bare imports, import(), vi.mock/doMock/importActual. */
const SPECIFIERS = [
  /\bfrom\s*(['"])([^'"]+)\1/g,
  /^\s*import\s*(['"])([^'"]+)\1/g,
  /\bimport\s*\(\s*(['"])([^'"]+)\1/g,
  /\bvi\s*\.\s*(?:mock|doMock|importActual)\s*(?:<[^>]*>)?\s*\(\s*(['"])([^'"]+)\1/g,
]
export function specifiers(line) {
  const out = new Set()
  for (const re of SPECIFIERS) for (const m of line.matchAll(re)) out.add(m[2])
  return [...out]
}

const EXTS = ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx', '/index.mjs']
/** A specifier as the repo-relative file it names, or null for a package. */
export function resolve(spec, fromFile, files) {
  let base
  if (spec.startsWith('@/')) base = `src/${spec.slice(2)}`
  else if (spec.startsWith('./') || spec.startsWith('../')) base = posix.normalize(posix.join(posix.dirname(fromFile), spec))
  else return null
  for (const e of EXTS) if (files.has(base + e)) return base + e
  return base // unresolved (a file that is gone, an asset): judged by its path
}
const fencedPath = (p) => fenced(p) || THEME.some((t) => !t.endsWith('/') && t.replace(/\.[a-z]+$/, '') === p) ||
  SHOP_FRAME.some((t) => t.replace(/\.[a-z]+$/, '') === p)

/** @param {{ src: Record<string, string> }} tree — every scanned file under src/, by repo-relative path */
export function themeImportProblems(tree) {
  const files = new Set(Object.keys(tree.src))
  const allowed = new Map(ALLOW.map(([f, why]) => [f, why]))
  const out = []
  const importsTheme = new Set()
  for (const [file, text] of Object.entries(tree.src)) {
    if (!SCANNED.test(file)) continue
    const lines = text.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (isComment(line)) continue
      for (const spec of specifiers(line)) {
        const target = resolve(spec, file, files)
        if (!target) continue
        if ((target === PREVIEW_SEAM || target === PREVIEW_SEAM.replace(/\.tsx$/, '')) && !PREVIEW_PAGES.includes(file)) {
          out.push(`${file}:${i + 1}  imports ${spec} — the seam's preview reads drafts: only the two preview pages may import it`)
        }
        if (!fencedPath(target) || fenced(file) || isSeam(file)) continue
        importsTheme.add(file)
        if (!allowed.has(file)) out.push(`${file}:${i + 1}  imports ${spec} — theme code (S7b deletes it): ask src/lib/theme-seam/ instead`)
      }
    }
  }
  for (const [file] of ALLOW) {
    if (!importsTheme.has(file)) out.push(`${file}  is in ALLOW but imports no theme code — remove it (scripts/check-themes-imports.mjs)`)
  }
  for (const file of SHOP_FRAME) {
    if (!files.has(file)) out.push(`${file}  is in SHOP_FRAME but does not exist — remove it (scripts/check-themes-imports.mjs)`)
  }
  return out
}

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (SCANNED.test(f)) out.push(p)
  }
  return out
}

/** The tree as the gate reads it, from the disk at `root`. */
export function readTree(root) {
  return { src: Object.fromEntries(walk(join(root, 'src')).map((p) => [relative(root, p).split('\\').join('/'), readFileSync(p, 'utf8')])) }
}

function main() {
  const root = process.cwd()
  const at = process.argv.indexOf('--file')
  if (at > 0) {
    // One file, as if it were outside theme code under src/: its own imports only (a gate must not match its own text).
    const file = relative(root, process.argv[at + 1] ?? '').split('\\').join('/')
    if (!existsSync(join(root, file))) { console.error(`check:themes-imports — no such file: ${file}`); process.exit(2) }
    const tree = readTree(root)
    const one = { src: { ...tree.src, [file]: readFileSync(join(root, file), 'utf8') } }
    const problems = themeImportProblems(one).filter((p) => p.startsWith(`${file}:`))
    if (problems.length) { for (const p of problems) console.error(`  ${p}`); process.exit(1) }
    console.log(`check:themes-imports — ${file}: 0 findings`)
    return
  }
  const problems = themeImportProblems(readTree(root))
  if (problems.length) {
    console.error(`check:themes-imports — ${problems.length} problem(s):`)
    for (const p of problems) console.error(`  ${p}`)
    process.exit(1)
  }
  console.log(`check:themes-imports: 0 new imports of theme code · ALLOW ${ALLOW.length}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
