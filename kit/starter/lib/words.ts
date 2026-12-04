import { deliveryWindow, returnsWords } from './promises'
import { rupees } from './money'
import type { Shop } from './frrata'

// The shop's promises in words, in one place (the home page's promises, the product page's rows, the bag). Only what the
// API gives: a field that is zero or off says nothing. "Pay on delivery", never "COD".

/** "Delivered in 3–5 days" from the shop's own days (Frrata's checkout words them the same way, lib/promises.ts). */
export function deliveryLine(s: Shop): string | null {
  const w = deliveryWindow(s.delivery)
  if (!w) return null
  return w.lo === w.hi ? `Delivered in ${w.hi} ${w.hi === 1 ? 'day' : 'days'}` : `Delivered in ${w.lo}–${w.hi} days`
}
/** "Metro cities 3 days": the quicker window for the big cities, only when it is quicker than the rest of the country. */
export function metroLine(s: Shop): string | null {
  const w = deliveryWindow(s.delivery)
  if (!w || w.lo === w.hi) return null
  return `Metro cities ${w.lo} ${w.lo === 1 ? 'day' : 'days'}`
}
/** "Free delivery above ₹999", or null when the shop sets none. */
export const freeAbove = (s: Shop) => (s.delivery.freeAbove > 0 ? `Free delivery above ${rupees(s.delivery.freeAbove)}` : null)
/** The delivery charge in words for the bag: "₹60 · Free above ₹999", or "Free". */
export function deliveryCharge(s: Shop): string {
  const free = s.delivery.freeAbove > 0 ? `Free above ${rupees(s.delivery.freeAbove)}` : null
  return s.delivery.charge > 0 ? [rupees(s.delivery.charge), free].filter(Boolean).join(' · ') : 'Free'
}
/** "₹49 charge · up to ₹10,000": the pay-on-delivery charge and limit as the shop sets them. */
export function codDetail(s: Shop): string | null {
  const p = s.payOnDelivery
  return [p.charge > 0 ? `${rupees(p.charge)} charge` : null, p.max > 0 ? `up to ${rupees(p.max)}` : null].filter(Boolean).join(' · ') || null
}
/** "7-day returns and exchanges", or null when the shop takes none back. */
export const returnsLine = (s: Shop) => returnsWords(s.returns.kind, s.returns.days, 'line')

/** What the bag says from the shop's own settings (as words, never sums): its limits, the delivery charge, the pay-on-delivery charge. */
export function bagWords(s: Shop) {
  const p = s.payOnDelivery
  return {
    checkoutOrigin: s.checkoutOrigin,
    caps: { maxLines: s.cart?.maxLines ?? 20, maxQty: s.cart?.maxQty ?? 10 },
    delivery: deliveryCharge(s),
    cod: p.on ? (p.charge > 0 ? `${rupees(p.charge)} extra` : 'No extra charge') : null,
  }
}
