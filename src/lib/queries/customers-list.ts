import 'server-only'
import { sql, type SQL } from 'drizzle-orm'
import { CUSTOMERS_PAGE, readSearch, type Chip } from '@/domains/customers/list'
import { escapeLike } from '@/domains/orders/search'
import type { OrderState } from '@/domains/orders/order-state'
import { monthStartIST } from '@/domains/time/month'
import type { Tx } from '@/lib/db'
import { cameBackSql, currentMethodSql, placedSql, stateSql } from '@/lib/db/order-predicates'
import { withTenant } from '@/lib/db/tenant'
import { arrayParam } from '@/lib/db/sql-array'
import { shopCached } from './storefront'

// =============================================================================
// FILE: src/lib/queries/customers-list.ts — CONSOLE › CUSTOMERS' READS (Customers CM·1, plan docs/plans/2026-11-29-customers.md
// task 4). Console only: never imported by shop pages, the Storefront API or a Builder's code (check:tenant). Every figure is
// worked out from the shop's orders when read, never stored: an order counts once it is placed (placedSql) and not cancelled;
// came back is cameBackSql; spent is what the shop kept, delivered orders' net revenue less what credit notes gave back
// (creditedSql's notes). The first page with no chip or search, and the chip counts, are cached a minute per shop (up to a minute behind an order's change, accepted in the plan) (a 60k-customer
// shop takes 120–260 ms to work them out: speed review 2026-11-29); a chip, a search or page 2 reads live.
// =============================================================================

export type CustomerRow = { id: string; name: string; phone: string; orders: number; delivered: number; cameBack: number; spent: number; firstAt: string; lastAt: string }
export type ChipCounts = Record<Chip, number>
export type CustomersPage = { rows: CustomerRow[]; counts: ChipCounts; more: boolean }

/** One row per customer of the shop with a counted order, with its figures, as a subquery named `s`. A counted order is a
 *  placed, uncancelled order here, or an uncancelled past order from the store the shop moved from (Bring your store: history
 *  with no totals, so it adds to orders, delivered and came back, never to spent; it carries no name). */
const statsSql = (tenantId: string, ids?: readonly string[]): SQL => sql`(
  select c.id, c.phone,
    coalesce((array_agg(u.name order by u.placed_at desc) filter (where u.name is not null))[1], c.name) as name,
    count(*)::int as orders,
    count(*) filter (where u.delivered)::int as delivered,
    count(*) filter (where u.came_back)::int as came_back,
    coalesce(sum(u.net) filter (where u.delivered), 0)::bigint as delivered_net,
    min(u.placed_at) as first_at, max(u.placed_at) as last_at
  from (
    select o.customer_id as cid, o.placed_at, case when o.erased_at is null then nullif(btrim(o.customer_name), '') end as name,
      (o.delivered_at is not null and not ${cameBackSql('o')}) as delivered, ${cameBackSql('o')} as came_back, o.net_revenue as net
    from orders o
    where o.tenant_id = ${tenantId} and o.customer_id is not null and o.cancelled_at is null and ${placedSql('o')}${ids ? sql` and o.customer_id = any(${arrayParam(ids, 'uuid')})` : sql``}
    union all
    select c2.id, p.placed_at, null, p.outcome = 'delivered', p.outcome = 'came_back', 0
    from past_orders p join shop_customers c2 on c2.tenant_id = p.tenant_id and c2.phone = p.phone
    where p.tenant_id = ${tenantId} and p.outcome <> 'cancelled'${ids ? sql` and c2.id = any(${arrayParam(ids, 'uuid')})` : sql``}
  ) u join shop_customers c on c.tenant_id = ${tenantId} and c.id = u.cid
  group by c.id, c.phone, c.name
) s`

/** The ids of one page of "All" (no chip, no search), newest last order first: the same counted orders as statsSql and
 *  its order (last_at desc, id), without working out anyone's figures (speed plan 3·4: a page past the first re-aggregated
 *  every customer's orders, names and money to show 50). No join to shop_customers: orders_customer_fk keeps every
 *  customer_id a row of this shop's, and the past-orders branch reaches its customer through one. */
const allIdsSql = (tenantId: string, offset: number): SQL => sql`select u.cid as id from (
    select o.customer_id as cid, o.placed_at from orders o
    where o.tenant_id = ${tenantId} and o.customer_id is not null and o.cancelled_at is null and ${placedSql('o')}
    union all
    select c2.id, p.placed_at from past_orders p join shop_customers c2 on c2.tenant_id = p.tenant_id and c2.phone = p.phone
    where p.tenant_id = ${tenantId} and p.outcome <> 'cancelled'
  ) u
  group by u.cid order by max(u.placed_at) desc, u.cid limit ${CUSTOMERS_PAGE + 1} offset ${offset}`

/** What credit notes gave back on a customer's delivered orders (taxable value, as creditedSql counts it). */
const creditsSql = (tenantId: string, ids?: readonly string[]): SQL => sql`(
  select o.customer_id, sum(cn.taxable)::bigint as credited
  from credit_notes cn join orders o on o.tenant_id = cn.tenant_id and o.id = cn.order_id
  where cn.tenant_id = ${tenantId} and o.customer_id is not null and o.delivered_at is not null and cn.kind in ('return', 'discount', 'goodwill')${ids ? sql` and o.customer_id = any(${arrayParam(ids, 'uuid')})` : sql``}
  group by o.customer_id
) k`

const chipWhere = (chip: Chip, now: Date): SQL => chip === 'repeat' ? sql`s.delivered >= 2` : chip === 'came_back' ? sql`s.came_back >= 1`
  : chip === 'new' ? sql`s.first_at >= ${monthStartIST(now).toISOString()}::timestamptz` : sql`true`

const searchWhere = (q: string | undefined): SQL => {
  const s = readSearch(q)
  if (s.kind === 'phone') return s.exact ? sql`s.phone = ${s.digits}` : sql`s.phone like ${escapeLike(s.digits) + '%'}`
  if (s.kind === 'name') return sql`s.name ilike ${'%' + escapeLike(s.text) + '%'}`
  return sql`true`
}

type Raw = { id: string; name: string; phone: string; orders: number; delivered: number; came_back: number; delivered_net: string | number; credited: string | number | null; first_at: Date | string; last_at: Date | string }
const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : new Date(d).toISOString())
const toRow = (r: Raw): CustomerRow => ({
  id: r.id, name: r.name, phone: r.phone, orders: Number(r.orders), delivered: Number(r.delivered), cameBack: Number(r.came_back),
  spent: Math.max(0, Number(r.delivered_net) - Number(r.credited ?? 0)), firstAt: iso(r.first_at), lastAt: iso(r.last_at),
})

/** One page of the list inside the caller's transaction (exported for its int test). */
export async function pageIn(tx: Tx, tenantId: string, chip: Chip, q: string | undefined, page: number, now: Date): Promise<{ rows: CustomerRow[]; more: boolean }> {
  const offset = (Math.max(1, Math.min(page, 1000)) - 1) * CUSTOMERS_PAGE
  if (chip === 'all' && readSearch(q).kind === 'none') {
    // "All": the page's ids first, then the figures for those 51 only (speed plan 3·4). A chip or a search filters on
    // the figures themselves, so it still works them out for everyone.
    const ids = (await tx.execute<{ id: string }>(allIdsSql(tenantId, offset))).map((r) => r.id)
    if (!ids.length) return { rows: [], more: false }
    const rows = await tx.execute<Raw>(sql`select s.*, k.credited from ${statsSql(tenantId, ids)} left join ${creditsSql(tenantId, ids)} on k.customer_id = s.id
      order by s.last_at desc, s.id`)
    return { rows: rows.slice(0, CUSTOMERS_PAGE).map(toRow), more: ids.length > CUSTOMERS_PAGE }
  }
  const rows = await tx.execute<Raw>(sql`select s.*, k.credited from ${statsSql(tenantId)} left join ${creditsSql(tenantId)} on k.customer_id = s.id
    where ${chipWhere(chip, now)} and ${searchWhere(q)} order by s.last_at desc, s.id limit ${CUSTOMERS_PAGE + 1} offset ${offset}`)
  return { rows: rows.slice(0, CUSTOMERS_PAGE).map(toRow), more: rows.length > CUSTOMERS_PAGE }
}

async function countsIn(tx: Tx, tenantId: string, now: Date): Promise<ChipCounts> {
  const [r] = await tx.execute<{ all: number; repeat: number; came_back: number; new: number }>(sql`select count(*)::int as all,
    count(*) filter (where ${chipWhere('repeat', now)})::int as repeat, count(*) filter (where ${chipWhere('came_back', now)})::int as came_back,
    count(*) filter (where ${chipWhere('new', now)})::int as new from ${statsSql(tenantId)}`)
  return { all: Number(r?.all ?? 0), repeat: Number(r?.repeat ?? 0), came_back: Number(r?.came_back ?? 0), new: Number(r?.new ?? 0) }
}

async function firstLook(tenantId: string, now: Date): Promise<CustomersPage> {
  return withTenant(tenantId, async (tx) => {
    await tx.execute(sql`set local work_mem = '32MB'`)
    const [p, counts] = await Promise.all([pageIn(tx, tenantId, 'all', undefined, 1, now), countsIn(tx, tenantId, now)])
    return { ...p, counts }
  }, { snapshot: true })
}

/** The first page and the counts, a minute per shop (the month for "New this month" is read when worked out). */
const cachedFirst = shopCached('customers-v1', 'shop', async (tenantId: string) => firstLook(tenantId, new Date()), 60)

export async function customersPage(tenantId: string, ask: { chip: Chip; q?: string; page: number; now: Date }): Promise<CustomersPage> {
  const plain = ask.chip === 'all' && readSearch(ask.q).kind === 'none' && ask.page <= 1
  if (plain) return cachedFirst(tenantId)
  // The counts come from the cached first look, outside the page's own transaction (never a cached loader inside one).
  const [p, first] = await Promise.all([
    withTenant(tenantId, async (tx) => { await tx.execute(sql`set local work_mem = '32MB'`); return pageIn(tx, tenantId, ask.chip, ask.q, ask.page, ask.now) }, { snapshot: true }),
    cachedFirst(tenantId),
  ])
  return { ...p, counts: first.counts }
}

// ── One customer ────────────────────────────────────────────────────────────────────────────────────────────────────

export type CustomerOrder = { id: string; number: number; placedAt: string; total: number; state: OrderState }
export type CustomerView = CustomerRow & { cod: number; online: number; updates: { at: string } | null; ekcode: boolean; orderList: CustomerOrder[]; oldStore: number }

/** One customer of the shop by id, with their orders (newest first, 50) and how they pay. Null when not this shop's. */
export async function customerView(tenantId: string, id: string, now: Date): Promise<CustomerView | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return null
  return withTenant(tenantId, async (tx) => {
    const [stats, list, extra] = await Promise.all([
      tx.execute<Raw>(sql`select s.*, k.credited from ${statsSql(tenantId)} left join ${creditsSql(tenantId)} on k.customer_id = s.id where s.id = ${id}`),
      tx.execute<{ id: string; number: number; placed_at: Date | string; total: string | number; state: OrderState }>(sql`select o.id, o.number, o.placed_at, o.total, ${stateSql(now, 'o')} as state
        from orders o where o.tenant_id = ${tenantId} and o.customer_id = ${id} and ${placedSql('o')} order by o.placed_at desc limit 50`),
      tx.execute<{ cod: number; online: number; updates_at: Date | string | null; ekcode: boolean; old_store: number }>(sql`select
        count(*) filter (where ${currentMethodSql('o')} = 'cod' and o.cancelled_at is null)::int as cod,
        count(*) filter (where ${currentMethodSql('o')} = 'prepaid' and o.cancelled_at is null)::int as online,
        max(o.wa_opt_in_at) as updates_at,
        exists (select 1 from customer_sessions cs where cs.tenant_id = ${tenantId} and cs.customer_id = ${id}) as ekcode,
        (select count(*)::int from past_orders p join shop_customers c on c.tenant_id = p.tenant_id and c.phone = p.phone where p.tenant_id = ${tenantId} and c.id = ${id}) as old_store
        from orders o where o.tenant_id = ${tenantId} and o.customer_id = ${id} and ${placedSql('o')}`),
    ])
    const s = stats[0]
    if (!s) return null
    const e = extra[0]
    return {
      ...toRow(s), cod: Number(e?.cod ?? 0), online: Number(e?.online ?? 0), updates: e?.updates_at ? { at: iso(e.updates_at) } : null, ekcode: !!e?.ekcode, oldStore: Number(e?.old_store ?? 0),
      orderList: list.map((o) => ({ id: o.id, number: Number(o.number), placedAt: iso(o.placed_at), total: Number(o.total), state: o.state })),
    }
  }, { snapshot: true })
}
