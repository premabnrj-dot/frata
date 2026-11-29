import type { Surface } from './targets'

// =============================================================================
// FILE: src/domains/speed/sampling.ts — HOW MANY PAGE LOADS REPORT, per surface (plan 2026-11-29-speed SP·0 0·1;
// architecture review H1: a shared rate needs a write per request, so the rate is a fixed constant per surface). Staff,
// partners and merchants are little traffic: every load reports. Shops: one phone load in four, as the visit beacon has
// sampled since A·2 (src/beacon/fe.ts reads SHOP_SAMPLE). A change here is a change in what a week's numbers mean: write
// the date beside it. Pure.
// =============================================================================

/** The beacon's own constant (it reads only this, so its bundle stays small). */
export const SHOP_SAMPLE = 0.25
export const SAMPLE: Readonly<Record<Surface, number>> = { console: 1, admin: 1, partner: 1, shop: SHOP_SAMPLE }
