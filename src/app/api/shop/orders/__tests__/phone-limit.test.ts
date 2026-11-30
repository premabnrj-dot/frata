// The phone's order limit counts ORDERS (shopper batch 2026-11-12): every 409 "changed", refusal, busy, failure and
// network retry that finds its order gives its try back; only a placement that writes a new order keeps it. The network's
// cap counts every try, first, in the same one statement (speed 2·5: withinLimits); a try the network refuses counts no
// phone. The limiter is an in-memory twin of rate_limits' fixed window and of withinLimits' `when`.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const counts = new Map<string, number>()
const net = { ip: '1.2.3.4' }
type C = { limit: { action: string; max: number }; subject: string; when?: number[] }
const k = (c: C) => `${c.limit.action}:${c.subject}`
vi.mock('@/lib/db/rate-limit', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/rate-limit')>()),
  withinLimits: vi.fn(async (cs: C[]) => {
    const n: (number | null)[] = []
    cs.forEach((c, i) => { n[i] = (c.when ?? []).every((j) => n[j] !== null && n[j]! <= cs[j]!.limit.max) ? (counts.get(k(c)) ?? 0) + 1 : null; if (n[i] !== null) counts.set(k(c), n[i]!) })
    return n.map((x, i) => (x === null ? null : x <= cs[i]!.limit.max))
  }),
  uncountAll: vi.fn(async (cs: C[]) => { for (const c of cs) counts.set(k(c), Math.max(0, (counts.get(k(c)) ?? 0) - 1)) }),
}))
vi.mock('@/lib/http/shop-api', async (orig) => ({
  ...(await orig<typeof import('@/lib/http/shop-api')>()),
  shopBody: async (req: Request) => ({ ok: true, tenantId: 't1', host: 'kesar.frata.test', ip: net.ip, body: await req.json() }),
  codeToTry: async () => null, codeTried: async () => {}, publicQuote: () => ({}),
}))
vi.mock('@/lib/http/bag-token', () => ({ bagOf: async () => null }))
const results: unknown[] = []
vi.mock('@/lib/orders/place', () => ({ placeOrder: vi.fn(async () => { const r = results.shift(); if (r instanceof Error) throw r; return r }) }))
vi.mock('@/lib/ekcode/handshake', () => ({ sessionToken: async () => null }))
vi.mock('@/lib/outbox/drain', () => ({ drainSoon: () => {} }))

const { POST } = await import('../route')
const body = { idempotencyKey: 'k'.repeat(22), bag: [{ variantId: '11111111-1111-4111-8111-111111111111', qty: 1 }], method: 'cod', expectedTotal: 99900,
  address: { name: 'Int Shopper', phone: '9829012345', addressLine: '12 MG Road', area: 'Vaishali Nagar', landmark: '', pincode: '302021', city: 'Jaipur', state: 'Rajasthan', email: '' } }
const tap = async (result: unknown) => { results.push(result); return (await POST(new Request('http://x/api/shop/orders', { method: 'POST', body: JSON.stringify(body) }))).status }
const placed = (fresh: boolean) => ({ kind: 'placed', token: 't', number: 1001, method: 'cod', total: 99900, pay: null, fresh })
const phoneCount = () => counts.get('shop_place:phone:t1:9829012345') ?? 0

describe('the phone limit counts orders, not taps', () => {
  beforeEach(() => { counts.clear(); results.length = 0; net.ip = '1.2.3.4' })
  it('a "changed", a refusal, a busy, a failure and a retry that finds its order all give the try back', async () => {
    expect(await tap({ kind: 'changed', quote: {} })).toBe(409)
    expect(await tap({ kind: 'refused', status: 422, error: 'no' })).toBe(422)
    expect(await tap({ kind: 'refused', status: 503, error: 'busy' })).toBe(503)
    expect(await tap(new Error('boom'))).toBe(500)
    expect(await tap(placed(false))).toBe(200)
    expect(phoneCount()).toBe(0)
  })
  it('five orders an hour, however many taps between them; the sixth order is refused', async () => {
    for (let i = 0; i < 5; i++) {
      expect(await tap({ kind: 'changed', quote: {} })).toBe(409) // a price changed: not an order
      expect(await tap(placed(true))).toBe(200)
    }
    expect(phoneCount()).toBe(5)
    expect(await tap(placed(true))).toBe(429)
    expect(phoneCount()).toBe(5) // the refused try is given back too: the count is the orders
  })
  it('busy gives the network its try back too; a try the network refuses counts no phone', async () => {
    expect(await tap({ kind: 'refused', status: 503, error: 'busy' })).toBe(503)
    expect(counts.get('shop_place:ip:t1:1.2.3.4') ?? 0).toBe(0)
    counts.set('shop_place:ip:t1:1.2.3.4', 120) // the network at its ceiling
    expect(await tap(placed(true))).toBe(429)
    expect(phoneCount()).toBe(0)
  })
  it('an IPv6 /48 counts orders, never failing tries: every try that writes no order gives it back; the /64 keeps them', async () => {
    net.ip = '2401:4900:1c2a:7f00::/64'
    const site = () => counts.get('shop_place:site:t1:2401:4900:1c2a::/48') ?? 0
    const network = () => counts.get('shop_place:ip:t1:2401:4900:1c2a:7f00::/64') ?? 0
    expect(await tap({ kind: 'changed', quote: {} })).toBe(409)
    expect(await tap({ kind: 'refused', status: 422, error: 'no' })).toBe(422)
    expect(await tap({ kind: 'refused', status: 503, error: 'busy' })).toBe(503)
    expect(await tap(new Error('boom'))).toBe(500)
    expect(await tap(placed(false))).toBe(200)
    expect(site()).toBe(0)
    expect(network()).toBe(4) // the /64 counts every try (busy given back)
    expect(await tap(placed(true))).toBe(200)
    expect(site()).toBe(1)
    // The /48 at its ceiling: refused, and the refused try is given back too (it stays at the ceiling, never past it).
    counts.set('shop_place:site:t1:2401:4900:1c2a::/48', 600)
    expect(await tap(placed(true))).toBe(429)
    expect(site()).toBe(600)
    // The /64 at its ceiling: refused before the /48 is counted.
    counts.set('shop_place:site:t1:2401:4900:1c2a::/48', 10); counts.set('shop_place:ip:t1:2401:4900:1c2a:7f00::/64', 120)
    expect(await tap(placed(true))).toBe(429)
    expect(site()).toBe(10)
  })
})
