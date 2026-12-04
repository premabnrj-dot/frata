import type { Shop } from './frrata'

// Every link that comes from the store's data goes through here (plan, Review fixes: links). A store path stays a path on
// this site when this site has that page (/, /products, /collections, /pages, /faq, /search); /policies/<kind> is the
// store's policy page; any other path is the store's own, on its checkout address. Nothing else is ever a link: no
// scheme, no host, no `//`, no query, no dots.
const PATH = /^\/(?!\/)[a-z0-9/-]{0,199}$/
const HERE = /^\/(?:(?:products|collections|pages|faq|search)(?:\/[a-z0-9-]+)*)?$/

export function storeHref(link: string | null | undefined, shop: Pick<Shop, 'checkoutOrigin' | 'policies'> | null): string | null {
  if (!link || !PATH.test(link)) return null
  if (link === '/' || HERE.test(link)) return link
  const policy = /^\/policies\/([a-z0-9-]{1,20})$/.exec(link)
  if (policy) return shop?.policies.find((p) => p.kind === policy[1])?.url ?? null
  return shop && /^https:\/\/[a-z0-9.-]+$/.test(shop.checkoutOrigin) ? shop.checkoutOrigin + link : null
}

/** https://wa.me/<number>, only for the API's own shape (91 and ten numbers). */
export const whatsappHref = (n: string | null | undefined) => (n && /^91\d{10}$/.test(n) ? `https://wa.me/${n}` : null)
/** The Instagram profile, only for a handle of Instagram's own alphabet. */
export const instagramHref = (h: string | null | undefined) => (h && /^[A-Za-z0-9._]{1,30}$/.test(h) ? `https://www.instagram.com/${h}` : null)
export const mailHref = (e: string | null | undefined) => (e && /^[^\s@<>"'?&]+@[^\s@<>"'?&]+\.[^\s@<>"'?&]+$/.test(e) ? `mailto:${e}` : null)
export const telHref = (p: string | null | undefined) => (p && /^\+?[0-9 ()-]{6,20}$/.test(p) ? `tel:${p.replace(/[^0-9+]/g, '')}` : null)
