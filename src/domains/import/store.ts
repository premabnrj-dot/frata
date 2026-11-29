// =============================================================================
// FILE: src/domains/import/store.ts — BRING YOUR STORE'S FILES, READ (SI·1; spec docs/specs/2026-11-29-store-import.md).
// Which file is which, by its own columns; customers and past orders read from Shopify's and WooCommerce's exports. Pure: the
// browser reads with it (nothing is sent until Import) and the server reads every chunk again with it.
// Facts: frata-integrations reference/law-and-market.md § Store import sources (2026-11-29). Shopify's customer and order
// exports; WooCommerce's Analytics › Customers download (its Orders report carries no phone, so WooCommerce past orders wait
// for Connect). Only what the purpose needs leaves the browser: a phone, a name (customers), an order's name, day, COD and
// outcome (past orders) — never an email, address, marketing tick, note or total (security review M2, DPDP).
// =============================================================================
import { sourceOf as productSource } from '@/domains/catalogue/import/fields'
import { cleanMobile } from '@/domains/checkout/mobile'

export type Platform = 'shopify' | 'woocommerce'
export type FileKind = 'products' | 'customers' | 'past_orders'
export type Recognised = { kind: FileKind; platform: Platform } | null

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** What a file is, by its header row; null when we can't tell (the page asks). */
export function recognise(headers: readonly string[]): Recognised {
  const w = new Set(headers.map(norm))
  const p = productSource(headers)
  if (p !== 'sheet') return { kind: 'products', platform: p }
  if (w.has('name') && w.has('financial status') && w.has('created at')) return { kind: 'past_orders', platform: 'shopify' }
  if (w.has('first name') && w.has('last name') && (w.has('phone') || w.has('default address phone')) && w.has('total orders')) return { kind: 'customers', platform: 'shopify' }
  if (w.has('name') && w.has('billing phone') && (w.has('total spend') || w.has('last active'))) return { kind: 'customers', platform: 'woocommerce' }
  return null
}

/** A column's index by any of its names, or -1. */
const col = (headers: readonly string[], ...names: string[]) => { const h = headers.map(norm); for (const n of names) { const i = h.indexOf(n); if (i >= 0) return i } return -1 }
const at = (row: readonly string[], i: number) => (i >= 0 ? String(row[i] ?? '').trim() : '')

export type RowProblem = { row: number; column: string; message: string }

// ── Customers ───────────────────────────────────────────────────────────────────────────────────────────────────────

export type CustomerIn = { row: number; phone: string; name: string }
export type CustomersRead = { customers: CustomerIn[]; problems: RowProblem[] }

/** Customers with an Indian mobile number, first row wins for a phone met twice; the rest are rows to fix. A message never
 *  quotes the cell (security review M1): the download carries the value from the merchant's own file. */
export function readCustomers(platform: Platform, headers: readonly string[], rows: readonly { n: number; cells: readonly string[] }[], seen = new Set<string>()): CustomersRead {
  const phones = platform === 'shopify' ? [col(headers, 'phone'), col(headers, 'default address phone')] : [col(headers, 'billing phone'), col(headers, 'shipping phone')]
  const first = col(headers, 'first name'), last = col(headers, 'last name'), name = col(headers, 'name')
  const out: CustomersRead = { customers: [], problems: [] }
  for (const r of rows) {
    const phone = phones.map((i) => cleanMobile(at(r.cells, i).replace(/^'/, ''))).find(Boolean) ?? null
    const who = (name >= 0 ? at(r.cells, name) : `${at(r.cells, first)} ${at(r.cells, last)}`).replace(/[\u0000-\u001f‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80)
    if (!phone) { out.problems.push({ row: r.n, column: 'Phone', message: 'Not an Indian mobile number' }); continue }
    if (seen.has(phone)) continue
    seen.add(phone)
    out.customers.push({ row: r.n, phone, name: who || 'Shopper' })
  }
  return out
}

// ── Past orders (Shopify's order export: one row per line item, the order's own fields on its first row) ─────────────

export type Outcome = 'delivered' | 'cancelled' | 'refunded' | 'open' | 'came_back'
export type PastOrderIn = { row: number; orderName: string; phone: string; placedAt: string; cod: boolean; outcome: Outcome }
export type PastOrdersRead = { orders: PastOrderIn[]; problems: RowProblem[]; older: number }

export const PAST_ORDER_YEARS = 2
/** How long a past order is kept, and how far back an import reads (the daily erase and the reader share it). */
export const PAST_ORDER_KEEP_MS = PAST_ORDER_YEARS * 365.25 * 86_400_000

/**
 * What became of an old order, from Shopify's own columns. "Came back" (a refused or returned COD parcel) is never inferred:
 * Shopify's export has no column that tells a refusal from an ordinary return, and the owner's rule is clear evidence only
 * (2026-11-29). Until a real, dated export proves such a column, a past order is never `came_back`; it still counts as an
 * earlier order from the phone.
 */
export function outcomeOf(financial: string, fulfillment: string, cancelledAt: string): Outcome {
  const f = financial.toLowerCase(), s = fulfillment.toLowerCase()
  if (cancelledAt) return 'cancelled'
  if (f === 'refunded') return 'refunded'
  if (s === 'fulfilled' && (f === 'paid' || f === 'partially_refunded' || f === 'partially refunded')) return 'delivered'
  return 'open'
}

export const isCodMethod = (method: string) => /\b(cash on delivery|cod)\b/i.test(method)

/** "2024-03-01 10:22:33 +0530" (Shopify) → ISO; null when unreadable. */
export function readWhen(s: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?\s*([+-]\d{2}):?(\d{2})?/.exec(s.trim())
  if (!m) return null
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}${m[7]}:${m[8] ?? '00'}`)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** The orders of the last two years with a phone; older ones counted; one row per order name (its first row read). */
export function readPastOrders(headers: readonly string[], rows: readonly { n: number; cells: readonly string[] }[], now: Date, seen = new Set<string>()): PastOrdersRead {
  const name = col(headers, 'name'), fin = col(headers, 'financial status'), ful = col(headers, 'fulfillment status'), created = col(headers, 'created at'),
    cancelled = col(headers, 'cancelled at'), method = col(headers, 'payment method'), phones = [col(headers, 'phone'), col(headers, 'shipping phone'), col(headers, 'billing phone')]
  const since = new Date(now.getTime() - PAST_ORDER_KEEP_MS)
  const out: PastOrdersRead = { orders: [], problems: [], older: 0 }
  for (const r of rows) {
    const orderName = at(r.cells, name).slice(0, 40)
    // A line item's own row carries no order fields (its order's first row does), even when it falls in the next chunk.
    if (!orderName || seen.has(orderName) || (!at(r.cells, created) && !at(r.cells, fin))) continue
    seen.add(orderName)
    const placedAt = readWhen(at(r.cells, created))
    if (!placedAt) { out.problems.push({ row: r.n, column: 'Created at', message: 'Not a date we can read' }); continue }
    if (new Date(placedAt) < since) { out.older++; continue }
    const phone = phones.map((i) => cleanMobile(at(r.cells, i).replace(/^'/, ''))).find(Boolean) ?? null
    if (!phone) { out.problems.push({ row: r.n, column: 'Phone', message: 'No Indian mobile number on this order' }); continue }
    out.orders.push({ row: r.n, orderName, phone, placedAt, cod: isCodMethod(at(r.cells, method)), outcome: outcomeOf(at(r.cells, fin), at(r.cells, ful), at(r.cells, cancelled)) })
  }
  return out
}

/** The columns each kind sends, so unmapped ones never leave the browser (security review M2). */
export function columnsToSend(kind: Exclude<FileKind, 'products'>, platform: Platform, headers: readonly string[]): number[] {
  const want = kind === 'customers'
    ? (platform === 'shopify' ? ['first name', 'last name', 'phone', 'default address phone'] : ['name', 'billing phone', 'shipping phone'])
    : ['name', 'financial status', 'fulfillment status', 'created at', 'cancelled at', 'payment method', 'phone', 'shipping phone', 'billing phone']
  const h = headers.map(norm)
  return want.map((w) => h.indexOf(w)).filter((i) => i >= 0)
}
