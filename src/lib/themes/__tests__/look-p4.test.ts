import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Theme Studio TS0a (speed review): look.ts runs inside asMember's transaction (Look, Undo, Publish). A cached loader or
// a second withTenant there opens a second connection inside the transaction and can stall a full pool (P4).
describe('look.ts never reaches a cache or a second transaction', () => {
  const src = readFileSync('src/lib/themes/look.ts', 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  it('no shopRevision, shopLook, unstable_cache or withTenant(', () => {
    expect(src).not.toMatch(/shopRevision|shopLook|unstable_cache|withTenant\(/)
  })
})

// S7a·13b (speed review): shop-look.ts opens its own transactions (withTenant, the cached look). A Console action runs
// inside asMember's transaction, so one that imported it (or page-look.ts, which does) would open a second connection
// there, the same stall as above. Reads for a render belong in the page; an action takes the look from look.ts.
describe('Console actions never import the shop look reads', () => {
  const walk = (dir: string, out: string[] = []): string[] => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) { if (name !== 'node_modules' && name !== '__tests__') walk(p, out) }
      else if (/\.(ts|tsx)$/.test(name)) out.push(p)
    }
    return out
  }
  const READS = /from\s+['"](@\/lib\/queries\/shop-look|@\/lib\/themes\/page-look|(\.\.?\/)+[^'"]*\b(shop-look|page-look))['"]|import\(\s*['"]@\/lib\/(queries\/shop-look|themes\/page-look)['"]/
  it('no use-server file, actions file or look.ts imports shop-look or page-look', () => {
    const bad = walk('src').filter((f) => {
      const text = readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
      const action = /^\s*['"]use server['"]/m.test(text) || /(^|[\\/])actions[^\\/]*\.tsx?$/.test(f) || f.replace(/\\/g, '/') === 'src/lib/themes/look.ts'
      return action && READS.test(text)
    })
    expect(bad).toEqual([])
  })
})
