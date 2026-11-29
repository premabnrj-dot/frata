// Console › Customers' reads on a real Postgres (tenant A of the proof; skipped unless INT_DB_HOST is set, as in CI):
// figures from placed, uncancelled orders; came back counted once; spent is delivered net revenue less credit notes; a
// chip and a search narrow the list; one customer reads with its orders; another shop's id reads nothing.
import { describe, expect, it, vi } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'
const A = '11111111-1111-1111-1111-111111111111'
const B = '22222222-2222-2222-2222-222222222222'

// The minute's cache is Next's; here every read is live.
vi.mock('@/lib/queries/storefront', () => ({ shopCached: (_n: string, _s: string, fn: (...a: unknown[]) => unknown) => fn }))

describe.skipIf(!host)('Console › Customers reads', () => {
  it('works out each figure from the orders, narrows by chip and search, and reads one customer', async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    const { withTenant } = await import('@/lib/db/tenant')
    const { orders } = await import('@/lib/db/schema-orders')
    const { linkPlacedOrder } = await import('@/lib/customers/link')
    const { customersPage, customerView } = await import('../customers-list')

    const now = new Date()
    const base = 970_000 + (Date.now() % 20_000) * 10
    const phone = `8${String(Date.now()).slice(-9)}`
    const ago = (d: number) => new Date(now.getTime() - d * 86_400_000)
    const order = (n: number, o: Partial<typeof orders.$inferInsert> & { placedAt: Date }) => withTenant(A, async (tx) => {
      const [r] = await tx.insert(orders).values({ tenantId: A, number: base + n, paymentMethod: 'cod', customerName: 'Ritu Sharma', phone, subtotal: 118000, total: 118000, gstTotal: 18000, ...o })
        .returning({ id: orders.id })
      await linkPlacedOrder(tx, A, r!.id)
      return r!.id
    })
    await order(1, { placedAt: ago(90), shippedAt: ago(88), deliveredAt: ago(85) })          // delivered: kept 1,00,000
    await order(2, { placedAt: ago(60), shippedAt: ago(58), rtoInitiatedAt: ago(55) })        // came back
    await order(3, { placedAt: ago(30), shippedAt: ago(28), rtoInitiatedAt: ago(25), rtoDeliveredAt: ago(20) }) // came back, received
    await order(4, { placedAt: ago(1) })                                                       // to confirm
    await order(5, { placedAt: ago(2), cancelledAt: ago(1) })                                  // cancelled: not counted
    await order(6, { placedAt: ago(3), paymentMethod: 'prepaid', payBy: new Date(now.getTime() + 600_000) }) // unpaid online: not placed

    const found = await customersPage(A, { chip: 'all', q: phone, page: 1, now })
    expect(found.rows).toHaveLength(1)
    const r = found.rows[0]!
    expect(r).toMatchObject({ name: 'Ritu Sharma', phone, orders: 4, delivered: 1, cameBack: 2, spent: 100000 })

    expect((await customersPage(A, { chip: 'came_back', q: phone, page: 1, now })).rows).toHaveLength(1)
    expect((await customersPage(A, { chip: 'repeat', q: phone, page: 1, now })).rows).toHaveLength(0)
    expect((await customersPage(A, { chip: 'all', q: phone.slice(0, 6), page: 1, now })).rows.some((x) => x.id === r.id)).toBe(true)
    expect((await customersPage(A, { chip: 'all', q: 'ritu sharma', page: 1, now })).rows.some((x) => x.id === r.id)).toBe(true)
    expect(found.counts.all).toBeGreaterThanOrEqual(1)

    // "All" with no chip or search takes the page's ids first, then their figures (speed plan 3·4): each row equals the
    // same customer's row as the search path (every customer's figures, then filtered) works it out, newest first.
    const plain = await customersPage(A, { chip: 'all', page: 1, now })
    expect(plain.rows.find((x) => x.id === r.id)).toEqual(r)
    for (const row of plain.rows.slice(0, 5)) expect((await customersPage(A, { chip: 'all', q: row.phone, page: 1, now })).rows.find((x) => x.id === row.id)).toEqual(row)
    expect(plain.rows.map((x) => x.lastAt)).toEqual([...plain.rows.map((x) => x.lastAt)].sort().reverse())

    const v = await customerView(A, r.id, now)
    expect(v).toMatchObject({ orders: 4, cod: 4, online: 0, ekcode: false })
    expect(v!.orderList.map((o) => o.state)).toEqual(['unconfirmed', 'cancelled', 'rto_received', 'rto', 'delivered'])
    expect(await customerView(B, r.id, now)).toBeNull()
    expect(await customerView(A, 'not-a-uuid', now)).toBeNull()
  })
})
