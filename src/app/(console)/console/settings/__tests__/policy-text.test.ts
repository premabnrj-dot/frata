import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

// savePolicyText and savePolicyPages hardened (S5a·4, security review LOW 1 and 2, S5a·4c): the input parsed first, each
// body cleaned and checked as ownSections reads it, PP1's lock before the count, counted once a save per store (failing
// closed), every page in one save, and the purge is the store's settings entry, never the whole store.
const calls = vi.hoisted(() => ({ limit: [] as unknown[][], purge: [] as unknown[][], written: [] as unknown[], allowed: 10, hasOwner: false, role: 'owner' }))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), unstable_cache: (f: unknown) => f }))
vi.mock('@/lib/auth/require-member', () => ({
  CAN_BUILD: ['owner', 'admin', 'partner'], CAN_MANAGE: ['owner', 'admin'], CAN_SET_COSTS: ['owner', 'admin', 'partner'],
  requireMember: async () => ({ ok: true, userId: 'u1', email: 'o@example.com', membership: { tenantId: 't-1', role: 'owner', supportSessionId: null } }),
}))
vi.mock('@/lib/db/rate-limit', () => ({
  LIMITS: { policySave: { action: 'policy_save:shop', max: 10, windowSeconds: 60 } },
  withinLimit: async (...a: unknown[]) => { calls.limit.push(a); return calls.limit.length <= calls.allowed },
}))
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

describe('savePolicyText', async () => {
  const { savePolicyText, savePolicyPages } = await import('../actions')
  beforeEach(() => { calls.limit = []; calls.purge = []; calls.written = []; calls.allowed = 10; calls.hasOwner = false; calls.role = 'owner' })

  it('a number as body is refused in the field’s words, never thrown; an unknown page too', async () => {
    expect(await savePolicyText('t-1', 'returns', 42 as unknown as string)).toEqual({ ok: false, field: true, error: 'Too long. Keep it to 20,000 characters.', page: 'returns' })
    expect(await savePolicyText('t-1', 'constructor', 'Ours.')).toEqual({ ok: false, error: 'That page isn’t there. Reload and try again.' })
    expect(await savePolicyText('t-1', 'returns', 'x'.repeat(20_001))).toMatchObject({ ok: false, field: true })
    expect(await savePolicyText('t-1', 'returns', `# ${'x'.repeat(61)}`)).toEqual({ ok: false, field: true, error: 'That heading is too long. Keep it to 60 characters.', page: 'returns' })
    expect(calls.written).toEqual([])
  })
  it('keeps the body as ownSections reads it: hidden characters gone, "<" kept, NFC', async () => {
    expect(await savePolicyText('t-1', 'returns', '  <script>alert(1)</script>‮​ ok‍  ')).toEqual({ ok: true })
    expect(calls.written).toEqual(['<script>alert(1)</script> ok‍'])
  })
  it('the eleventh save in a minute is refused, counted per store, failing closed', async () => {
    for (let i = 0; i < 10; i++) expect(await savePolicyText('t-1', 'returns', `Ours ${i}.`)).toEqual({ ok: true })
    expect(await savePolicyText('t-1', 'returns', 'Ours again.')).toEqual({ ok: false, error: 'Too many saves. Try again in a minute. Nothing was changed.' })
    expect(calls.written).toHaveLength(10)
    expect(calls.limit.every((a) => a[1] === 't-1' && a[3] === true)).toBe(true)
  })
  it('purges shop:<t>:settings, never the whole store', async () => {
    await savePolicyText('t-1', 'shipping', null)
    expect(calls.purge).toEqual([['t-1', 'settings']])
  })
  it('a caller the lock refuses never spends the store’s count (security review LOW 1)', async () => {
    calls.hasOwner = true; calls.role = 'partner'
    for (let i = 0; i < 12; i++) expect(await savePolicyText('t-1', 'returns', 'A partner’s words.')).toMatchObject({ ok: false, locked: true })
    expect(calls.limit).toEqual([])
    expect(calls.written).toEqual([])
    calls.role = 'owner'
    expect(await savePolicyText('t-1', 'returns', 'The owner’s words.')).toEqual({ ok: true })
  })
  it('every changed page in one save, counted once; a mistake on any page writes none and names that page', async () => {
    expect(await savePolicyPages('t-1', [{ kind: 'returns', body: 'Ours.' }, { kind: 'shipping', body: null }, { kind: 'terms', body: 'Terms.' }])).toEqual({ ok: true })
    expect(calls.written).toEqual(['Ours.', null, 'Terms.'])
    expect(calls.limit).toHaveLength(1)
    calls.written = []
    expect(await savePolicyPages('t-1', [{ kind: 'returns', body: 'Fine.' }, { kind: 'terms', body: `# ${'x'.repeat(61)}` }])).toEqual({ ok: false, field: true, error: 'That heading is too long. Keep it to 60 characters.', page: 'terms' })
    expect(await savePolicyPages('t-1', [{ kind: 'returns', body: 'One.' }, { kind: 'returns', body: 'Two.' }])).toMatchObject({ ok: false })
    expect(await savePolicyPages('t-1', [])).toMatchObject({ ok: false })
    expect(calls.written).toEqual([])
  })
})
