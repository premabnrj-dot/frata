// scripts/api-version.mjs (S5a·5): a new Storefront API version's routes are its predecessor's with the version literal
// changed, and --check fails a hand edit, a missing route or a route the new version does not add on purpose.
import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { checkVersions, copyVersion, versionsIn, OWN, ROUTES } = await import('../api-version.mjs')

const route = (v: string, r: string) => `import { apiRequest } from '@/lib/storefront-api/request'\nimport { RESOURCES_${v.replace('-', '_')} } from '@/lib/storefront-api/resources'\nexport const GET = apiRequest({ version: '${v}', resource: '${r}', run: RESOURCES_${v.replace('-', '_')}.${r}.run })\n`
function tree() {
  const root = mkdtempSync(join(tmpdir(), 'api-version-'))
  for (const [p, r] of [['k/[key]/shop', 'shop'], ['t/[key]/shop', 'shop'], ['h/shop', 'shop'], ['k/[key]/preview/faq', 'preview_faq']] as const) {
    mkdirSync(join(root, ROUTES, '2026-12', p), { recursive: true })
    writeFileSync(join(root, ROUTES, '2026-12', p, 'route.ts'), route('2026-12', r))
  }
  mkdirSync(join(root, ROUTES, '2026-12', 'openapi.json'), { recursive: true })
  writeFileSync(join(root, ROUTES, '2026-12', 'openapi.json', 'route.ts'), "import { openApi } from '@/domains/storefront-api/2026-12/openapi'\n")
  return root
}

describe('api-version', () => {
  it('copies a version with only its literal changed, and --check then passes', () => {
    const root = tree()
    try {
      expect(copyVersion(root, '2026-12', '2027-01')).toHaveLength(5)
      expect(readFileSync(join(root, ROUTES, '2027-01', 'openapi.json', 'route.ts'), 'utf8')).toContain('storefront-api/2027-01/openapi')
      // The literal and the dated map's name: 2027-01's routes read RESOURCES_2027_01 (S5a·6b).
      expect(readFileSync(join(root, ROUTES, '2027-01', 'h', 'shop', 'route.ts'), 'utf8')).toBe(route('2027-01', 'shop'))
      expect(readFileSync(join(root, ROUTES, '2027-01', 'h', 'shop', 'route.ts'), 'utf8')).not.toContain('2026_12')
      expect(checkVersions(root, ['2026-12', '2027-01'])).toEqual([])
      expect(() => copyVersion(root, '2026-12', '2027-01')).toThrow(/exists already/)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
  it('fails a hand-edited route, a missing one and one the new version does not add', () => {
    const root = tree()
    try {
      copyVersion(root, '2026-12', '2027-01')
      const shop = join(root, ROUTES, '2027-01', 't', '[key]', 'shop', 'route.ts')
      writeFileSync(shop, route('2027-01', 'shop').replace("resource: 'shop'", "resource: 'shop', limit: 'search'"))
      rmSync(join(root, ROUTES, '2027-01', 'h', 'shop'), { recursive: true })
      for (const r of ['policies', 'orders', 'preview/policies']) {
        mkdirSync(join(root, ROUTES, '2027-01', 'k', '[key]', r), { recursive: true })
        writeFileSync(join(root, ROUTES, '2027-01', 'k', '[key]', r, 'route.ts'), route('2027-01', r))
      }
      const problems = checkVersions(root, ['2026-12', '2027-01'], { '2027-01': ['k/[key]/policies/route.ts'] })
      expect(problems).toHaveLength(4)
      // OWN names exact files: a stray preview/policies is not "policies" (security review LOW-3).
      expect(problems.some((p: string) => /k\/\[key\]\/preview\/policies\/route\.ts {2}only 2027-01 has it/.test(p))).toBe(true)
      expect(problems.some((p: string) => /t\/\[key\]\/shop\/route\.ts {2}differs/.test(p))).toBe(true)
      expect(problems.some((p: string) => /h\/shop\/route\.ts {2}missing/.test(p))).toBe(true)
      expect(problems.some((p: string) => /k\/\[key\]\/orders\/route\.ts {2}only 2027-01 has it/.test(p))).toBe(true)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
  it('fails a version made from an empty predecessor tree (security review LOW-3)', () => {
    const root = mkdtempSync(join(tmpdir(), 'api-version-'))
    try {
      mkdirSync(join(root, ROUTES, '2026-12'), { recursive: true })
      mkdirSync(join(root, ROUTES, '2027-01', 'h', 'policies'), { recursive: true })
      writeFileSync(join(root, ROUTES, '2027-01', 'h', 'policies', 'route.ts'), route('2027-01', 'policies'))
      const problems = checkVersions(root, ['2026-12', '2027-01'])
      expect(problems).toHaveLength(1)
      expect(problems[0]).toMatch(/2026-12\/ {2}has no route files/)
      expect(() => copyVersion(root, '2026-12', '2027-02')).toThrow(/has no route files/)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
  it('pins 2027-01’s own files to the policies route on each of the three trees', () => {
    expect(OWN['2027-01']).toEqual(['h/policies/route.ts', 'k/[key]/policies/route.ts', 't/[key]/policies/route.ts'])
  })
  it('reads the versions from versions.ts and fails when it finds none', () => {
    expect(versionsIn('.')[0]).toBe('2026-12')
    const root = mkdtempSync(join(tmpdir(), 'api-version-'))
    try {
      mkdirSync(join(root, 'src/domains/storefront-api'), { recursive: true })
      writeFileSync(join(root, 'src/domains/storefront-api/versions.ts'), 'export const API_VERSIONS = VERSIONS\n')
      expect(() => versionsIn(root)).toThrow(/found no version/)
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
  it('the repository’s own trees are equal (the gate, run here too)', () => {
    expect(checkVersions('.', versionsIn('.'))).toEqual([])
  })
})
