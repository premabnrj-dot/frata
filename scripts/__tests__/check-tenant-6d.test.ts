import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// check:tenant 6d (S7a·13, tenancy review of S7a): one cache helper. shopCached in storefront.ts puts the tenant in
// every key and tag; the theme look's two caches in shop-look.ts are allowed by key and tag, and nothing else is.
describe('check:tenant 6d, one cache helper', async () => {
  const { cacheRuleFailures } = await import('../lib/cache-rule.mjs')
  const SF = 'src/lib/queries/storefront.ts'
  const LOOK = 'src/lib/queries/shop-look.ts'
  const sf = readFileSync(SF, 'utf8')
  const look = readFileSync(LOOK, 'utf8')
  // Built from parts, so this file's own text never reads as a call.
  const UC = ['unstable', 'cache'].join('_')

  it('storefront.ts and shop-look.ts pass as they are', () => {
    expect(cacheRuleFailures(SF, sf)).toEqual([])
    expect(cacheRuleFailures(LOOK, look)).toEqual([])
  })
  it('shop-look.ts holds the withdrawn list and the revision cache', () => {
    expect(look).toContain("['sf-theme-withdrawn']")
    expect(look).toContain("['sf', 'revision', tenantId, revisionId]")
  })
  it('a cache in any other query file fails', () => {
    const planted = `import { ${UC} } from 'next/cache'\nexport const x = ${UC}(async () => 1, ['sf', 'x', tenantId], { tags: [\`shop:\${tenantId}\`] })\n`
    expect(cacheRuleFailures('src/lib/queries/pages.ts', planted).join('\n')).toMatch(/outside src\/lib\/queries\/storefront\.ts/)
    expect(cacheRuleFailures('src/lib/queries/content.ts', planted)).not.toEqual([])
  })
  it('a third cache in shop-look.ts fails', () => {
    const third = `\nconst more = ${UC}(async () => 2, ['sf', 'more', tenantId], { tags: [\`shop:\${tenantId}\`], revalidate: 60 })\n`
    expect(cacheRuleFailures(LOOK, look + third).join('\n')).toMatch(/shop-look\.ts/)
  })
  it('the revision cache keyed without the tenant fails', () => {
    const bad = look.replace("['sf', 'revision', tenantId, revisionId]", "['sf', 'revision', revisionId]")
    expect(bad).not.toEqual(look)
    expect(cacheRuleFailures(LOOK, bad).join('\n')).toMatch(/shop-look\.ts/)
  })
  it('the revision cache tagged without the tenant first fails', () => {
    const bad = look.replace('tags: [`shop:${tenantId}`, ', 'tags: [')
    expect(bad).not.toEqual(look)
    expect(cacheRuleFailures(LOOK, bad).join('\n')).toMatch(/shop-look\.ts/)
  })
  it('the revision cache pinned whole: body, key, both tags, a second copy', () => {
    const body = "const body = await withTenant(tenantId, (tx) => revisionBody(tx, tenantId, revisionId))"
    const tag2 = ', `shop:${tenantId}:revision:${revisionId}`'
    const call = look.slice(look.indexOf(`return await ${UC}(`) + 'return await '.length, look.indexOf('})()', look.indexOf(`return await ${UC}(`)) + 4)
    expect(call).toContain(body)
    expect(call).toContain(tag2)
    for (const [what, bad] of <[string, string][]>[
      ['a body that calls revisionOf', look.replace(body, 'const body = await withTenant(tenantId, (tx) => revisionOf(tx, tenantId, revisionId))')],
      ['another tenant in the body', look.replace(body, 'const body = await withTenant(other, (tx) => revisionBody(tx, other, revisionId))')],
      ['a body that reads a shop outside withTenant', look.replace(body, 'const body = await revisionBody(tx, tenantId, revisionId)')],
      ['the key without the revision', look.replace("['sf', 'revision', tenantId, revisionId]", "['sf', 'revision', tenantId]")],
      ['the second tag dropped', look.replace(tag2, '')],
      ['a second revision call', `${look}\nconst again = ${call}\n`],
    ]) {
      expect(bad, what).not.toEqual(look)
      expect(cacheRuleFailures(LOOK, bad).join('\n'), what).toMatch(/shop-look\.ts/)
    }
  })
  it('a purge in shop-look.ts fails; in other files it is not this rule', () => {
    expect(cacheRuleFailures(LOOK, `${look}\nrevalidateTag('themes')\n`).join('\n')).toMatch(/revalidateTag/)
    expect(cacheRuleFailures('src/lib/queries/pages.ts', "revalidateTag('x')\n")).toEqual([])
  })
  it('the withdrawn list with another key, another tag or a body that reads a shop fails', () => {
    for (const [from, to] of <[string, string][]>[
      ["['sf-theme-withdrawn']", "['sf-theme-withdrawn', tenantId]"],
      ["tags: ['themes']", "tags: ['looks']"],
      ['[...withdrawnKeys(await themeVersionRows())]', '[...withdrawnKeys(await themeVersionRows()), ...(await publishCandidates(tx, tenantId))]'],
    ]) {
      const bad = look.replace(from, to)
      expect(bad, from).not.toEqual(look)
      expect(cacheRuleFailures(LOOK, bad).join('\n'), from).toMatch(/shop-look\.ts/)
    }
  })
  it('the cache function renamed or passed along fails', () => {
    expect(cacheRuleFailures(LOOK, `${look}\nconst uc = ${UC}\n`).join('\n')).toMatch(/shop-look\.ts/)
    expect(cacheRuleFailures(LOOK, look.replace(`import { ${UC} }`, `import { ${UC} as uc }`)).join('\n')).toMatch(/shop-look\.ts/)
  })
  it('a comment that names the cache is not a call', () => {
    expect(cacheRuleFailures('src/lib/queries/pages.ts', `// ${UC}(async () => 1, ['x'])\nexport const y = 1\n`)).toEqual([])
  })
})
