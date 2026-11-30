import { describe, expect, it, vi } from 'vitest'

const calls: [string | null, string][] = []
let answer = (_from: string | null): { outbox_rows: number; webhook_rows: number } => ({ outbox_rows: 0, webhook_rows: 0 })
vi.mock('@/lib/db', () => ({
  db: () => ({ execute: async (q: { queryChunks: unknown[] }) => {
    const params = q.queryChunks.filter((c) => typeof c === 'string' || c === null) as (string | null)[]
    calls.push([params[0] ?? null, params[1]!]); return [answer(params[0] ?? null)]
  } }),
}))
const { pruneDone, pruneSlices, PRUNE_DAYS, PRUNE_WINDOW_MS } = await import('../prune')

describe('pruneSlices (speed plan 3·6)', () => {
  it('the backlog first, then every hour of the last days up to the 30-day line, none past it', () => {
    const now = Date.UTC(2026, 10, 30, 10, 30)
    const s = pruneSlices(now)
    const line = now - PRUNE_WINDOW_MS
    expect(s[0]).toEqual({ from: null, to: new Date(line - PRUNE_DAYS * 86_400_000) })
    expect(s).toHaveLength(1 + PRUNE_DAYS * 24)
    for (let i = 1; i < s.length; i++) {
      expect(s[i]!.from!.getTime()).toBe(s[i - 1]!.to.getTime()) // no gap, no overlap
      expect(s[i]!.to.getTime() - s[i]!.from!.getTime()).toBeLessThanOrEqual(3_600_000)
    }
    expect(s.at(-1)!.to.getTime()).toBe(line)
  })
})

describe('pruneDone', () => {
  it('asks the backlog again while it comes back full, walks the hours, and stops at the deadline', async () => {
    let backlog = 2
    answer = (from) => (from === null && backlog-- > 0 ? { outbox_rows: 50_000, webhook_rows: 10 } : { outbox_rows: from === null ? 3 : 1, webhook_rows: 0 })
    calls.length = 0
    const r = await pruneDone(Date.now() + 10_000)
    expect(calls.filter(([f]) => f === null)).toHaveLength(3)
    expect(calls).toHaveLength(3 + PRUNE_DAYS * 24)
    expect(r).toEqual({ outbox: 100_003 + PRUNE_DAYS * 24, webhooks: 20 })
    calls.length = 0
    expect(await pruneDone(Date.now() - 1)).toEqual({ outbox: 0, webhooks: 0 })
    expect(calls).toHaveLength(0)
  })
})
