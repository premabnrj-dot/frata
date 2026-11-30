// Placing on a real Postgres (a throwaway shop made from shop A of the proof; skipped unless INT_DB_HOST is set, as in
// CI), speed 2·5: the order number is the shop's counter's, taken LAST in the placement (held for one statement), so
// eight placements at once get eight different numbers in one run, and no committed order ever has its placeholder. An
// online order asks Razorpay with what its placement read (no transaction of its own) and stores its Razorpay order once.
// Razorpay is stubbed; nothing leaves the machine. The throwaway shop and its orders are left in the proof database.
import { describe, expect, it, vi } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'
const PROOF_A = '11111111-1111-1111-1111-111111111111'
const address = (phone: string) => ({ name: 'Int Shopper', phone, addressLine: '12 MG Road', area: 'Vaishali Nagar', landmark: '', pincode: '302021', city: 'Jaipur', state: 'Rajasthan' as const, email: null })
const asked: { amount: number; receipt: string }[] = []

describe.skipIf(!host)('order numbers and online placement', () => {
  it('numbers are the counter’s, never a placeholder; an online order gets its Razorpay order in one more transaction', async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    process.env.PAYMENT_KEYS_SECRET ??= 'int-test-only'
    vi.doMock('@/lib/payments/razorpay', async (orig) => ({ ...(await orig<typeof import('@/lib/payments/razorpay')>()),
      createOrder: async (_k: unknown, o: { amount: number; receipt: string }) => { asked.push(o); return { ok: true as const, id: `order_INTN${asked.length}${Date.now() % 1e6}` } } }))
    const { default: postgres } = await import('postgres')
    const { withTenant } = await import('@/lib/db/tenant')
    const { products, variants } = await import('@/lib/db/schema-catalogue')
    const { saveKeys } = await import('@/lib/payments/keys')
    const { placeOrder } = await import('@/lib/orders/place')
    const { quoteData } = await import('@/lib/queries/checkout')
    const { quote } = await import('@/domains/checkout/quote')

    const stamp = Date.now()
    const slug = `int-number-${stamp}`
    const HOST = `${slug}.frata.store`
    const su = postgres(process.env.ADMIN_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 1, onnotice: () => {} })
    const [{ id: A }] = await su<[{ id: string }]>`insert into tenants (slug, name) values (${slug}, 'Int number') returning id`
    await su`create temp table number_shop as select * from shop_settings where tenant_id = ${PROOF_A}`
    await su`update number_shop set tenant_id = ${A}, published_at = now(), cod_on = true, cod_min = 0, cod_max = 0, cod_charge = 0, shipping_flat = 0, free_shipping_above = 0, cod_blocked_pincodes = '{}'`
    await su`insert into shop_settings select * from number_shop`
    const v = await withTenant(A, async (tx) => {
      await saveKeys(tx, A, { keyId: `rzp_live_INTN${stamp}`, keySecret: 'int-secret' })
      const [p] = await tx.insert(products).values({ tenantId: A, handle: slug, title: 'Int tee', options: ['Size'], status: 'active', hsn: '6109' }).returning({ id: products.id })
      const [x] = await tx.insert(variants).values({ tenantId: A, productId: p!.id, optionValues: ['M'], price: 99900, stock: 100 }).returning({ id: variants.id })
      return x!.id
    })
    // Online payment needs live keys whose webhook has worked, and this address approved in Razorpay (D1·8).
    const [{ uid }] = await su<[{ uid: string }]>`select id as uid from auth.users limit 1`
    await su`update payment_keys set webhook_seen_at = now() where tenant_id = ${A}`
    await su`update shop_names set razorpay_ok_at = now(), razorpay_ok_by = ${uid} where tenant_id = ${A}`
    try {
      const bag = [{ variantId: v, qty: 1 }]
      const now = new Date()
      const d = await quoteData(A, [v], now, null, HOST)
      const q = quote(bag, d.rows, d.shop!, now, '302021', { offers: d.offers })
      const key = (n: number) => `num${stamp}${n}`.padEnd(22, 'x').slice(0, 22)

      // Eight at once (every slot): eight orders, KS-1001 … 1008, each its own.
      const outs = await Promise.all(Array.from({ length: 8 }, (_, i) => placeOrder(A, { host: HOST, idempotencyKey: key(i), bag, address: address(`98293${String(stamp).slice(-4)}${i}`), method: 'cod', expectedTotal: q.cod.total, facts: {} })))
      expect(outs.every((o) => o.kind === 'placed')).toBe(true)
      expect(outs.map((o) => (o.kind === 'placed' ? o.number : 0)).sort()).toEqual([1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008])
      const [{ low, n }] = await su<[{ low: number; n: number }]>`select min(number)::int low, count(*)::int n from orders where tenant_id = ${A}`
      expect({ low, n }).toEqual({ low: 1001, n: 8 })

      // Online: Razorpay asked once for the amount shown and the order's number; its order stored, and a retry of the
      // same try finds the order and the same Razorpay order (asked no more).
      const p1 = await placeOrder(A, { host: HOST, idempotencyKey: key(20), bag, address: address(`98294${String(stamp).slice(-4)}0`), method: 'prepaid', expectedTotal: q.prepaid.total, facts: {} })
      expect(p1).toMatchObject({ kind: 'placed', number: 1009, method: 'prepaid', pay: { amount: q.prepaid.total, name: 'Int Shopper', shop: 'Int number' } })
      expect(asked).toEqual([expect.objectContaining({ amount: q.prepaid.total, receipt: expect.stringMatching(/^1009-/) })])
      const [stored] = await su<[{ rzp: string }]>`select razorpay_order_id rzp from orders where tenant_id = ${A} and number = 1009`
      expect(p1.kind === 'placed' && p1.pay?.razorpayOrderId).toBe(stored.rzp)
      const again = await placeOrder(A, { host: HOST, idempotencyKey: key(20), bag, address: address(`98294${String(stamp).slice(-4)}0`), method: 'prepaid', expectedTotal: q.prepaid.total, facts: {} })
      expect(again).toMatchObject({ kind: 'placed', number: 1009, fresh: false, pay: { razorpayOrderId: stored.rzp } })
      expect(asked.length).toBe(1)
    } finally {
      await su.end()
      vi.doUnmock('@/lib/payments/razorpay')
    }
  }, 30_000)
})
