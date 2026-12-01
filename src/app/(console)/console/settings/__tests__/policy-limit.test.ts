import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

// savePolicyText's rate limit fails closed (S5a·4c, security review LOW 4): policy-text.test.ts mocks withinLimit, so
// this runs the real one with its database refusing every statement.
const calls = vi.hoisted(() => ({ limit: [] as unknown[][], purge: [] as unknown[][], written: [] as unknown[], allowed: 10, hasOwner: false, role: 'owner' }))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), unstable_cache: (f: unknown) => f }))
vi.mock('@/lib/auth/require-member', () => ({
  CAN_BUILD: ['owner', 'admin', 'partner'], CAN_MANAGE: ['owner', 'admin'], CAN_SET_COSTS: ['owner', 'admin', 'partner'],
  requireMember: async () => ({ ok: true, userId: 'u1', email: 'o@example.com', membership: { tenantId: 't-1', role: 'owner', supportSessionId: null } }),
}))
// The counter's own database is down: the real withinLimit, failing closed, refuses the save before anything is written.
vi.mock('@/lib/db', async (orig) => ({ ...(await orig<typeof import('@/lib/db')>()), db: () => ({ execute: async () => { throw new Error('down') } }) }))
vi.mock('@/lib/queries/storefront', () => ({
  refreshShop: (...a: unknown[]) => { calls.purge.push(a) }, refreshHosts: vi.fn(), hostFor: (s: string) => s,
}))
vi.mock('@/lib/queries/settings', () => ({ hasOwnerHeldIn: async () => calls.hasOwner, askedTodayIn: async () => false, costsVisibleIn: async () => true }))
vi.mock('@/lib/auth/as-member', () => ({
  asMember: async (_roles: unknown, _audit: unknown, work: (tx: unknown, auth: unknown) => Promise<unknown>) => {
    const tx = {
      delete: () => ({ where: async () => { calls.written.push(null) } }),
      insert: () => ({ values: (v: { body?: string }) => ({ onConflictDoUpdate: async () => { calls.written.push(v.body) } }) }),
    }
    await work(tx, { userId: 'u1', email: 'o@example.com', membership: { tenantId: 't-1', role: calls.role, supportSessionId: null } })
    return { ok: true, tenantId: 't-1', value: undefined }
  },
}))
vi.mock('@/lib/content/save', () => ({ saveBrand: vi.fn() }))
vi.mock('@/lib/db/platform', () => ({ changeShopAddress: vi.fn(), placeForPincode: vi.fn() }))
vi.mock('@/lib/queries/addresses', () => ({ addressFacts: vi.fn() }))
vi.mock('@/app/start/actions', () => ({ checkAddress: vi.fn() }))
vi.mock('@/lib/documents/images', () => ({ docImage: vi.fn() }))
vi.mock('@/lib/queries/catalogue', () => ({ liveWithoutRateIn: vi.fn() }))
vi.mock('@/lib/catalogue/handles', () => ({ packTypesIn: vi.fn() }))
vi.mock('../save-locks', () => ({ columnsIn: vi.fn(), NeededWhenOpen: class {}, OwnerOnly: class {}, VersionConflict: class {} }))

describe('savePolicyText when the counter cannot be read', async () => {
  const { savePolicyText } = await import('../actions')
  beforeEach(() => { calls.written = []; calls.purge = []; calls.hasOwner = false; calls.role = 'owner' })

  it('refuses in words and writes nothing (failClosed)', async () => {
    expect(await savePolicyText('t-1', 'returns', 'Ours.')).toEqual({ ok: false, error: 'Too many saves. Try again in a minute. Nothing was changed.' })
    expect(calls.written).toEqual([])
    expect(calls.purge).toEqual([])
  })
})
