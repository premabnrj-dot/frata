import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// check:capabilities' preview pin (S7a·16, the plan's security review MED 1). A Builder sees the store preview as
// frata_app, so the preview files' data imports are pinned to the shopper read modules. The pin resolves a relative
// specifier before it judges it, and reads `export … from` as well as `import … from`.
describe('check:capabilities, the preview pin', async () => {
  const { previewImportProblems, PREVIEW_FILES, PREVIEW_DATA } = await import('../lib/preview-pin.mjs')
  const SEAM = 'src/lib/theme-seam/preview.tsx'
  const CONSOLE = 'src/app/(console)/console/preview/[[...path]]/page.tsx'
  const STUDIO = 'src/app/(lookpreview)/console/studio-preview/[[...path]]/page.tsx'

  it('pins the seam file and admits it to the two pages', () => {
    expect(PREVIEW_FILES).toEqual(expect.arrayContaining([SEAM, CONSOLE, STUDIO, 'src/components/storefront/preview-body.tsx']))
    expect(PREVIEW_DATA.has('@/lib/theme-seam/preview')).toBe(true)
    expect(PREVIEW_DATA.has('@/lib/queries/shop-look')).toBe(true)
  })
  it('every pinned file passes as it is', () => {
    for (const f of PREVIEW_FILES) expect(previewImportProblems(f, readFileSync(f, 'utf8'))).toEqual([])
  })
  it('a seam file importing a sibling by a relative path fails (./today reads as frata_admin, ./look is not pinned)', () => {
    expect(previewImportProblems(SEAM, "import { themeNewItems } from './today'\n").join('\n')).toMatch(/@\/lib\/theme-seam\/today/)
    expect(previewImportProblems(SEAM, "import { lookReadFor } from './look'\n").join('\n')).toMatch(/@\/lib\/theme-seam\/look/)
    expect(previewImportProblems(SEAM, "import { x } from '../admin/today'\n").join('\n')).toMatch(/@\/lib\/admin\/today/)
    expect(previewImportProblems(SEAM, "import {\n  a,\n  b,\n} from './look.ts'\n").join('\n')).toMatch(/@\/lib\/theme-seam\/look/)
  })
  it('a re-export from an unpinned module fails', () => {
    expect(previewImportProblems(CONSOLE, "export { x } from '@/lib/queries/orders'\n").join('\n')).toMatch(/@\/lib\/queries\/orders/)
    expect(previewImportProblems(SEAM, "export * from './today'\n")).not.toEqual([])
    expect(previewImportProblems(STUDIO, "export { previewRevision } from '@/lib/queries/shop-look'\n").join('\n')).toMatch(/previewLook/)
  })
  it('a pinned module passes by either path; type-only imports and comment lines pass', () => {
    expect(previewImportProblems(SEAM, "import { previewContent } from '../queries/content'\n")).toEqual([])
    expect(previewImportProblems(CONSOLE, "import { previewFrame } from '@/lib/theme-seam/preview'\n")).toEqual([])
    expect(previewImportProblems(SEAM, "import type { LookRead } from './look'\nexport type { X } from '@/lib/queries/orders'\n")).toEqual([])
    expect(previewImportProblems(SEAM, "// import { x } from './today'\n")).toEqual([])
    expect(previewImportProblems(SEAM, "import { previewLook } from '@/lib/queries/shop-look'\n")).toEqual([])
  })
  it('an unpinned file is not judged', () => {
    expect(previewImportProblems('src/lib/theme-seam/look.ts', "import { x } from '@/lib/queries/orders'\n")).toEqual([])
  })
})
