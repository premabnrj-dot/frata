// check:capabilities' preview pin, as a pure function (scripts/check-capabilities.mjs reports it,
// scripts/__tests__/check-capabilities-preview.test.ts imports it). It lives here so check-capabilities reports
// unconditionally, as check-tenant's 6d does (scripts/lib/cache-rule.mjs).
import { posix } from 'node:path'

/** The store preview runs as frata_app for a Builder (owner 2026-11-15, question 5): its data imports are pinned to the
 *  shopper read modules, so a new import there (lanes A and B change this path) is a decision, not a drift. */
// + V3b K7: Studio's preview admits a Builder through requireStudio and runs the same shopper read path with Studio's store.
// + S7a·16: the seam's preview frame, which both pages now render (the reads they made move into it).
export const PREVIEW_FILES = [
  'src/app/(console)/console/preview/[[...path]]/page.tsx',
  'src/components/storefront/preview-body.tsx',
  'src/app/(lookpreview)/console/studio-preview/[[...path]]/page.tsx',
  'src/lib/theme-seam/preview.tsx',
]
// '@/lib/queries/content' (lane B, V1): previewContent reads site_content only — the bars, menus and Contact line
// shoppers see; no shopper, order or cost column.
// '@/lib/queries/shop-look' (S7a·13, the plan's security review as sign-off): the shop's look block moved out of
// storefront.ts; previewLook reads the live look's revision body and the platform's withdrawn versions only — no
// shopper, order or cost column. The pinned files import only the named previewLook from it (checked below), and
// check:tenant 6d keeps revalidateTag out of the module. (refreshThemeVersions stays in storefront.ts, which is itself
// admitted above, so a purge is as reachable from a preview as it was before; this pin does not claim otherwise.)
// '@/lib/theme-seam/preview' (S7a·16, the plan's security review as sign-off): the frame the two pages render; it is
// itself a pinned file, so what it reads is held here too. Its siblings in the seam are not admitted.
export const PREVIEW_DATA = new Set([
  '@/lib/queries/storefront', '@/lib/queries/shop-look', '@/lib/queries/pages', '@/lib/queries/content', '@/lib/queries/videos',
  '@/lib/themes/manifests', '@/lib/themes/page-look', '@/lib/themes/sample', '@/lib/auth/require-capability', '@/lib/db/actor',
  '@/lib/studio/with-studio', '@/lib/theme-seam/preview',
])

/** A file's code with comment lines blanked and trailing comments cut (the gate never matches its own text). */
export const code = (text) => text.split('\n').map((l) => (/^\s*(\/\/|\*|\/\*)/.test(l) ? '' : l.replace(/\s\/\/.*$/, ''))).join('\n')

/** A specifier as the alias path it names: a relative one resolved against the file, an extension or /index dropped. */
export function aliasOf(spec, file) {
  let p = spec
  if (spec.startsWith('./') || spec.startsWith('../')) {
    const abs = posix.normalize(posix.join(posix.dirname(file), spec))
    if (!abs.startsWith('src/')) return spec
    p = `@/${abs.slice(4)}`
  }
  return p.replace(/\.(tsx?|mjs|js)$/, '').replace(/\/index$/, '')
}

// `import … from '…'` and `export … from '…'`: the clause between holds no `=`, `;`, parenthesis or quote, so a match
// never runs from an `export const` into a later statement.
const FROM = /^(import|export)\s+(type\s+)?([^;='"()]*?)\s*from\s*['"]([^'"]+)['"]/gm

/** The pin's findings for one file (`text` is its source); a file outside PREVIEW_FILES has none. */
export function previewImportProblems(file, text) {
  if (!PREVIEW_FILES.includes(file)) return []
  const out = []
  for (const m of code(text).matchAll(FROM)) {
    if (m[2]) continue
    const from = aliasOf(m[4], file)
    if (!from.startsWith('@/lib/')) continue
    if (!PREVIEW_DATA.has(from)) out.push(`${file}  preview: ${m[1]}s ${from} — a Builder sees this page as frata_app; read only through the shopper read modules`)
    // shop-look also exports previewRevision (drafts, for the member's own theme preview): a pinned file takes previewLook only.
    if (from === '@/lib/queries/shop-look' && !/^\{\s*previewLook\s*\}$/.test(m[3].trim())) out.push(`${file}  preview: takes more than the named previewLook from @/lib/queries/shop-look (previewRevision reads drafts)`)
  }
  return out
}
