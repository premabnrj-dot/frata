// =============================================================================
// FLOW: checkout (1C) — the regression net under every order change.
// Connect Razorpay; a COD order; an online order paid (and its webhook after
// the browser: no double, fee kept); a dismissed payment switched to COD and a
// late capture after it (paid wins, stock taken once, "Do not collect cash");
// a price change between looking and placing.
// Covers the bag and checkout islands: bag.tsx, bag-contents.tsx, bag-quote.tsx, bag-words.ts, chunk.ts, checkout.tsx,
// checkout-offers.tsx (the drawer's lines load in their own chunk; a step cuts it).
// =============================================================================
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import http from 'node:http'
import { CONSOLE, FAKE_CHECKOUT, PORTS, RZP, RZP_KEYS, SHOP, laterChunks, playwright, signedIn, until, expectToast } from '../lib.mjs'
const { devices } = playwright

export default {
  name: 'checkout',
  async run(t) {
    const { db } = t
    const stock = async (vals) => (await db`select stock from variants where option_values = ${vals}::text[]`)[0].stock
    const lastOrder = async () => (await db`select * from orders order by placed_at desc limit 1`)[0]

    const cc = await signedIn(t.browser, 'owner')
    const c = await cc.newPage(); c.setDefaultTimeout(10_000); c.on('pageerror', (e) => t.errors.push(e.message))
    let hookUrl, hookSecret
    await t.step('wrong Razorpay keys are refused, nothing stored', async () => {
      await c.goto(CONSOLE + '/console/settings/online-payments')
      await c.fill('#key-id', RZP_KEYS.id); await c.fill('#key-secret', 'wrongsecret123456')
      await c.getByRole('button', { name: 'Test and connect' }).click()
      await c.getByText(/Razorpay did not accept these keys/).waitFor()
      assert.equal((await db`select count(*)::int n from payment_keys`)[0].n, 0)
    })
    await t.step('right keys connect, sealed', async () => {
      await c.fill('#key-secret', RZP_KEYS.secret); await c.getByRole('button', { name: 'Test and connect' }).click()
      await expectToast(c, 'Connected. Razorpay accepted the keys.', 'ok')
      await c.locator('code', { hasText: '/api/webhooks/razorpay/' }).waitFor(); await c.locator('code', { hasText: 'whsec_' }).waitFor()
      const codes = await c.locator('code').allTextContents()
      hookUrl = codes.find((x) => x.includes('/api/webhooks/razorpay/')); hookSecret = codes.find((x) => x.startsWith('whsec_'))
      assert.ok(hookUrl && hookSecret, `webhook URL and secret shown: ${codes.join(' ')}`)
      const [k] = await db`select key_secret_enc from payment_keys`
      assert.match(k.key_secret_enc, /^v1\./); assert.ok(!k.key_secret_enc.includes(RZP_KEYS.secret))
      await c.screenshot({ path: t.out('payments'), fullPage: true })
    })
    const webhook = async (ev, sig) => {
      const body = JSON.stringify(ev)
      const r = await fetch(hookUrl.replace(/^https?:\/\/[^/]+/, CONSOLE), { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': sig ?? crypto.createHmac('sha256', hookSecret).update(body).digest('hex') }, body })
      return r.status
    }
    await t.step('first signed webhook seen; a forged one refused', async () => {
      assert.equal(await webhook({ event: 'payment.failed', payload: { payment: { entity: { id: 'pay_none1', order_id: 'order_none', status: 'failed', amount: 1 } } } }), 200)
      assert.equal(await webhook({ event: 'x' }, 'forged'), 401)
      await until(async () => (await db`select webhook_seen_at from payment_keys`)[0].webhook_seen_at)
    })
    await t.step('"last event" says the same on the server and in the browser (no hydration error)', async () => {
      // A browser clock 10 minutes ahead of the server: the page once read Date.now() in both places, so the
      // server said "just now", the browser "10 min ago", and React threw #418 (flaky at a minute boundary).
      const fc = await signedIn(t.browser, 'owner')
      const f = await fc.newPage(); const errs = []; f.on('pageerror', (e) => errs.push(e.message))
      await f.clock.install({ time: Date.now() + 10 * 60_000 })
      await f.goto(CONSOLE + '/console/settings/online-payments')
      await f.getByText('Working · last event just now').waitFor()
      await f.waitForLoadState('networkidle')
      assert.deepEqual(errs, [], `page errors: ${errs.join(' | ')}`)
      await fc.close()
    })

    const ctx = await t.browser.newContext({ ...devices['Pixel 7'] })
    await ctx.route('https://checkout.razorpay.com/v1/checkout.js', (r) => r.fulfill({ contentType: 'application/javascript', body: FAKE_CHECKOUT }))
    const p = await ctx.newPage(); p.setDefaultTimeout(10_000); p.on('pageerror', (e) => t.errors.push(e.message))
    const fill = async () => {
      await p.fill('#phone', '98290 43210'); await p.fill('#name', 'Ananya Sharma'); await p.fill('#pincode', '302001'); await p.fill('#city', 'Jaipur')
      await p.fill('#addressLine', 'B-14, Tilak Marg'); await p.fill('#area', 'C-Scheme'); await p.selectOption('#state', 'Rajasthan')
    }
    const toCheckout = async (colour, size, { filled = true } = {}) => {
      // Each checkout starts from an empty bag and no unpaid order left by an earlier step.
      await p.goto(SHOP + '/products/chanderi-kurta-set', { waitUntil: 'domcontentloaded' })
      await p.evaluate(() => { localStorage.clear(); sessionStorage.clear() }); await p.reload({ waitUntil: 'domcontentloaded' })
      await p.getByRole('button', { name: new RegExp('^' + colour) }).click(); await p.getByRole('button', { name: size, exact: true }).click()
      await p.getByRole('button', { name: /Add to bag|Pre-order/ }).click(); await p.getByRole('dialog', { name: 'Your bag' }).waitFor()
      // The buy box names its writer (one-address plan P0): a bag built here is the shopper's own.
      assert.equal(await p.evaluate(() => localStorage.getItem('frrata.bag.by.v1')), 'shop', 'Add to bag marks the bag the shopper’s')
      await p.getByRole('button', { name: 'Checkout' }).click(); await p.waitForURL(/\/checkout$/); if (filled) await fill()
    }

    await t.step('the size guide opens, switches to inches, and Back closes it', async () => {
      await p.goto(SHOP + '/products/chanderi-kurta-set', { waitUntil: 'domcontentloaded' })
      await p.getByRole('button', { name: 'Size guide' }).click()
      const g = p.getByRole('dialog', { name: 'Size guide' })
      await g.getByRole('columnheader', { name: 'Bust' }).waitFor()
      await g.getByRole('button', { name: 'in' }).click()
      await p.goBack()
      await g.waitFor({ state: 'hidden' })
    })

    await t.step('the drawer’s lines are not in the page’s first load: their chunk unreachable, the drawer says so; the next open shows them', async () => {
      // The chunk holding the drawer's lines (bag-contents.tsx: its line class) fails, as on a dropped connection; every
      // other script loads. laterChunks also fails the step if that chunk is in the product page's first load.
      const lines = laterChunks('store-bag-line', '/s/[host]/(shop)/products/[handle]/page')
      const cut = (r) => r.abort()
      await p.route(lines, cut)
      await p.goto(SHOP + '/products/chanderi-kurta-set', { waitUntil: 'load' })
      await p.getByRole('button', { name: /^Bag, \d+ items?$/ }).first().click()
      const d = p.getByRole('dialog', { name: 'Your bag' })
      await d.getByText('No connection. Check your internet and try again.').waitFor()
      await p.unroute(lines, cut)
      await d.getByRole('button', { name: 'Close bag' }).click(); await d.waitFor({ state: 'hidden' })
      await p.getByRole('button', { name: /^Bag, \d+ items?$/ }).first().click()
      await d.getByText('Your bag is empty.').waitFor()
      assert.equal(await d.getByText('No connection').count(), 0)
      await d.getByRole('button', { name: 'Close bag' }).click()
    })

    await t.step('checkout mistakes (§ Feedback 3): marked at the fields, focus on the first, one quiet summary that leaves once fixed', async () => {
      await toCheckout('Rust', 'M', { filled: false }); await p.getByText('Pay on delivery', { exact: true }).click()
      await p.getByRole('button', { name: /Place order/ }).click()
      const summary = await expectToast(p, /details? needs? fixing\./, 'error', { quiet: true })
      await p.waitForFunction(() => document.activeElement?.getAttribute('aria-invalid') === 'true')
      assert.equal(await p.locator('#phone').getAttribute('aria-invalid'), 'true')
      await summary.getByRole('button', { name: 'Show' }).waitFor()
      await fill()
      await p.locator('[data-toast]').waitFor({ state: 'detached' })
      assert.equal(await p.locator('[aria-invalid="true"]').count(), 0, 'every mark went as its field was fixed')
    })

    await t.step('COD order: placed, stock taken, cost snapshotted, address masked', async () => {
      const before = await stock('{M,Rust}')
      await toCheckout('Rust', 'M'); await p.getByText('Pay on delivery', { exact: true }).click()
      await p.screenshot({ path: t.out('checkout'), fullPage: true })
      await p.getByRole('button', { name: /Place order · ₹2,539/ }).click(); await p.waitForURL(/\/orders(#t=|$)/); await p.getByText('Keep ₹2,539 ready').waitFor()
      // S5a·0: the order page's words once placed (S5a·9 changes them for code-site stores only).
      await p.getByText('Order placed', { exact: true }).waitFor()
      assert.match(await p.getByRole('heading', { level: 1 }).innerText(), /^Thank you/)
      await p.screenshot({ path: t.out('order-cod'), fullPage: true })
      assert.equal(await stock('{M,Rust}'), before - 1)
      const o = await lastOrder()
      assert.equal(o.payment_method, 'cod'); assert.equal(Number(o.total), 253900)
      assert.ok(o.customer_id, 'a COD order joins its phone\'s customer at placement (Customers CM·1)')
      const ls = await db`select stock_taken_at, charge_taxable, charge_gst from order_lines where order_id = ${o.id}`
      assert.ok(ls.every((l) => l.stock_taken_at), 'each line stamped when its stock was taken')
      assert.equal(ls.reduce((a, l) => a + Number(l.charge_taxable) + Number(l.charge_gst), 0), Number(o.shipping) + Number(o.cod_charge), 'charge shares add up')
      assert.equal(o.area, 'C-Scheme'); assert.equal(o.address_line, 'B-14, Tilak Marg'); assert.ok(o.seller_gstin !== undefined)
      const [line] = await db`select l.unit_cost, v.unit_cost as now_cost from order_lines l join variants v on v.id = l.variant_id where l.order_id = ${o.id}`
      assert.equal(line.unit_cost, line.now_cost, 'cost snapshotted from the variant'); assert.ok(line.unit_cost !== null)
      const text = (await p.textContent('article')).replace(/\s/g, '')
      assert.ok(!text.includes('Tilak') && !text.includes('9829043210'), 'address and phone masked')
      const [{ wa_opt_in_at }] = await db`select wa_opt_in_at from orders where id = ${o.id}`
      assert.equal(wa_opt_in_at, null, 'no WhatsApp opt-in unless the shopper ticks it')
    })

    await t.step('WhatsApp opt-in (Reviews R1 task 6): shown once the shop can message, unticked, naming the shop; only a tick is stored', async () => {
      const [{ id: kesar }] = await db`select id from tenants where slug = 'kesar-studio'`
      const [{ user_id: owner }] = await db`select user_id from members where tenant_id = ${kesar} and role = 'owner' limit 1`
      const opened = await db`insert into tenant_modules (tenant_id, module, enabled_by) values (${kesar}, 'communication', ${owner}) on conflict do nothing returning id`
      try {
        const box = () => p.getByRole('checkbox', { name: 'Send me order updates and a review request from Kesar Studio on WhatsApp' })
        // The checkout page is cached for 60 s: read its HTML (no quote, no rate limit) until it knows the shop can
        // message, then check out once.
        const html = () => new Promise((res, rej) => http.get({ host: '127.0.0.1', port: PORTS.app, path: '/checkout', headers: { host: new URL(SHOP).host } }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => res(b)) }).on('error', rej))
        await until(async () => (await html()).includes('on WhatsApp'), 90_000)
        await toCheckout('Rust', 'M')
        await box().waitFor()
        assert.equal(await box().isChecked(), false, 'unticked by default')
        await p.fill('#phone', '98290 43299') // its own phone: the flow's other orders use up the per-phone hour
        await box().check()
        await p.getByText('Pay on delivery', { exact: true }).click()
        await p.screenshot({ path: t.out('checkout-opt-in'), fullPage: true })
        await p.getByRole('button', { name: /Place order/ }).click(); await p.waitForURL(/\/orders(#t=|$)/)
        const o = await lastOrder()
        assert.ok(o.wa_opt_in_at, 'the tick is stored with its time'); assert.equal(o.wa_opt_in_notice, 'v1-en')
      } finally {
        if (opened.length) await db`delete from tenant_modules where id = ${opened[0].id}`
      }
    })

    await t.step('an address Razorpay has not approved offers pay on delivery only (D1·8); approved, online is back', async () => {
      const [tick] = await db`select razorpay_ok_at, razorpay_ok_by from shop_names where name = 'kesar-studio'`
      await db`update shop_names set razorpay_ok_at = null, razorpay_ok_by = null where name = 'kesar-studio'`
      try {
        await toCheckout('Rust', 'S')
        await p.getByText('Pay on delivery', { exact: true }).first().waitFor()
        assert.equal(await p.getByText('Pay online', { exact: true }).count(), 0, 'online payment on an unapproved address')
      } finally {
        await db`update shop_names set razorpay_ok_at = ${tick.razorpay_ok_at}, razorpay_ok_by = ${tick.razorpay_ok_by} where name = 'kesar-studio'`
      }
      await toCheckout('Rust', 'S'); await p.getByText('Pay online', { exact: true }).waitFor()
    })

    await t.step('online order: paid, stock taken once, the webhook after the browser changes nothing but the fee', async () => {
      const before = await stock('{S,Rust}')
      await toCheckout('Rust', 'S'); await p.getByText('Pay online', { exact: true }).click()
      await p.getByRole('button', { name: /^Pay · ₹2,490/ }).click(); await p.waitForURL(/\/orders(#t=|$)/); await p.getByText(/Paid · being packed/).waitFor()
      // The page can say Paid a moment before the capture's transaction is visible here: wait for it, never re-read once (UX session, 2026-11-07).
      await until(async () => (await stock('{S,Rust}')) === before - 1).catch(() => {})
      assert.equal(await stock('{S,Rust}'), before - 1)
      const rzpOrder = (await (await fetch(RZP + '/_test/orders')).json()).at(-1)
      const auth = 'Basic ' + Buffer.from(`${RZP_KEYS.id}:${RZP_KEYS.secret}`).toString('base64')
      const [pay] = (await (await fetch(`${RZP}/v1/orders/${rzpOrder.id}/payments`, { headers: { authorization: auth } })).json()).items
      assert.ok(pay?.id, 'the fake recorded the payment')
      assert.equal(await webhook({ event: 'payment.captured', payload: { payment: { entity: pay } } }), 200)
      const paid = await lastOrder(); const orders = (await db`select count(*)::int n from orders`)[0].n
      const done = await until(async () => { const x = await lastOrder(); return x.gateway_fee !== null && x })
      assert.equal(Number(done.gateway_fee), pay.fee, 'Razorpay fee kept')
      assert.equal(done.paid_at.getTime(), paid.paid_at.getTime(), 'paid once')
      assert.ok(done.customer_id, 'an online order joins its customer once paid (Customers CM·1)')
      assert.equal((await db`select count(*)::int n from orders`)[0].n, orders, 'no second order')
      assert.equal(await stock('{S,Rust}'), before - 1, 'stock taken once')
    })

    await t.step('dismissed payment → switch to COD → late capture: paid wins, stock once, "Do not collect cash"', async () => {
      const before = await stock('{M,Rust}')
      await toCheckout('Rust', 'M'); await p.evaluate(() => { window.__rzpMode = 'dismiss' })
      await p.getByText('Pay online', { exact: true }).click(); await p.getByRole('button', { name: /^Pay · / }).click()
      await p.getByText(/Payment did not go through/).waitFor()
      // Closing the sheet ends the hold at once (shopper batch 2026-11-12): the size is on sale again, not for 20 minutes.
      const released = await lastOrder()
      assert.ok(released.pay_by && new Date(released.pay_by) <= new Date(), 'the dismissed sheet released the hold')
      await p.getByText('Pay on delivery', { exact: true }).click(); await p.getByRole('button', { name: /Pay on delivery · ₹2,539/ }).click()
      await p.waitForURL(/\/orders(#t=|$)/); await p.getByText('Keep ₹2,539 ready').waitFor()
      // The page can show the order a moment before the switch's transaction is visible to this connection (seen
      // under the full suite's load): wait for both, then assert.
      let o = await until(async () => { const x = await lastOrder(); return x.switched_to_cod_at && x }, 10_000)
      await until(async () => (await stock('{M,Rust}')) === before - 1, 10_000).catch(() => {})
      assert.equal(await stock('{M,Rust}'), before - 1)
      const pay = await (await fetch(RZP + '/_test/pay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ order_id: o.razorpay_order_id }) })).json()
      assert.equal(await webhook({ event: 'payment.captured', payload: { payment: { entity: pay.payment } } }), 200)
      o = await until(async () => { const x = await lastOrder(); return x.paid_at && x })
      assert.equal(await stock('{M,Rust}'), before - 1, 'stock taken once')
      assert.equal(Number(o.cod_charge), 0, 'the COD fee comes off: the shopper paid the online total')
      assert.equal(Number(o.total), 249000)
      const shares = await db`select sum(charge_taxable + charge_gst)::int s from order_lines where order_id = ${o.id}`
      assert.equal(shares[0].s, Number(o.shipping), 'shares now cover delivery only')
      await p.reload(); await p.getByText('Paid online').waitFor()
      assert.equal(await p.getByText(/Keep ₹/).count(), 0, 'the shopper is not told to keep cash ready')
      await c.goto(CONSOLE + '/console/orders?tab=all')
      await c.getByRole("row").filter({ hasText: `-${o.number}` }).getByText('Do not collect cash').waitFor()
      await c.screenshot({ path: t.out('console-orders'), fullPage: true })
    })

    await t.step('paid after its stock sold out: refund due for the merchant, "the shop confirms" for the shopper', async () => {
      // An in-stock piece (Indigo S is a pre-order: no in-stock line to run short).
      await toCheckout('Indigo', 'M'); await p.getByText('Pay online', { exact: true }).click()
      await p.evaluate(() => { window.__rzpMode = 'dismiss' }); await p.getByRole('button', { name: /^Pay · / }).click()
      await p.getByText(/Payment did not go through/).waitFor()
      const o = await lastOrder()
      // The hold lapses and the last piece goes to someone else; then the payment lands.
      await db`update orders set pay_by = now() - interval '1 minute' where id = ${o.id}`
      // The pending order is kept with the bag it was placed with ({ t, b }: checkout.tsx, shop stress test 2026-11-11).
      const token = await p.evaluate(() => { const v = Object.entries(sessionStorage).find(([k]) => /pending/i.test(k))?.[1]; try { return JSON.parse(v ?? 'null')?.t } catch { return v } })
      assert.ok(token, 'the checkout keeps the unpaid order\'s link token')
      const was = await stock('{M,Indigo}'); await db`update variants set stock = 0 where option_values = '{M,Indigo}'`
      try {
        const pay = await (await fetch(RZP + '/_test/pay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ order_id: o.razorpay_order_id }) })).json()
        assert.equal(await webhook({ event: 'payment.captured', payload: { payment: { entity: pay.payment } } }), 200)
        await until(async () => (await lastOrder()).paid_at)
        const [l] = await db`select stock_taken_at from order_lines where order_id = ${o.id}`
        assert.equal(l.stock_taken_at, null, 'no stock was taken that was not there')
        assert.equal(await stock('{M,Indigo}'), 0)
        await c.goto(CONSOLE + '/console/orders'); await c.getByRole('row').filter({ hasText: `-${o.number}` }).getByText('Refund due').waitFor()
        await p.goto(SHOP + '/orders#t=' + token); await p.getByText('Placed · the shop confirms it soon').waitFor()
        assert.equal(await p.getByText(/refund|held/i).count(), 0, 'the shopper sees no internal word')
      } finally { await db`update variants set stock = ${was} where option_values = '{M,Indigo}'` }
    })

    await t.step('price changed between looking and placing: told, nothing placed', async () => {
      const n = (await db`select count(*)::int n from orders`)[0].n
      await toCheckout('Indigo', 'M'); await p.getByText('Pay on delivery', { exact: true }).click()
      await db`update variants set price = 259000 where option_values = '{M,Indigo}'`
      try {
        await p.getByRole('button', { name: /Place order/ }).click(); await p.getByText(/Something changed since you looked/).waitFor()
        assert.equal((await db`select count(*)::int n from orders`)[0].n, n)
      } finally { await db`update variants set price = 249000 where option_values = '{M,Indigo}'` }
    })
    await cc.close(); await ctx.close()
  },
}
