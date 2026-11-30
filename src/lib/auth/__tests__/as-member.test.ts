// asMember (src/lib/auth/as-member.ts): a whole form names the store it was drawn for, and a mismatch is refused before
// any transaction (security review 2026-11-29 M3: a page the browser kept can be another store's, or an ended support
// visit's); no name is not a mismatch. A bulk action's audit rows come from its result, one per record.
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const T = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222'
const st = { support: null as string | null, inserted: [] as unknown[], tx: 0 }
vi.mock('../require-member', () => ({
  requireMember: async () => ({ ok: true, userId: 'u', email: 'riya@kesar.test', membership: { tenantId: T, tenantName: 'Kesar', role: 'owner', supportSessionId: st.support }, all: [], staffRole: null, builds: [] }),
}))
vi.mock('@/lib/db/tenant', () => ({
  withTenant: async (_t: string, work: (tx: unknown) => Promise<unknown>) => { st.tx++; return work({ insert: () => ({ values: async (v: unknown) => { st.inserted.push(v) } }) }) },
}))

const { asMember, OTHER_STORE } = await import('../as-member')

describe('asMember', () => {
  beforeEach(() => { st.support = null; st.inserted = []; st.tx = 0 })
  it('refuses a form drawn for another store, before any transaction', async () => {
    const r = await asMember(['owner'], { action: 'settings.store', store: OTHER }, async () => 'wrote')
    expect(r).toEqual({ ok: false, error: OTHER_STORE })
    expect(st.tx).toBe(0)
  })
  it('runs a form drawn for this store, and one that names none', async () => {
    expect(await asMember(['owner'], { action: 'settings.store', store: T }, async () => 'wrote')).toMatchObject({ ok: true, value: 'wrote', tenantId: T })
    expect(await asMember(['owner'], { action: 'settings.store' }, async () => 'wrote')).toMatchObject({ ok: true, value: 'wrote' })
  })
  it('a support visit: one audit row per record a bulk action did', async () => {
    st.support = 'visit-1'
    await asMember(['owner'], { rows: (v: string[]) => v.map((id) => ({ action: 'order.confirm', target: id })) }, async () => ['a', 'b'])
    expect(st.inserted).toEqual([[expect.objectContaining({ action: 'order.confirm', target: 'a', supportSessionId: 'visit-1' }), expect.objectContaining({ action: 'order.confirm', target: 'b' })]])
  })
})
