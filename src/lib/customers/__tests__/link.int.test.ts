// Customers CM·1 on a real Postgres (tenant A of the proof; skipped unless INT_DB_HOST is set, as in CI): a placed order
// joins its phone's customer, made the first time; a second order with the same phone joins the same customer and never
// renames it; an online order not yet paid joins nobody; an EkCode customer keeps its name and pairwise. Orders cannot be
// deleted by frata_app, so each run uses its own numbers and phone.
import { describe, expect, it } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'
const A = '11111111-1111-1111-1111-111111111111'

describe.skipIf(!host)('a placed order joins its phone\'s customer', () => {
  it('creates once, links again, skips unpaid online orders, never renames', async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    const { withTenant } = await import('@/lib/db/tenant')
    const { orders } = await import('@/lib/db/schema-orders')
    const { shopCustomers } = await import('@/lib/db/schema-customers')
    const { linkPlacedOrder, startingName } = await import('../link')
    const { and, eq } = await import('drizzle-orm')

    const base = 960_000 + (Date.now() % 30_000) * 10
    const phone = `9${String(Date.now()).slice(-9)}`
    const order = (n: number, o: Partial<typeof orders.$inferInsert> = {}) => withTenant(A, async (tx) => {
      const [r] = await tx.insert(orders).values({ tenantId: A, number: base + n, paymentMethod: 'cod', placedAt: new Date(), customerName: '  Meera   Iyer ', phone, subtotal: 100000, total: 100000, ...o })
        .returning({ id: orders.id })
      return r!.id
    })
    const link = (id: string) => withTenant(A, (tx) => linkPlacedOrder(tx, A, id))
    const customerOf = async (id: string) => (await withTenant(A, (tx) => tx.select({ c: orders.customerId }).from(orders).where(eq(orders.id, id))))[0]!.c

    const first = await order(1)
    const c1 = await link(first)
    expect(c1).not.toBeNull()
    const [row] = await withTenant(A, (tx) => tx.select().from(shopCustomers).where(and(eq(shopCustomers.tenantId, A), eq(shopCustomers.phone, phone))))
    expect(row).toMatchObject({ name: 'Meera Iyer', source: 'checkout' })

    // The same phone again, another name typed: the same customer, its name unchanged.
    const second = await order(2, { customerName: 'Someone Else' })
    expect(await link(second)).toBe(c1)
    expect((await withTenant(A, (tx) => tx.select({ n: shopCustomers.name }).from(shopCustomers).where(eq(shopCustomers.id, c1!))))[0]!.n).toBe('Meera Iyer')
    expect(await link(second)).toBe(c1) // twice is once

    // An online order not yet paid is not placed: nobody's.
    const unpaid = await order(3, { paymentMethod: 'prepaid', payBy: new Date(Date.now() + 600_000) })
    expect(await link(unpaid)).toBeNull()
    expect(await customerOf(unpaid)).toBeNull()
    // Once paid it joins.
    await withTenant(A, (tx) => tx.update(orders).set({ paidAt: new Date() }).where(eq(orders.id, unpaid)))
    expect(await link(unpaid)).toBe(c1)

    // An erased order (no phone) joins nobody.
    const erased = await order(4, { phone: '' })
    expect(await link(erased)).toBeNull()

    expect(startingName('   ')).toBe('Shopper')
    expect(startingName('x'.repeat(90))).toHaveLength(80)
  })
})
