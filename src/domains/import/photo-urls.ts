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

/** Ranges that are never the public internet (IPv4, and IPv6 including the forms that carry an IPv4 inside them). */
const PRIVATE_V4: [number, number][] = [[0, 8], [10, 8], [100 << 24 | 64 << 16, 10], [127, 8], [169 << 24 | 254 << 16, 16], [172 << 24 | 16 << 16, 12], [192 << 24, 24], [192 << 24 | 2 << 8, 24],
  [192 << 24 | 168 << 16, 16], [198 << 24 | 18 << 16, 15], [198 << 24 | 51 << 16 | 100 << 8, 24], [203 << 24 | 113 << 8, 24], [224 << 24, 3]]
const v4num = (ip: string): number | null => {
  const p = ip.split('.').map(Number)
  return p.length === 4 && p.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? ((p[0]! << 24) >>> 0) + (p[1]! << 16) + (p[2]! << 8) + p[3]! : null
}
const inV4 = (x: number) => PRIVATE_V4.some(([base, bits]) => { const b = (bits === 8 && base < 256 ? base << 24 : base) >>> 0; const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0; return ((x & mask) >>> 0) === ((b & mask) >>> 0) })

/** An IPv6 address as eight 16-bit groups, or null. */
function v6groups(ip: string): number[] | null {
  let h = ip.toLowerCase().split('%')[0]!
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(h)
  if (tail) { const n = v4num(tail[1]!); if (n === null) return null; h = h.slice(0, -tail[1]!.length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}` }
  const [l, r] = h.split('::') as [string, string | undefined]
  const left = l ? l.split(':') : [], right = r ? r.split(':') : []
  if (h.split('::').length > 2) return null
  const fill = r === undefined ? 0 : 8 - left.length - right.length
  const g = [...left, ...Array(Math.max(0, fill)).fill('0'), ...right].map((x) => parseInt(x || '0', 16))
  return g.length === 8 && g.every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffff) ? g : null
}

/** Whether a resolved address is on the public internet (the fetch refuses every other). */
export function isPublicAddress(ip: string): boolean {
  const n4 = v4num(ip)
  if (n4 !== null) return !inV4(n4)
  const g = v6groups(ip)
  if (!g) return false
  const embedded = (hi: number, lo: number) => !inV4(((hi << 16) >>> 0) + lo)
  if (g.slice(0, 6).every((x) => x === 0)) return g[6] === 0 && g[7]! <= 1 ? false : embedded(g[6]!, g[7]!) // ::/96 (incl. ::, ::1)
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return embedded(g[6]!, g[7]!) // ::ffff:0:0/96
  if (g[0] === 0x64 && g[1] === 0xff9b) return false // NAT64
  if (g[0] === 0x2002) return embedded(g[1]!, g[2]!) // 6to4 carries an IPv4
  if (g[0] === 0x2001 && g[1] === 0) return false // Teredo
  if (g[0] === 0x2001 && g[1] === 0xdb8) return false // documentation
  if (g[0] === 0x100 && g.slice(1, 4).every((x) => x === 0)) return false // discard
  if ((g[0]! & 0xfe00) === 0xfc00 || (g[0]! & 0xffc0) === 0xfe80 || (g[0]! & 0xff00) === 0xff00) return false // unique local, link local, multicast
  return true
}
