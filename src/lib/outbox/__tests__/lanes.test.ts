import { describe, expect, it, vi } from 'vitest'
import { AT_ONCE, CONNECTORS, connectorOf, laneOf, runLanes } from '../lanes'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('runLanes (speed plan 3·6)', () => {
  it('runs every item once, never more than atOnce together nor a lane past its cap', async () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ i, lane: i % 3 === 0 ? 'slow' : 'fast' }))
    const live = new Map<string, number>(), most = new Map<string, number>(); let all = 0, mostAll = 0
    const done: number[] = []
    await runLanes(items, 5, (x) => ({ lane: x.lane, cap: x.lane === 'slow' ? 2 : 4, chain: null }), async (x) => {
      live.set(x.lane, (live.get(x.lane) ?? 0) + 1); all++
      most.set(x.lane, Math.max(most.get(x.lane) ?? 0, live.get(x.lane)!)); mostAll = Math.max(mostAll, all)
      await wait(3)
      live.set(x.lane, live.get(x.lane)! - 1); all--; done.push(x.i)
    })
    expect(done.sort((a, b) => a - b)).toEqual(items.map((x) => x.i))
    expect(mostAll).toBe(5); expect(most.get('slow')).toBe(2); expect(most.get('fast')).toBeLessThanOrEqual(4)
  })
  it('a chain runs one at a time in the order given; other chains and lanes go on beside it', async () => {
    const order: string[] = []; let liveA = 0, mostA = 0
    const items = ['a1', 'b1', 'a2', 'x1', 'a3', 'b2']
    await runLanes(items, 8, (s) => ({ lane: s[0] === 'x' ? 'x' : 'm', cap: 8, chain: s[0] === 'x' ? null : s[0]! }), async (s) => {
      if (s[0] === 'a') { liveA++; mostA = Math.max(mostA, liveA) }
      await wait(s === 'a1' ? 10 : 2); order.push(s)
      if (s[0] === 'a') liveA--
    })
    expect(mostA).toBe(1)
    expect(order.filter((s) => s[0] === 'a')).toEqual(['a1', 'a2', 'a3'])
    expect(order.filter((s) => s[0] === 'b')).toEqual(['b1', 'b2'])
    expect(order.indexOf('x1')).toBeLessThan(order.indexOf('a1')) // never waits behind another chain
  })
  it('a lane at its cap never holds back another lane', async () => {
    const started: string[] = []
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const run = runLanes(['m1', 'm2', 's1', 's2'], 8, (s) => ({ lane: s[0]!, cap: 1, chain: null }), async (s) => { started.push(s); if (s === 'm1') await gate })
    await wait(5)
    expect(started).toEqual(['m1', 's1', 's2'])
    release(); await run
    expect(started).toEqual(['m1', 's1', 's2', 'm2'])
  })
  it('a work that throws is reported and the rest still run', async () => {
    const onError = vi.fn(); const done: number[] = []
    await runLanes([1, 2, 3], 2, () => ({ lane: 'l', cap: 2, chain: null }), async (n) => { if (n === 2) throw new Error('settle'); done.push(n) }, onError)
    expect(done.sort()).toEqual([1, 3]); expect(onError).toHaveBeenCalledWith(2, expect.any(Error))
  })
  it('nothing to run resolves at once', async () => { await runLanes([], 8, () => ({ lane: 'l', cap: 1, chain: null }), async () => {}) })
})

describe('connectors', () => {
  it('every sender kind has its service, and ordered services chain one shop', async () => {
    expect(connectorOf('email.order')).toBe('ses'); expect(connectorOf('email.tenant')).toBe('ses-setup')
    expect(connectorOf('refund.send')).toBe('razorpay'); expect(connectorOf('mystery')).toBe('other')
    expect(laneOf({ kind: 'domain.add', tenantId: 't' })).toEqual({ lane: 'vercel', cap: CONNECTORS.vercel.cap, chain: 'vercel:t' })
    expect(laneOf({ kind: 'email.order', tenantId: 't' }).chain).toBeNull()
    // No cap is above the drain's own, and SES set-up stays at one (1 request a second).
    for (const c of Object.values(CONNECTORS)) expect(c.cap).toBeLessThanOrEqual(AT_ONCE)
    expect(CONNECTORS['ses-setup'].cap).toBe(1)
  })
})
