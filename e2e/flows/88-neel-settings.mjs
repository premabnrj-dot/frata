// =============================================================================
// FLOW: neel-settings (Neel N2b·3, owner 2026-11-15) — Settings in five groups: pick a group, its pages appear; a page
// names its group and shows the group's tabs; old addresses redirect. Pay on delivery as drawn: PIN codes as chips, the
// one PIN code its returns suggest (taken, then recorded on the save), the At checkout card, the save bar's count and
// Ctrl+S. Store details' What you sell (C1b): beauty added to a women store, an un-tick in use, none chosen. The phone:
// groups first, then the group's pages. Seeds its own orders and puts everything back.
// =============================================================================
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import { CONSOLE, PORTS, SHOP_DOMAIN, expectToast, signedIn, until } from '../lib.mjs'

/** The store's page as a shopper's browser gets it (node:http: undici drops a Host header, frata-gotchas). */
const shopPage = (path) => new Promise((ok) => {
  const r = http.request({ host: '127.0.0.1', port: PORTS.app, path, headers: { host: `kesar-studio.${SHOP_DOMAIN}` } }, (res) => { let b = ''; res.setEncoding('utf8'); res.on('data', (c) => { b += c }); res.on('end', () => ok(b)) })
  r.on('error', () => ok('')); r.end()
})
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const audit = async (p) => {
  await p.addScriptTag({ content: AXE })
  return p.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`))
}

export default {
  name: 'neel-settings',
  async run(t) {
    const { db } = t
    const [{ id: T }] = await db`select id from tenants where slug = 'kesar-studio'`
    const [{ cod_blocked_pincodes: before, pickup_pincode: pickupBefore, sells: sellsBefore, default_hsn: hsnBefore, return_kind: kindBefore, refund_days_min: rMin, refund_days_max: rMax }] = await db`select cod_blocked_pincodes, pickup_pincode, sells, default_hsn, return_kind, refund_days_min, refund_days_max from shop_settings where tenant_id = ${T}`
    const typesBefore = (await db`select id from product_types where tenant_id = ${T}`).map((r) => r.id)
    await db`update shop_settings set cod_blocked_pincodes = '{}' where tenant_id = ${T}`
    const [{ top }] = await db`select coalesce(max(number), 1000)::int top from orders where tenant_id = ${T}`
    const days = (n) => new Date(Date.now() - n * 86_400_000)
    // Twelve orders to 302012 that reached an outcome, eight of them came back: far above the store's own share.
    // And twenty delivered elsewhere: the store's own share (8 of 32) is what the PIN code is measured against.
    const nums = Array.from({ length: 32 }, (_, i) => top + 1 + i)
    for (const [i, n] of nums.entries()) {
      const back = i < 8, jaipur = i < 12
      await db`insert into orders (tenant_id, number, payment_method, placed_at, confirmed_at, packed_at, invoice_number, shipped_at, delivered_at, rto_initiated_at, customer_name, phone, address_line, city, pincode, state, subtotal, total)
        values (${T}, ${n}, 'cod', ${days(40)}, ${days(40)}, ${days(39)}, ${'SET-' + n}, ${days(39)}, ${back ? null : days(35)}, ${back ? days(34) : null}, 'Settings Shopper', ${'98333' + String(n).padStart(5, '0').slice(-5)}, 'X',
          ${jaipur ? 'Jaipur' : 'Indore'}, ${jaipur ? '302012' : '452018'}, ${jaipur ? 'Rajasthan' : 'Madhya Pradesh'}, 100000, 100000)`
    }
    const owner = await signedIn(t.browser, 'owner', { viewport: { width: 1280, height: 900 } })
    const p = await owner.newPage(); p.setDefaultTimeout(10_000); p.on('pageerror', (e) => t.errors.push(e.message))
    try {
      await t.step('pick a group, its pages appear; a page names its group and shows its tabs', async () => {
        await p.goto(`${CONSOLE}/console/settings`)
        const groups = p.getByRole('navigation', { name: 'Settings groups' })
        for (const g of ['Store', 'Checkout', 'Business and tax', 'Messages', 'Team and plan']) await groups.getByRole('link', { name: new RegExp(`^${g}`) }).waitFor()
        await groups.getByRole('link', { name: /^Checkout/ }).click()
        await p.waitForURL(/group=checkout/)
        const pages = p.getByRole('navigation', { name: 'Checkout' })
        for (const pg of ['Online payments', 'Pay on delivery', 'Shipping and delivery']) await pages.getByRole('link', { name: new RegExp(`^${pg}`) }).waitFor()
        await p.screenshot({ path: 'e2e/.out/88-settings-1280.png', fullPage: true })
        const v = await audit(p); assert.deepEqual(v, [], `axe: ${v.join('; ')}`)
        await pages.getByRole('link', { name: /^Pay on delivery/ }).click()
        await p.getByRole('heading', { level: 1, name: 'Pay on delivery' }).waitFor()
        await p.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Checkout' }).waitFor()
        assert.equal(await p.getByRole('navigation', { name: 'Checkout' }).getByRole('link', { name: 'Pay on delivery' }).getAttribute('aria-current'), 'page')
      })

      await t.step('Pay on delivery as drawn: chips, the suggestion taken and recorded, At checkout, the save bar', async () => {
        await p.getByRole('heading', { name: 'At checkout' }).waitFor()
        await p.getByText('Cash or UPI to the courier', { exact: true }).waitFor()
        const box = p.getByRole('textbox', { name: 'PIN codes without Pay on delivery' })
        await box.fill('800001'); await box.press('Enter')
        await p.getByRole('button', { name: 'Remove 800001' }).waitFor()
        await p.getByText(/\(8 of 12 came back\)/).waitFor()
        await p.getByRole('button', { name: 'add 302012' }).click()
        await p.getByRole('button', { name: 'Remove 302012' }).waitFor()
        assert.equal(await p.getByRole('button', { name: 'add 302012' }).count(), 0, 'a PIN code listed is not suggested again')
        assert.equal(await p.locator('[role="region"][aria-label="Unsaved changes"] b').textContent(), '1 unsaved change')
        await p.screenshot({ path: 'e2e/.out/88-cod-1280.png', fullPage: true })
        const v = await audit(p); assert.deepEqual(v, [], `axe: ${v.join('; ')}`)
        await p.locator('body').click({ position: { x: 5, y: 5 } })
        await p.keyboard.press('Control+s')
        await expectToast(p, 'Saved. Your store shows it now.', 'ok')
        const [{ cod_blocked_pincodes: now }] = await db`select cod_blocked_pincodes from shop_settings where tenant_id = ${T}`
        assert.deepEqual([...now].sort(), ['302012', '800001'])
        const [ev] = await db`select detail from audit_events where tenant_id = ${T} and action = 'settings.payments' order by at desc limit 1`
        assert.equal(ev.detail.suggestedPin, '302012', 'the suggestion taken is recorded')
      })

      await t.step('O1·5: Store details › Pickup PIN code: its city and state, the unknown line, the field error; saved', async () => {
        await db`insert into pincodes (pincode, city, district, state) values ('302003', 'Jaipur', 'Jaipur', 'Rajasthan') on conflict do nothing`
        await p.goto(`${CONSOLE}/console/settings/store`)
        const pin = p.getByRole('textbox', { name: /^Pickup PIN code/ })
        // Typed before the page has hydrated, a controlled field drops the keystrokes (What you sell's tiles load beside it).
        await p.waitForLoadState('networkidle')
        await pin.fill('302003')
        await p.getByText('Jaipur, Rajasthan', { exact: true }).waitFor()
        await p.getByRole('button', { name: 'Save', exact: true }).click()
        await expectToast(p, 'Saved. Your store shows it now.', 'ok')
        assert.equal((await db`select pickup_pincode from shop_settings where tenant_id = ${T}`)[0].pickup_pincode, '302003')
        await p.reload()
        assert.equal(await p.getByRole('textbox', { name: /^Pickup PIN code/ }).inputValue(), '302003')
        await p.getByText('Jaipur, Rajasthan', { exact: true }).waitFor()
        await p.screenshot({ path: 'e2e/.out/88-pickup-1280.png', fullPage: true })
        await pin.fill('999999')
        await p.getByText('We do not know this PIN code. Check the 6 digits.', { exact: true }).waitFor()
        await p.getByRole('button', { name: 'Save', exact: true }).click()
        await expectToast(p, 'Saved. Your store shows it now.', 'ok')
        assert.equal((await db`select pickup_pincode from shop_settings where tenant_id = ${T}`)[0].pickup_pincode, '999999')
        await pin.fill('12345')
        await p.getByRole('button', { name: 'Save', exact: true }).click()
        await p.getByText('A PIN code is 6 digits and starts with 1 to 9.').waitFor()
        assert.equal((await db`select pickup_pincode from shop_settings where tenant_id = ${T}`)[0].pickup_pincode, '999999')
      })

      await t.step('C1b: What you sell as drawn: beauty added (On the pack, the returns page), an un-tick in use, none chosen; phone', async () => {
        await db`update shop_settings set sells = '{women,ethnic}' where tenant_id = ${T}`
        await p.setViewportSize({ width: 1280, height: 900 })
        await p.goto(`${CONSOLE}/console/settings/store`)
        const card = p.getByRole('region', { name: 'What you sell' })
        const tile = (name) => card.getByRole('button', { name, exact: true })
        assert.equal(await tile('Women').getAttribute('aria-pressed'), 'true')
        assert.equal(await tile('Ethnic wear').getAttribute('aria-pressed'), 'true')
        assert.equal(await card.getByRole('button').count(), 10, 'nine tiles and the save')
        assert.equal(await card.locator('svg path').count(), 9, 'each tile its icon')
        await p.screenshot({ path: t.out('sell-owner-1280'), fullPage: true })
        // Un-tick Ethnic wear: the products on its chart keep it, and the line says how many.
        const [{ n }] = await db`select count(*)::int n from products pr join product_types ty on ty.tenant_id = pr.tenant_id and ty.id = pr.type_id where pr.tenant_id = ${T} and ty.name = 'Kurta set · Women'`
        assert.ok(n > 0, 'the seed has products on the kurta chart')
        await tile('Ethnic wear').click()
        await card.getByText(`${n} ${n === 1 ? 'product uses' : 'products use'} Ethnic wear’s size charts. ${n === 1 ? 'It keeps' : 'They keep'} them.`, { exact: true }).waitFor()
        await p.screenshot({ path: t.out('sell-remove-1280'), fullPage: true })
        await tile('Women').click()
        await card.getByText('None chosen. We set up your store for clothing.', { exact: true }).waitFor()
        await p.screenshot({ path: t.out('sell-none-1280'), fullPage: true })
        // Add beauty to the women store, save the list alone: the page's other fields stay, the HSN follows (never changed).
        await tile('Women').click(); await tile('Beauty and personal care').click()
        await p.getByRole('textbox', { name: /^One line about your brand/ }).fill('Typed, not saved')
        await card.getByRole('button', { name: 'Save what you sell' }).click()
        await expectToast(p, 'Saved. Live in a minute.', 'ok')
        const [after] = await db`select sells, default_hsn, tagline from shop_settings where tenant_id = ${T}`
        assert.deepEqual(after.sells, ['women', 'beauty'])
        assert.equal(after.default_hsn, hsnBefore === '6211' ? '6204' : hsnBefore, 'the untouched starting HSN follows the list')
        assert.notEqual(after.tagline, 'Typed, not saved', 'Save what you sell writes the list alone')
        assert.equal(await p.getByRole('textbox', { name: /^One line about your brand/ }).inputValue(), 'Typed, not saved', 'nothing typed is cleared')
        await p.getByRole('button', { name: 'Discard' }).click()
        // The product editor asks what the pack says; the returns page reads the sealed line after the clothes line.
        const [{ handle }] = await db`select handle from products where tenant_id = ${T} order by created_at limit 1`
        await p.goto(`${CONSOLE}/console/products/${handle}`)
        await p.getByRole('heading', { name: 'On the pack' }).first().waitFor()
        await until(async () => {
          const text = await shopPage('/policies/returns')
          const f = text.indexOf('Clothes, footwear and accessories must be unused'), sealed = text.indexOf('can be returned only unopened, with their seal intact')
          return f >= 0 && sealed > f
        }, 15_000)
        // The phone: the tiles two across, the save full width, nothing sideways.
        await p.setViewportSize({ width: 390, height: 844 })
        await p.goto(`${CONSOLE}/console/settings/store`)
        await card.waitFor()
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 391), 'nothing scrolls sideways')
        await card.scrollIntoViewIfNeeded()
        await p.screenshot({ path: t.out('sell-owner-390'), fullPage: true })
        await tile('Beauty and personal care').click(); await tile('Women').click()
        await card.getByText('None chosen. We set up your store for clothing.', { exact: true }).waitFor()
        await p.screenshot({ path: t.out('sell-none-390'), fullPage: true })
        await p.setViewportSize({ width: 1280, height: 900 })
        const issues = await audit(p)
        assert.deepEqual(issues, [], 'axe: no serious or critical issues')
      })

      await t.step('S5a·4: Refund time 7–10 working days: the returns page says it; hidden when Exchanges only', async () => {
        await db`update shop_settings set return_kind = 'exchange_or_refund' where tenant_id = ${T}`
        await db`delete from shop_policies where tenant_id = ${T} and kind = 'returns'`
        await p.setViewportSize({ width: 1280, height: 900 })
        await p.goto(`${CONSOLE}/console/settings/policies`)
        // A controlled field changed before the page hydrates keeps nothing (as Pickup PIN code above).
        await p.waitForLoadState('networkidle')
        const refund = p.getByRole('combobox', { name: 'Refund time' })
        assert.equal(await refund.inputValue(), '5-7', 'the default is 5–7 working days')
        await refund.selectOption({ label: '7–10 working days' })
        // The preview follows before the save; the card says it too.
        await p.getByRole('region', { name: 'Preview of Returns and exchanges' }).getByText('7–10 working days').first().waitFor()
        await p.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ }).click()
        await expectToast(p, 'Saved.', 'ok')
        const [r] = await db`select refund_days_min, refund_days_max from shop_settings where tenant_id = ${T}`
        assert.deepEqual([r.refund_days_min, r.refund_days_max], [7, 10])
        // The page's words as a shopper reads them: each fact is its own element, so the tags come out first.
        const said = async () => (await shopPage('/policies/returns')).replace(/<[^>]+>/g, '')
        await until(async () => (await said()).includes('We send your refund within 7–10 working days of getting the item back'), 90_000)
        await p.screenshot({ path: t.out('policies-refund-1280'), fullPage: true })
        // Exchanges only: nothing to promise, the field and the refund line both go.
        await p.getByRole('combobox', { name: 'What shoppers can ask for' }).selectOption({ label: 'An exchange only' })
        assert.equal(await refund.count(), 0, 'Refund time is not drawn')
        await p.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ }).click()
        await expectToast(p, 'Saved.', 'ok')
        await until(async () => { const b = await said(); return b.includes('You can exchange an item within') && !b.includes('We send your refund') }, 90_000)
        const issues = await audit(p)
        assert.deepEqual(issues, [], 'axe: no serious or critical issues')
        await p.setViewportSize({ width: 390, height: 844 })
        await p.reload()
        await p.getByRole('heading', { level: 1, name: 'Policies' }).waitFor()
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 391), 'nothing scrolls sideways')
        // S5a·4c: the page's title and its chip on one line at 390 (it wrapped to two at 20 px).
        const title = await p.getByRole('heading', { level: 2, name: 'Returns and exchanges', exact: true }).boundingBox()
        const chip = await p.locator('main#content').getByText('Follows your settings', { exact: true }).boundingBox()
        assert.ok(title.height < 30, `the title is one line (${title.height}px)`)
        assert.ok(Math.abs((title.y + title.height / 2) - (chip.y + chip.height / 2)) < 4, 'the chip sits on the title’s line')
        await p.screenshot({ path: t.out('policies-390'), fullPage: true })
        await p.setViewportSize({ width: 1280, height: 900 })
      })

      await t.step('old addresses go to the page that holds their fields now', async () => {
        for (const [old, now] of [['taxes', 'business'], ['brand', 'store'], ['documents', 'invoices'], ['address', 'web-address']]) {
          await p.goto(`${CONSOLE}/console/settings/${old}`)
          await p.waitForURL(new RegExp(`/console/settings/${now}$`))
        }
      })

      await t.step('the phone: the groups, then one group\'s pages; nothing scrolls sideways', async () => {
        await p.setViewportSize({ width: 390, height: 844 })
        await p.goto(`${CONSOLE}/console/settings`)
        const groups = p.getByRole('navigation', { name: 'Settings groups' })
        await groups.getByRole('link', { name: /^Checkout/ }).waitFor()
        assert.equal(await p.getByRole('navigation', { name: 'Checkout' }).isVisible(), false, 'no group open before one is picked')
        await p.screenshot({ path: 'e2e/.out/88-settings-390.png', fullPage: true })
        await groups.getByRole('link', { name: /^Checkout/ }).click()
        await p.getByRole('navigation', { name: 'Checkout' }).getByRole('link', { name: /^Pay on delivery/ }).waitFor()
        assert.equal(await groups.isVisible(), false, 'the groups step aside')
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 391), 'nothing scrolls sideways')
        await p.screenshot({ path: 'e2e/.out/88-group-390.png', fullPage: true })
        await p.goto(`${CONSOLE}/console/settings/payments`)
        await p.getByRole('heading', { level: 1, name: 'Pay on delivery' }).waitFor()
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 391), 'nothing scrolls sideways')
        await p.screenshot({ path: 'e2e/.out/88-cod-390.png', fullPage: true })
      })
    } finally {
      await owner.close()
      await db`update shop_settings set cod_blocked_pincodes = ${before}, pickup_pincode = ${pickupBefore}, sells = ${sellsBefore}, default_hsn = ${hsnBefore}, return_kind = ${kindBefore}, refund_days_min = ${rMin}, refund_days_max = ${rMax} where tenant_id = ${T}`
      await db`delete from product_types where tenant_id = ${T} and not (id = any(${typesBefore}))`
      await db`delete from pincodes where pincode = '302003' and city = 'Jaipur'`
      await db`delete from orders where tenant_id = ${T} and number = any(${nums})`
    }
  },
}
