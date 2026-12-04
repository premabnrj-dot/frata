import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

// scripts/site-reseed.mjs repeats starter.ts's blob rules and instructions.ts's drift check; these pin the copies.
describe('site-reseed matches the starter module and the drift check', async () => {
  const s = await import('../site-reseed.mjs')
  const { starterBlobs } = await import('@/lib/studio/starter')
  const { instructionDrift } = await import('@/domains/sites/instructions')

  it('has exactly the starterBlobs() map', () => {
    // starterBlobs() reads the disk, so a local build's untracked files (next-env.d.ts) are in it; a deployment holds only git's.
    const tracked = new Set(s.kitPaths())
    expect([...s.starterShas()].sort()).toEqual([...starterBlobs()].filter(([p]) => tracked.has(p)).sort())
  })

  it('compare() passes the starter itself and names a changed instruction file', () => {
    const want = s.starterShas()
    const tree = [...want].map(([path, sha]) => ({ path, mode: '100644', type: 'blob' as const, sha }))
    expect(s.compare(tree, want)).toEqual({ missing: [], different: [], extra: [], drift: [] })
    const bent = tree.map((e) => (e.path === 'CLAUDE.md' ? { ...e, sha: 'a'.repeat(40) } : e)).concat({ path: 'notes.md', mode: '100644', type: 'blob', sha: 'b'.repeat(40) })
    const r = s.compare(bent, want)
    expect(r.different).toEqual(['CLAUDE.md'])
    expect(r.extra).toEqual(['notes.md'])
    expect(r.drift).toEqual(['CLAUDE.md'])
    expect(r.drift).toEqual(instructionDrift(bent, want))
  })
})

describe('site-reseed export', () => {
  it('writes the tracked files and no node_modules or env file', async () => {
    const { execFileSync } = await import('node:child_process')
    const dir = join(mkdtempSync(join(tmpdir(), 'reseed-')), 'out')
    try {
      execFileSync('node', ['scripts/site-reseed.mjs', dir])
      const s = await import('../site-reseed.mjs')
      const got: string[] = []
      const walk = (d: string, base = '') => { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p, base + n + '/') : got.push(base + n) } }
      walk(dir)
      expect(got.sort()).toEqual(s.kitPaths())
      expect(got.some((p) => p.includes('node_modules') || /(^|\/)\.env(\.|$)(?!example)/.test(p))).toBe(false)
      expect(readFileSync(join(dir, 'package.json'), 'utf8')).toContain('"frrata-starter"')
    } finally { rmSync(join(dir, '..'), { recursive: true, force: true }) }
  })
})
