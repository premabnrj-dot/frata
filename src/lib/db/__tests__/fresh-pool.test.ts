import { describe, expect, it } from 'vitest'
import { withFreshPool } from '../index'

describe('withFreshPool', () => {
  it('answers as usual when the pool answers', async () => {
    expect(await withFreshPool(async () => 'ok', 50)).toBe('ok')
  })
  it('a query that never answers is tried once more on a fresh pool, within the deadline', async () => {
    let calls = 0
    const t0 = Date.now()
    const r = await withFreshPool(() => (++calls === 1 ? new Promise<string>(() => {}) : Promise.resolve('fresh')), 50)
    expect(r).toBe('fresh')
    expect(calls).toBe(2)
    expect(Date.now() - t0).toBeLessThan(1000)
  })
  it('an error is not retried', async () => {
    let calls = 0
    await expect(withFreshPool(async () => { calls++; throw new Error('refused') }, 50)).rejects.toThrow('refused')
    expect(calls).toBe(1)
  })
})

// Speed plan X1 (2026-11-29): a busy pool is not a lost one. On the 10× seed, 10 transactions holding every slot for 6 s
// made accessFor's 3 s deadline fire while it only waited its turn, and the recycle then destroyed all 10.
describe('withFreshPool on a busy pool', () => {
  /** A stand-in for postgres.js behind onePerConnection: each query answers after the delay its text names. */
  async function busyPool(max: number) {
    const { onePerConnection } = await import('../one-per-connection')
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const run = (q: string) => (q === 'never' ? new Promise(() => {}) : wait(Number(q)).then(() => q))
    const fake = { unsafe: (q: string) => Object.assign(run(q), { values: () => run(q) }), begin: (f: () => Promise<unknown>) => f() }
    return onePerConnection(fake as never, max) as unknown as { unsafe: (q: string) => Promise<string> }
  }

  it('waits its turn behind busy queries without recycling, then answers', async () => {
    const pool = await busyPool(2)
    // A query starts when awaited (as postgres.js): `.then` starts these two now.
    const holders = [pool.unsafe('300'), pool.unsafe('300')].map((q) => q.then((v) => v))
    let calls = 0
    const errors: unknown[] = []
    const spy = console.error; console.error = (...a: unknown[]) => { errors.push(a) }
    try {
      const r = await withFreshPool(() => { calls++; return pool.unsafe('10') }, 100)
      expect(r).toBe('10')
    } finally { console.error = spy }
    expect(calls).toBe(1)
    expect(errors).toEqual([])
    expect(await Promise.all(holders)).toEqual(['300', '300'])
  })

  it('a granted query that never answers is still tried once more', async () => {
    const pool = await busyPool(2)
    let calls = 0
    const spy = console.error; console.error = () => {}
    try {
      const r = await withFreshPool(() => (++calls === 1 ? pool.unsafe('never') : pool.unsafe('5')), 50)
      expect(r).toBe('5')
    } finally { console.error = spy }
    expect(calls).toBe(2)
  })
})

describe('recyclePool', () => {
  it('recycles at most once per cooldown', async () => {
    const { recyclePool, RECYCLE } = await import('../index')
    const t = Date.now() + 1e12
    expect(recyclePool(t)).toBe(true)
    expect(recyclePool(t + RECYCLE.cooldownMs - 1)).toBe(false)
    expect(recyclePool(t + RECYCLE.cooldownMs)).toBe(true)
  })
})
