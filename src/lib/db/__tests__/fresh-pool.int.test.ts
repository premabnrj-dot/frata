// Speed plan X1 (2026-11-29), on a real Postgres through postgres.js: transactions holding every slot are healthy, and a
// first query queued behind them waits its turn. On the 10× seed the old 3 s deadline fired while accessFor only waited,
// and the recycle destroyed all 10 transactions (CONNECTION_DESTROYED at 4.2 s). Skipped unless INT_DB_HOST is set.
import { describe, expect, it } from 'vitest'

const host = process.env.INT_DB_HOST

describe.skipIf(!host)('withFreshPool behind busy transactions', () => {
  it('every holding transaction commits, the queued query answers, nothing is recycled', async () => {
    const postgres = (await import('postgres')).default
    const { POOL, withFreshPool } = await import('../index')
    const { onePerConnection } = await import('../one-per-connection')
    const raw = onePerConnection(postgres(`postgresql://postgres@${host}/${process.env.INT_DB_NAME ?? 'postgres'}`, { ...POOL, max: 2, onnotice: () => {} }), 2)
    const errors: unknown[] = []
    const spy = console.error; console.error = (...a: unknown[]) => { errors.push(a) }
    try {
      const holders = [1, 2].map(() => raw.begin(async (tx) => { await tx`select pg_sleep(1.2)`; return 'committed' }))
      await new Promise((r) => setTimeout(r, 100))
      const t0 = Date.now()
      const r = await withFreshPool(async () => (await raw.unsafe('select 1 as one'))[0]?.one, 300)
      expect(r).toBe(1)
      expect(Date.now() - t0).toBeGreaterThan(900)
      expect(await Promise.all(holders)).toEqual(['committed', 'committed'])
      expect(errors).toEqual([])
    } finally { console.error = spy; await raw.end({ timeout: 1 }) }
  })
})
