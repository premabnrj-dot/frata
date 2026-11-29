import { describe, expect, it } from 'vitest'
import { composeOrderEmail, type ComposeInput } from '../compose'
import { DEFAULT_REFUND_DAYS } from '@/domains/orders/refund-time'

// S5a·2: the cancelled email's default words fill [Refund time] from the store's setting (its promise of when it sends a
// refund); a store's own words stay as written; a refund on its way reads Razorpay's bank time.
const order = (over: Partial<ComposeInput['order']> = {}): ComposeInput['order'] => ({
  id: '00000000-0000-4000-8000-000000000001', number: 1043, total: 249000, customerName: 'Asha Rao', placedAt: new Date('2026-11-20T06:00:00Z'), paymentMethod: 'prepaid',
  payBy: null, paidAt: new Date('2026-11-20T06:01:00Z'), switchedToCodAt: null, confirmedAt: null, heldAt: null, packedAt: null, cancelledAt: null,
  shippedAt: null, ndrAt: null, deliveredAt: null, lostAt: null, rtoInitiatedAt: null, rtoDeliveredAt: null, stockShort: false, ...over,
})
const input = (over: Partial<ComposeInput> = {}): ComposeInput => ({
  kind: 'cancelled', shop: { shopName: 'Kesar Studio', host: 'kesar-studio.frrata.shop', refundDays: { min: 3, max: 4 } }, accent: '#8C1D2C',
  order: order({ cancelledAt: new Date('2026-11-21T06:00:00Z') }), lines: [{ title: 'Chanderi kurta set', values: ['Rust', 'M'], qty: 1 }], ship: null, own: null,
  to: 'asha@example.com', replyTo: 'care@kesar.in', ...over,
})

describe('the cancelled email’s refund time', () => {
  it('fills [Refund time] from a store set to 3–4', () => {
    const { words, mail } = composeOrderEmail(input())
    expect(words.message).toBe('If you paid online, we send your refund within 3–4 working days. Reply to this email if anything looks wrong.')
    expect(mail.text).toContain('we send your refund within 3–4 working days')
  })
  it('a store on the default says 5–7; a store’s own words stay as written', () => {
    expect(composeOrderEmail(input({ shop: { shopName: 'Kesar Studio', host: 'kesar-studio.frrata.shop', refundDays: DEFAULT_REFUND_DAYS } })).words.message).toContain('within 5–7 working days')
    expect(composeOrderEmail(input({ own: { message: 'Your money is on its way back.' } })).words.message).toBe('Your money is on its way back.')
  })
  it('a refund on its way reads Razorpay’s bank time, never the store’s', () => {
    const { mail } = composeOrderEmail(input({ kind: 'edited', order: order(), edit: { refund: 50000, ask: null, total: 199000 } }))
    expect(mail.text).toContain('Refund of ₹500 on its way. Your bank may take 5–10 working days.')
    expect(mail.text).not.toContain('3–4')
  })
})
