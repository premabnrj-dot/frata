import 'server-only'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { MIN_FOR_MEDIAN, type RiskFacts } from '@/domains/orders/risk'
import type { QueueTab } from '@/domains/orders/order-state'
import { inTabSql, placedSql, standingSql } from '@/lib/db/order-predicates'
import { pincodes } from '@/lib/db/schema'
import { orders } from '@/lib/db/schema-orders'
import type { Tx } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant'
import { shopCached } from './storefront'
import { errName } from '@/lib/log'

// =============================================================================
// FILE: src/lib/queries/order-risk.ts
//
// WHAT THE RISK RULES READ (src/domains/orders/risk.ts), for a page of orders
// in ONE query (spec § Scalability). Every subquery names its tenant; counts are
// against each order's own placed_at, so its risk does not change the next day.
// An erased order (no phone) has no history to read. The shop's median COD
// order is over the 90 days before now (one figure for the page: "usual" order).
// =============================================================================

export async function riskFactsFor(tenantId: string, orderIds: string[], now = new Date()): Promise<Map<string, RiskFacts>> {
  if (!orderIds.length) return new Map()
  const median = await riskMedianFor(tenantId, now)
  return withTenant(tenantId, (tx) => riskFactsWith(tx, tenantId, { ids: orderIds }, now, median))
}

const HOUR = 3_600_000

/** The shop's median COD order total (paise) over the 90 days before `now`, or null below MIN_FOR_MEDIAN orders. */
async function medianIn(tx: Tx, tenantId: string, now: Date): Promise<number | null> {
  const since = new Date(now.getTime() - 90 * 86_400_000).toISOString()
  const [m] = await tx.execute<{ median: string | null; n: number }>(sql`select percentile_cont(0.5) within group (order by total) as median, count(*)::int as n
    from orders where tenant_id = ${tenantId} and payment_method = 'cod' and cancelled_at is null and placed_at >= ${since}::timestamptz`)
  return m && m.n >= MIN_FOR_MEDIAN && m.median !== null ? Number(m.median) : null
}

/**
 * The median, one figure a shop an hour (speed plan 3·5, database review M3: it sorted 72,656 COD orders, 57–83 ms
 * at the 10× seed, on every Orders, order and Home view). Cached through shopCached under the shop's id and the hour
 * (the shop first in the key and its tag `shop:<id>`, so a shop only ever reads its own figure and a purge of the shop
 * clears it), over the 90 days before the hour began. A number, never a row; read on the server only (the risk rules), never sent to a shopper.
 *
 * ⚠️ A CACHED LOADER: NEVER CALL IT INSIDE A TRANSACTION (speed rule P4). On a miss it opens its own withTenant; inside
 * another transaction's callback that is a second connection waited on while the first is held. Read it first and pass
 * the figure in (`riskFactsWith(…, median)`). Undefined when the cache is unavailable (a test, a script): the caller's
 * transaction then reads the median itself, as before.
 */
const cachedMedian = shopCached('risk-median-v1', 'shop', (tenantId, hour: number) => withTenant(tenantId, (tx) => medianIn(tx, tenantId, new Date(hour))), 3600)

export async function riskMedianFor(tenantId: string, now = new Date()): Promise<number | null | undefined> {
  try {
    return await cachedMedian(tenantId, Math.floor(now.getTime() / HOUR) * HOUR)
  } catch (err) {
    console.error('[risk median]', errName(err))
    return undefined
  }
}

/**
 * The same facts inside a caller's transaction, for a list of ids or for a whole queue tab (Home's "N high risk",
 * U·4: one statement over every waiting order, no id list). Ids from another shop drop out (the where and the policy).
 */
export async function riskFactsWith(tx: Tx, tenantId: string, scope: { ids: string[] } | { tab: QueueTab }, now = new Date(), median?: number | null): Promise<Map<string, RiskFacts>> {
  if ('ids' in scope && !scope.ids.length) return new Map()
  // `median`: the cached figure (riskMedianFor, read before the transaction); undefined reads it here.
  const medianCod = median === undefined ? await medianIn(tx, tenantId, now) : median
  const same = (a: string) => sql.raw(`(select array_agg(l.variant_id order by l.variant_id) from order_lines l where l.tenant_id = ${a}.tenant_id and l.order_id = ${a}.id and l.removed_at is null)`)
  // An erased order (phone '') has no history; without this its subqueries would scan every other erased order.
  const hasPhone = sql`"orders"."phone" <> ''`
  const rows = await tx.select({
    id: orders.id, total: orders.total, customerName: orders.customerName, addressLine: orders.addressLine, area: orders.area, city: orders.city, phone: orders.phone,
    paidAt: orders.paidAt, method: orders.paymentMethod, switchedAt: orders.switchedToCodAt, pincodeCity: pincodes.city, pincodeDistrict: pincodes.district,
    sameItems: sql<number>`(select count(*)::int from orders o2 where ${hasPhone} and o2.tenant_id = ${tenantId} and o2.phone = "orders"."phone" and o2.id <> "orders"."id"
      and ${standingSql('o2')} and o2.placed_at between "orders"."placed_at" - interval '24 hours' and "orders"."placed_at" and ${same('o2')} = ${same('"orders"')})`,
    codToday: sql<number>`(select count(*)::int from orders o2 where ${hasPhone} and o2.tenant_id = ${tenantId} and o2.phone = "orders"."phone" and o2.paid_at is null
      and (o2.payment_method = 'cod' or o2.switched_to_cod_at is not null) and o2.placed_at <= "orders"."placed_at"
      and (o2.placed_at at time zone 'Asia/Kolkata')::date = ("orders"."placed_at" at time zone 'Asia/Kolkata')::date)`,
    fake: sql<number>`(select count(*)::int from orders o2 where ${hasPhone} and o2.tenant_id = ${tenantId} and o2.phone = "orders"."phone" and o2.cancel_reason = 'fake' and o2.placed_at < "orders"."placed_at")`,
    cameBack: sql<number>`(select count(*)::int from orders o2 where ${hasPhone} and o2.tenant_id = ${tenantId} and o2.phone = "orders"."phone" and o2.rto_initiated_at is not null and o2.placed_at < "orders"."placed_at")`,
    earlier: sql<number>`(select count(*)::int from orders o2 where ${hasPhone} and o2.tenant_id = ${tenantId} and o2.phone = "orders"."phone" and ${placedSql('o2')} and o2.placed_at < "orders"."placed_at")`,
    // Bring your store (SI·1): the old store's orders from this phone, history only (past_orders_phone covers both, index only).
    pastEarlier: sql<number>`(select count(*)::int from past_orders p where ${hasPhone} and p.tenant_id = ${tenantId} and p.phone = "orders"."phone" and p.placed_at < "orders"."placed_at")`,
    pastCameBack: sql<number>`(select count(*)::int from past_orders p where ${hasPhone} and p.tenant_id = ${tenantId} and p.phone = "orders"."phone" and p.outcome = 'came_back' and p.placed_at < "orders"."placed_at")`,
  }).from(orders).leftJoin(pincodes, eq(pincodes.pincode, orders.pincode))
    .where(and(eq(orders.tenantId, tenantId), 'ids' in scope ? inArray(orders.id, scope.ids) : inTabSql(scope.tab, now)))
  return new Map(rows.map((r) => {
    const known = r.phone !== ''
    return [r.id, {
      cod: !r.paidAt && (r.method === 'cod' || !!r.switchedAt), total: Number(r.total), customerName: r.customerName,
      // Before 1D the area was joined onto the line: the rule then reads the whole line (more lenient, never stricter).
      addressLine: r.addressLine, city: r.city, pincodeCity: r.pincodeCity ?? null, pincodeDistrict: r.pincodeDistrict ?? null,
      sameItemsWithin24h: known ? r.sameItems : 0, codFromPhoneToday: known ? r.codToday : 1, cancelledAsFake: known ? r.fake : 0, cameBack: known ? r.cameBack + r.pastCameBack : 0, earlierOrders: known ? r.earlier + r.pastEarlier : 1,
      fromOldStore: known ? { earlier: r.pastEarlier, cameBack: r.pastCameBack } : { earlier: 0, cameBack: 0 },
      medianCod,
    } satisfies RiskFacts]
  }))
}
