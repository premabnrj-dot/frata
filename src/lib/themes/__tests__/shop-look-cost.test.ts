import { beforeEach, describe, expect, it, vi } from 'vitest'

// S7a·13b (speed review): shopLook costs one cached entry holding one transaction, and the withdrawn list is read once a
// request however many times shopLook runs. shopCached, withTenant and the platform read are stubs that count.
const calls = vi.hoisted(() => ({ entries: 0, tx: 0, versions: 0 }))

vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  // React's cache() is a per-request memo in the server build; here a memo keyed by arguments stands in.
  cache: <F extends (...a: never[]) => unknown>(fn: F): F => {
    const memo = new Map<string, unknown>()
    return ((...a: unknown[]) => { const k = JSON.stringify(a); if (!memo.has(k)) memo.set(k, fn(...(a as never[]))); return memo.get(k) }) as unknown as F
  },
}))
vi.mock('next/cache', () => ({ unstable_cache: <F extends (...a: never[]) => unknown>(fn: F) => fn }))
vi.mock('@/lib/db/platform', () => ({ themeVersionRows: async () => { calls.versions++; return [] } }))
vi.mock('@/lib/db/tenant', () => ({ withTenant: async (_t: string, cb: (tx: object) => unknown) => { calls.tx++; return cb({}) } }))
vi.mock('@/lib/themes/look', () => ({
  UUID: /./,
  publishCandidates: async () => [{ revisionId: 'r1', themeKey: 'classic', themeVersion: '1.0.0' }],
  revisionBody: async (_tx: object, _t: string, id: string) => ({ revisionId: id, themeKey: 'classic', themeVersion: '1.0.0', styleKey: 's', settings: {} }),
  revisionOf: async () => null,
}))
// storefront.ts holds the wrapper; its stub counts a cache entry's loader running (a miss) and caches nothing itself.
vi.mock('@/lib/queries/storefront', () => ({
  shopCached: (_n: string, _s: string, fn: (t: string) => Promise<unknown>) => (t: string) => { calls.entries++; return fn(t) },
}))

describe('shopLook, the shop look read', () => {
  beforeEach(() => { vi.resetModules(); calls.entries = 0; calls.tx = 0; calls.versions = 0 })

  it('one cached entry and one withTenant for a live look', async () => {
    const { shopLook } = await import('@/lib/queries/shop-look')
    const look = await shopLook('t1')
    expect(look?.revisionId).toBe('r1')
    expect(calls.entries).toBe(1)
    expect(calls.tx).toBe(1)
  })
  it('the withdrawn list is read once for a request, however many looks are read', async () => {
    const { shopLook } = await import('@/lib/queries/shop-look')
    await shopLook('t1')
    await shopLook('t2')
    await shopLook('t3')
    expect(calls.versions).toBe(1)
  })
})
