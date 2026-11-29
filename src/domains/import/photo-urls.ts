// =============================================================================
// FILE: src/domains/import/photo-urls.ts — A PRODUCT'S PHOTO LINKS FROM ANOTHER STORE'S EXPORT, AND WHERE FRRATA MAY FETCH THEM
// (Bring your store SI·1 task 6; owner 2026-11-29: photo links are fetched in phase 1). Pure. The server fetches only https
// links to a host name (never an address typed as numbers), and only from a public address: every address the name resolves
// to is checked here before the fetch (no private, loopback, link-local, carrier-grade, multicast or reserved range; IPv6
// unique-local, link-local and IPv4-mapped included). Redirects are not followed.
// =============================================================================

export const MAX_PHOTOS_FROM_LINKS = 10
const MAX_URL = 500

/** The photo links in a product's rows: Shopify's one per row, WooCommerce's comma list; https only, ten at most, once each. */
export function photoUrlsOf(cells: readonly string[]): string[] {
  const out: string[] = []
  for (const cell of cells) for (const part of cell.split(/[,\s]+/)) {
    const u = cleanPhotoUrl(part)
    if (u && !out.includes(u)) out.push(u)
    if (out.length >= MAX_PHOTOS_FROM_LINKS) return out
  }
  return out
}

export function cleanPhotoUrl(raw: string): string | null {
  const s = raw.trim()
  if (!s || s.length > MAX_URL) return null
  let u: URL
  try { u = new URL(s) } catch { return null }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null
  const host = u.hostname.toLowerCase()
  if (!host.includes('.') || host.endsWith('.local') || host.endsWith('.internal') || host === 'localhost' || /^[\d.]+$/.test(host) || host.startsWith('[')) return null
  return u.href
}

const v4 = (ip: string) => { const p = ip.split('.').map(Number); return p.length === 4 && p.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? p : null }

/** Whether a resolved address is on the public internet (the fetch refuses every other). */
export function isPublicAddress(ip: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  const p = v4(mapped ? mapped[1]! : ip)
  if (p) {
    const [a, b] = p as [number, number, number, number]
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false
    if (a === 100 && b >= 64 && b <= 127) return false
    if (a === 169 && b === 254) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a === 192 && (b === 168 || (b === 0 && (p[2] === 0 || p[2] === 2)))) return false
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && p[2] === 100))) return false
    if (a === 203 && b === 0 && p[2] === 113) return false
    return true
  }
  const h = ip.toLowerCase()
  if (!h.includes(':')) return false
  if (h === '::' || h === '::1') return false
  const first = parseInt(h.split(':')[0] || '0', 16)
  if ((first & 0xfe00) === 0xfc00) return false // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return false // fe80::/10 link local
  if ((first & 0xff00) === 0xff00) return false // multicast
  if (h.startsWith('64:ff9b:') || h.startsWith('2001:db8:') || h.startsWith('100::')) return false
  return true
}
