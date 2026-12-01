'use server'

import { CREDIT_SERIES_FULL, CreditSeriesFull, issueCredit } from '@/lib/orders/credit'
import { z } from 'zod'
import { CANCEL_REASONS, ROLES, type OrderAction } from '@/domains/orders/work'
import { Address, addressErrors } from '@/domains/checkout/address'
import { risk } from '@/domains/orders/risk'
import { asMember } from '@/lib/auth/as-member'
import { requireMember } from '@/lib/auth/require-member'
import { oncePerCall } from '@/lib/auth/session'
import { riskFactsWith, riskMedianFor } from '@/lib/queries/order-risk'
import { rerender } from '@/lib/rerender'
import type { Tx } from '@/lib/db'
import * as work from '@/lib/orders/work'
import * as out from '@/lib/orders/outcomes'
import { refreshShop } from '@/lib/queries/storefront'
import { drainSoon } from '@/lib/outbox/drain'

// =============================================================================
// FILE: src/app/(console)/console/orders/actions.ts
//
// The console's order actions (1D·4a). Each is a thin wrapper: the roles come
// from ROLES[action] in src/domains/orders/work.ts and are checked by asMember
// (hiding a button is never the guard); the work and its history row are
// src/lib/orders/work.ts, in asMember's tenant transaction, with the tenant
// from the membership — never from the caller. Who may do what:
//   confirm, hold, unhold, undo, note, pack, print — owner, admin, staff
//   edit address or phone, cancel                 — owner, admin
//   mark shipped another way                      — owner, admin, staff (never a partner)
//   delivered, came back, lost; undo those        — owner, admin (Ship S·0; undo by the undone action's roles)
//   issue a credit note                           — owner, admin, never a support visit (Documents D3); a return's
//                                                   pieces back in stock only when its tick asks
// A support visit acts as the owner and is audited: the audit row carries the
// order id and the NAMES of fields changed, never shopper data.
// =============================================================================

export type ActionResult<T = object> = ({ ok: true; eventId: string } & T) | { ok: false; error: string; by?: { email: string | null; at: string } }

const Id = z.string().uuid()
const notFound = { ok: false as const, error: 'Order not found.' }

async function run<T extends object>(action: OrderAction, target: string, detail: object, fn: (tx: Tx, tenantId: string, actor: work.Actor) => Promise<work.Done<T>>, after?: (tenantId: string, v: T) => void): Promise<ActionResult<T>> {
  try {
    const r = await asMember(ROLES[action], { action: `order.${action}`, target, detail }, (tx, auth) =>
      fn(tx, auth.membership.tenantId, { kind: auth.membership.supportSessionId ? 'support' : 'member', userId: auth.userId, email: auth.email ?? '' }))
    if (!r.ok) return { ok: false, error: r.error }
    const v = r.value
    if (!v.ok) return { ok: false, error: v.error, ...(v.by ? { by: { email: v.by.email, at: v.by.at.toISOString() } } : {}) }
    after?.(r.tenantId, v)
    drainSoon() // an order email the action queued (shipped, delivered, cancelled), after the response
    // The page again in this reply, from the root layout down: the nav's To confirm pill with it (src/lib/rerender.ts).
    rerender()
    return v
  } catch (err) {
    if (err instanceof CreditSeriesFull) return { ok: false, error: CREDIT_SERIES_FULL }
    console.error(`[order.${action}]`, err instanceof Error ? err.name : 'error')
    return { ok: false, error: 'We couldn’t save that. Nothing was changed.' }
  }
}

export async function confirmOrder(orderId: string) {
  return Id.safeParse(orderId).success ? run('confirm', orderId, {}, (tx, t, a) => work.confirm(tx, t, a, orderId)) : notFound
}
export async function holdOrder(orderId: string) {
  return Id.safeParse(orderId).success ? run('hold', orderId, {}, (tx, t, a) => work.hold(tx, t, a, orderId)) : notFound
}
export async function unholdOrder(orderId: string) {
  return Id.safeParse(orderId).success ? run('unhold', orderId, {}, (tx, t, a) => work.unhold(tx, t, a, orderId)) : notFound
}
/** Undo by the event the toast or the order's Undo link holds. */
export async function undoOrderAction(eventId: string) {
  return Id.safeParse(eventId).success ? run('undo', eventId, {}, (tx, t, a) => work.undo(tx, t, a, eventId)) : { ok: false as const, error: 'There is nothing to undo.' }
}
/**
 * Undo a bulk action's events in ONE request (architecture review 2026-11-07: fifty client calls run one after
 * another, each with its own render, outlasting the 8 s toast). Each still goes through undoOrderAction: its own
 * compare-and-set, history and audit row. The first refusal is returned, in its own words.
 */
export async function undoMany(eventIds: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  return undoEach(eventIds, (id) => undoOrderAction(id))
}

/** Each event through its own guarded undo, in one request and one sign-in check (oncePerCall); the first refusal in
 *  its own words. */
async function undoEach(eventIds: unknown, undo: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>): Promise<{ ok: true } | { ok: false; error: string }> {
  const ids = pickIds(eventIds)
  if (!ids.length) return { ok: false, error: 'There is nothing to undo.' }
  return oncePerCall(async () => {
    let bad: string | null = null
    for (const id of ids) { const r = await undo(id); if (!r.ok && !bad) bad = r.error }
    return bad ? { ok: false as const, error: bad } : { ok: true as const }
  })
}

export async function addOrderNote(orderId: string, body: string) {
  return Id.safeParse(orderId).success && typeof body === 'string' ? run('note', orderId, {}, (tx, t, a) => work.addNote(tx, t, a, orderId, body)) : notFound
}
export async function packOrder(orderId: string) {
  // Packing takes pre-orders' stock and changes what they are owed: the product pages refresh when it moved.
  return Id.safeParse(orderId).success ? run('pack', orderId, {}, (tx, t, a) => work.pack(tx, t, a, orderId), (tenantId, v) => { if (v.preordersTaken) refreshShop(tenantId, 'catalogue') }) : notFound
}

/** A credit note for an order cancelled after packing or back at the shop (Documents D3): owners and admins, once. */
export async function issueCreditNote(orderId: string) {
  return Id.safeParse(orderId).success ? run('credit', orderId, {}, (tx, t, a) => issueCredit(tx, t, a, orderId)) : notFound
}

// GST phase 2: items returned, or a discount, after delivery. Capped here; checked again against the invoice there.
const PartCredit = z.union([
  z.object({ kind: z.literal('return'), lines: z.record(z.uuid(), z.number().int().min(0).max(99)).refine((r) => Object.keys(r).length <= 20), restock: z.boolean() }),
  z.object({ kind: z.literal('discount'), amount: z.number().int().min(100).max(10_000_000_00), agreed: z.boolean() }),
])
/** A credit note for a delivered order: returned items (their pieces back in stock when asked), a discount agreed before the sale, or goodwill (owners and admins). */
export async function issuePartCreditNote(orderId: string, input: unknown) {
  const p = PartCredit.safeParse(input)
  if (!Id.safeParse(orderId).success || !p.success) return notFound
  return run('part_credit', orderId, p.data.kind === 'return' ? { restock: p.data.restock } : {}, (tx, t, a) => issueCredit(tx, t, a, orderId, new Date(), p.data),
    // A piece back from 0 is buyable again: the cached shop pages show it at once (as Cancel and Came back).
    (tenantId, v) => { if (v.backInStock.length) refreshShop(tenantId, 'catalogue') })
}

// Who it goes to: checkout's own rules (src/domains/checkout/address.ts), so an edited address is held to what a
// shopper typed was. Partial: only the fields that changed are sent. `name` there is customerName here.
const Contact = Address.partial().strict()
const TO_ORDER: Record<string, string> = { name: 'customerName' }
export async function editOrderContact(orderId: string, input: unknown): Promise<ActionResult<{ fields: string[] }> & { fieldErrors?: Record<string, string> }> {
  if (!Id.safeParse(orderId).success) return notFound
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const { customerName, ...rest } = raw
  const p = Contact.safeParse({ ...rest, ...(customerName !== undefined ? { name: customerName } : {}) })
  if (!p.success) {
    const errs = addressErrors(p.error)
    return { ok: false, error: 'Check the fields marked below.', fieldErrors: Object.fromEntries(Object.entries(errs).map(([k, v]) => [TO_ORDER[k] ?? k, v])) }
  }
  // Only the fields that were sent: checkout's schema defaults landmark to '' even when partial, which would
  // otherwise "change" it on every edit (found by e2e: "Changed the landmark, city", 2026-11-07).
  const sent = new Set(Object.keys(raw).map((k) => (k === 'customerName' ? 'name' : k)))
  const edit = Object.fromEntries(Object.entries(p.data).filter(([k, v]) => v !== undefined && sent.has(k)).map(([k, v]) => [TO_ORDER[k] ?? k, v])) as work.ContactEdit
  // The audit row (support visits) names the fields, never their values.
  return run('edit', orderId, { fields: Object.keys(edit) }, (tx, t, a) => work.editContact(tx, t, a, orderId, edit))
}

const Cancel = z.object({ reason: z.enum(CANCEL_REASONS), note: z.string().max(500).optional(), restock: z.boolean() }).strict()

export async function cancelOrder(orderId: string, input: unknown) {
  if (!Id.safeParse(orderId).success) return notFound
  const p = Cancel.safeParse(input)
  if (!p.success) return { ok: false as const, error: 'Pick a reason.' }
  return run('cancel', orderId, { reason: p.data.reason, restock: p.data.restock }, (tx, t, a) => work.cancel(tx, t, a, orderId, p.data),
    // A piece back from 0 is buyable again: the cached shop pages show it at once.
    (tenantId, v) => { if (v.backInStock.length) refreshShop(tenantId, 'catalogue') })
}

export type BulkResult = { ok: true; done: { id: string; eventId: string }[]; skippedHigh: number; failed: { id: string; error: string }[] } | { ok: false; error: string }

/** The selection's ids: uuids only, lower case (so they sort as Postgres sorts uuids), each once. */
const BULK_MAX = 50
const OVER = `Select at most ${BULK_MAX} orders at a time.`
const uniqIds = (orderIds: unknown) => [...new Set((Array.isArray(orderIds) ? orderIds : []).filter((x): x is string => Id.safeParse(x).success).map((x) => x.toLowerCase()))]
/** At most a page (an Undo's events). */
const pickIds = (orderIds: unknown) => uniqIds(orderIds).slice(0, BULK_MAX)

type Each = (tx: Tx, tenantId: string, actor: work.Actor, orderId: string) => Promise<work.Done>
type Picked = { go: string[]; skippedHigh: number; missing: string[] }
/** Which of the selection to work on: `before` reads what a cache holds (outside the transaction, speed rule P4), `choose`
 *  decides inside it. */
type Pick<P> = { before: (tenantId: string) => Promise<P>; choose: (tx: Tx, tenantId: string, ids: string[], before: P | undefined) => Promise<Picked> }

/**
 * A selection in ONE request, ONE sign-in check and ONE tenant transaction (speed plan 1·4, F23: 25 orders were 26
 * access reads and 25 transactions, one after another). Each order still runs its own guarded work (its compare-and-set,
 * history row, and its own words when it cannot: "Already confirmed by …") inside its own SAVEPOINT, so an order that
 * fails rolls back alone and the rest still land. Orders are taken in id order, so two overlapping selections lock their
 * rows (current: for update) in one order and never wait on each other in a cycle; at most BULK_MAX keeps the transaction
 * far inside the statement budget. A support visit's audit rows are one per order done, as before. The page is drawn
 * again once, after the commit.
 */
async function each<P = undefined>(action: 'confirm' | 'hold' | 'deliver', orderIds: unknown, words: { none: string; failed: string }, fn: Each,
  pick?: Pick<P>): Promise<BulkResult> {
  const all = uniqIds(orderIds)
  // Past BULK_MAX: said back as not done, never dropped without a word (security review 2026-11-30 LOW-2).
  const ids = all.slice(0, BULK_MAX).sort(), over = all.slice(BULK_MAX).map((id) => ({ id, error: OVER }))
  if (!ids.length) return { ok: false, error: words.none }
  try {
    return await oncePerCall(async () => {
      // A cached read before the transaction, never inside it (P4: on a miss it takes a second connection while the first
      // is held): the member's store first (asMember asks again below; oncePerCall answers it once).
      let pre: { t: string; v: P } | null = null
      if (pick) {
        const me = await requireMember(ROLES[action])
        if (!me.ok) return { ok: false as const, error: me.message }
        pre = { t: me.membership.tenantId, v: await pick.before(me.membership.tenantId) }
      }
      const audit = (v: { done: { id: string }[] }) => v.done.map((d) => ({ action: `order.${action}`, target: d.id, detail: {} }))
      const r = await asMember(ROLES[action], { rows: audit }, async (tx, auth) => {
        const tenantId = auth.membership.tenantId
        const actor: work.Actor = { kind: auth.membership.supportSessionId ? 'support' : 'member', userId: auth.userId, email: auth.email ?? '' }
        const chosen: Picked = pick ? await pick.choose(tx, tenantId, ids, pre?.t === tenantId ? pre.v : undefined) : { go: ids, skippedHigh: 0, missing: [] }
        const done: { id: string; eventId: string }[] = [], failed: { id: string; error: string }[] = [...chosen.missing.map((id) => ({ id, error: notFound.error })), ...over]
        for (const id of chosen.go) {
          // A savepoint each: a refusal writes nothing; an error rolls back this order alone.
          const v = await tx.transaction((sp) => fn(sp, tenantId, actor, id)).catch((err: unknown): work.Done => {
            console.error(`[order.${action}Many]`, err instanceof Error ? err.name : 'error')
            return { ok: false, error: 'We couldn’t save that. Nothing was changed.' }
          })
          if (v.ok) done.push({ id, eventId: v.eventId })
          else failed.push({ id, error: v.by ? `${v.error} by ${v.by.email ?? 'someone'}` : v.error })
        }
        return { done, failed, skippedHigh: chosen.skippedHigh }
      })
      if (!r.ok) return { ok: false as const, error: r.error }
      if (r.value.done.length) {
        drainSoon() // the Delivered emails, after the response
        rerender()
      }
      return { ok: true as const, ...r.value }
    })
  } catch (err) {
    console.error(`[order.${action}Many]`, err instanceof Error ? err.name : 'error')
    return { ok: false, error: words.failed }
  }
}

/**
 * Confirm a selection (the queue's bulk action). Risk is worked out HERE, on the server, from the orders themselves, in
 * the same transaction — a High-risk order is skipped and counted, never confirmed in bulk (spec § 1D·1; a person opens
 * it to decide). The shop's median is its hourly cached figure, read before the transaction (speed rule P4).
 */
export async function confirmMany(orderIds: string[]): Promise<BulkResult> {
  return each('confirm', orderIds, { none: 'Select the orders to confirm.', failed: 'We couldn’t confirm those. Nothing more was changed.' }, (tx, t, a, id) => work.confirm(tx, t, a, id),
    {
      before: (tenantId) => riskMedianFor(tenantId),
      // A median not read (another store, or none cached): the transaction reads its own (riskFactsWith).
      choose: async (tx, tenantId, ids, median) => {
        const facts = await riskFactsWith(tx, tenantId, { ids }, new Date(), median)
        const high = ids.filter((id) => { const f = facts.get(id); return f && risk(f).level === 'high' })
        return { go: ids.filter((x) => facts.has(x) && !high.includes(x)), skippedHigh: high.length, missing: ids.filter((x) => !facts.has(x)) }
      },
    })
}

/** Put a selection on hold (the queue's bulk action), each order as holdOrder would. */
export async function holdMany(orderIds: string[]): Promise<BulkResult> {
  return each('hold', orderIds, { none: 'Select the orders to hold.', failed: 'We couldn’t hold those. Nothing more was changed.' }, (tx, t, a, id) => work.hold(tx, t, a, id))
}

// ── Ship S·0: a parcel's dates by hand (src/lib/orders/outcomes.ts) ──

const Shipped = z.object({ courierName: z.string().trim().max(60).optional(), trackingNumber: z.string().trim().max(40).optional() })

/** Shipped another way: courier name and tracking number as typed, both optional. */
export async function shipOrder(orderId: string, input: unknown = {}) {
  const p = Shipped.safeParse(input)
  if (!Id.safeParse(orderId).success || !p.success) return notFound
  return run('ship_self', orderId, {}, (tx, t, a) => out.markShipped(tx, { tenantId: t, actor: a, orderId, ...p.data }))
}
export async function deliverOrder(orderId: string) {
  return Id.safeParse(orderId).success ? run('deliver', orderId, {}, (tx, t, a) => out.markDelivered(tx, { tenantId: t, actor: a, orderId })) : notFound
}
/** It came back to the shop; its stock goes back only when asked (then the shop's pages read fresh stock). */
export async function cameBackOrder(orderId: string, restock: boolean) {
  return Id.safeParse(orderId).success
    ? run('came_back', orderId, { restock: !!restock }, (tx, t, a) => out.markCameBack(tx, { tenantId: t, actor: a, orderId, restock: !!restock }),
      (t, v) => { if (v.backInStock.length) refreshShop(t, 'catalogue') })
    : notFound
}
export async function lostOrder(orderId: string) {
  return Id.safeParse(orderId).success ? run('lost', orderId, {}, (tx, t, a) => out.markLost(tx, { tenantId: t, actor: a, orderId })) : notFound
}

/** Undo Shipped, Delivered, Came back or Lost: shippers reach it; undoOutcome checks the role of the action undone. */
export async function undoOutcomeAction(eventId: string): Promise<ActionResult> {
  if (!Id.safeParse(eventId).success) return { ok: false, error: 'There is nothing to undo.' }
  try {
    const r = await asMember(ROLES.ship_self, { action: 'order.undo_outcome', target: eventId, detail: {} }, (tx, auth) =>
      out.undoOutcome(tx, auth.membership.tenantId, { kind: auth.membership.supportSessionId ? 'support' : 'member', userId: auth.userId, email: auth.email ?? '', role: auth.membership.role }, eventId))
    if (!r.ok) return { ok: false, error: r.error }
    if (!r.value.ok) return { ok: false, error: r.value.error }
    rerender()
    return r.value
  } catch (err) {
    console.error('[order.undo_outcome]', err instanceof Error ? err.name : 'error')
    return { ok: false, error: 'We couldn’t undo that. Nothing was changed.' }
  }
}

/** A bulk outcome's Undo in ONE request, as undoMany (architecture review 2026-11-07); each through undoOutcomeAction. */
export async function undoOutcomeMany(eventIds: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  return undoEach(eventIds, (id) => undoOutcomeAction(id))
}
/** Mark a selection delivered (the queue's bulk action, at most 50), each order as deliverOrder would. */
export async function deliverMany(orderIds: string[]): Promise<BulkResult> {
  return each('deliver', orderIds, { none: 'Select the orders that were delivered.', failed: 'We couldn’t mark those. Nothing more was changed.' }, (tx, t, a, id) => out.markDelivered(tx, { tenantId: t, actor: a, orderId: id }))
}
