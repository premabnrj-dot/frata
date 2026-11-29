// =============================================================================
// FILE: src/domains/orders/refund-time.ts — THE TWO REFUND TIMES, NEVER MERGED (S5a·2; plan
// docs/plans/2026-11-29-s5a-policies-and-checkout.md, orchestrator's ruling 2026-11-29). Pure.
//
// 1. The store's promise: how many working days after getting a returned item back the store SENDS its refund, a
//    setting per store (shop_settings.refund_days_min/max, default 5–7; owner 2026-11-29). Read by the returns policy,
//    Settings › Policies, checkout's trust block, the API's refundWorkingDays and the cancelled email's [Refund time].
// 2. Razorpay's bank time once a refund is sent: a dated third-party figure, the same for every store. Read only by the
//    "on its way" rows: the order page, the order email's pay line, the console's refund line, the order editor.
//
// Nowhere else in src/ writes a refund time as a literal (refund-literals.test.ts).
// =============================================================================

export type DayRange = { min: number; max: number }

/** The ranges a store may promise, in the Settings select's order (§ Words); the select, its parse and the words read this. */
export const REFUND_RANGES = [
  { min: 3, max: 5 }, { min: 5, max: 7 }, { min: 7, max: 10 }, { min: 10, max: 14 }, { min: 14, max: 21 }, { min: 21, max: 30 },
] as const satisfies readonly DayRange[]
export const DEFAULT_REFUND_DAYS: DayRange = { min: 5, max: 7 }

const days = (r: DayRange) => (r.min === r.max ? `${r.min} working day${r.min === 1 ? '' : 's'}` : `${r.min}–${r.max} working days`)

/** The store's promise as words: "5–7 working days", "5 working days" when equal. Always set in a sentence about the
 *  store SENDING the refund ("We send your refund within 5–7 working days of getting the item back."). */
export const refundTimeWords = (r: DayRange): string => days(r)

/** Whether a range is one the select offers (the Settings parse refuses any other). */
export const isRefundRange = (r: DayRange): boolean => REFUND_RANGES.some((x) => x.min === r.min && x.max === r.max)

/**
 * Razorpay's time for a normal refund to reach the shopper once it is sent, in working days: "5–10" covers every method
 * (cards 5–10, netbanking 2–10, wallet 0–3, UPI 2–7). Source: Razorpay docs, payments/refunds and refunds/normal
 * (lastmod 2026-11-12), as recorded in frata-integrations reference/payments-and-billing.md § Razorpay, "Timing",
 * checked 2026-11-12 (integration-researcher). Recheck there when older than 90 days.
 */
export const RAZORPAY_REFUND_DAYS: DayRange = { min: 5, max: 10 }

/** Razorpay's bank time as words, for the "on its way" rows: "5–10 working days". */
export const bankTimeWords = (): string => days(RAZORPAY_REFUND_DAYS)
