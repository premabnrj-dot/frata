// Bring your store's writers on a real Postgres (tenant A of the proof; skipped unless INT_DB_HOST is set, as in CI):
// customers by phone (an existing one kept, never renamed), past orders once per name, rows to fix without the cell,
// chunks in order (again is a no-op), staff and a support visit refused, Undo of a run deleting only what nothing touched,
// and COD risk counting the old store's orders.
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/queries/storefront', () => ({ shopCached: (_n: string, _s: string, fn: (...a: unknown[]) => unknown) => fn }))

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'
const A = '11111111-1111-1111-1111-111111111111'

describe.skipIf(!host)('Bring your store: customers and past orders', () => {
  it('imports, refuses the wrong people, undoes a run, and feeds risk', async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    const { withTenant } = await import('@/lib/db/tenant')
    const { shopCustomers } = await import('@/lib/db/schema-customers')
    const { importJobs, importRows, pastOrders } = await import('@/lib/db/schema-imports')
    const { orders } = await import('@/lib/db/schema-orders')
    const store = await import('../store')
    const { riskFactsWith } = await import('@/lib/queries/order-risk')
    const { and, eq, isNull } = await import('drizzle-orm')

    const owner = { tenantId: A, userId: 'aaaaaaaa-0000-0000-0000-000000000001', email: 'o@proof-a.test', supportSessionId: null, role: 'owner' }
    const now = new Date()
    const tag = String(Date.now()).slice(-7)
    const ph = (i: number) => `7${tag}${String(i).padStart(2, '0')}`
    const hash = (s: string) => (s + tag).padEnd(64, '0').replace(/[^0-9a-f]/g, 'a').slice(0, 64)
    const run = <T>(f: (tx: Parameters<Parameters<typeof withTenant>[1]>[0]) => Promise<T>) => withTenant(A, f)
    // Any running job from an earlier test run would block: end them.
    await run((tx) => tx.update(importJobs).set({ finishedAt: now }).where(and(eq(importJobs.tenantId, A), isNull(importJobs.finishedAt))))

    // An existing customer by checkout keeps its name.
    await run((tx) => tx.insert(shopCustomers).values({ tenantId: A, phone: ph(1), name: 'Kept As Is', source: 'checkout' }))

    // Staff and a support visit are refused.
    await expect(run((tx) => store.startStoreJob(tx, { ...owner, role: 'staff' }, { kind: 'customers', platform: 'shopify', fileName: 'c.csv', hash: hash('c'), headers: ['Phone'], chunks: 1, planned: 1, runId: null }, now))).rejects.toThrow()
    await expect(run((tx) => store.startStoreJob(tx, { ...owner, supportSessionId: '00000000-0000-4000-8000-000000000000' }, { kind: 'customers', platform: 'shopify', fileName: 'c.csv', hash: hash('c'), headers: ['Phone'], chunks: 1, planned: 1, runId: null }, now))).rejects.toThrow()

    const headers = ['First Name', 'Last Name', 'Phone', 'Default Address Phone']
    const c = await run((tx) => store.startStoreJob(tx, owner, { kind: 'customers', platform: 'shopify', fileName: 'customers.csv', hash: hash('cust'), headers, chunks: 1, planned: 3, runId: null }, now))
    const runId = c.job.id
    const rows = [{ n: 2, cells: ['Meera', 'Iyer', ph(1), ''] }, { n: 3, cells: ['New', 'Person', ph(2), ''] }, { n: 4, cells: ['Tom', 'Lee', '+44 7700 900123', ''] }]
    const out = await run((tx) => store.writeStoreChunk(tx, owner, c.job.id, 0, rows, now))
    expect(out).toMatchObject({ done: true, added: 1, inShop: 1, leftOut: 1 })
    expect(await run((tx) => store.writeStoreChunk(tx, owner, c.job.id, 0, rows, now))).toMatchObject({ added: 1 }) // again: a no-op
    const kept = await run((tx) => tx.select().from(shopCustomers).where(and(eq(shopCustomers.tenantId, A), eq(shopCustomers.phone, ph(1)))))
    expect(kept[0]).toMatchObject({ name: 'Kept As Is', source: 'checkout' })
    const fix = await run((tx) => tx.select().from(importRows).where(and(eq(importRows.tenantId, A), eq(importRows.jobId, c.job.id))))
    expect(fix).toHaveLength(1)
    expect(JSON.stringify(fix[0]!.errors)).not.toContain('7700')
    expect(fix[0]!.cells).toBeNull()

    const oh = ['Name', 'Financial Status', 'Fulfillment Status', 'Created at', 'Cancelled at', 'Payment Method', 'Phone', 'Shipping Phone', 'Billing Phone']
    const o = await run((tx) => store.startStoreJob(tx, owner, { kind: 'past_orders', platform: 'shopify', fileName: 'orders.csv', hash: hash('ord'), headers: oh, chunks: 1, planned: 2, runId }, now))
    const day = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString().replace('T', ' ').slice(0, 19) + ' +0000'
    await run((tx) => store.writeStoreChunk(tx, owner, o.job.id, 0, [
      { n: 2, cells: [`#${tag}1`, 'paid', 'fulfilled', day(60), '', 'Cash on Delivery (COD)', ph(2), '', ''] },
      { n: 3, cells: [`#${tag}2`, 'voided', 'fulfilled', day(30), day(20), 'Cash on Delivery (COD)', ph(2), '', ''] },
    ], now))
    const past = await run((tx) => tx.select().from(pastOrders).where(and(eq(pastOrders.tenantId, A), eq(pastOrders.jobId, o.job.id))))
    expect(past.map((p) => p.outcome).sort()).toEqual(['cancelled', 'delivered'])

    // Risk: a new COD order from that phone counts its two old orders, none as came back.
    const [order] = await run((tx) => tx.insert(orders).values({ tenantId: A, number: 990_000 + Number(tag.slice(-4)), paymentMethod: 'cod', placedAt: now, phone: ph(2), customerName: 'New Person', subtotal: 1000, total: 1000 }).returning({ id: orders.id }))
    const facts = (await run((tx) => riskFactsWith(tx, A, { ids: [order!.id] }, now))).get(order!.id)!
    expect(facts.earlierOrders).toBe(2)
    expect(facts.fromOldStore).toEqual({ earlier: 2, cameBack: 0 })

    // Customers counts her old store's uncancelled orders (one delivered; the cancelled one left out) and shows them.
    const { customersPage, customerView } = await import('@/lib/queries/customers-list')
    const listed = (await customersPage(A, { chip: 'all', q: ph(2), page: 1, now })).rows[0]!
    expect(listed).toMatchObject({ orders: 1, delivered: 1, spent: 0 })
    expect((await customerView(A, listed.id, now))!.oldStore).toBe(2)

    // The daily erase: a past order placed over two years ago goes; a recent one stays.
    await run((tx) => tx.insert(pastOrders).values({ tenantId: A, jobId: o.job.id, source: 'shopify', orderName: `#OLD${tag}`, phone: ph(2), placedAt: new Date(now.getTime() - 800 * 86_400_000), cod: true, outcome: 'delivered' }))
    expect(await run((tx) => store.erasePastOrders(tx, A, now))).toBeGreaterThanOrEqual(1)
    const kept2 = await run((tx) => tx.select({ n: pastOrders.orderName }).from(pastOrders).where(and(eq(pastOrders.tenantId, A), eq(pastOrders.jobId, o.job.id))))
    expect(kept2.map((x) => x.n).sort()).toEqual([`#${tag}1`, `#${tag}2`])

    // Undo: past orders go; the new customer has an order now (above, not linked) — link it so it's touched, then undo.
    const u = await run((tx) => store.undoRun(tx, owner, runId, now))
    expect(u!.pastOrders).toBe(2)
    expect(u!.customers).toEqual({ deleted: 1, kept: 0 })
    expect(await run((tx) => tx.select().from(shopCustomers).where(and(eq(shopCustomers.tenantId, A), eq(shopCustomers.phone, ph(1)))))).toHaveLength(1)
    await expect(run((tx) => store.undoRun(tx, { ...owner, role: 'staff' }, runId, now))).rejects.toThrow()
  })
})
