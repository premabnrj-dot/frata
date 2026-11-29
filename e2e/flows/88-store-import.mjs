// =============================================================================
// FLOW: store-import — Bring your store (SI·1; plan docs/plans/2026-11-29-store-import.md task 7; mockup
// docs/mockups/2026-11-29-store-import.html). The owner picks Shopify, drops a customers and an orders export at once (each told
// by its columns), checks (a non-Indian phone is a row to fix; an order older than two years is left out), imports, sees them
// in the database (no consent, no email or address kept), opens Customers, then undoes the run. Staff are sent to Products ›
// Import. Each run uses its own phones and order names, and undoes itself.
// =============================================================================
import assert from 'node:assert/strict'
import { CONSOLE, signedIn } from '../lib.mjs'
import { USERS } from '../constants.mjs'

export default {
  name: 'store-import',
  async run(t) {
    const { db } = t
    const [{ id: T }] = await db`select id from tenants where slug = 'kesar-studio'`
    const tag = String(Date.now()).slice(-6)
    const ph = (i) => `6${tag}${String(i).padStart(3, '0')}`
    const day = (d) => new Date(Date.now() - d * 86_400_000).toISOString().replace('T', ' ').slice(0, 19) + ' +0530'
    const customers = ['First Name,Last Name,Email,Accepts Email Marketing,Default Address Phone,Phone,Total Spent,Total Orders',
      `Meera,Iyer,meera@example.com,yes,,+91 ${ph(1)},2499.00,2`, `Tom,Lee,tom@example.com,yes,,+44 7700 900123,10.00,1`].join('\n')
    const orders = ['Name,Email,Financial Status,Paid at,Fulfillment Status,Fulfilled at,Created at,Lineitem name,Cancelled at,Payment Method,Phone,Billing Phone,Shipping Phone',
      `#S${tag}1,meera@example.com,paid,,fulfilled,,${day(40)},Kurta,,Cash on Delivery (COD),${ph(1)},,`,
      `#S${tag}1,,,,,,,Dupatta,,,,,`,
      `#S${tag}2,meera@example.com,paid,,fulfilled,,${day(900)},Kurta,,Razorpay,${ph(1)},,`].join('\n')

    await t.step('staff are sent to Products › Import', async () => {
      await db`insert into members (tenant_id, user_id, role) values (${T}, ${USERS.staff.id}, 'staff') on conflict do nothing`
      const ctx = await signedIn(t.browser, 'staff')
      const p = await ctx.newPage(); p.setDefaultTimeout(10_000)
      await p.goto(CONSOLE + '/console/import')
      await p.getByText('Ask the store’s owner or a Manager to bring the store over').waitFor()
      await ctx.close()
    })

    await t.step('two files at once, checked, imported, then undone', async () => {
      const ctx = await signedIn(t.browser, 'owner')
      const p = await ctx.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => t.errors.push(e.message))
      await p.goto(CONSOLE + '/console/import')
      await p.screenshot({ path: t.out('start'), fullPage: true })
      await p.getByRole('link', { name: /^Shopify/ }).click()
      await p.getByRole('heading', { name: 'Your Shopify files' }).waitFor()
      await p.locator('input[type=file]').setInputFiles([
        { name: 'customers_export.csv', mimeType: 'text/csv', buffer: Buffer.from(customers) },
        { name: 'orders_export_1.csv', mimeType: 'text/csv', buffer: Buffer.from(orders) },
      ])
      await p.screenshot({ path: t.out('files'), fullPage: true })
      await p.getByRole('button', { name: 'Check 2 files' }).click()
      const what = p.getByRole('group', { name: 'What will arrive' })
      await what.getByText('Older, left out').waitFor()
      await p.getByText('Not an Indian mobile number').waitFor()
      await p.screenshot({ path: t.out('check'), fullPage: true })
      await p.getByRole('button', { name: 'Import everything' }).click()
      await p.getByRole('button', { name: 'Undo this import' }).waitFor()
      await p.screenshot({ path: t.out('done'), fullPage: true })

      const [c] = await db`select source, name, import_job_id from shop_customers where tenant_id = ${T} and phone = ${ph(1)}`
      assert.equal(c.source, 'import'); assert.equal(c.name, 'Meera Iyer'); assert.ok(c.import_job_id)
      const [{ consents }] = await db`select count(*)::int consents from customer_consents where tenant_id = ${T} and customer_id = (select id from shop_customers where tenant_id = ${T} and phone = ${ph(1)})`
      assert.equal(consents, 0, 'no marketing consent carried')
      const past = await db`select order_name, cod, outcome from past_orders where tenant_id = ${T} and phone = ${ph(1)}`
      assert.deepEqual(past.map((r) => [r.order_name, r.cod, r.outcome]), [[`#S${tag}1`, true, 'delivered']], 'one order (the old one left out), its line-item row not a second order')

      // Customers lists her (her old store's order counts), in another tab; the Done step stays open.
      const c2 = await ctx.newPage(); c2.setDefaultTimeout(15_000)
      await c2.goto(CONSOLE + `/console/customers?q=${ph(1)}`)
      await c2.getByRole('link', { name: 'Meera Iyer' }).first().waitFor()
      await c2.close()

      // Undo: her past order and the customer it created go (nothing else touched her).
      await p.getByRole('button', { name: 'Undo this import' }).click()
      await p.getByText(/^Import undone/).waitFor()
      const [{ left }] = await db`select (select count(*) from past_orders where tenant_id = ${T} and phone = ${ph(1)}) + (select count(*) from shop_customers where tenant_id = ${T} and phone = ${ph(1)}) as left`
      assert.equal(Number(left), 0, 'the run is undone')
      await ctx.close()
    })
  

    await t.step('a phone: Start and Files fit 390 px', async () => {
      const ctx = await signedIn(t.browser, 'owner')
      const p = await ctx.newPage(); p.setDefaultTimeout(15_000); await p.setViewportSize({ width: 390, height: 844 })
      await p.goto(CONSOLE + '/console/import')
      await p.screenshot({ path: t.out('start-390'), fullPage: true })
      await p.goto(CONSOLE + '/console/import?from=woocommerce')
      await p.getByRole('heading', { name: 'Your WooCommerce files' }).waitFor()
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'no sideways scroll at 390 px')
      await p.screenshot({ path: t.out('files-390'), fullPage: true })
      await ctx.close()
    })
  },
}
