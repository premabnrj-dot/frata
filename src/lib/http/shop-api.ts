import 'server-only'
import { codWhyNot } from '@/domains/checkout/cod-words'
import { formatInr } from '@/lib/format'
import { paise } from '@/domains/money/paise'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { Quote } from '@/domains/checkout/quote'
import type { CodeResult } from '@/domains/checkout/discounts'
import { requireShop } from '@/lib/auth/require-shop'
import { clientIp, netBucket } from '@/lib/http/client-ip'
import { bagOf } from '@/lib/http/bag-token'
import { LIMITS, overLimit, withinLimit, withinLimits, type Count, type Limit } from '@/lib/db/rate-limit'

// The shop API's shared edges: the shop from the Host (requireShop), a Zod body,
// per-shop limits, no caching, and replies that never carry more than the shopper's own.

export const noStore = { 'cache-control': 'private, no-store' }
const MAX_BODY = 32 * 1024
export const reply = (data: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(data, { status, headers: { ...noStore, ...headers } })

/** A network's buckets for one shop (speed 2·7): the network (an IPv4 address or IPv6 /64) first, its /48 when it has
 *  one, and the bag's (a token this server issued) inside them, each counted only once those before it were within. */
export type NetworkLimits = { network: Limit; site?: Limit; bag?: Limit }
export function networkCounts(tenantId: string, ip: string, bagId: string | null, l: NetworkLimits): Count[] {
  const out: Count[] = [{ limit: l.network, subject: `${tenantId}:${ip}` }]
  const site = netBucket(ip)
  if (l.site && site !== ip) out.push({ limit: l.site, subject: `${tenantId}:${site}`, when: [0] })
  if (l.bag && bagId) out.push({ limit: l.bag, subject: `${tenantId}:${bagId}`, when: out.map((_, i) => i) })
  return out
}

export const TOO_MANY = 'Too many tries from here. Wait a few minutes and try again.'

/** The shop, the address and the parsed body, nothing counted: for a route that counts all its limits in one statement
 *  once it has read the body (placing an order: networkCounts with the phone's and the inbox's). */
export async function shopBody<T extends z.ZodTypeAny>(request: Request, schema: T):
  Promise<{ ok: true; tenantId: string; host: string; body: z.output<T>; ip: string } | { ok: false; response: NextResponse }> {
  const shop = await requireShop(request)
  if (!shop.ok) return { ok: false, response: reply({ error: shop.error }, shop.status) }
  const body = await parseBody(request, schema)
  if (!body.ok) return body
  // `host`: the shop's own address the request came through (requireShop checked it), for D1·8's per-host Razorpay gate.
  return { ok: true, tenantId: shop.tenantId, host: shop.host, body: body.data, ip: await clientIp() }
}

async function parseBody<T extends z.ZodTypeAny>(request: Request, schema: T): Promise<{ ok: true; data: z.output<T> } | { ok: false; response: NextResponse }> {
  // A shop request is small (a bag, an address, a few tags): over 32 kB is refused before it is parsed (security review).
  let json: unknown
  try {
    // The declared length first (refused before reading), then the bytes actually read.
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return { ok: false, response: reply({ error: 'Too large' }, 413) }
    const text = await request.text()
    if (new TextEncoder().encode(text).length > MAX_BODY) return { ok: false, response: reply({ error: 'Too large' }, 413) }
    json = JSON.parse(text)
  } catch { return { ok: false, response: reply({ error: 'Bad request' }, 400) } }
  const parsed = schema.safeParse(json)
  if (!parsed.success) return { ok: false, response: reply({ error: 'Bad request', fields: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path.join('.')), i.message])) }, 400) }
  return { ok: true, data: parsed.data }
}

/** `limit` per shop and network, counted before the body is read; with `more`, the /48's and the bag's buckets too, in
 *  the same one statement (speed 2·7: the quote). */
export async function shopRequest<T extends z.ZodTypeAny>(request: Request, schema: T, limit: Limit, failClosed = false, more: Omit<NetworkLimits, 'network'> = {}):
  Promise<{ ok: true; tenantId: string; host: string; body: z.output<T>; ip: string } | { ok: false; response: NextResponse }> {
  const shop = await requireShop(request)
  if (!shop.ok) return { ok: false, response: reply({ error: shop.error }, shop.status) }
  const ip = await clientIp()
  const within = more.bag || more.site
    ? !(await withinLimits(networkCounts(shop.tenantId, ip, more.bag ? await bagOf(shop.tenantId) : null, { network: limit, ...more }), new Date(), failClosed)).includes(false)
    : await withinLimit(limit, `${shop.tenantId}:${ip}`, new Date(), failClosed)
  if (!within) return { ok: false, response: reply({ error: TOO_MANY }, 429) }
  const body = await parseBody(request, schema)
  if (!body.ok) return body
  // `host`: the shop's own address the request came through (requireShop checked it), for D1·8's per-host Razorpay gate.
  return { ok: true, tenantId: shop.tenantId, host: shop.host, body: body.data, ip }
}

export const Bag = z.array(z.object({ variantId: z.string().uuid(), qty: z.number().int().min(1).max(10) })).min(1).max(20)
export const Token = z.string().regex(/^[A-Za-z0-9_-]{22}$/)
/** An offer code as typed (one per order). Anything else is not a code: it never reaches a query. */
export const Code = z.string().trim().regex(/^[A-Za-z0-9]{1,20}$/)

/**
 * The code to try, or null once this IP has guessed too many at this shop (every code then reads "doesn't work").
 * After pricing, `codeTried` counts a code that did not apply. Fail closed: a guesser never slips through a hiccup.
 */
export async function codeToTry(tenantId: string, ip: string, code: string | null | undefined): Promise<string | null> {
  if (!code) return null
  return (await overLimit(LIMITS.codeIp, `${tenantId}:${ip}`, new Date(), true)) ? null : code
}
export async function codeTried(tenantId: string, ip: string, typed: string | null | undefined, result: CodeResult | null) {
  // A real code a better offer beat is no wrong guess (it can only be learnt by a code that would save).
  if (!typed || result === 'applied' || result === 'beaten') return
  // Distinct codes, not calls: a code already counted in this window (the bag re-pricing) is not counted again.
  if (await withinLimit(LIMITS.codeSeen, `${tenantId}:${ip}:${typed.trim().toUpperCase()}`, new Date(), true)) await withinLimit(LIMITS.codeIp, `${tenantId}:${ip}`, new Date(), true)
}

/** An offer as the shopper sees it: its title, what it saved, and its class — never an id, a limit, a budget or a count. */
const publicApplied = (a: Quote['prepaid']['applied']) => a.map((x) => ({ title: x.title, amount: x.amount, class: x.class }))

/**
 * A quote as the shopper's browser receives it (never stock numbers beyond the low-stock clamp; never a cost; of the
 * offers, only named public fields: ADR-0003, offers tenancy review 4).
 */
export function publicQuote(q: Quote) {
  return {
    lines: q.lines.map((l) => ({ variantId: l.variantId, handle: l.handle, title: l.title, options: l.options, values: l.values, image: l.image, unitPrice: l.unitPrice,
      compareAt: l.compareAt, requested: l.requested, qty: l.qty, kind: l.kind, shipsBy: l.shipsBy, leadMinDays: l.leadMinDays, leadMaxDays: l.leadMaxDays, problem: l.problem })),
    subtotal: q.subtotal, shipping: q.shipping, prepaid: q.prepaid.total, gstPrepaid: q.prepaid.gst,
    discountPrepaid: q.prepaid.discount, appliedPrepaid: publicApplied(q.prepaid.applied),
    // What paying online saves on the items against paying on delivery (rule 45: said on both cards). Not the saving's
    // own amount: when it replaces an order offer that does not combine, the shopper gains only the difference.
    savesOnline: Math.max(0, q.prepaid.discount - q.cod.discount),
    cod: q.cod.offer.offered ? { total: q.cod.total, charge: q.cod.codCharge, gst: q.cod.gst, discount: q.cod.discount, applied: publicApplied(q.cod.applied) } : null,
    offers: { listed: q.offers.listed.map((l) => ({ title: l.title, code: l.code, style: l.style, applied: l.applied, need: l.need })), code: q.offers.code },
    // Why pay on delivery isn't offered, in words written on the server (one copy: codWhyNot), and whether the shop
    // delivers to this PIN code at all (Delivery Zones).
    codWhy: codWhyNot(q.cod.offer, (p) => formatInr(paise(p))), deliverable: q.deliverable, arrives: q.arrives, empty: q.empty, missing: q.missing,
  }
}
export type PublicQuote = ReturnType<typeof publicQuote>
