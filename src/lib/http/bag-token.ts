import 'server-only'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { bagMac } from '@/lib/crypto/secret-box'
import { cookieName, cookieSecure } from '@/lib/ekcode/cookie-name'

// =============================================================================
// FILE: src/lib/http/bag-token.ts — A SHOPPER'S BAG, AS THE LIMITER SEES IT (speed 2·7; security review M6).
// A carrier NAT puts many shoppers behind one address; the quote and placement limits give each bag its own bucket
// INSIDE the network's (rate-limit.ts quoteBag, placeOrderBag). The token is the server's: a random id signed for this
// shop (bagMac), in a host-only cookie the shop's own requests send back. One a client made up, another shop's, or none
// counts no bag bucket (the network's still counts), and a token is counted only once its network was within, so
// trading tokens never raises the network's ceiling. It carries no person, bag contents or order: only a random id.
// =============================================================================

const NAME = () => cookieName('shop_b')
const ID = /^[A-Za-z0-9_-]{22}$/

/** The id of a bag token this server issued for this shop, or null. */
export function bagIdOf(tenantId: string, value: string | undefined | null): string | null {
  const [id, mac] = String(value ?? '').split('.')
  if (!id || !mac || !ID.test(id) || !ID.test(mac)) return null
  let want: string
  try { want = bagMac(tenantId, id) } catch { return null } // no signing key (a preview): no bag buckets, the network's only
  const a = Buffer.from(mac), b = Buffer.from(want)
  return a.length === b.length && timingSafeEqual(a, b) ? id : null
}

/**
 * The request's bag id, when it carries this shop's token; else null, and a new token is set on the reply (counted from
 * the shopper's next request: only a token that already existed counts). Route handlers only (it sets a cookie).
 */
export async function bagOf(tenantId: string): Promise<string | null> {
  const jar = await cookies()
  const id = bagIdOf(tenantId, jar.get(NAME())?.value)
  if (id) return id
  const fresh = randomBytes(16).toString('base64url')
  let mac: string
  try { mac = bagMac(tenantId, fresh) } catch { return null }
  jar.set(NAME(), `${fresh}.${mac}`, { httpOnly: true, secure: cookieSecure(), sameSite: 'lax', path: '/', maxAge: 86_400 })
  return null
}
