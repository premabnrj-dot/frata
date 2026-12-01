// Settings' list (impact review 2026-11-30, HIGH 2): every read but the shop's own fails ALONE. A failing shipping-costs
// read still gives the page, its row "Couldn't load"; a failing payments read "Couldn't load" on its row; failing
// policies count none rewritten; a failing address falls back to the frrata name. Only the shop's read takes the page.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const T = '11111111-1111-1111-1111-111111111111'
const shop = { name: 'Kesar Studio', slug: 'kesar', settings: {} }
const reads = {
  shop: vi.fn(async () => shop as unknown),
  pay: vi.fn(async () => ({ connected: true, mode: 'live', webhookSeenAt: new Date(), problem: null }) as unknown),
  policies: vi.fn(async () => ({ privacy: 'ours' }) as Record<string, string>),
  domain: vi.fn(async () => 'kesarstudio.in' as string | null),
  ship: vi.fn(async () => ({ visible: true, costs: { delivery: 6000, ret: 6000, cod: 3000, confirmedAt: new Date() } }) as unknown),
  names: vi.fn(async () => [{ name: 'kesar', added: false, razorpayOk: true }]),
}
vi.mock('@/lib/db/tenant', () => ({ withTenant: (_t: string, work: (tx: unknown) => unknown) => work({}) }))
vi.mock('../addresses', () => ({ mainDomainIn: () => reads.domain(), liveNamesFor: () => reads.names() }))
vi.mock('../payments', () => ({ paymentStatusFor: () => reads.pay() }))
vi.mock('../settings', () => ({ shopWithSettings: () => reads.shop(), policyOverrides: () => reads.policies(), shipCostsSeenBy: () => reads.ship() }))
vi.mock('@/lib/public-env', () => ({ shopHost: (s: string) => `${s}.frrata.shop` }))

const { settingsOverview, shipRow } = await import('../settings-overview')
const inr = (p: number) => `₹${p / 100}`
const boom = () => Promise.reject(new Error('read failed'))

describe('Settings overview: optional reads fail alone', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

  it('all reads answer: the page and every row', async () => {
    const o = (await settingsOverview(T, 'owner', true))!
    expect(o.mainHost).toBe('kesarstudio.in')
    expect(o.names).toHaveLength(1)
    expect(shipRow(o.seen, inr)).toEqual({ summary: 'Delivery ₹60 · return ₹60 · courier’s pay on delivery fee ₹30', needs: false })
  })

  it('a failing shipping-costs read: the page still draws, its row says "Couldn’t load"', async () => {
    reads.ship.mockImplementationOnce(boom)
    const o = await settingsOverview(T, 'owner', true)
    expect(o).not.toBeNull()
    expect(o!.seen).toBeUndefined()
    expect(shipRow(o!.seen, inr)).toEqual({ summary: 'Couldn’t load', needs: false })
    expect(o!.pay).toBeDefined()
  })

  it('payments, policies and the address each fail alone', async () => {
    reads.pay.mockImplementationOnce(boom); reads.policies.mockImplementationOnce(boom); reads.domain.mockImplementationOnce(boom)
    const o = (await settingsOverview(T, 'owner', true))!
    expect(o.pay).toBeUndefined()
    expect(o.overrides).toEqual({})
    expect(o.mainHost).toBe('kesar.frrata.shop')
    expect(o.names).toEqual([]) // no live payments known: no live-name check
    expect(shipRow(o.seen, inr)?.summary).toContain('Delivery')
  })

  it('no costs row for a member who does not set them; the shop read alone takes the page', async () => {
    expect(shipRow((await settingsOverview(T, 'staff', false))!.seen, inr)).toBeNull()
    expect(shipRow({ visible: false, costs: null }, inr)).toBeNull()
    reads.shop.mockImplementationOnce(boom)
    await expect(settingsOverview(T, 'owner', true)).rejects.toThrow('read failed')
  })
})
