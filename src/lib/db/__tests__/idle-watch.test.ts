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
