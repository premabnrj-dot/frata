// =============================================================================
// FLOW: customers — Console › Customers (Customers CM·1, docs/plans/2026-11-29-customers.md task 5; mockup
// docs/mockups/2026-11-29-customers.html). One phone's orders (delivered, came back, waiting, cancelled, an online one never
// paid) are linked by the backfill script's batch; the list shows one row with figures from the counted orders only; Came
// back narrows to it; a phone search finds it; its quick look lists its orders; the order page's line opens it; at 390 px
// nothing scrolls sideways. Leaves its orders behind (frata_app can't delete orders), each run with its own phone.
// =============================================================================
import assert from 'node:assert/strict'
import { CONSOLE, signedIn } from '../lib.mjs'
import { batchSql } from '../../scripts/backfill-customers.mjs'

export default {
  name: 'customers',
  async run(t) {
    const { db } = t
    const [{ id: T }] = await db`select id from tenants where slug = 'kesar-studio'`
    const [{ top }] = await db`select coalesce(max(number), 1000)::int top from orders where tenant_id = ${T}`
    const phone = `7${String(Date.now()).slice(-9)}`
    const name = `Ritu ${phone.slice(-4)}`
    const add = (i, cols) => db`insert into orders ${db({ tenant_id: T, number: top + i, payment_method: 'cod', customer_name: name, phone, subtotal: 269900, total: 269900, ...cols })}`
    const ago = (d) => new Date(Date.now() - d * 86_400_000)
    await add(1, { placed_at: ago(80), shipped_at: ago(78), delivered_at: ago(75) })
    await add(2, { placed_at: ago(50), shipped_at: ago(48), rto_initiated_at: ago(45) })
    await add(3, { placed_at: ago(20), shipped_at: ago(18), rto_initiated_at: ago(15), rto_delivered_at: ago(10) })
    await add(4, { placed_at: ago(1) })
    await add(5, { placed_at: ago(2), cancelled_at: ago(1) })
    await add(6, { placed_at: ago(3), payment_method: 'prepaid', pay_by: ago(3) })
    // The release links existing orders with the backfill; here one batch does it (twice changes nothing).
    await db.unsafe(batchSql(T)); await db.unsafe(batchSql(T))
    const [{ n }] = await db`select count(distinct customer_id)::int n from orders where tenant_id = ${T} and phone = ${phone} and customer_id is not null`
    assert.equal(n, 1, 'one customer for the phone')

    await t.step('the list: one row, figures from counted orders; Came back and a phone search find it', async () => {
      const ctx = await signedIn(t.browser, 'owner')
      const p = await ctx.newPage(); p.setDefaultTimeout(10_000); p.on('pageerror', (e) => t.errors.push(e.message))
      await p.goto(CONSOLE + `/console/customers?q=${phone}`)
      const row = p.getByRole('table', { name: 'Customers' }).getByRole('row').filter({ hasText: name })
      await row.waitFor()
      const cells = (await row.getByRole('cell').allTextContents()).map((s) => s.trim())
      // Orders 4 (cancelled and the unpaid online one not counted), delivered 1, came back 2, spent ₹2,699.
      assert.deepEqual(cells.slice(1, 5), ['4', '1', '2', '₹2,699'], `row: ${cells.join(' | ')}`)
      await p.goto(CONSOLE + '/console/customers?chip=came_back')
      await p.getByRole('link', { name }).first().waitFor()
      await p.getByRole('link', { name }).first().click()
      const look = p.getByRole('dialog', { name: `Quick look: ${name}` })
      await look.getByText('On delivery, every order').waitFor()
      assert.equal(await look.getByRole('listitem').count(), 5, 'its placed orders, the cancelled one included')
      await p.screenshot({ path: t.out('quick-look') })
      await ctx.close()
    })

    await t.step('the order page\'s line opens the customer', async () => {
      const ctx = await signedIn(t.browser, 'owner')
      const p = await ctx.newPage(); p.setDefaultTimeout(10_000); p.on('pageerror', (e) => t.errors.push(e.message))
      await p.goto(CONSOLE + `/console/orders/${top + 4}`)
      await p.getByRole('link', { name: /order · 2 came back before this order/ }).click()
      await p.waitForURL(/\/console\/customers\?id=/)
      await ctx.close()
    })

    await t.step('a phone: 390 px, no sideways scroll', async () => {
      const ctx = await signedIn(t.browser, 'owner')
      const p = await ctx.newPage(); p.setDefaultTimeout(10_000); await p.setViewportSize({ width: 390, height: 844 })
      await p.goto(CONSOLE + '/console/customers')
      await p.getByRole('heading', { name: 'Customers' }).waitFor()
      const wide = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      assert.equal(wide, false, 'no sideways scroll at 390 px')
      await p.screenshot({ path: t.out('phone'), fullPage: true })
      await ctx.close()
    })
  },
}
