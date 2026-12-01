import 'server-only'
import { linkPlacedOrder } from '@/lib/customers/link'
import { enqueueOrderEmail } from '@/lib/email/enqueue'
import { enqueuePaymentCheck } from './payment-check'
import { WA_OPT_IN_NOTICE } from '@/domains/checkout/opt-in'
import { randomUUID } from 'node:crypto'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { CleanAddress } from '@/domains/checkout/address'
import { amountFor, candidates, classOf, normalCode, type CodeResult, type DiscountTerms, type TypedCode } from '@/domains/checkout/discounts'
import { termsCopy } from '@/domains/checkout/kept-terms'
import { priorOrderSql } from '@/lib/db/order-predicates'
import { keptOffers, quote, totalFor, type BagLine, type KeptOffer, type Quote } from '@/domains/checkout/quote'
import { gstinState } from '@/domains/tax/gst'
import { b2bProblem, cleanGstin, stateName } from '@/domains/tax/gstin'
import { stateCode } from '@/domains/checkout/states'
import type { Tx } from '@/lib/db'
import { tenantCounters } from '@/lib/db/schema'
import { orderLines, orders } from '@/lib/db/schema-orders'
import { withTenant } from '@/lib/db/tenant'
import { orderToken, sha256, tokenHash } from '@/lib/crypto/secret-box'
import { deliveryIn } from '@/lib/queries/delivery'
import { checkoutShop, codeFor, liveOffers, variantRows } from '@/lib/queries/checkout'
import { discountUses, fits, usedUp } from '@/lib/db/discount-predicates'
import { discounts, orderDiscounts } from '@/lib/db/schema-discounts'
import { keysFor, noteKeysAnswer } from '@/lib/payments/keys'
import { createOrder } from '@/lib/payments/razorpay'
import { refreshSoldLater } from '@/lib/queries/sold-out'
import { linkCustomer } from '@/lib/queries/customers'
import { freeStock, LOW_STOCK_AT } from '@/domains/catalogue/availability'
import { cogsOf, lineSnapshot, unitCosts } from './lines'
import { takeStock } from './stock'

// =============================================================================
// FILE: src/lib/orders/place.ts
//
// PLACING AN ORDER (checkout spec § Routes, architecture review 2026-11-07).
// The one module that places an order; its lines are written as sold
// (lines.ts, the one place a line's cost is read: for profit, never returned).
// Everything it returns is named, shopper-safe fields.
//
// One transaction: a placement slot (at most PLACE_SLOTS per shop at once), the
// idempotency key (advisory lock), the shop open, the
// bag's variants locked in id order, re-priced by quote(); a total that is not
// what the shopper saw is refused with the new quote; then the order number,
// the order and its lines. Pay on delivery takes the stock now; an online
// order holds it (derived from pay_by) and takes it when the payment lands.
//
// Offers (docs/plans/2026-11-08-offers.md): the live offers re-read here; every offer this bag
// could get that has a limit or a budget locked in id order and counted (discountUseSql); one
// over its limit, its per-phone limit or its budget simply drops out — the shopper sees the
// usual "changed" with the new total, the same answer whichever limit it was (tenancy review).
// =============================================================================

export const HOLD_MINUTES = 20 // owner call 3

export type PlaceInput = {
  idempotencyKey: string; bag: BagLine[]; address: CleanAddress; method: 'cod' | 'prepaid'; expectedTotal: number
  /** The address the shopper is on: online payment needs it approved in Razorpay (D1·8). */
  host: string
  /** The code the shopper typed, if any (one per order), and whether it came from a shop link (?code=). */
  code?: string | null; via?: 'typed' | 'link'
  /** What the shopper was shown and did, for the hypotheses (frata-unit-economics): first card tapped, attribution. */
  facts: { firstMethod?: 'cod' | 'prepaid' | null; attribution?: Record<string, string>; ekcode?: 'shown' | 'held' | null }
  /** The shop's own signed-in session token (EkCode), if any: the order is linked to that customer only when its phone is theirs. */
  session?: string | null
  /** A business buyer asking for a GST invoice: their GSTIN and registered name (checked here again: tax/gstin.ts). */
  b2b?: { gstin: string; name: string } | null
  /** The shopper ticked the WhatsApp opt-in (src/domains/checkout/opt-in.ts): stored with the notice they read. */
  waOptIn?: boolean
}
export type Pay = { keyId: string; razorpayOrderId: string; amount: number; name: string; phone: string; shop: string }
export type Placed = { kind: 'placed'; token: string; number: number; method: 'cod' | 'prepaid'; total: number; pay: Pay | null; payError?: string
  /** What the typed code did (for the guess limit); null on a retry of a placed order or with no code. */
  code?: CodeResult | null
  /** This call wrote the order (false: a retry found the order an earlier try placed). Only a new order counts toward
   *  the phone's limit (shopper batch 2026-11-12). */
  fresh: boolean }
export type PlaceResult =
  | Placed
  | { kind: 'changed'; quote: Quote }
  | { kind: 'refused'; status: 404 | 409 | 422 | 503; error: string; quote?: Quote }

/**
 * A flash drop (speed review 2026-11-11): placing an order locks its products' stock rows for ~30 ms; waiters each held
 * a pooled connection for up to 10 s (the role's lock timeout), so ~15 shoppers on one hot piece could starve every
 * shop's checkout and console. Now a placement waits at most 2 s for a lock, and a shop places at most PLACE_SLOTS
 * orders at once (advisory-lock slots, held to the transaction's end, across every instance); past either, the shopper
 * reads "busy, try again" and nothing was taken or charged.
 */
export const PLACE_SLOTS = 8
const BUSY = 'So many orders right now. Nothing was charged. Try again in a moment.'
/** A Postgres lock not had within the transaction's lock_timeout (drizzle 0.45 wraps the driver's error: `cause`). */
export const lockTimedOut = (e: unknown) => { const c = (e as { code?: string; cause?: { code?: string } }); return (c.cause?.code ?? c.code) === '55P03' }

/**
 * Everything that takes a shop's stock (placing, a payment landing, a switch to pay on delivery) shares the shop's
 * PLACE_SLOTS and waits at most 2 s for any lock after this. False: every slot is taken (busy). Call it first in the
 * transaction, before any lock.
 */
export async function takeSlot(tx: Tx, tenantId: string): Promise<boolean> {
  return (await slotOf(tx, tenantId)) !== null
}
/** takeSlot, saying which slot (0 … PLACE_SLOTS − 1) this transaction holds; null when busy. */
async function slotOf(tx: Tx, tenantId: string): Promise<number | null> {
  await tx.execute(sql`set local lock_timeout = '2s'`)
  const [slot] = await tx.execute<{ s: number }>(sql`select s from generate_series(0, ${PLACE_SLOTS - 1}) s where pg_try_advisory_xact_lock(hashtextextended(${tenantId + ':place'}, s)) limit 1`)
  return slot ? Number(slot.s) : null
}

const requestHashOf = (i: PlaceInput) => sha256(JSON.stringify([i.address.phone, i.method, [...i.bag].map((b) => [b.variantId, b.qty]).sort(), ...(i.code ? [normalCode(i.code)] : []), ...(i.b2b ? [cleanGstin(i.b2b.gstin)] : [])]))

type Written = { kind: 'new'; id: string; number: number; method: 'cod' | 'prepaid'; total: number; code?: CodeResult | null; fresh: boolean
  /** A new online order: what asking Razorpay for its order needs, read in the placement (speed 2·5, M2). */
  pay?: PayFacts }

/** The order an earlier try with this key placed, if any; the same key with a different bag is not the same attempt. */
async function priorOf(tx: Tx, tenantId: string, input: PlaceInput): Promise<PlaceResult | Written | null> {
  const [prior] = await tx.select({ id: orders.id, number: orders.number, method: orders.paymentMethod, total: orders.total, requestHash: orders.requestHash })
    .from(orders).where(and(eq(orders.tenantId, tenantId), eq(orders.idempotencyKey, input.idempotencyKey)))
  if (!prior) return null
  if (prior.requestHash !== requestHashOf(input)) return { kind: 'refused', status: 409, error: 'This checkout was already used for a different order. Reload the page.' }
  return { kind: 'new', id: prior.id, number: prior.number, method: prior.method as 'cod' | 'prepaid', total: Number(prior.total), fresh: false }
}

export async function placeOrder(tenantId: string, input: PlaceInput, now = new Date()): Promise<PlaceResult> {
  const soldOut: string[] = [], low: string[] = []
  let offerFilled = false
  let placed: PlaceResult | Written
  try { placed = await withTenant(tenantId, async (tx): Promise<PlaceResult | Written> => {
    // A retry whose order was placed (the response lost) finds it before any slot: never "busy, nothing was charged".
    // A plain read: it waits on no lock.
    const earlier = await priorOf(tx, tenantId, input)
    if (earlier) return earlier
    const slot = await slotOf(tx, tenantId)
    if (slot === null) return { kind: 'refused', status: 503, error: BUSY }
    // Under the key's lock, again: two tries of the same attempt at once place one order.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${tenantId + ':' + input.idempotencyKey}, 0))`)
    const prior = await priorOf(tx, tenantId, input)
    if (prior) return prior
    // Delivery Zones beside the shop, before any row is locked (speed review DZ7 M2); the PIN code's place comes from the
    // directory, never the address typed.
    const [shop, delivery] = await Promise.all([checkoutShop(tx, tenantId, input.host), deliveryIn(tx, tenantId, input.address.pincode, now)])
    if (!shop || !shop.open) return { kind: 'refused', status: 404, error: 'This store isn’t taking orders right now.' }
    // Abandoned online orders lose the shopper's details after 90 days: the daily cron (src/lib/orders/erase.ts).
    if (input.method === 'prepaid' && !shop.online) return { kind: 'refused', status: 422, error: 'Online payment isn’t available at this store right now. Pay on delivery instead.' }
    // Online: the keys Razorpay's order is made with, read here before any row is locked, so asking Razorpay needs no
    // transaction of its own (speed 2·5, M2: it read the order, the keys and the shop again).
    const keys = input.method === 'prepaid' ? await keysFor(tx, tenantId) : null
    // A shop that doesn’t charge GST (not registered, or composition) sells within its own state only: inter-state
    // supply of goods needs a regular registration (CGST s.24(i)). Checkout says so before this; this is the lock.
    if (shop.scheme !== 'regular' && shop.homeState && stateCode(input.address.state) !== shop.homeState)
      return { kind: 'refused', status: 422, error: `This store delivers within ${stateName(shop.homeState)} only.` }
    let buyer: { gstin: string; name: string } | null = null
    if (input.b2b) {
      if (!shop.b2b) return { kind: 'refused', status: 422, error: 'This store can’t issue GST invoices to businesses right now. Turn off “Claim GST input credit” to order.' }
      const why = b2bProblem(input.b2b.gstin, input.b2b.name, input.address.state)
      if (why) return { kind: 'refused', status: 422, error: why.error }
      buyer = { gstin: cleanGstin(input.b2b.gstin), name: input.b2b.name.replace(/\s+/g, ' ').trim() }
    }

    const rows = await variantRows(tx, tenantId, input.bag.map((b) => b.variantId), now, { lock: true })
    const typed = await codeFor(tx, tenantId, input.code, now)
    const fit = await fitOffers(tx, tenantId, await liveOffers(tx, tenantId, now), (o) => quote(input.bag, rows, shop, now, input.address.pincode, { offers: o, code: typed }, delivery), input, typed, now)
    const q = quote(input.bag, rows, shop, now, input.address.pincode, { offers: fit.offers, code: typed }, delivery)
    if (q.empty) return { kind: 'refused', status: 422, error: 'Nothing in your bag can be bought right now.', quote: q }
    if (!q.deliverable) return { kind: 'refused', status: 422, error: 'This store doesn’t deliver to this PIN code yet.', quote: q }
    if (q.missing.length || q.lines.some((l) => l.problem) || totalFor(q, input.method) !== input.expectedTotal) return { kind: 'changed', quote: q }
    if (input.method === 'cod' && !q.cod.offer.offered) return { kind: 'refused', status: 422, error: 'Pay on delivery is not offered for this order. Pay online instead.', quote: q }

    const id = randomUUID()
    const cod = input.method === 'cod'
    const m = cod ? q.cod : q.prepaid
    // Costs for profit: read here, stored on the lines, never returned.
    const costs = await unitCosts(tx, tenantId, q.lines.map((l) => l.variantId))
    const live = q.lines.filter((l) => l.qty > 0)
    const cogs = cogsOf(live, costs)

    await tx.insert(orders).values({
      // The number is the shop's counter's, taken LAST (below): until then the order holds its slot's own placeholder,
      // which no committed order has and no placement running beside it can hold (each holds a different slot).
      id, tenantId, number: -(slot + 1), paymentMethod: input.method,
      subtotal: q.subtotal, discount: m.discount, shipping: q.shipping, codCharge: m.codCharge, gstTotal: m.gst, total: m.total, pricesIncludeGst: shop.pricesIncludeGst,
      merchandiseNet: m.merchandiseNet, cogs,
      waOptInAt: input.waOptIn ? now : null, waOptInNotice: input.waOptIn ? WA_OPT_IN_NOTICE : null,
      customerName: input.address.name, phone: input.address.phone, email: input.address.email ?? null, addressLine: input.address.addressLine, area: input.address.area, landmark: input.address.landmark,
      pincode: input.address.pincode, city: input.address.city, state: input.address.state, supplyState: input.address.state, shopState: gstinState(shop.gstin), sellerGstin: shop.gstin, sellerScheme: shop.scheme,
      buyerGstin: buyer?.gstin ?? null, buyerName: buyer?.name ?? '',
      arrivesFrom: q.arrives?.from ?? null, arrivesTo: q.arrives?.to ?? null, returnDays: shop.returnDays, returnKind: shop.returnKind,
      tokenHash: tokenHash(orderToken(id)), idempotencyKey: input.idempotencyKey, requestHash: requestHashOf(input),
      payBy: cod ? null : new Date(now.getTime() + HOLD_MINUTES * 60_000),
      checkout: { shown: { prepaid: q.prepaid.total, cod: q.cod.offer.offered ? q.cod.total : null, codCharge: q.cod.codCharge, shipping: q.shipping }, firstMethod: input.facts.firstMethod ?? null,
        attribution: input.facts.attribution ?? {}, onlineTotal: q.prepaid.total, ...(input.facts.ekcode ? { ekcode: input.facts.ekcode } : {}) },
      placedAt: now,
    })
    // A checked phone (EkCode, plan task 3): link the order to the shop's customer only when the session's phone is this
    // order's phone — the session found by its token's hash inside this tenant, never anything in the body.
    if (input.session) await linkCustomer(tx, tenantId, id, input.session, input.address.phone)
    // Customers CM·1: a COD order is placed now, so it joins its phone's customer (an online one joins when paid).
    if (cod) await linkPlacedOrder(tx, tenantId, id)
    // Email E·2: COD is confirmed at once; an online order gets "Finish paying" only if still unpaid after its hold.
    await enqueueOrderEmail(tx, tenantId, id, cod ? 'confirmed' : 'finish_paying', null, now)
    // An online order asks Razorpay itself when its hold ends: a lost webhook never leaves a paid order unpaid.
    if (!cod) await enqueuePaymentCheck(tx, tenantId, id, new Date(now.getTime() + HOLD_MINUTES * 60_000))
    await tx.insert(orderLines).values(live.map((l, position) => lineSnapshot(l, m.lines[position]!, m.shares[position]!, { tenantId, orderId: id, position, unitCost: costs.get(l.variantId) ?? null })))
    // What the order got, with its terms copied (kept-terms.ts: the value given — a tier's step reached — and every tier,
    // Buy X get Y, the gift and the products covered), so the order's own offers can be re-planned on new lines
    // (replanKept) whatever the offer becomes. A reprice keeps each line's stored product discount.
    // Placed online with an order offer other than paying on delivery's, both are kept, each marked with its way
    // (keptOffers, shop stress test 2026-11-11): a switch to COD reprices to the one paying on delivery gets.
    const kept = keptOffers(q, input.method)
    if (kept.length) await tx.insert(orderDiscounts).values(kept.map((a) => ({
      tenantId, orderId: id, discountId: a.discountId, class: a.class, amount: a.amount, title: a.title, style: a.terms.style, method: a.method,
      ...termsCopy(a.terms, q.subtotal - m.lines.reduce((s, l) => s + l.productDiscount, 0)), via: typed?.discountId === a.discountId ? (input.via ?? 'typed') : 'auto',
      codeId: typed?.discountId === a.discountId ? typed.codeId : a.codeId,
    })))
    if (cod) await takeStock(tx, tenantId, id, 'in_stock', soldOut)
    // The last piece a shopper can take went, by this order's stock OR its hold (online: pay_by), against what is already
    // held and owed — the product page's rule (storefront variantCols): its cached pages must say so too.
    for (const l of live) {
      const r = l.kind === 'in_stock' ? rows.find((x) => x.variantId === l.variantId) : undefined
      if (r && freeStock(r) - l.qty <= 0 && !soldOut.includes(l.variantId)) soldOut.push(l.variantId)
      // Left at "Only N left" or fewer: the product page's count changes, so its own pages purge (refreshSold), never
      // the catalogue for this alone. Above that, nothing a page shows changed: no purge at a drop's every order.
      else if (r && freeStock(r) - l.qty <= LOW_STOCK_AT && !low.includes(l.variantId)) low.push(l.variantId)
    }
    // An offer this order filled up (its total limit or budget) leaves the bar, the cards and the product pages.
    if (fit.fills(kept)) offerFilled = true
    // KS-1001 onwards: the shop's own counter, taken in this transaction and LAST (speed 2·5, M4): every placement in the
    // shop waits on its one row from here to COMMIT, so nothing else runs while it is held.
    const [c] = await tx.execute<{ number: number }>(sql`with c as (
        insert into ${tenantCounters} (tenant_id, kind, period, next) values (${tenantId}, 'order', '', 1002)
        on conflict (tenant_id, kind, period) do update set next = ${tenantCounters}.next + 1 returning next)
      update ${orders} set number = c.next - 1 from c where ${orders}.tenant_id = ${tenantId} and ${orders}.id = ${id} returning ${orders}.number`)
    if (!c) throw new Error('placeOrder: the order was not numbered')
    const number = Number(c.number)
    return { kind: 'new', id, number, method: input.method, total: m.total, code: q.offers.code, fresh: true,
      ...(!cod ? { pay: { number, rzp: null, amount: q.prepaid.total, name: input.address.name, phone: input.address.phone, keys, shopName: shop.name } } : {}) }
  }) } catch (e) {
    if (lockTimedOut(e)) return { kind: 'refused', status: 503, error: BUSY }
    throw e
  }
  if (placed.kind !== 'new') return placed
  // The last pieces went, a count left low, or an offer filled up: the cached pages catch up, after the reply
  // (refreshSold: the product's own pages; the catalogue when a variant or an offer is gone; checkout reads live stock
  // and uses either way).
  // The order is committed: a purge never turns it into "we could not place the order" (the 60 s backstop).
  if (soldOut.length || low.length || offerFilled) refreshSoldLater(tenantId, [...soldOut, ...low], { offer: offerFilled })
  const out: Placed = { kind: 'placed', token: orderToken(placed.id), number: placed.number, method: placed.method, total: placed.total, pay: null, code: placed.code ?? null, fresh: placed.fresh }
  if (placed.method === 'cod') return out
  const pay = await startPayment(tenantId, placed.id, placed.pay)
  return pay.ok ? { ...out, pay: pay.pay } : { ...out, payError: pay.error }
}

/**
 * The live offers this placement may use. Every offer the bag could get that has a limit or a budget is locked, in
 * id order, BEFORE anything is counted (no deadlock between two checkouts; plan review 8); an offer with no limit locks
 * nothing, so a sitewide offer never queues a festive checkout. Then: an offer at its total or per-phone limit drops
 * out; the bag is priced; an applied offer whose amount would cross its budget drops out and the bag is priced again.
 */
type Fit = { offers: DiscountTerms[]
  /** Whether placing with `kept` uses up one of the offers (its total limit or budget): the shop's cached pages then stop
   *  showing it (usedUp, the same rule they read). */
  fills: (kept: KeptOffer[]) => boolean }
const noneFill = (offers: DiscountTerms[]): Fit => ({ offers, fills: () => false })
async function fitOffers(tx: Tx, tenantId: string, offers: DiscountTerms[], price: (o: DiscountTerms[]) => Quote, input: PlaceInput, typed: TypedCode | null, now: Date): Promise<Fit> {
  const subtotal = price([]).subtotal
  // First order: one phone at a time in this shop (two at once cannot both be first); a phone with a standing or
  // holding order here does not get it. The shopper reads the usual "changed" (it does reveal, slowly, that the
  // phone has ordered here: accepted, O·2 plan review 6).
  if (offers.some((t) => t.firstOrder)) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${tenantId + ':phone:' + input.address.phone}, 0))`)
    const [had] = await tx.execute<{ yes: boolean }>(sql`select ${priorOrderSql(now, tenantId, input.address.phone)} yes`)
    if (had?.yes) offers = offers.filter((t) => !t.firstOrder)
  }
  const could = candidates(offers, typed).filter((t) => t.style === 'free_shipping' || classOf(t.style) === 'product' || amountFor(t, subtotal) > 0).map((t) => t.id)
  if (!could.length) return noneFill(offers)
  const limited = (await tx.execute<{ id: string; limit_total: number | null; limit_per_phone: number | null; budget: string | null }>(sql`
    select id, limit_total, limit_per_phone, budget from ${discounts} where tenant_id = ${tenantId} and id in ${could}
      and (limit_total is not null or limit_per_phone is not null or budget is not null) order by id for update`))
    .map((l) => ({ id: l.id, limitTotal: l.limit_total, limitPerPhone: l.limit_per_phone, budget: l.budget === null ? null : Number(l.budget) }))
  if (!limited.length) return noneFill(offers)
  const used = await discountUses(tx, tenantId, limited.map((l) => l.id), now, { phone: input.address.phone })
  // Uses and per-phone first (budget 0 here: the amount is not known until priced); then budgets on the priced bag.
  const out = new Set(limited.filter((l) => !fits({ ...l, budget: null }, used.get(l.id), 0)).map((l) => l.id))
  for (let pass = 0; pass <= limited.length; pass++) {
    const q = price(offers.filter((t) => !out.has(t.id)))
    // Every offer the order will keep — online, also the one paying on delivery would get (it is held for a switch).
    const over = keptOffers(q, input.method).filter((a) => { const l = limited.find((x) => x.id === a.discountId); return l && !fits(l, used.get(l.id), a.amount) })
    if (!over.length) break
    for (const a of over) out.add(a.discountId)
  }
  const fills = (kept: KeptOffer[]) => kept.some((a) => {
    const l = limited.find((x) => x.id === a.discountId), u = used.get(a.discountId)
    return l !== undefined && usedUp(l, { n: (u?.n ?? 0) + 1, given: (u?.given ?? 0) + a.amount, phone: 0 })
  })
  return { offers: offers.filter((t) => !out.has(t.id)), fills }
}

/** What asking Razorpay for an order's payment needs. */
type PayFacts = { number: number; rzp: string | null; amount: number; name: string; phone: string; keys: Awaited<ReturnType<typeof keysFor>>; shopName: string }

/**
 * Give an unpaid online order a Razorpay order to pay against (created once, reused on retry). Only after the
 * order row is committed: the one synchronous outbound call in checkout (ADR-0006 amendment). `known`: the facts the
 * placement that just committed this order read (no transaction to read them again); without them (a retry), read.
 */
export async function startPayment(tenantId: string, orderId: string, known?: PayFacts): Promise<{ ok: true; pay: Pay } | { ok: false; error: string }> {
  const o = known ?? await withTenant(tenantId, async (tx): Promise<PayFacts | null> => {
    const [r] = await tx.select({ number: orders.number, rzp: orders.razorpayOrderId, checkout: orders.checkout, name: orders.customerName, phone: orders.phone, paidAt: orders.paidAt, cancelledAt: orders.cancelledAt, switched: orders.switchedToCodAt })
      .from(orders).where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId)))
    if (!r || r.paidAt || r.cancelledAt || r.switched) return null
    const keys = await keysFor(tx, tenantId)
    const shop = await checkoutShop(tx, tenantId, null)
    return { number: r.number, rzp: r.rzp, amount: Number((r.checkout as { onlineTotal?: number } | null)?.onlineTotal ?? 0), name: r.name, phone: r.phone, keys, shopName: shop?.name ?? '' }
  })
  if (!o) return { ok: false, error: 'This order is not waiting for an online payment.' }
  if (!o.keys) return { ok: false, error: 'Online payment is not working right now.' }
  let rzp = o.rzp
  if (!rzp) {
    const made = await createOrder(o.keys, { amount: o.amount, receipt: `${o.number}-${orderId.slice(0, 8)}`, notes: { frata_order: orderId } })
    // 401/403: Settings shows "Needs attention" until a call with these keys works again.
    await noteKeysAnswer(tenantId, o.keys, made)
    if (!made.ok) {
      console.error('[startPayment] razorpay order', made.status)
      return { ok: false, error: 'Online payment is not working right now.' }
    }
    // Stored only if none is set: two tabs racing get the same Razorpay order (the one stored first, read only then).
    rzp = await withTenant(tenantId, async (tx) => {
      const [set] = await tx.update(orders).set({ razorpayOrderId: made.id }).where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId), isNull(orders.razorpayOrderId))).returning({ rzp: orders.razorpayOrderId })
      if (set?.rzp) return set.rzp
      const [r] = await tx.select({ rzp: orders.razorpayOrderId }).from(orders).where(and(eq(orders.tenantId, tenantId), eq(orders.id, orderId)))
      return r?.rzp ?? made.id
    })
  }
  return { ok: true, pay: { keyId: o.keys.keyId, razorpayOrderId: rzp!, amount: o.amount, name: o.name, phone: o.phone, shop: o.shopName } }
}
