import type { PublicQuoteLine } from './shop-client'

// The line Add to bag just put in, drawn from what the product page already holds (title, option values, price, photo),
// so the drawer shows it at the tap and the server's quote only corrects it (speed plan 2·3). Kept for this page only;
// never a price anyone is charged: the quote decides that.
const seeds = new Map<string, PublicQuoteLine>()
export const seed = { put: (l: PublicQuoteLine) => void seeds.set(l.variantId, l), get: (id: string) => seeds.get(id) }
