import 'server-only'
import { mainDomainIn } from './addresses'
import { mainAddress } from '@/domains/addresses/names'
import { shopHost } from '@/lib/public-env'
import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm'
import { sourceOfInputs, type Channel } from '@/domains/analytics/source'
import { keptOf, type KeptGroup } from '@/domains/orders/kept'
import { estimateOf } from '@/domains/settings/ship-costs'
import type { MemberRole } from '@/domains/tenancy/roles'
import type { Window } from '@/domains/analytics/period'
import { seriesIn } from './analytics-series'
import type { Totals } from '@/domains/analytics/totals'
import type { Tx } from '@/lib/db'
import { orders, shipments } from '@/lib/db/schema-orders'
import { collections, products } from '@/lib/db/schema-catalogue'
import { attributionInputsSql } from '@/lib/db/attribution-sql'
import { creatorCodeJoinSql } from '@/lib/db/discount-predicates'
import { cogsSql, creditsByOrderSql, currentMethodSql, feeBaseSql, feeBucketSql, restockedFlagSql, restockedOrdersSql, stageSql, salesOrderSql } from '@/lib/db/order-predicates'
import { withTenant } from '@/lib/db/tenant'
import { shopSettings, tenants } from '@/lib/db/schema'
import { orderPrefix } from '@/domains/signup/slug'
import { costsVisibleIn, planHistoryIn, shipCostsIn } from './settings'
import { siteHostIn } from './storefront-api'

// =============================================================================
// FILE: src/lib/queries/analytics.ts
//
// WHERE ORDERS CAME FROM, JUDGED ON DELIVERIES (Analytics A·1; plan docs/plans/2026-11-08-analytics-a1.md § Plan
// review 16, measured at 10×). One tenant transaction: who sees ₹, the plan history and the shipping-cost estimate, then
// ONE grouped read over the period and the one before (orders grouped by their raw attribution inputs, the creator
// code they use, where they stand, and what decides their ₹ kept; money summed in SQL), classified in TypeScript by
// classifySource and summed by keptOf. Never one row per order (52.6 MB at 10×); never a stored classifier output.
// "Orders" are standing or holding orders (as Offers counts them); sales are their totals.
// =============================================================================


export type Stage = 'delivered' | 'rto' | 'lost' | 'on_the_way' | 'not_sent'
export type { Totals }
export type SourceStat = { slug: string; label: string; channel: Channel; cur: Totals; prev: Totals; campaigns: { name: string; cur: Totals }[] }
export type Analytics = {
  /** The window every read used (src/domains/analytics/period.ts): `[start, end)` against `[prevStart, prevEnd)`. */
  window: Window
  costs: boolean
  /** Whether a confirmed shipping-cost estimate exists (else ₹ kept is "before shipping costs"). */
  estimate: boolean
  cur: Totals; prev: Totals
  /** Orders in the period whose source is known (not "Direct or unknown"). */
  known: number
  sources: SourceStat[]
  /** The shop's website host (classifySource's `site`): visits are classified with it too. */
  site: string | null
  /** Pincodes with the most returns in the period: returns and outcomes, counts only. */
  pincodes: { pincode: string; rto: number; outcomes: number }[]
}

type Row = {
  cur: boolean; us: string | null; um: string | null; uc: string | null; rh: string | null; gads: boolean; srs: boolean; fb: boolean; ws: boolean
  cl: string | null; cc: string | null; stage: Stage; cod: boolean; provider: 'self' | 'shiprocket' | null; bucket: number; restocked: boolean
  n: number; sales: string; net: string; cogs: string | null; fwd: string | null; rto: string | null; codfee: string | null; gw: string; base: string
}

const blank = (): Totals & { groups: KeptGroup[] } => ({ orders: 0, sales: 0, cod: 0, delivered: 0, rto: 0, lost: 0, onTheWay: 0, notSent: 0, kept: null, groups: [] })
const num = (v: string | null) => (v === null ? null : Number(v))
const STAGE_KEY: Record<Stage, 'delivered' | 'rto' | 'lost' | 'onTheWay' | 'notSent'> = { delivered: 'delivered', rto: 'rto', lost: 'lost', on_the_way: 'onTheWay', not_sent: 'notSent' }

/** Most orders first, then by name (localeCompare): sources and campaigns alike. The grouped read returns rows in no
 * order (a hash grouping), so ties need the name to come out the same on every load. */
export const byOrdersThen = <T extends { cur: { orders: number } }>(name: (t: T) => string) => (a: T, b: T) => b.cur.orders - a.cur.orders || name(a).localeCompare(name(b))

/** The grouped read: the period and the one before, standing or holding orders, by raw inputs and what decides ₹ kept. */
function windowSql(tenantId: string, now: Date, w: Window, feeChanges: readonly Date[], only?: SQL) {
  const i = attributionInputsSql('o')
  const cur = sql`(o.placed_at >= ${w.start.toISOString()}::timestamptz)`
  // An order with an outcome, by its own columns (cheap): only these carry the keys that decide ₹ kept, so the others
  // fold into fewer groups (measured at 10×: the groups' transfer to Node, not the scan, was the cost).
  const outcome = sql`(o.delivered_at is not null or o.rto_initiated_at is not null or o.lost_at is not null)`
  // The orders this read covers (the window and the one before): the credits set reads only theirs.
  const placed = { from: w.prevStart, to: w.end }
  // Each order's keys and money first (fenced, offset 0), then grouped on those plain columns; the credits and the
  // restocked returns joined as one set each, never a subquery per order. Speed plan 3·3, 30 days at the
  // enriched 10× seed: the per-order subqueries cost ~450 ms, and costed per row they kept the planner on a sort of 80k
  // rows by 20 keys (~300 ms) over the hash grouping it now picks (statement 1,372 -> 589 ms).
  return sql`
    select cur, us, um, uc, rh, gads, srs, fb, ws, cl, cc, stage, cod, provider, bucket, restocked,
           count(*)::int n, coalesce(sum(total), 0)::bigint sales, coalesce(sum(net), 0)::bigint net, sum(cogs)::bigint cogs,
           sum(fwd)::bigint fwd, sum(rto)::bigint rto, sum(codfee)::bigint codfee, coalesce(sum(gw), 0)::bigint gw, coalesce(sum(base), 0)::bigint base
      from (
    select ${cur} cur,
           ${i.us} us, ${i.um} um, case when ${cur} then ${i.uc} end uc, ${i.rh} rh, ${i.gads} gads, ${i.srs} srs, ${i.fb} fb, ${i.ws} ws,
           dc.label cl, dc.code cc, ${stageSql('o')} stage, (${currentMethodSql('o')} = 'cod') cod, case when ${outcome} then s.provider end provider,
           ${feeBucketSql('o', feeChanges)} bucket, ${restockedFlagSql('o', 'rs')} restocked,
           o.total, o.net_revenue - coalesce(cr.credited, 0) net, ${cogsSql('o', sql`coalesce(cr.restocked, 0)`)} cogs,
           o.forward_shipping fwd, o.rto_shipping rto, o.courier_cod_fee codfee, o.gateway_fee gw, ${feeBaseSql('o', now, sql`coalesce(cr.returned, 0)`)} base,
           -- known costs apart from unknown (an order with an outcome only), so a sum is null only when all its orders lack it
           (${outcome} and o.cogs is null) k1, (${outcome} and o.forward_shipping is null) k2, (${outcome} and o.rto_shipping is null) k3,
           (${outcome} and o.courier_cod_fee is null) k4
      from ${orders} o
      left join ${shipments} s on s.tenant_id = o.tenant_id and s.order_id = o.id and s.ended_at is null
      -- what credit notes gave back, per order, read once for the window's orders (speed plan 3·3: not three subqueries per row)
      left join ${creditsByOrderSql(tenantId, now, placed)} cr on cr.order_id = o.id
      -- a return whose stock was put back (rtoRestockedSql, as one set: the shop's restocked returns)
      left join ${restockedOrdersSql(tenantId)} rs on rs.order_id = o.id
      ${creatorCodeJoinSql(now)}
     where o.tenant_id = ${tenantId} and o.placed_at >= ${w.prevStart.toISOString()}::timestamptz and o.placed_at < ${w.end.toISOString()}::timestamptz
       -- the comparison ends at the same moment (prevEnd), not at the window's start: today so far vs yesterday so far
       and (o.placed_at >= ${w.start.toISOString()}::timestamptz or o.placed_at < ${w.prevEnd.toISOString()}::timestamptz)
       and ${salesOrderSql(now, 'o')} ${only ? sql`and ${only}` : sql``}
    offset 0) x
     group by 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, k1, k2, k3, k4`
}


/** Reads the analytics transaction needs first (who sees ₹, plan history, the estimate), with its limits set. */
async function setUp(tx: Tx, tenantId: string, role: MemberRole) {
  // JIT added 535–590 ms to every window read at 10× (speed review); 3 s is the most a page may hold a connection.
  // One round trip (speed review N1b): jit off, the 3 s ceiling, and the grouping's 150k rows at 10× sorted in memory,
  // not spilled to disk (a 15 MB external merge cost ~600 ms).
  await tx.execute(sql`select set_config('jit', 'off', true), set_config('statement_timeout', '3s', true), set_config('work_mem', '64MB', true)`)
  const [costs, history, shipCosts, site] = await Promise.all([costsVisibleIn(tx, tenantId, role), planHistoryIn(tx, tenantId), shipCostsIn(tx, tenantId), siteHostIn(tx, tenantId)])
  return { costs, history, est: estimateOf(shipCosts), site }
}

/** The page's numbers for the window against the one before it, inside the caller's tenant transaction (analyticsPage;
 * the int test reads rows it will roll back). */
export async function analyticsIn(tx: Tx, tenantId: string, role: MemberRole, w: Window, now: Date): Promise<Analytics> {
  return (await windowIn(tx, tenantId, role, w, now)).analytics
}

/** The page's numbers and the grouped rows they came from (a source's page matches its orders on those rows' inputs). */
async function windowIn(tx: Tx, tenantId: string, role: MemberRole, w: Window, now: Date, opts: { pincodes: boolean } = { pincodes: true }): Promise<{ analytics: Analytics; rows: Row[]; site: string | null }> {
  {
    const { costs, history, est, site } = await setUp(tx, tenantId, role)
    const { start, end } = w
    // Returns by pincode, counts only (₹ by pincode is True Profit's): the covering partial index makes it index-only.
    // (Not on a source's page, which never shows them: speed review A1·7.) Beside the window read (speed review N1b).
    const [rows, pins] = await Promise.all([tx.execute<Row>(windowSql(tenantId, now, w, history.map((h) => h.startsAt))), !opts.pincodes ? [] : tx.execute<{ pincode: string; rto: number; outcomes: number }>(sql`
      select o.pincode, (count(*) filter (where o.rto_initiated_at is not null))::int rto, count(*)::int outcomes
        from ${orders} o
       where o.tenant_id = ${tenantId} and o.placed_at >= ${start.toISOString()}::timestamptz and o.placed_at < ${end.toISOString()}::timestamptz and o.cancelled_at is null
         and (o.rto_initiated_at is not null or o.delivered_at is not null or o.lost_at is not null) and o.pincode is not null and o.pincode <> ''
       group by o.pincode having count(*) filter (where o.rto_initiated_at is not null) > 0
       order by 2 desc, 3 desc limit 10`)])

    const cur = blank(), prev = blank()
    const bySource = new Map<string, { slug: string; label: string; channel: Channel; cur: ReturnType<typeof blank>; prev: ReturnType<typeof blank>; campaigns: Map<string, ReturnType<typeof blank>> }>()
    let known = 0
    for (const r of rows) {
      const src = sourceOfInputs(r, site)
      let s = bySource.get(src.slug)
      if (!s) bySource.set(src.slug, (s = { slug: src.slug, label: src.label, channel: src.channel, cur: blank(), prev: blank(), campaigns: new Map() }))
      const targets = [r.cur ? cur : prev, r.cur ? s.cur : s.prev]
      if (r.cur && src.campaign) {
        let c = s.campaigns.get(src.campaign)
        if (!c) s.campaigns.set(src.campaign, (c = blank()))
        targets.push(c)
      }
      if (r.cur && src.channel !== 'direct') known += r.n
      const group: KeptGroup | null = r.stage === 'delivered' || r.stage === 'rto' || r.stage === 'lost' ? {
        outcome: r.stage, n: r.n, provider: r.provider, cod: !!r.cod, restocked: !!r.restocked, net: Number(r.net), cogs: num(r.cogs), forward: num(r.fwd), rto: num(r.rto),
        courierCodFee: num(r.codfee), gateway: Number(r.gw), base: Number(r.base), feeBps: r.bucket > 0 ? history[r.bucket - 1]?.feeBps ?? null : null,
      } : null
      for (const t of targets) {
        t.orders += r.n; t.sales += Number(r.sales); if (r.cod) t.cod += r.n
        t[STAGE_KEY[r.stage]] += r.n
        if (group) t.groups.push(group)
      }
    }
    const done = (t: ReturnType<typeof blank>): Totals => {
      const { groups, ...rest } = t
      return { ...rest, kept: costs ? keptOf(groups, est) : null }
    }
    const sources: SourceStat[] = [...bySource.values()].map((s) => ({
      slug: s.slug, label: s.label, channel: s.channel, cur: done(s.cur), prev: done(s.prev),
      campaigns: [...s.campaigns.entries()].map(([name, c]) => ({ name, cur: done(c) })).sort(byOrdersThen((c) => c.name)),
    }))
    // Most orders first, as drawn ("Orders ↓", Neel N1b); ₹ kept per order sits in its own column to judge each by.
    sources.sort(byOrdersThen((s) => s.label))
    const analytics: Analytics = {
      window: w, costs, estimate: est !== null, cur: done(cur), prev: done(prev), known, sources, site,
      pincodes: pins.map((p) => ({ pincode: p.pincode, rto: p.rto, outcomes: p.outcomes })),
    }
    return { analytics, rows: [...rows], site }
  }
}

/**
 * A source's own page: its numbers (as on the list) and its last 50 orders in the period. The slug is classifier
 * output from the URL, matched in TypeScript against the grouped read's raw tuples, which then filter one LIMIT 50 read
 * (speed review 4): the URL's value never reaches SQL. Null for a slug no order in the period has.
 */
export async function sourcePage(tenantId: string, role: MemberRole, w: Window, slug: string, now = new Date()) {
  if (!/^[a-z0-9-]{1,64}$/.test(slug)) return null
  // One transaction for the page (P8): its numbers, its orders and the shop's order prefix.
  return withTenant(tenantId, async (tx) => {
    const page = await sourcePageIn(tx, tenantId, role, w, slug, now)
    return page ? { ...page, prefix: (await shopFactsIn(tx, tenantId)).prefix } : null
  }, { snapshot: true })
}

/** The shop facts Analytics' pages use: its address segment, whether it is open, its order prefix (three columns). */
async function shopFactsIn(tx: Tx, tenantId: string) {
  const [r] = await tx.select({ slug: tenants.slug, name: tenants.name, prefix: shopSettings.orderPrefix, publishedAt: shopSettings.publishedAt })
    .from(tenants).innerJoin(shopSettings, eq(shopSettings.tenantId, tenants.id)).where(eq(tenants.id, tenantId)).limit(1)
  // D2·9: Make a link uses the main address (the main own domain, else the frrata name).
  const host = r?.slug ? mainAddress(shopHost(r.slug), await mainDomainIn(tx, tenantId)) : null
  return { slug: r?.slug ?? null, host, open: !!r?.publishedAt, prefix: orderPrefix(r?.prefix ?? '', r?.name ?? '') }
}

/** The Analytics page in ONE snapshot transaction (speed review A1·7, P8): the numbers, Make a link's targets and the
 * shop's address, instead of three transactions on three connections. */
export async function analyticsPage(tenantId: string, role: MemberRole, w: Window, now = new Date()) {
  return withTenant(tenantId, async (tx) => {
    const a = await analyticsIn(tx, tenantId, role, w, now)
    const [targets, shop] = await Promise.all([linkTargetsIn(tx, tenantId), shopFactsIn(tx, tenantId)])
    // The charts LAST, in their own savepoint: its 800 ms ceiling is a SET LOCAL that outlives the savepoint, so nothing
    // may run after it (speed review N1b); null hides the chart sections, never the page.
    const series = await seriesIn(tx, tenantId, w, now)
    return { a, targets, shop, series }
  }, { snapshot: true })
}

/** sourcePage inside the caller's tenant transaction: the list's numbers and the source's orders in one snapshot. */
export async function sourcePageIn(tx: Tx, tenantId: string, role: MemberRole, w: Window, slug: string, now: Date) {
  if (!/^[a-z0-9-]{1,64}$/.test(slug)) return null
  const { analytics: all, rows, site } = await windowIn(tx, tenantId, role, w, now, { pincodes: false })
  const stat = all.sources.find((s) => s.slug === slug)
  if (!stat) return null
  {
    const start = all.window.start
    const i = attributionInputsSql('o')
    // The source's raw tuples in this period, from the grouped read itself (no second scan of the window: speed, A1·7).
    const seen = new Set<string>()
    const mine = rows.filter((r) => r.cur && sourceOfInputs(r, site).slug === slug).filter((r) => {
      const key = JSON.stringify([r.us, r.um, r.rh, r.gads, r.srs, r.fb, r.ws, r.cc])
      return seen.has(key) ? false : (seen.add(key), true)
    })
    if (!mine.length) return { stat, orders: [] }
    // The source's raw tuples as ONE parameter, hash-joined (security review A1·7: an OR per tuple let a shopper typing
    // many tag variants push a real source's page past the timeout or Postgres's parameter limit). A null compares as
    // chr(1), which no stored value holds (cleanValue strips control characters), so the join stays an equality.
    const keys = JSON.stringify(mine.map((t) => ({ us: t.us, um: t.um, rh: t.rh, gads: t.gads, srs: t.srs, fb: t.fb, ws: t.ws, cc: t.cc })))
    const k = (col: SQL) => sql`coalesce(${col}, chr(1))`
    // The window's orders with their creator first, fenced (offset 0), then matched: unfenced, the planner expected one
    // tuple and probed order_discounts once per order (speed review A1·7: 415 -> 161 ms at 10x).
    const list = await tx.execute<{ number: number; placed_at: Date | string; total: string; stage: Stage; campaign: string | null }>(sql`
      select x.number, x.placed_at, x.total, x.stage, x.campaign from (
        select o.number, o.placed_at, o.total, ${stageSql('o')} stage, ${i.uc} campaign,
               ${i.us} us, ${i.um} um, ${i.rh} rh, ${i.gads} gads, ${i.srs} srs, ${i.fb} fb, ${i.ws} ws, dc.code cc
          from ${orders} o ${creatorCodeJoinSql(now)}
         where o.tenant_id = ${tenantId} and o.placed_at >= ${start.toISOString()}::timestamptz and o.placed_at < ${w.end.toISOString()}::timestamptz
           and ${salesOrderSql(now, 'o')}
        offset 0) x
      join jsonb_to_recordset(${keys}::jsonb) m(us text, um text, rh text, gads boolean, srs boolean, fb boolean, ws boolean, cc text)
        on ${k(sql`x.us`)} = ${k(sql`m.us`)} and ${k(sql`x.um`)} = ${k(sql`m.um`)} and ${k(sql`x.rh`)} = ${k(sql`m.rh`)} and ${k(sql`x.cc`)} = ${k(sql`m.cc`)}
       and x.gads = m.gads and x.srs = m.srs and x.fb = m.fb and x.ws = m.ws
      order by x.placed_at desc limit 50`)
    return { stat, orders: list.map((o) => ({ number: o.number, placedAt: new Date(o.placed_at), total: Number(o.total), stage: o.stage, campaign: o.campaign })) }
  }
}

/** What Make a link can open: the shop's live products and its collections, by address (plan review 13: the dialog
 * offers only these, from the same shop; it never takes a typed host or path). */
export async function linkTargetsIn(tx: Tx, tenantId: string) {
  const [ps, cs] = await Promise.all([
    tx.select({ handle: products.handle, title: products.title }).from(products)
      .where(and(eq(products.tenantId, tenantId), eq(products.status, 'active'), isNull(products.archivedAt))).orderBy(asc(products.title)).limit(200),
    tx.select({ handle: collections.handle, title: collections.title }).from(collections).where(eq(collections.tenantId, tenantId)).orderBy(asc(collections.title)).limit(100),
  ])
  return { products: ps, collections: cs }
}
