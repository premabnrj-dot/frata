// =============================================================================
// FILE: src/domains/customers/list.ts — CONSOLE › CUSTOMERS' CHIPS AND SEARCH, PURE (Customers CM·1, plan
// docs/plans/2026-11-29-customers.md task 4; mockup docs/mockups/2026-11-29-customers.html). What each chip means and how
// a typed search is read; the SQL that counts lives in src/lib/queries/customers-list.ts.
// =============================================================================
import { MAX_SEARCH } from '@/domains/orders/search'

export const CHIPS = ['all', 'repeat', 'came_back', 'new'] as const
export type Chip = (typeof CHIPS)[number]
export const CHIP_WORDS: Record<Chip, string> = { all: 'All', repeat: 'Repeat', came_back: 'Came back', new: 'New this month' }
export const isChip = (v: unknown): v is Chip => typeof v === 'string' && (CHIPS as readonly string[]).includes(v)

export const CUSTOMERS_PAGE = 50

/** A search as typed: a phone (4 to 10 digits after +91, 0 and spaces go; 10 digits is the exact number) or a name. */
export type Search = { kind: 'none' } | { kind: 'phone'; digits: string; exact: boolean } | { kind: 'name'; text: string }

export function readSearch(raw: string | undefined | null): Search {
  const s = (raw ?? '').slice(0, MAX_SEARCH).trim()
  if (!s) return { kind: 'none' }
  if (/^[+\d][\d\s-]*$/.test(s)) {
    let d = s.replace(/\D/g, '')
    if (d.length > 10 && d.startsWith('91')) d = d.slice(2)
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
    if (d.length >= 4 && d.length <= 10) return { kind: 'phone', digits: d, exact: d.length === 10 }
    if (d.length < 4) return { kind: 'none' }
  }
  const text = s.replace(/\s+/g, ' ')
  return text.length >= 2 ? { kind: 'name', text } : { kind: 'none' }
}

/** "98451 22710": how a phone is shown everywhere in the console. */
export const phoneText = (p: string) => (/^\d{10}$/.test(p) ? `${p.slice(0, 5)} ${p.slice(5)}` : p)

/** How a customer pays, in a few words, from how many placed orders went each way. */
export function paysWords(cod: number, online: number): string {
  if (cod + online === 0) return '—'
  if (online === 0) return cod === 1 ? 'On delivery' : 'On delivery, every order'
  if (cod === 0) return online === 1 ? 'Online' : 'Online, every order'
  return `On delivery ${cod}, online ${online}`
}
