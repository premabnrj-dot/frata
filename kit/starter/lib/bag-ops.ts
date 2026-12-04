import { bag, write, type Caps, type Line } from './bag'

// What changes the bag, kept apart from what only reads it so a page that shows the header's count doesn't carry it:
// Add to bag (the product page) and the bag view (loaded when the bag opens) are the only users.

/** 'full' when the bag already holds the most lines the shop allows and this is a new one. A line at the most it may hold stays there. */
export function add(line: Omit<Line, 'qty'>, caps: Caps): 'ok' | 'full' {
  const all = bag.get(), at = all.find((l) => l.variantId === line.variantId)
  if (!at && all.length >= caps.maxLines) return 'full'
  write(at ? all.map((l) => (l === at ? { ...l, qty: Math.min(caps.maxQty, l.qty + 1) } : l)) : [...all, { ...line, qty: 1 }])
  return 'ok'
}
export function setQty(variantId: string, qty: number, caps: Caps) {
  if (qty >= 1) write(bag.get().map((l) => (l.variantId === variantId ? { ...l, qty: Math.min(caps.maxQty, qty) } : l)))
}
export const remove = (variantId: string) => write(bag.get().filter((l) => l.variantId !== variantId))
