import { sessionToken as customerSessionToken } from '@/lib/ekcode/handshake'
import { z } from 'zod'
import { Address, addressErrors } from '@/domains/checkout/address'
import { LIMITS, uncountAll, withinLimits, type Count } from '@/lib/db/rate-limit'
import { Bag, Code, codeToTry, codeTried, networkCounts, publicQuote, reply, shopBody, TOO_MANY } from '@/lib/http/shop-api'
import { bagOf } from '@/lib/http/bag-token'
import { placeOrder } from '@/lib/orders/place'
import { cleanAttribution } from '@/domains/analytics/attribution'
import { CONSOLE_HOST, SHOP_DOMAIN } from '@/lib/public-env'
import { drainSoon } from '@/lib/outbox/drain'
import { inboxLimitKey } from '@/lib/email/hash'

// Cost guardrails G·1 (scripts/check-duration.mjs): a route stops at its limit, never Vercel's 300 s.
export const maxDuration = 30

// Place an order.
const Body = z.object({
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{22,43}$/), bag: Bag, address: z.unknown(), method: z.enum(['cod', 'prepaid']), expectedTotal: z.number().int().min(0), code: Code.optional(), via: z.enum(['typed', 'link']).optional(),
  // Attribution as the shop's capture kept it: anything (junk in sessionStorage never stops an order); cleanAttribution
  // keeps the listed keys only, and the 32 kB body cap bounds the size.
  facts: z.object({ firstMethod: z.enum(['cod', 'prepaid']).nullable().optional(), attribution: z.unknown().optional(), ekcode: z.enum(['shown', 'held']).nullable().optional() }).optional(),
  // A business buyer's GST invoice (checked again in placeOrder: tax/gstin.ts). Capped here.
  b2b: z.object({ gstin: z.string().max(20), name: z.string().max(120) }).nullable().optional(),
  // The WhatsApp opt-in: only `true` counts (an absent or false box is no consent).
  waOptIn: z.boolean().optional(),
})

export async function POST(request: Request) {
  const r = await shopBody(request, Body)
  if (!r.ok) return r.response
  const address = Address.safeParse(r.body.address)
  if (!address.success) return reply({ error: 'Some details need a look.', fields: addressErrors(address.error) }, 400)
  // Every limit of a try in ONE statement (speed 2·5: four writes, one round trip after another), all failing closed (a
  // fake-COD script must not slip through a database hiccup). In order, each counted only once those it names were within:
  // - the network (its /48 and the shopper's bag inside it: shop-api networkCounts), every try — except the /48, given
  //   back on every outcome that writes no order, so failing tries from a few /64s never lock out a carrier's whole /48
  //   (security review of 2·5, M1); the /64 stays every try's, fail closed;
  // - the phone, whose limit counts ORDERS (shopper batch 2026-11-12): a try is counted here, before placement, so two at
  //   once can't both slip under it, and given back below unless it wrote a new order — a "changed" (409), a refusal, a
  //   busy (503), a network retry that found its order, a failure;
  // - an email given at checkout, per shop and then across shops (email plan, security review H4), counted per inbox (no
  //   +tag, Gmail's dots; keyed: src/lib/email/hash.ts). Over either, the order still goes through, without the email: an
  //   order never waits on a mail rule.
  const counted = new Date()
  const net = networkCounts(r.tenantId, r.ip, await bagOf(r.tenantId), { network: LIMITS.placeOrderIp, site: LIMITS.placeOrderSite, bag: LIMITS.placeOrderBag })
  const behind = net.map((_, i) => i)
  const phone: Count = { limit: LIMITS.placeOrderPhone, subject: `${r.tenantId}:${address.data.phone}`, when: behind }
  const inbox = address.data.email ? inboxLimitKey(address.data.email) : null
  const mail: Count[] = inbox ? [{ limit: LIMITS.orderEmailShop, subject: `${r.tenantId}:${inbox}`, when: behind }, { limit: LIMITS.orderEmailGlobal, subject: inbox, when: [...behind, net.length + 1] }] : []
  const within = await withinLimits([...net, phone, ...mail], counted, true)
  // The /48 when it was counted: given back with whatever else a try that writes no order gives back.
  const site = net.filter((c, i) => c.limit === LIMITS.placeOrderSite && within[i] !== null)
  if (within.slice(0, net.length).some((w) => w !== true)) { await uncountAll(site, counted); return reply({ error: TOO_MANY }, 429) }
  // The email's counts too, like the phone's (flash drop 2026-11-30: a shopper told "busy" three times lost the order email
  // on the fourth try, 31 of 1,500 orders at 3,000 a minute): an order's email is counted once, by the try that placed it.
  const mailed = mail.filter((_, j) => within[net.length + 1 + j] !== null)
  let settled = false
  const giveBack = async (also: Count[] = []) => { const back = settled ? also : [phone, ...site, ...mailed, ...also]; settled = true; await uncountAll(back, counted) }
  if (within[net.length] !== true) {
    await giveBack()
    return reply({ error: 'Too many orders from this phone in the last hour. Message the shop on WhatsApp if you need help.' }, 429)
  }
  if (inbox && !(within[net.length + 1] === true && within[net.length + 2] === true)) address.data.email = null
  // The one cleaner (domains/analytics): listed keys only, each cleaned; the referring site reduced to a hostname that is
  // not this shop (the request's own host), any shop on the shop domain, the console, a payment page or an IP.
  const host = (request.headers.get('host') ?? '').toLowerCase().replace(/:\d+$/, '')
  const attribution = cleanAttribution(r.body.facts?.attribution, { ownHosts: [host, host.replace(/^www\./, ''), `www.${host.replace(/^www\./, '')}`], shopDomain: SHOP_DOMAIN, consoleHost: CONSOLE_HOST })
  try {
    const code = await codeToTry(r.tenantId, r.ip, r.body.code)
    const out = await placeOrder(r.tenantId, { host: r.host, idempotencyKey: r.body.idempotencyKey, bag: r.body.bag, address: address.data, method: r.body.method, expectedTotal: r.body.expectedTotal, code, via: r.body.via, b2b: r.body.b2b ?? null, waOptIn: r.body.waOptIn === true, facts: { firstMethod: r.body.facts?.firstMethod ?? null, attribution, ekcode: r.body.facts?.ekcode ?? null }, session: await customerSessionToken() })
    const busy = out.kind === 'refused' && out.status === 503
    if (out.kind === 'placed' && out.fresh) settled = true // an order: the count stays, whatever happens below
    // No new order: the phone's try and the /48's go back; busy (a flash drop, not the shopper's doing) the network's too.
    else await giveBack(busy ? net.filter((c, i) => within[i] === true && c.limit !== LIMITS.placeOrderSite) : [])
    // A code that did not apply counts against the guess limit here as on /quote (one rule: codeTried).
    await codeTried(r.tenantId, r.ip, r.body.code, !code ? 'not_applied' : out.kind === 'changed' ? out.quote.offers.code : out.kind === 'placed' ? out.code ?? 'applied' : 'applied')
    if (out.kind === 'changed') return reply({ changed: true, quote: publicQuote(out.quote) }, 409)
    // Busy: the shop's checkout is told when to try again (the tries were given back above).
    if (busy) return reply({ error: out.error }, 503, { 'Retry-After': '2' })
    if (out.kind === 'refused') return reply({ error: out.error, ...(out.quote ? { quote: publicQuote(out.quote) } : {}) }, out.status)
    drainSoon() // the order email (email E·2), sent after the response
    return reply({ token: out.token, number: out.number, method: out.method, total: out.total, pay: out.pay, payError: out.payError ?? null })
  } catch (err) {
    console.error('[shop/orders] place', r.tenantId, err instanceof Error ? err.name : 'error')
    await giveBack()
    return reply({ error: 'We couldn’t place the order. Nothing was charged. Try again.' }, 500)
  }
}
