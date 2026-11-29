import 'server-only'
import { siteHostIn } from './storefront-api'
import { orderEmailsIn } from './emails'
import { orderDiscounts } from '@/lib/db/schema-discounts'
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm'
import { sourceOfInputs, type Source, type SourceInputs } from '@/domains/analytics/source'
import { attributionInputsSql } from '@/lib/db/attribution-sql'
import { creatorCodeJoinSql } from '@/lib/db/discount-predicates'
import { cogsSql, creditedSql, currentMethodSql, editWaitingSql, feeBaseSql, feeBucketSql, momentColumns, onlineTotalCol, openShipmentProviderSql } from '@/lib/db/order-predicates'
import type { MemberRole } from '@/domains/tenancy/roles'
import { orderKeep, type OrderKeep } from '@/domains/orders/kept'
import { estimateOf } from '@/domains/settings/ship-costs'
import { costsVisibleIn, planHistoryIn, shipCostsIn } from './settings'
import { ledgerIn } from '@/lib/payments/refunds'
import { creditNoteLines, creditNotes, orderEvents, orderLines, orderNotes, orders, shipments } from '@/lib/db/schema-orders'
import { orderEditLines, orderEdits, orderRefunds } from '@/lib/db/schema-edits'
import { products, variants } from '@/lib/db/schema-catalogue'
import { withTenant } from '@/lib/db/tenant'
import type { Tx } from '@/lib/db'
import { riskFactsWith, riskMedianFor } from './order-risk'
import { errName } from '@/lib/log'
import { orderPrefix } from '@/domains/signup/slug'
import { shopSettings, tenants } from '@/lib/db/schema'
import { backIn, outcomeIn, pinIn, since } from './pin-returns'
import type { RecordLine } from '@/domains/orders/edit'

/** One items edit as the order page reads it (OE·2: a change that asked the shopper to pay, and how it ended). */
export type EditRecord = { id: string; totalBefore: number; totalAfter: number; notify: boolean; asked: number | null; paidAt: Date | null; droppedAt: Date | null
  droppedReason: string | null; createdAt: Date; before: RecordLine[]; after: RecordLine[] }

// =============================================================================
// FILE: src/lib/queries/order-detail.ts
//
// ONE ORDER FOR THE CONSOLE'S ORDER PAGE (1D·4c): the order, its lines as
// sold, what people did (order_events — field names, never values), the
// team's notes, and its risk facts. Found by NUMBER within the member's own
// shop: the tenant comes from requireMember, so another shop's KS-1001 is the
// same "not found" as a number that does not exist (tenancy audit 2026-11-07).
// =============================================================================

/**
 * Where one order came from: the inputs and the creator join Analytics groups by (attribution-sql.ts,
 * creatorCodeJoinSql), classified by sourceOfInputs, so the order page and Analytics always name the same source. Inside
 * the caller's tenant transaction. Its label is text a page renders, never a link.
 */
export async function orderSourceIn(tx: Tx, tenantId: string, orderId: string, now: Date): Promise<Source | null> {
  const i = attributionInputsSql('o')
  const [r] = await tx.execute<SourceInputs>(sql`
    select ${i.us} us, ${i.um} um, ${i.uc} uc, ${i.rh} rh, ${i.gads} gads, ${i.srs} srs, ${i.fb} fb, ${i.ws} ws, dc.label cl, dc.code cc
      from ${orders} o ${creatorCodeJoinSql(now)}
     where o.tenant_id = ${tenantId} and o.id = ${orderId} order by od.created_at, dc.code limit 1`)
  return r ? sourceOfInputs(r, await siteHostIn(tx, tenantId)) : null
}

export async function orderDetail(tenantId: string, number: number, now = new Date(), role: MemberRole | null = null) {
  if (!Number.isSafeInteger(number) || number < 1) return null
  // The shop's median, cached an hour (speed plan 3·5): read before the transaction, never inside it (speed rule P4).
  const median = await riskMedianFor(tenantId, now)
  return withTenant(tenantId, async (tx) => {
    const [o] = await tx.select({
      ...momentColumns, id: orders.id, number: orders.number,
      onlineTotal: onlineTotalCol, subtotal: orders.subtotal, discount: orders.discount, shipping: orders.shipping, codCharge: orders.codCharge, gstTotal: orders.gstTotal, total: orders.total, pricesIncludeGst: orders.pricesIncludeGst,
      customerName: orders.customerName, phone: orders.phone, email: orders.email, addressLine: orders.addressLine, area: orders.area, landmark: orders.landmark,
      pincode: orders.pincode, city: orders.city, state: orders.state,
      invoiceNumber: orders.invoiceNumber, cancelReason: orders.cancelReason, cancelNote: orders.cancelNote, erasedAt: orders.erasedAt, customerId: orders.customerId, razorpayOrderId: orders.razorpayOrderId,
    }).from(orders).where(and(eq(orders.tenantId, tenantId), eq(orders.number, number))).limit(1)
    if (!o) return null
    // The order's reads in the one transaction: they take turns on its connection (frata-architecture § Speed), and save
    // a transaction each.
    const [lines, events, notes, offerRows, [shipment], creditRows, source, emails, editRows, refunds, ledger, [waiting], keep, couriers, pin, [shop]] = await Promise.all([tx.select({
      id: orderLines.id, title: orderLines.title, optionValues: orderLines.optionValues, sku: orderLines.sku, qty: orderLines.qty, unitPrice: orderLines.unitPrice,
      imageBase: orderLines.imageBase, imageWidths: orderLines.imageWidths, kind: orderLines.kind, shipsBy: orderLines.shipsBy,
      leadMinDays: orderLines.leadMinDays, leadMaxDays: orderLines.leadMaxDays, stockTakenAt: orderLines.stockTakenAt, variantId: orderLines.variantId,
      // An edit's successor: the line it replaced, for "Was M".
      was: sql<{ values: string[]; qty: number } | null>`(select json_build_object('values', p.option_values, 'qty', p.qty) from ${orderLines} p
        where p.tenant_id = ${tenantId} and p.order_id = ${o.id} and p.replaced_by = "order_lines"."id" limit 1)`,
    }).from(orderLines).where(and(eq(orderLines.tenantId, tenantId), eq(orderLines.orderId, o.id), isNull(orderLines.removedAt))).orderBy(asc(orderLines.position)),
    tx.select({ id: orderEvents.id, kind: orderEvents.kind, actorKind: orderEvents.actorKind, actorEmail: orderEvents.actorEmail, fields: orderEvents.fields,
      reason: orderEvents.reason, undoes: orderEvents.undoes, at: orderEvents.at })
      .from(orderEvents).where(and(eq(orderEvents.tenantId, tenantId), eq(orderEvents.orderId, o.id))).orderBy(desc(orderEvents.at)).limit(100),
    tx.select({ id: orderNotes.id, body: orderNotes.body, authorEmail: orderNotes.authorEmail, at: orderNotes.at })
      .from(orderNotes).where(and(eq(orderNotes.tenantId, tenantId), eq(orderNotes.orderId, o.id))).orderBy(desc(orderNotes.at)).limit(100),
    // The offers it got, as recorded at placement (the pay-online saving is shown only while it is paid online).
    tx.select({ title: orderDiscounts.title, class: orderDiscounts.class, amount: orderDiscounts.amount, method: orderDiscounts.method }).from(orderDiscounts)
      .where(and(eq(orderDiscounts.tenantId, tenantId), eq(orderDiscounts.orderId, o.id), isNull(orderDiscounts.removedAt))),
    // The parcel on its way (Ship): who carries it and how to follow it; none before it shipped.
    tx.select({ provider: shipments.provider, courierName: shipments.courierName, trackingNumber: shipments.trackingNumber })
      .from(shipments).where(and(eq(shipments.tenantId, tenantId), eq(shipments.orderId, o.id), isNull(shipments.endedAt))).limit(1),
    // Its credit notes (Documents D3; GST phase 2: several), with what each took from each line.
    tx.select({ id: creditNotes.id, number: creditNotes.number, issuedAt: creditNotes.issuedAt, kind: creditNotes.kind, total: creditNotes.total,
      lines: sql<{ lineId: string; qty: number }[]>`coalesce((select json_agg(json_build_object('lineId', l.order_line_id, 'qty', l.qty)) from ${creditNoteLines} l where l.tenant_id = ${tenantId} and l.credit_note_id = "credit_notes"."id"), '[]'::json)` })
      .from(creditNotes).where(and(eq(creditNotes.tenantId, tenantId), eq(creditNotes.orderId, o.id))).orderBy(creditNotes.issuedAt).limit(50),
    // Where it came from (the same route Analytics classifies by).
    orderSourceIn(tx, tenantId, o.id, now),
    // Its emails to the shopper (email E·2), states in words.
    orderEmailsIn(tx, tenantId, o.id),
    // Its items edits (OE·1): each edit's lines before and after, for Activity and Undo. A change waiting for the shopper's
    // payment (OE·2) names its new lines by their variant (they are on the order only once paid).
    tx.select({ id: orderEdits.id, eventId: orderEdits.eventId, totalBefore: orderEdits.totalBefore, totalAfter: orderEdits.totalAfter, notify: orderEdits.notify, side: orderEditLines.side,
      asked: orderEdits.asked, paidAt: orderEdits.paidAt, droppedAt: orderEdits.droppedAt, droppedReason: orderEdits.droppedReason, createdAt: orderEdits.createdAt,
      lineId: sql<string>`coalesce(${orderEditLines.orderLineId}, ${orderEditLines.id})`, qty: orderEditLines.qty, replaces: orderEditLines.replaces,
      title: sql<string>`coalesce(${orderLines.title}, ${products.title}, '')`, values: sql<string[]>`coalesce(${orderLines.optionValues}, ${variants.optionValues}, '{}'::text[])` }).from(orderEdits)
      .innerJoin(orderEditLines, and(eq(orderEditLines.tenantId, orderEdits.tenantId), eq(orderEditLines.editId, orderEdits.id)))
      .leftJoin(orderLines, and(eq(orderLines.tenantId, orderEditLines.tenantId), eq(orderLines.id, orderEditLines.orderLineId)))
      .leftJoin(variants, and(eq(variants.tenantId, orderEditLines.tenantId), eq(variants.id, orderEditLines.variantId)))
      .leftJoin(products, and(eq(products.tenantId, variants.tenantId), eq(products.id, variants.productId)))
      // The latest 20 edits whole (an edit holds at most 40 line rows), newest first: never an edit cut in half.
      .where(and(eq(orderEdits.tenantId, tenantId), eq(orderEdits.orderId, o.id), sql`${orderEdits.id} in (select x.id from ${orderEdits} x
        where x.tenant_id = ${tenantId} and x.order_id = ${o.id} order by x.created_at desc, x.id limit 20)`)).orderBy(desc(orderEdits.createdAt), orderEditLines.side, orderEditLines.id),
    // Refunds Frrata sent through the shop's Razorpay (OE·2), every attempt: the page shows each chain's latest.
    tx.select({ id: orderRefunds.id, amount: orderRefunds.amount, cause: orderRefunds.cause, retryOf: orderRefunds.retryOf, notBefore: orderRefunds.notBefore, cancelledAt: orderRefunds.cancelledAt,
      sendingAt: orderRefunds.sendingAt, sentAt: orderRefunds.sentAt, processedAt: orderRefunds.processedAt, failedAt: orderRefunds.failedAt, failure: orderRefunds.failure, createdAt: orderRefunds.createdAt,
      supersededBy: orderRefunds.supersededBy, gatewayFee: orderRefunds.gatewayFee })
      .from(orderRefunds).where(and(eq(orderRefunds.tenantId, tenantId), eq(orderRefunds.orderId, o.id))).orderBy(asc(orderRefunds.createdAt)).limit(100),
    // What the shopper's payments hold now (the cancel dialog's refund: impact review 2026-11-12), and a change waiting
    // for their payment, by the one rule (editWaitingSql).
    ledgerIn(tx, tenantId, o.id),
    tx.select({ eventId: orderEdits.eventId, asked: orderEdits.asked, totalAfter: orderEdits.totalAfter }).from(orderEdits)
      .innerJoin(orders, and(eq(orders.tenantId, orderEdits.tenantId), eq(orders.id, orderEdits.orderId)))
      .where(and(eq(orderEdits.tenantId, tenantId), eq(orderEdits.orderId, o.id), editWaitingSql('"order_edits"', '"orders"'))).limit(1),
    // Around it (Neel N2b·1): what it keeps (only for whoever sees costs), the couriers' and its PIN code's came-back counts.
    role ? keepIn(tx, tenantId, o.id, role, now) : Promise.resolve(null),
    // Courier cards show only on a packed order still to ship (ShipPanel's to_ship): no window aggregate for any other.
    o.packedAt && !o.shippedAt && !o.ndrAt && !o.deliveredAt && !o.lostAt && !o.cancelledAt && !o.rtoInitiatedAt && !o.rtoDeliveredAt ? couriersIn(tx, tenantId, now) : Promise.resolve([]),
    pinIn(tx, tenantId, o.pincode ?? '', now),
    // The order number's letters (KS-1001), from Settings or the shop's name: the page read them in a transaction of its own.
    tx.select({ prefix: shopSettings.orderPrefix, name: tenants.name }).from(tenants).innerJoin(shopSettings, eq(shopSettings.tenantId, tenants.id)).where(eq(tenants.id, tenantId)),
    ])
    // Risk in the same transaction, last, in a savepoint (speed plan 1·7, F13: it was a second transaction after this
    // one): unreadable → null, and the page says "Risk unavailable" (fails closed); the rest of the page still draws.
    const facts = await tx.transaction((sp) => riskFactsWith(sp, tenantId, { ids: [o.id] }, now, median)).then((m) => m.get(o.id) ?? null).catch((err) => {
      console.error('[order] risk', errName(err)); return null
    })
    const prefix = orderPrefix(shop?.prefix ?? '', shop?.name ?? '')
    const offers = offerRows.map((d) => ({ ...d, amount: Number(d.amount) }))
    const credits = creditRows.map((c) => ({ number: c.number, issuedAt: c.issuedAt, kind: c.kind, total: Number(c.total), lines: c.lines }))
    // The whole invoice credited: a reversal with no lines (before 0071), or nothing left on any line (GST phase 2).
    const credit = credits.find((c) => c.kind === 'reversal') ?? null
    const edits = new Map<string, EditRecord>()
    for (const r of editRows) {
      const e = edits.get(r.eventId) ?? { id: r.id, totalBefore: Number(r.totalBefore), totalAfter: Number(r.totalAfter), notify: r.notify, asked: r.asked === null ? null : Number(r.asked),
        paidAt: r.paidAt, droppedAt: r.droppedAt, droppedReason: r.droppedReason, createdAt: r.createdAt, before: [], after: [] }
      e[r.side === 'before' ? 'before' : 'after'].push({ lineId: r.lineId, title: r.title, values: r.values, qty: r.qty, replaces: r.replaces })
      edits.set(r.eventId, e)
    }
    return { o, lines, events, notes, offers, shipment: shipment ?? null, credit, credits, source, emails, edits, ledger, keep, couriers, pin, facts, prefix,
      refunds: refunds.map((r) => ({ ...r, amount: Number(r.amount), gatewayFee: r.gatewayFee === null ? null : Number(r.gatewayFee) })),
      waiting: waiting ? { eventId: waiting.eventId, asked: Number(waiting.asked), totalAfter: Number(waiting.totalAfter) } : null }
  })
}

// =============================================================================
// AROUND ONE ORDER (Neel N2b·1), inside orderDetail's own tenant transaction (no second withTenant, no cache):
//  - keepIn: the order's "What you keep", read only when this person sees costs (costsVisibleIn, failing closed); when
//    not, no cost column is selected at all and null comes back. Totals only (orderKeep), never the breakdown.
//  - couriersIn: the couriers this store has shipped with in the last 180 days, each with its orders that have an
//    outcome and how many came back (the outcome states Analytics counts, stateSql). Free text, grouped as typed.
//  - pinIn (pin-returns.ts, shared with Settings): the same counts for one PIN code. Counts only: never another order's name, address or ₹.
// =============================================================================


export type CourierCount = { name: string; outcomes: number; back: number }
export type { PinCount } from './pin-returns'

export async function keepIn(tx: Tx, tenantId: string, orderId: string, role: MemberRole, now: Date): Promise<OrderKeep | null> {
  const [costs, history, shipCosts] = await Promise.all([costsVisibleIn(tx, tenantId, role), planHistoryIn(tx, tenantId), shipCostsIn(tx, tenantId)])
  if (!costs) return null
  const feeChanges = history.map((h) => h.startsAt)
  const [r] = await tx.execute<{ provider: 'self' | 'shiprocket' | null; cod: boolean; bucket: number; net: string; cogs: string | null; fwd: string | null; rto: string | null; codfee: string | null; gw: string; base: string }>(sql`
    select ${openShipmentProviderSql('o')} provider, (${currentMethodSql('o')} = 'cod') cod, ${feeBucketSql('o', feeChanges)} bucket,
           (o.net_revenue - ${creditedSql('o')})::bigint net, (${cogsSql('o')})::bigint cogs, o.forward_shipping::bigint fwd, o.rto_shipping::bigint rto,
           o.courier_cod_fee::bigint codfee, coalesce(o.gateway_fee, 0)::bigint gw, (${feeBaseSql('o', now)})::bigint base
      from ${orders} o where o.tenant_id = ${tenantId} and o.id = ${orderId}`)
  if (!r) return null
  const n = (v: string | null) => (v === null ? null : Number(v))
  return orderKeep({
    provider: r.provider, cod: !!r.cod, net: Number(r.net), cogs: n(r.cogs), forward: n(r.fwd), rto: n(r.rto), courierCodFee: n(r.codfee),
    gateway: Number(r.gw), base: Number(r.base), feeBps: r.bucket > 0 ? history[r.bucket - 1]?.feeBps ?? null : null,
  }, estimateOf(shipCosts))
}


export async function couriersIn(tx: Tx, tenantId: string, now: Date): Promise<CourierCount[]> {
  const rows = await tx.execute<{ name: string; outcomes: number; back: number }>(sql`
    select min(trim(s.courier_name)) name, count(*)::int outcomes, (count(*) filter (where ${backIn(now)}))::int back
      from ${shipments} s join ${orders} o on o.tenant_id = s.tenant_id and o.id = s.order_id
     where s.tenant_id = ${tenantId} and s.ended_at is null and coalesce(trim(s.courier_name), '') <> ''
       and o.placed_at >= ${since(now)} and ${outcomeIn(now)}
     group by lower(trim(s.courier_name)) order by count(*) desc limit 6`)
  return [...rows]
}

