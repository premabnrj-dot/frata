import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('@/lib/queries/modules', () => ({ shopModules: async () => ({ access: {} }) }))
// The drain runs only in production or e2e (security review H4): this test is the production case.
let env = { VERCEL_ENV: 'production', E2E_FIXTURES: false }
vi.mock('@/lib/env', () => ({ get VERCEL_ENV() { return env.VERCEL_ENV }, get E2E_FIXTURES() { return env.E2E_FIXTURES } }))
vi.mock('@/lib/modules/reviews/sender', () => ({ sendReviewAsk: vi.fn() }))
vi.mock('@/lib/domains/senders', () => ({ sendDomainAdd: vi.fn(), sendDomainRemove: vi.fn() }))
vi.mock('@/lib/billing/debit', () => ({ sendBillAttempt: vi.fn() }))
vi.mock('@/lib/sites/build-sender', () => ({ sendSiteBuild: vi.fn() }))
vi.mock('../index', () => ({ GiveUp: class GiveUp extends Error {}, Later: class Later extends Error { constructor(public code: string, public minutes = 5) { super(code) } }, claimDue: vi.fn(), deferRow: vi.fn(), markDead: vi.fn(), markFailed: vi.fn(), markSent: vi.fn() }))
const { eachLimited, drainOutbox } = await import('../drain')
const idx = await import('../index')

describe('eachLimited', () => {
  it('runs every item, never more than the limit at once', async () => {
    let live = 0, most = 0; const done: number[] = []
    await eachLimited([1, 2, 3, 4, 5, 6, 7], 3, async (n) => { live++; most = Math.max(most, live); await new Promise((r) => setTimeout(r, 2)); done.push(n); live-- })
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]); expect(most).toBe(3)
  })
})

describe('drainOutbox (speed review P5)', () => {
  it('claims batch after batch until the queue is short of a batch', async () => {
    const row = (i: number) => ({ id: `r${i}`, kind: 'nothing.registered', tenantId: 't', attempts: 1 })
    vi.mocked(idx.claimDue).mockReset().mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => row(i)) as never).mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => row(50 + i)) as never).mockResolvedValueOnce([row(100)] as never)
    const r = await drainOutbox(Date.now() + 10_000)
    expect(r.claimed).toBe(101)
    expect(idx.claimDue).toHaveBeenCalledTimes(3)
  })
  it('a preview build never drains (it may share production’s database)', async () => {
    env = { VERCEL_ENV: 'preview', E2E_FIXTURES: false }
    vi.mocked(idx.claimDue).mockReset().mockResolvedValue([{ id: 'r', kind: 'x', tenantId: 't', attempts: 1 }] as never)
    expect((await drainOutbox(Date.now() + 10_000)).claimed).toBe(0)
    expect(idx.claimDue).not.toHaveBeenCalled()
    env = { VERCEL_ENV: 'production', E2E_FIXTURES: false }
  })
  it('a sender that gives up stops its row at once, never retried', async () => {
    const drain = await import('../drain')
    const { GiveUp } = await import('../index')
    drain.SENDERS['test:giveup'] = async () => { throw new (GiveUp as unknown as new (m: string) => Error)('malformed') }
    vi.mocked(idx.claimDue).mockReset().mockResolvedValueOnce([{ id: 'g', kind: 'test:giveup', tenantId: 't', attempts: 1 }] as never)
    vi.mocked(idx.markDead).mockReset(); vi.mocked(idx.markFailed).mockReset()
    await drainOutbox(Date.now() + 10_000)
    expect(idx.markDead).toHaveBeenCalledWith('g', 'malformed'); expect(idx.markFailed).not.toHaveBeenCalled()
    delete drain.SENDERS['test:giveup']
  })
  it('stops at the deadline', async () => {
    vi.mocked(idx.claimDue).mockReset().mockResolvedValue([] as never)
    expect((await drainOutbox(Date.now() - 1)).claimed).toBe(0)
    expect(idx.claimDue).not.toHaveBeenCalled()
  })
  it('a sender that says "later" waits without spending an attempt', async () => {
    const drain = await import('../drain')
    const { Later } = await import('../index')
    drain.SENDERS['test:later'] = async () => { throw new (Later as unknown as new (c: string, m: number) => Error)('ses_429', 3) }
    vi.mocked(idx.claimDue).mockReset().mockResolvedValueOnce([{ id: 'l', kind: 'test:later', tenantId: 't', attempts: 1 }] as never)
    vi.mocked(idx.deferRow).mockReset(); vi.mocked(idx.markFailed).mockReset()
    await drainOutbox(Date.now() + 10_000)
    expect(idx.deferRow).toHaveBeenCalledWith('l', 3, 'ses_429'); expect(idx.markFailed).not.toHaveBeenCalled()
  })
  it('sends a batch together under its service cap, and gives back rows whose turn comes after the deadline (3·6)', async () => {
    const drain = await import('../drain')
    const { CONNECTORS } = await import('../lanes')
    let live = 0, most = 0
    let ms = 20
    drain.SENDERS['email.order'] = async () => { live++; most = Math.max(most, live); await new Promise((r) => setTimeout(r, ms)); live-- }
    const rows = Array.from({ length: 18 }, (_, i) => ({ id: `e${i}`, kind: 'email.order', tenantId: 't', attempts: 1 }))
    vi.mocked(idx.claimDue).mockReset().mockResolvedValueOnce(rows as never)
    vi.mocked(idx.markSent).mockReset(); vi.mocked(idx.deferRow).mockReset()
    const t0 = Date.now()
    expect((await drainOutbox(Date.now() + 10_000)).sent).toBe(18)
    expect(most).toBe(CONNECTORS.ses.cap)
    expect(Date.now() - t0).toBeLessThan(18 * 20) // serial would be 360 ms
    expect(idx.markSent).toHaveBeenCalledTimes(18)
    // A deadline that passes mid-batch: what had not started goes back unspent, never sent late.
    vi.mocked(idx.claimDue).mockReset().mockResolvedValueOnce(rows as never)
    vi.mocked(idx.markSent).mockReset(); ms = 60
    const r = await drainOutbox(Date.now() + 90) // rounds start at 0, 60 and 120 ms: the third is past it
    expect(r.sent).toBe(CONNECTORS.ses.cap * 2)
    expect(idx.deferRow).toHaveBeenCalledWith(rows[17]!.id, 1, 'drain_time')
    expect(vi.mocked(idx.markSent).mock.calls.length + vi.mocked(idx.deferRow).mock.calls.length).toBe(18)
    delete drain.SENDERS['email.order']
  })
  it('every registered sender names its outside service (a new kind is never capped as "other" by accident)', async () => {
    const { SENDERS } = await import('../drain')
    const { connectorOf } = await import('../lanes')
    for (const kind of Object.keys(SENDERS).filter((k) => !k.startsWith('test:'))) expect([kind, connectorOf(kind)]).not.toEqual([kind, 'other'])
  })
})
