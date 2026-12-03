// The silence that marks a pool as slept with its instance (2026-12-01, ../one-per-connection.ts idleWatch; impact
// review: never drop a pool under live work). No Postgres: the clock is set by hand, the pool is a stand-in.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { idleWatch, onePerConnection } from '../one-per-connection'

afterEach(() => { vi.restoreAllMocks() })
const at = (ms: number) => vi.spyOn(Date, 'now').mockReturnValue(ms)

describe('idleWatch', () => {
  it('a pool never used is not stale', () => {
    expect(idleWatch(25_000, 90_000).stale(1e12)).toBeNull()
  })
  it('idle: stale only past the idle bar, and says how long', () => {
    const w = idleWatch(25_000, 90_000)
    at(1_000); w.touch()
    expect(w.stale(26_000)).toBeNull()
    expect(w.stale(26_001)).toBe(25_001)
  })
  it('a slot held: stale only past the busy bar', () => {
    const w = idleWatch(25_000, 90_000)
    at(1_000); w.take()
    expect(w.stale(60_000)).toBeNull()
    expect(w.stale(91_001)).toBe(90_001)
    at(5_000); w.give()
    expect(w.stale(30_001)).toBe(25_001)
  })
  it('a clock that steps back is not a silence', () => {
    const w = idleWatch(25_000, 90_000)
    at(100_000); w.touch()
    expect(w.stale(50_000)).toBeNull()
  })
})

describe('onePerConnection with a watch', () => {
  /** A stand-in for postgres.js: a query answers when `release` is called. */
  function pool() {
    let release: () => void = () => {}
    const run = () => new Promise<string>((r) => { release = () => r('done') })
    const fake = { unsafe: () => Object.assign(run(), { values: run }), begin: (f: () => Promise<unknown>) => f() }
    return { fake, release: () => release() }
  }

  it('a query in flight keeps the pool from looking idle; once it ends the idle bar applies', async () => {
    const w = idleWatch(25_000, 90_000)
    const p = pool()
    const sql = onePerConnection(p.fake as never, 2, w) as unknown as { unsafe: (q: string) => Promise<string> }
    at(1_000)
    const q = sql.unsafe('select').then((v) => v)
    await Promise.resolve()
    expect(w.stale(60_000)).toBeNull() // 59 s into a held slot: live work, not a slept pool
    at(2_000); p.release()
    expect(await q).toBe('done')
    expect(w.stale(27_001)).toBe(25_001)
  })
  it('a transaction holds its slot the same way', async () => {
    const w = idleWatch(25_000, 90_000)
    let end: () => void = () => {}
    const fake = { unsafe: () => Promise.resolve([]), begin: () => new Promise((r) => { end = () => r('ok') }) }
    const sql = onePerConnection(fake as never, 2, w) as unknown as { begin: (f: () => unknown) => Promise<unknown> }
    at(1_000)
    const tx = sql.begin(() => undefined)
    await Promise.resolve()
    expect(w.stale(80_000)).toBeNull()
    at(3_000); end()
    expect(await tx).toBe('ok')
    expect(w.stale(28_001)).toBe(25_001)
  })
})

// 2026-12-02: queued background refreshes were paused with the instance while they waited for a slot. keepAlive (Vercel's
// waitUntil) is handed each query's whole life, its wait included, so the function stays up until the work is done.
describe('onePerConnection keepAlive', () => {
  it('holds the function for a queued query until it has run, not only while it runs', async () => {
    const releases: (() => void)[] = []
    const run = () => new Promise<string>((r) => { releases.push(() => r('done')) })
    const fake = { unsafe: () => Object.assign(run(), { values: run }), begin: (f: () => Promise<unknown>) => f() }
    const held: Promise<unknown>[] = []
    let settled = 0
    const sql = onePerConnection(fake as never, 1, undefined, (p) => { held.push(p); void p.then(() => { settled++ }) }) as unknown as { unsafe: (q: string) => Promise<string> }
    const first = sql.unsafe('a').then((v) => v)
    const queued = sql.unsafe('b').then((v) => v) // one slot: this one waits
    await Promise.resolve()
    expect(held).toHaveLength(2) // both handed over at once, the queued one before it has a slot
    releases[0]!()
    expect(await first).toBe('done')
    await new Promise((r) => setTimeout(r, 0))
    expect(settled).toBe(1) // the queued query still holds the function
    releases[1]!()
    expect(await queued).toBe('done')
    await new Promise((r) => setTimeout(r, 0))
    expect(settled).toBe(2)
  })
  it('a failed query releases its hold too, and the hold never rejects', async () => {
    const fake = { unsafe: () => Object.assign(Promise.reject(new Error('boom')), { values: () => Promise.reject(new Error('boom')) }), begin: (f: () => Promise<unknown>) => f() }
    const held: Promise<unknown>[] = []
    const sql = onePerConnection(fake as never, 1, undefined, (p) => { held.push(p) }) as unknown as { unsafe: (q: string) => Promise<string> }
    await expect(sql.unsafe('x').then((v) => v)).rejects.toThrow('boom')
    await expect(held[0]).resolves.toBeUndefined()
  })
})

describe('the hold on the function', () => {
  it('capped: settles with the query, or at the cap for one that never settles, and never rejects', async () => {
    const { capped } = await import('../one-per-connection')
    await expect(capped(Promise.resolve('x'), 1_000)).resolves.toBeUndefined()
    await expect(capped(Promise.reject(new Error('lost')), 1_000)).resolves.toBeUndefined()
    const t0 = Date.now()
    await expect(capped(new Promise(() => {}), 30)).resolves.toBeUndefined() // lost on a dead socket
    expect(Date.now() - t0).toBeLessThan(500)
  })
  it('a transaction is held for its whole length', async () => {
    let end: () => void = () => {}
    const fake = { unsafe: () => Promise.resolve([]), begin: () => new Promise((r) => { end = () => r('ok') }) }
    let settled = false
    const sql = onePerConnection(fake as never, 1, undefined, (p) => { void p.then(() => { settled = true }) }) as unknown as { begin: (f: () => unknown) => Promise<unknown> }
    const tx = sql.begin(() => undefined)
    await new Promise((r) => setTimeout(r, 0))
    expect(settled).toBe(false)
    end()
    expect(await tx).toBe('ok')
    await new Promise((r) => setTimeout(r, 0))
    expect(settled).toBe(true)
  })
})
