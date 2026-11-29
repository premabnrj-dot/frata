import { describe, expect, it } from 'vitest'

// check:themes-imports (plan docs/plans/2026-11-29-s7a-theme-shared-parts.md, S7a·1): each rule's pass and fail, built on
// the real tree so a pass case is today's code. Planted lines are built from parts, so this file's own text never names
// a theme module the gate would read (CLAUDE.md: a gate must not match its own documentation).
const { themeImportProblems, readTree, ALLOW } = await import('../check-themes-imports.mjs')
type Tree = { src: Record<string, string> }
const real = (): Tree => readTree(process.cwd())
const run = (edit: (t: Tree) => void) => { const t = real(); edit(t); return themeImportProblems(t) as string[] }

const AT = '@'
const THEMES = `${AT}/domains/themes`
const BRAND = 'src/domains/brand/planted.ts'
const IMP = 'import'
const FROM = 'from'
const plant = (file: string, body: string) => (t: Tree) => { t.src[file] = body }

describe('check:themes-imports', () => {
  it('today’s tree is clean', () => {
    expect(themeImportProblems(real())).toEqual([])
  })

  it('rule 1: a named import of contrast from the themes folder fails, naming file:line', () => {
    const p = run(plant(BRAND, `export const a = 1\n${IMP} { contrast } ${FROM} '${THEMES}/contrast'\n`))
    expect(p).toHaveLength(1)
    expect(p[0]).toMatch(/^src\/domains\/brand\/planted\.ts:2 {2}imports .*contrast/)
  })

  it('rule 1: every way of naming a module is read', () => {
    const cases = [
      `${IMP} { menusOf } ${FROM} '../${'themes'}/site'`,
      `export { menusOf } ${FROM} '../${'themes'}/site'`,
      `export * ${FROM} '../${'themes'}/site'`,
      `${IMP} '${AT}/lib/${'themes'}/look'`,
      `const s = await ${IMP}('${AT}/components/storefront/${'shell'}')`,
      `vi.mock('${AT}/lib/themes/${'page-look'}', () => ({}))`,
      `vi.doMock('${AT}/lib/themes/${'page-look'}', () => ({}))`,
      `const real = await vi.importActual<typeof X>('${AT}/lib/themes/${'page-look'}')`,
      `type T = typeof ${IMP}('${AT}/lib/themes/${'page-look'}')`,
    ]
    for (const line of cases) expect(run(plant(BRAND, `${line}\n`)), line).toHaveLength(1)
  })

  it('rule 1: the same lines as comments pass', () => {
    const line = `${IMP} { contrast } ${FROM} '${THEMES}/contrast'`
    for (const c of [`// ${line}`, `/* ${line} */`, ` * ${line}`]) expect(run(plant(BRAND, `${c}\n`)), c).toEqual([])
  })

  it('rule 1: a non-theme file importing the shop frame fails', () => {
    expect(run(plant(BRAND, `${IMP} { Frame } ${FROM} '${AT}/app/s/[host]/${'_frame'}'\n`))).toHaveLength(1)
  })

  it('theme code, the shop frame and the seam may import theme code', () => {
    const line = `${IMP} { contrast } ${FROM} '${THEMES}/contrast'\n`
    expect(run(plant('src/domains/themes/planted.ts', line))).toEqual([])
    expect(run(plant('src/lib/themes/__tests__/planted.test.ts', line))).toEqual([])
    expect(run((t) => { t.src['src/app/s/[host]/_frame.tsx'] += line })).toEqual([])
    expect(run((t) => { t.src['src/components/storefront/product-view.tsx'] += line })).toEqual([])
    expect(run(plant('src/lib/theme-seam/look.ts', line))).toEqual([])
    expect(run(plant('src/lib/admin/theme-today.ts', line))).toEqual([])
  })

  it('rule 3: a test outside theme code is checked like source', () => {
    expect(run(plant('src/domains/brand/__tests__/planted.test.ts', `vi.mock('${THEMES}/${'contrast'}')\n`))).toHaveLength(1)
  })

  it('rule 4: anyone may import the seam, but its preview only from the two preview pages', () => {
    const seam = (t: Tree) => { t.src['src/lib/theme-seam/look.ts'] = 'export const a = 1\n'; t.src['src/lib/theme-seam/preview.tsx'] = 'export const b = 1\n' }
    const look = `${IMP} { a } ${FROM} '${AT}/lib/theme-seam/${'look'}'\n`
    const preview = `${IMP} { b } ${FROM} '${AT}/lib/theme-seam/${'preview'}'\n`
    expect(run((t) => { seam(t); t.src[BRAND] = look })).toEqual([])
    expect(run((t) => { seam(t); t.src[BRAND] = preview }).join()).toMatch(/planted\.ts:1 .*only the two preview pages/)
    expect(run((t) => { seam(t); t.src['src/lib/theme-seam/other.ts'] = `${IMP} { b } ${FROM} './${'preview'}'\n` }).join()).toMatch(/other\.ts:1/)
    expect(run((t) => { seam(t); t.src['src/app/(console)/console/preview/[[...path]]/page.tsx'] += preview })).toEqual([])
    expect(run((t) => { seam(t); t.src['src/app/(lookpreview)/console/studio-preview/[[...path]]/page.tsx'] += preview })).toEqual([])
  })

  it('rule 2: a stale ALLOW entry fails; a SHOP_FRAME entry that is gone fails', () => {
    // The last entry: the list shrinks task by task, its last ones last (S7a·19 makes it empty and this case its own).
    const stale = (ALLOW as [string, string][]).at(-1)?.[0]
    if (stale) expect(run(plant(stale, 'export const a = 1\n'))).toEqual([`${stale}  is in ALLOW but imports no theme code — remove it (scripts/check-themes-imports.mjs)`])
    expect(run((t) => { delete t.src['src/app/s/[host]/(order)/layout.tsx'] }).join()).toMatch(/\(order\)\/layout\.tsx {2}is in SHOP_FRAME but does not exist/)
  })

  it('a .md file is not scanned', () => {
    expect(run(plant('src/domains/brand/notes.md', `${IMP} { contrast } ${FROM} '${THEMES}/contrast'\n`))).toEqual([])
  })
})
