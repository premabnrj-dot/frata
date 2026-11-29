// Analytics reads what credit notes gave back, and which returns were restocked, once per shop (speed plan 3·3):
// creditsByOrderSql and restockedOrdersSql must equal the per-order subqueries every other read uses (creditedSql,
// returnedSql, restockedCostSql, rtoRestockedSql) on every order of the shop. Fixture orders of tenant A of the proof
// cover each rule's edge (a return inside and outside its window, two returns on one order, discount, goodwill, a
// reversal, restocked lines with and without a cost, came-back events restocked, not, and undone); rolled back. The
// credits set reads only orders placed in the range it is given: an order outside it has no row. CI: job `test`, step "Admin
// library and order predicates on the migrated database" (INT_DB_HOST set, .github/workflows/test.yml). Skipped unless INT_DB_HOST is set (CI).
// INT_TENANT points it at another shop (the 10× seed's 'aaaaaaaa-0000-0000-0000-000000000001' in frata_speed).
import { describe, expect, it } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'
const A = process.env.INT_TENANT ?? '11111111-1111-1111-1111-111111111111'

describe.skipIf(!host)('Analytics credits and restocked, once per shop', () => {
  it('equal the per-order subqueries on every order of the shop', { timeout: 120_000 }, async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    const { withTenant } = await import('@/lib/db/tenant')
    const p = await import('@/lib/db/order-predicates')
    const { sql } = await import('drizzle-orm')
    const ROLLBACK = new Error('rollback')
    const now = new Date('2032-06-01T10:00:00Z')
    const day = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString()
    let n = 960_000 + Math.floor(Math.random() * 9_000)
    const by = '99999999-9999-9999-9999-999999999999'

    await withTenant(A, async (tx) => {
      // Every order's per-order subqueries, at once: minutes on the 10× seed, not the app's ceiling.
      await tx.execute(sql`select set_config('statement_timeout', '110s', true)`)
      const order = async (o: { delivered?: number; shipped?: number; rto?: number; returnDays?: number; cogs?: number | null }) => {
        const [r] = await tx.execute<{ id: string }>(sql`insert into orders (tenant_id, number, payment_method, subtotal, total, merchandise_net, cogs, placed_at, packed_at, shipped_at, delivered_at, rto_initiated_at, return_days, invoice_number)
          values (${A}, ${n++}, 'cod', 100000, 100000, 95238, ${o.cogs === undefined ? 40000 : o.cogs}, ${day(60)}::timestamptz, ${day(58)}::timestamptz, ${o.shipped === undefined ? null : day(o.shipped)}::timestamptz,
            ${o.delivered === undefined ? null : day(o.delivered)}::timestamptz, ${o.rto === undefined ? null : day(o.rto)}::timestamptz, ${o.returnDays ?? null}, ${`CR/${n}`}) returning id`)
        const [l] = await tx.execute<{ id: string }>(sql`insert into order_lines (tenant_id, order_id, title, qty, unit_price, taxable_value, unit_cost)
          values (${A}, ${r!.id}, 'Kurta', 2, 50000, 47619, ${o.cogs === null ? null : 20000}) returning id`)
        return { id: r!.id, line: l!.id }
      }
      const note = async (o: { id: string; line: string }, kind: string, taxable: number, issued: number, restocked = 0) => {
        const reason = ({ reversal: 'came_back', return: 'returned', discount: 'discount', goodwill: 'goodwill' } as Record<string, string>)[kind]!
        const [c] = await tx.execute<{ id: string }>(sql`insert into credit_notes (tenant_id, order_id, number, against_invoice, reason, taxable, cgst, sgst, igst, total, issued_at, issued_by, kind)
          values (${A}, ${o.id}, ${`CN${n++ % 1e7}`}, 'INV', ${reason}, ${taxable}, 0, 0, 0, ${taxable}, ${day(issued)}::timestamptz, ${by}, ${kind}) returning id`)
        if (kind === 'return' || kind === 'reversal') await tx.execute(sql`insert into credit_note_lines (tenant_id, credit_note_id, order_line_id, qty, taxable, gst, gst_bps, restocked_qty)
          values (${A}, ${c!.id}, ${o.line}, 2, ${taxable}, 0, 0, ${restocked})`)
      }
      const cameBack = async (o: { id: string }, restocked: boolean, undone = false) => {
        const [e] = await tx.execute<{ id: string }>(sql`insert into order_events (tenant_id, order_id, kind, actor_kind, reason, at) values (${A}, ${o.id}, 'rto', 'system', ${restocked ? 'restocked' : null}, ${day(5)}::timestamptz) returning id`)
        if (undone) await tx.execute(sql`insert into order_events (tenant_id, order_id, kind, actor_kind, undoes, at) values (${A}, ${o.id}, 'undone', 'system', ${e!.id}, ${day(4)}::timestamptz)`)
      }

      // Delivered 50 days ago with a 7-day return window: a note counts for the fee until 7 + 15 days after, 28 days ago.
      const d = await order({ shipped: 55, delivered: 50, returnDays: 7 })
      await note(d, 'return', 10000, 45, 1) // inside the window, one piece restocked
      await note(d, 'return', 7000, 10, 2) // after the window: credited, not returned for the fee; two pieces restocked
      await note(d, 'discount', 3000, 15)
      await note(d, 'goodwill', 500, 10)
      await note(d, 'reversal', 95238, 9) // the outcome itself: counted by none of the three
      const shippedOnly = await order({ shipped: 40 }) // assumed delivered after 30 days
      await note(shippedOnly, 'return', 4000, 12)
      const noCost = await order({ shipped: 30, delivered: 26, cogs: null })
      await note(noCost, 'return', 2000, 25, 1) // restocked, its line has no cost: puts nothing back
      const future = await order({ shipped: 30, delivered: 26 })
      await note(future, 'return', 1500, -3) // issued after `now`: not yet returned for the fee
      const twice = await order({ shipped: 40, delivered: 35, returnDays: 30 }) // two returns on one order: both summed
      await note(twice, 'return', 6000, 30, 1); await note(twice, 'return', 2500, 20, 1)
      const back = await order({ shipped: 30, rto: 10 }); await cameBack(back, true)
      const backKept = await order({ shipped: 30, rto: 10 }); await cameBack(backKept, false)
      const backUndone = await order({ shipped: 30, rto: 10 }); await cameBack(backUndone, true, true)
      const notStarted = await order({ shipped: 30 }); await cameBack(notStarted, true) // a restocked event but no return started

      const all = { from: new Date('2000-01-01T00:00:00Z'), to: new Date('2100-01-01T00:00:00Z') }
      const rows = await tx.execute<{ id: string; c1: string; c2: string; r1: string; r2: string; s1: string; s2: string; k1: boolean; k2: boolean; g1: string | null; g2: string | null; f1: string; f2: string }>(sql`
        select o.id, ${p.creditedSql('o')} c1, coalesce(cr.credited, 0) c2, ${p.returnedSql('o', now)} r1, coalesce(cr.returned, 0) r2,
               ${p.restockedCostSql('o')} s1, coalesce(cr.restocked, 0) s2, ${p.rtoRestockedSql('o')} k1, ${p.restockedFlagSql('o', 'rs')} k2,
               ${p.cogsSql('o')} g1, ${p.cogsSql('o', sql`coalesce(cr.restocked, 0)`)} g2, ${p.feeBaseSql('o', now)} f1, ${p.feeBaseSql('o', now, sql`coalesce(cr.returned, 0)`)} f2
          from orders o left join ${p.creditsByOrderSql(A, now, all)} cr on cr.order_id = o.id left join ${p.restockedOrdersSql(A)} rs on rs.order_id = o.id
         where o.tenant_id = ${A}`)
      const [{ count }] = await tx.execute<{ count: string }>(sql`select count(*) from orders where tenant_id = ${A}`) as unknown as [{ count: string }]
      expect(rows.length).toBe(Number(count)) // one row per order: neither set fans out
      const diff = rows.filter((r) => Number(r.c1) !== Number(r.c2) || Number(r.r1) !== Number(r.r2) || Number(r.s1) !== Number(r.s2) || r.k1 !== r.k2 || r.g1 !== r.g2 || r.f1 !== r.f2)
      expect(diff).toEqual([])

      // The fixture is not vacuous: each rule's edge came out as the rule says.
      const of = (o: { id: string }) => rows.find((r) => r.id === o.id)!
      expect([Number(of(d).c2), Number(of(d).r2), Number(of(d).s2)]).toEqual([10000 + 7000 + 3000 + 500, 10000, 3 * 20000])
      expect([Number(of(shippedOnly).r2), Number(of(noCost).s2), Number(of(future).r2), Number(of(future).c2)]).toEqual([4000, 0, 0, 1500])
      expect([of(back).k2, of(backKept).k2, of(backUndone).k2, of(notStarted).k2]).toEqual([true, false, false, false])
      expect([Number(of(twice).c2), Number(of(twice).r2), Number(of(twice).s2)]).toEqual([8500, 8500, 2 * 20000])

      // Credits are bounded by the order's own placement (60 days ago), not the note's: a range that ends before it reads
      // none of these orders; one around it reads both, though their notes came weeks later.
      const inRange = async (from: string, to: string) => {
        const [x] = await tx.execute<{ n: number }>(sql`select count(*)::int n from ${p.creditsByOrderSql(A, now, { from: new Date(from), to: new Date(to) })} c where c.order_id in (${d.id}, ${twice.id})`)
        return x!.n
      }
      expect([await inRange(day(200), day(61)), await inRange(day(61), day(59))]).toEqual([0, 2])
      throw ROLLBACK
    }).catch((e) => { if (e !== ROLLBACK) throw e })
  })
})
