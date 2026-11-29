import { describe, expect, it } from 'vitest'
import { bankTimeWords, DEFAULT_REFUND_DAYS, isRefundRange, RAZORPAY_REFUND_DAYS, REFUND_RANGES, refundTimeWords } from '../refund-time'

// S5a·2: the two refund times, never merged — the store's promise (its setting) and Razorpay's bank time once sent.
describe('the store’s refund time', () => {
  it('words a range, and a single day count when min = max', () => {
    expect(refundTimeWords({ min: 5, max: 7 })).toBe('5–7 working days')
    expect(refundTimeWords({ min: 5, max: 5 })).toBe('5 working days')
    expect(refundTimeWords({ min: 1, max: 1 })).toBe('1 working day')
  })
  it('the six ranges of § Words, default 5–7, the only ones the select allows', () => {
    expect(REFUND_RANGES.map(refundTimeWords)).toEqual(['3–5 working days', '5–7 working days', '7–10 working days', '10–14 working days', '14–21 working days', '21–30 working days'])
    expect(DEFAULT_REFUND_DAYS).toEqual({ min: 5, max: 7 })
    expect(isRefundRange(DEFAULT_REFUND_DAYS)).toBe(true)
    expect(isRefundRange({ min: 3, max: 4 })).toBe(false)
    // Every range fits the column's CHECK (drizzle/0192: 1 <= min <= max <= 30).
    for (const r of REFUND_RANGES) expect(1 <= r.min && r.min <= r.max && r.max <= 30).toBe(true)
  })
})

describe('Razorpay’s bank time', () => {
  it('is its own dated figure, the same for every store', () => {
    expect(RAZORPAY_REFUND_DAYS).toEqual({ min: 5, max: 10 })
    expect(bankTimeWords()).toBe('5–10 working days')
  })
})
