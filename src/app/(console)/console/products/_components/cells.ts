import type { VariantInput } from '@/domains/catalogue/product-form'
import { availability } from '@/domains/catalogue/availability'

// One variant's typed cell and what a shopper sees for it: split from the grid so the editor can load the grid late.
export type Cell = Omit<VariantInput, 'values'>
export const EMPTY_CELL: Cell = { price: '', compareAt: '', cost: '', stock: '0', sku: '', gtin: '', whenOut: 'stop', shipsBy: '', leadMin: '', leadMax: '', cap: '' }

/** What shoppers see for one cell right now: derived, never typed (availability.ts). */
export function shopperSees(c: Cell, now: Date) {
  const lead = Number(c.leadMin) || null
  return availability({ stock: Number(c.stock) || 0, whenOut: c.whenOut ?? 'stop', shipsBy: c.shipsBy || null, leadMinDays: lead, leadMaxDays: Number(c.leadMax) || lead, preorderCap: c.cap ? Number(c.cap) : null }, now)
}
