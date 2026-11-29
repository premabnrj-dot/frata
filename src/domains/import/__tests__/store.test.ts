import { describe, expect, it } from 'vitest'
import { columnsToSend, isCodMethod, outcomeOf, readCustomers, readPastOrders, readWhen, recognise } from '../store'

const SHOP_CUSTOMERS = ['Customer ID', 'First Name', 'Last Name', 'Email', 'Accepts Email Marketing', 'Default Address Phone', 'Phone', 'Accepts SMS Marketing', 'Total Spent', 'Total Orders', 'Note']
const WOO_CUSTOMERS = ['Name', 'Username', 'Last active', 'Date registered', 'Email', 'Orders', 'Total spend', 'AOV', 'Country / Region', 'City', 'Region', 'Postal code', 'Billing phone', 'Shipping phone', 'Role']
const SHOP_ORDERS = ['Name', 'Email', 'Financial Status', 'Paid at', 'Fulfillment Status', 'Fulfilled at', 'Created at', 'Lineitem name', 'Cancelled at', 'Payment Method', 'Phone', 'Billing Phone', 'Shipping Phone']

describe('which file is which', () => {
  it('knows Shopify customers and orders, WooCommerce customers, and either platform\'s products', () => {
    expect(recognise(SHOP_CUSTOMERS)).toEqual({ kind: 'customers', platform: 'shopify' })
    expect(recognise(WOO_CUSTOMERS)).toEqual({ kind: 'customers', platform: 'woocommerce' })
    expect(recognise(SHOP_ORDERS)).toEqual({ kind: 'past_orders', platform: 'shopify' })
    expect(recognise(['Handle', 'Title', 'Body (HTML)', 'Variant SKU'])).toEqual({ kind: 'products', platform: 'shopify' })
    expect(recognise(['ID', 'Type', 'Name', 'Parent', 'Regular price'])).toEqual({ kind: 'products', platform: 'woocommerce' })
    expect(recognise(['Date', 'Amount', 'Notes'])).toBeNull()
  })
  it('sends only the columns the purpose needs: no email, address, marketing tick or note', () => {
    const sent = columnsToSend('customers', 'shopify', SHOP_CUSTOMERS).map((i) => SHOP_CUSTOMERS[i])
    expect(sent).toEqual(['First Name', 'Last Name', 'Phone', 'Default Address Phone'])
    expect(columnsToSend('past_orders', 'shopify', SHOP_ORDERS).map((i) => SHOP_ORDERS[i])).not.toContain('Email')
  })
})

describe('customers', () => {
  it('keeps those with an Indian mobile, once per phone; a row without one is a row to fix that never quotes the cell', () => {
    const h = ['First Name', 'Last Name', 'Phone', 'Default Address Phone']
    const r = readCustomers('shopify', h, [
      { n: 2, cells: ['Meera', 'Iyer', "'+91 98451 22710", ''] },
      { n: 3, cells: ['Meera', 'I.', '', '09845122710'] },
      { n: 4, cells: ['Tom', 'Lee', '+44 7700 900123', ''] },
      { n: 5, cells: ['', '', '9900011122', ''] },
    ])
    expect(r.customers).toEqual([{ row: 2, phone: '9845122710', name: 'Meera Iyer' }, { row: 5, phone: '9900011122', name: 'Shopper' }])
    expect(r.problems).toEqual([{ row: 4, column: 'Phone', message: 'Not an Indian mobile number' }])
    expect(JSON.stringify(r.problems)).not.toContain('7700')
  })
  it('reads WooCommerce\'s one name column and billing phone', () => {
    const r = readCustomers('woocommerce', ['Name', 'Billing phone', 'Shipping phone'], [{ n: 2, cells: ['Anjali Rao', '', '90080 66512'] }])
    expect(r.customers).toEqual([{ row: 2, phone: '9008066512', name: 'Anjali Rao' }])
  })
})

describe('past orders', () => {
  const now = new Date('2026-11-29T00:00:00Z')
  it('reads one order per name from its first row, keeps two years, counts older ones', () => {
    const h = ['Name', 'Financial Status', 'Fulfillment Status', 'Created at', 'Cancelled at', 'Payment Method', 'Phone', 'Shipping Phone', 'Billing Phone']
    const r = readPastOrders(h, [
      { n: 2, cells: ['#1042', 'paid', 'fulfilled', '2026-03-01 10:22:33 +0530', '', 'Cash on Delivery (COD)', '', '+919845122710', ''] },
      { n: 3, cells: ['#1042', '', '', '', '', '', '', '', ''] },
      { n: 4, cells: ['#1043', 'voided', 'fulfilled', '2026-04-01 09:00:00 +0530', '2026-04-10 09:00:00 +0530', 'Cash on Delivery (COD)', '9845122710', '', ''] },
      { n: 5, cells: ['#900', 'paid', 'fulfilled', '2023-01-01 09:00:00 +0530', '', 'Razorpay', '9845122710', '', ''] },
      { n: 6, cells: ['#1044', 'paid', 'fulfilled', 'yesterday', '', 'Razorpay', '9845122710', '', ''] },
    ], now)
    expect(r.orders).toEqual([
      { row: 2, orderName: '#1042', phone: '9845122710', placedAt: '2026-03-01T04:52:33.000Z', cod: true, outcome: 'delivered' },
      { row: 4, orderName: '#1043', phone: '9845122710', placedAt: '2026-04-01T03:30:00.000Z', cod: true, outcome: 'cancelled' },
    ])
    expect(r.older).toBe(1)
    expect(r.problems).toEqual([{ row: 6, column: 'Created at', message: 'Not a date we can read' }])
  })
  it('never infers "came back" (the owner\'s clear-evidence rule)', () => {
    for (const [f, s, c] of [['voided', 'fulfilled', 'x'], ['pending', 'fulfilled', ''], ['refunded', 'restocked', ''], ['voided', 'returned', '']]) expect(outcomeOf(f!, s!, c!)).not.toBe('came_back')
    expect(outcomeOf('refunded', 'fulfilled', '')).toBe('refunded')
    expect(outcomeOf('pending', 'unfulfilled', '')).toBe('open')
  })
  it('reads COD and dates', () => {
    expect(isCodMethod('Cash on Delivery (COD)')).toBe(true)
    expect(isCodMethod('Razorpay Secure (UPI, Cards)')).toBe(false)
    expect(readWhen('2026-03-01 10:22 +0530')).toBe('2026-03-01T04:52:00.000Z')
    expect(readWhen('03/01/2026')).toBeNull()
  })
})
