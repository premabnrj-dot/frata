// =============================================================================
// FLOW: Console › Brand (one-address plan P1·3, P1·8; mockup docs/mockups/2026-11-16-p1-brand.html, owner-approved
// 2026-11-16). Kesar Studio becomes a code-site store (a live Storefront key): Brand takes Look's place; the page opens
// empty (the store's name, Frrata's colours); a light accent is named at the field and Save counts it; the owner sets
// fonts, corners and an SVG logo (one with a script refused at its slot) and saves live, then undoes; the partner on the
// open store saves and it waits for the owner (chip, toast, the live record unchanged); the owner approves in Notices;
// the owner's review card on Brand › Checkout (four-screens mockup § 4); staff can't open Brand; phone and desktop. Puts the store back.
// =============================================================================
import assert from 'node:assert/strict'
import http from 'node:http'
import { CONSOLE, PORTS, USERS, expectToast, partnerOn, signedIn, until } from '../lib.mjs'

const KESAR = 'd7342b03-4f9e-45db-b5e0-3760967cb3c7'
const CLEAN = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 52"><path d="M2 50h36" stroke="#221A14"/><circle cx="20" cy="12" r="2" fill="#8C1D2C"/></svg>'
/** A store page as a shopper's browser gets it (Kesar by its host). */
const get = (path) => new Promise((res, rej) => http.get(`http://localhost:${PORTS.app}${path}`, { headers: { host: 'kesar-studio.frata.test' } }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => res({ status: r.statusCode, body: b })) }).on('error', rej))
const SCRIPTED ='<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>'

export default {
  name: 'brand',
  async run(t) {
    const { db } = t
    const open = async (who, opts = { viewport: { width: 1280, height: 900 } }) => { const ctx = await signedIn(t.browser, who, opts); const p = await ctx.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => t.errors.push(`${e.message} at ${p.url()}`)); return { ctx, p } }
    const record = async () => (await db`select font_display, font_body, radius, color_accent, version from brand_tokens where tenant_id = ${KESAR}`)[0] ?? null
    const logo = async () => (await db`select logo_url from shop_settings where tenant_id = ${KESAR}`)[0].logo_url
    const store = await db`select logo_url, published_at from shop_settings where tenant_id = ${KESAR}`
    await db`delete from brand_proposals where tenant_id = ${KESAR}`
    await db`delete from brand_tokens where tenant_id = ${KESAR}`
    await db`delete from checkout_design where tenant_id = ${KESAR}`
    await db`insert into members (tenant_id, user_id, role) values (${KESAR}, ${USERS.staff.id}, 'staff') on conflict (tenant_id, user_id) do nothing`
    const owner = await open('owner')
    const p = owner.p
    let key = null
    try {
      await t.step('S5a·0: a theme store’s policy page is in its shop shell, never the brand frame; an unknown page is a 404', async () => {
        const returns = await get('/policies/returns')
        assert.equal(returns.status, 200)
        assert.match(returns.body, /data-store-theme=""/); assert.doesNotMatch(returns.body, /data-brand=""/)
        assert.match(returns.body, /Returns and exchanges/)
        assert.equal((await get('/policies/constructor')).status, 404, 'own keys only (security review 2026-11-11 L1)')
      })

      await t.step('a theme shop keeps Look; a live key makes it a code-site store and Brand takes Look’s place', async () => {
        await p.goto(CONSOLE + '/console')
        await p.getByRole('link', { name: 'Look', exact: true }).first().waitFor()
        assert.equal(await p.getByRole('link', { name: 'Brand', exact: true }).count(), 0)
        ;[key] = await db`insert into storefront_keys (tenant_id, kind, name, hash, prefix, created_by) values (${KESAR}, 'public', 'Website e2e', ${'e'.repeat(64)}, 'frs_pub_e2ebrd', ${USERS.owner.id}) returning id`
        // The nav reads the store's cached brand (60 s): a key made outside the console is seen once it is purged.
        await p.goto(CONSOLE + '/console/brand')
        await p.getByRole('heading', { name: 'Brand', exact: true }).waitFor()
      })

      await t.step('no logo yet: the store’s name in its slot, Upload logo, Frrata’s colours, the preview on the store’s own data', async () => {
        const main = p.locator('[data-logo="main"]')
        await main.getByText('Kesar Studio').first().waitFor()
        await main.getByText('Upload logo').waitFor()
        await p.getByText('SVG, PNG or WebP. PNG and WebP at least 120 px wide.').waitFor()
        assert.equal(await p.locator('#colour-accent').inputValue(), '#171615')
        await p.locator('text=Sample data >> visible=true').first().waitFor()
        await p.locator('[data-pv="Checkout"] >> visible=true').first().getByText(/^Place order ·/).waitFor()
        await p.screenshot({ path: t.out('brand-empty'), fullPage: true })
      })

      await t.step('a light accent is named at its field and Save counts it; nothing is saved', async () => {
        await p.locator('#colour-accent').fill('#D9822B')
        await p.locator('[data-colour="accent"]').getByText(/^Text on this accent is \d\.\d\d:1\. Use a darker one, 4\.5:1 or more\.$/).waitFor()
        await p.locator('[data-chips="on"]').getByText(/on Accent/).waitFor()
        await p.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ }).click()
        await expectToast(p, '1 colour needs fixing', 'error', { quiet: true })
        assert.equal(await record(), null, 'nothing saved')
        await p.screenshot({ path: t.out('brand-refused'), fullPage: true })
      })

      await t.step('an SVG with a script is refused at its slot; a clean one uploads; fonts, corners; Save goes live; Undo', async () => {
        await p.locator('#colour-accent').fill('#8C1D2C')
        await p.locator('[data-logo="main"] input[type=file]').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(SCRIPTED) })
        await p.locator('[data-logo="main"]').getByText('This SVG has a script in it. Upload one without scripts.').waitFor()
        await p.locator('[data-logo="main"] input[type=file]').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(CLEAN) })
        await p.locator('[data-logo="main"]').getByText('SVG', { exact: true }).waitFor()
        await p.locator('#font-display').selectOption('tiro')
        await p.locator('#font-body').selectOption('mukta')
        await p.getByRole('radiogroup', { name: 'Corners' }).getByRole('radio', { name: '4 px' }).click()
        await p.getByRole('region', { name: 'Unsaved changes' }).getByText(/\d unsaved changes/).waitFor()
        await p.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ }).click()
        const toast = await expectToast(p, 'Saved.', 'ok')
        assert.deepEqual({ ...(await record()), version: undefined }, { font_display: 'tiro', font_body: 'mukta', radius: 4, color_accent: '#8C1D2C', version: undefined })
        assert.match(await logo(), new RegExp(`/tenants/${KESAR}/brand/[0-9a-f]{64}\\.svg$`))
        const [blob] = await db`select count(*)::int n from audit_events where tenant_id = ${KESAR} and action = 'brand.save'`
        assert.ok(blob.n >= 1, 'an audit row')
        await p.screenshot({ path: t.out('brand-saved'), fullPage: true })
        await toast.getByRole('button', { name: 'Undo' }).click()
        await expectToast(p, /Undone|Undo/, 'ok').catch(() => null)
        await p.waitForFunction(() => true)
        for (let i = 0; i < 20 && (await record())?.font_display !== 'inter'; i++) await p.waitForTimeout(250)
        assert.equal((await record()).font_display, 'inter', 'Undo put the record back')
        assert.equal(await logo(), store[0].logo_url, 'and the logo')
      })

      await t.step('S5a·0: a code-site store’s policy page is inside the brand frame (the save above purged its look)', async () => {
        // The look is cached under the settings tag (60 s backstop); the page regenerates within 60 s.
        await until(async () => /data-brand=""/.test((await get('/policies/returns')).body), 120_000)
        const returns = await get('/policies/returns')
        assert.match(returns.body, /Returns and exchanges/)
        assert.equal((await get('/policies/constructor')).status, 404)
      })

      await t.step('phone: the preview first, its tabs, no sideways scroll', async () => {
        await p.setViewportSize({ width: 390, height: 844 })
        await p.reload()
        await p.getByRole('radiogroup', { name: 'Preview' }).getByRole('radio', { name: 'Email' }).click()
        await p.locator('[data-pv="Email"] >> visible=true').getByText('Thank you, Priya').waitFor()
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390), 'no sideways scroll on a phone')
        await p.screenshot({ path: t.out('brand-phone'), fullPage: true })
        await p.setViewportSize({ width: 1280, height: 900 })
      })

      await t.step('the partner on the open store: its save waits for the owner, the live record unchanged', async () => {
        await db`update shop_settings set published_at = coalesce(published_at, now()) where tenant_id = ${KESAR}`
        await partnerOn(db, KESAR, USERS.partner)
        const pia = await open('partner')
        await pia.ctx.addCookies([{ name: 'frata_tenant', value: KESAR, domain: 'localhost', path: '/' }])
        try {
          const q = pia.p
          await q.goto(CONSOLE + '/console/brand')
          await q.locator('#font-display').selectOption('fraunces')
          await q.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ }).click()
          await expectToast(q, 'Sent to the owner.', 'ok')
          await q.getByText('Waiting for the owner', { exact: true }).first().waitFor()
          assert.equal((await record()).font_display, 'inter', 'the live record is unchanged')
          const [w] = await db`select summary from brand_proposals where tenant_id = ${KESAR} and decided_at is null`
          assert.equal(w.summary, '1 font.')
          await q.screenshot({ path: t.out('brand-waiting'), fullPage: true })
        } finally { await pia.ctx.close() }
      })

      await t.step('the owner: the change on Brand and one line in Notices; Approve change puts it live', async () => {
        await p.goto(CONSOLE + '/console/brand')
        await p.getByRole('heading', { name: /Your partner’s change/ }).waitFor()
        await p.getByText('Inter → Fraunces').waitFor()
        await p.getByRole('radiogroup', { name: 'Live or waiting' }).first().waitFor()
        await p.screenshot({ path: t.out('brand-review'), fullPage: true })
        await p.goto(CONSOLE + '/console/notices')
        const row = p.locator('li').filter({ hasText: 'Your partner changed your brand' })
        await row.getByText('1 font.').waitFor()
        await row.getByRole('button', { name: 'Approve change' }).click()
        await expectToast(p, 'Approved. It’s live.', 'ok')
        await row.getByText('Approved', { exact: true }).waitFor()
        assert.equal((await record()).font_display, 'fraunces')
        await p.screenshot({ path: t.out('brand-approved'), fullPage: true })
      })

      await t.step('Brand › Checkout (P2·5, P2·6): the preview on the store’s products; the lines refused at the field; the owner saves live; Undo', async () => {
        const design = async () => (await db`select header, back_link, policy_rows, trust, heading, thanks, version from checkout_design where tenant_id = ${KESAR}`)[0] ?? null
        await p.goto(CONSOLE + '/console/brand/checkout')
        await p.getByRole('navigation', { name: 'Brand' }).getByRole('link', { name: 'Checkout' }).waitFor()
        assert.equal(await p.getByRole('navigation', { name: 'Brand' }).getByRole('link', { name: 'Checkout' }).getAttribute('aria-current'), 'page')
        const pv = p.locator('[data-pv="checkout"] >> visible=true').first()
        await pv.getByRole('heading', { name: 'Checkout' }).waitFor()
        await pv.getByText(/^Place order ·|^Pay ·/).first().waitFor()
        // Every page and state draws (sample data: the store's own products).
        const card = p.locator('aside.sticky')
        await card.getByLabel('Show').selectOption('sold'); await p.locator('[data-pv="checkout"] >> visible=true').first().getByText('Sold out since you added it.').waitFor()
        await card.getByRole('radio', { name: 'Order page' }).click(); await p.locator('[data-pv="order"] >> visible=true').first().getByText('Order placed').waitFor()
        await card.getByRole('radio', { name: 'Bag link' }).click(); await p.locator('[data-pv="baglink"] >> visible=true').first().getByText('Opening checkout').waitFor()
        await card.getByRole('radio', { name: 'Policy' }).click(); await p.locator('[data-pv="policy"] >> visible=true').first().getByRole('heading', { name: 'Returns and exchanges' }).waitFor()
        await card.getByRole('radio', { name: 'Checkout' }).click()
        // The two lines: counted, refused at the field as typed, and Save counts them; nothing is saved.
        await p.getByLabel('Checkout heading').fill('Almost yours')
        await p.getByText('12/24').waitFor()
        await p.locator('[data-pv="checkout"] >> visible=true').first().getByRole('heading', { name: 'Almost yours' }).waitFor()
        await p.getByLabel('Thank-you line').fill('Thank you. For exchanges, pay the fee to ayuda@okicici.')
        await p.getByText('This line has a UPI ID. Remove it to save.').waitFor()
        await p.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ }).click()
        await expectToast(p, '1 line needs fixing', 'error', { quiet: true })
        assert.equal(await design(), null, 'nothing saved')
        await p.screenshot({ path: t.out('checkout-refused'), fullPage: true })
        // Fixed; the logo centred; the GST block can't be a fifth.
        await p.getByLabel('Thank-you line').fill('We’re glad this one found you.')
        await p.getByRole('radio', { name: 'Centred' }).click()
        assert.equal(await p.locator('#trust-gst').getAttribute('aria-disabled'), 'true', 'four blocks are the most')
        await p.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ }).click()
        const saved = await expectToast(p, 'Saved.', 'ok')
        let d = await design()
        assert.deepEqual([d.header, d.heading, d.thanks, d.trust], ['centre', 'Almost yours', 'We’re glad this one found you.', ['delivery', 'returns', 'cod', 'secure']])
        await p.screenshot({ path: t.out('checkout-saved'), fullPage: true })
        // Undo puts the design back (a minute, by whoever saved).
        await saved.getByRole('button', { name: 'Undo' }).click()
        await until(async () => (await design()).heading === '', 8000)
        assert.equal((await design()).header, 'left', 'Undo put the design back')
        // Save it again for the steps after.
        await p.reload(); await p.getByLabel('Checkout heading').fill('Almost yours')
        await p.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ }).click()
        await expectToast(p, 'Saved.', 'ok')
        d = await design(); assert.equal(d.heading, 'Almost yours')
      })

      await t.step('the partner’s checkout change on the open store waits; the owner approves it in Notices', async () => {
        const pia = await open('partner')
        await pia.ctx.addCookies([{ name: 'frata_tenant', value: KESAR, domain: 'localhost', path: '/' }])
        try {
          const q = pia.p
          await q.goto(CONSOLE + '/console/brand/checkout')
          await q.getByLabel('Checkout heading').fill('Nearly yours')
          await q.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ }).click()
          await expectToast(q, 'Sent to the owner.', 'ok')
          await q.getByText('Waiting for the owner', { exact: true }).first().waitFor()
          await q.screenshot({ path: t.out('checkout-waiting'), fullPage: true })
        } finally { await pia.ctx.close() }
        assert.equal((await db`select heading from checkout_design where tenant_id = ${KESAR}`)[0].heading, 'Almost yours', 'the live design is unchanged')
        const [w] = await db`select summary from brand_proposals where tenant_id = ${KESAR} and kind = 'checkout' and decided_at is null`
        assert.equal(w.summary, 'The checkout heading.')
        await p.goto(CONSOLE + '/console/notices')
        const row = p.locator('li').filter({ hasText: 'Your partner changed your checkout' })
        await row.getByText('The checkout heading.').waitFor()
        await row.getByRole('button', { name: 'Approve change' }).click()
        await expectToast(p, 'Approved. It’s live.', 'ok')
        assert.equal((await db`select heading from checkout_design where tenant_id = ${KESAR}`)[0].heading, 'Nearly yours')
      })

      await t.step('the owner’s review card on Brand › Checkout (four-screens § 4): a newer change, decided elsewhere, decline, approve, Undo, staff, phone', async () => {
        const live = async () => (await db`select header, thanks from checkout_design where tenant_id = ${KESAR}`)[0]
        const openOne = async () => (await db`select id from brand_proposals where tenant_id = ${KESAR} and kind = 'checkout' and decided_at is null`)[0]?.id ?? null
        // The partner sends a change: the logo centred and a thank-you line.
        const send = async (thanks) => {
          const pia = await open('partner')
          await pia.ctx.addCookies([{ name: 'frata_tenant', value: KESAR, domain: 'localhost', path: '/' }])
          try {
            const q = pia.p
            await q.goto(CONSOLE + '/console/brand/checkout')
            await q.locator('form').getByRole('radio', { name: 'Centred' }).click()
            await q.getByLabel('Thank-you line').fill(thanks)
            await q.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ }).click()
            await expectToast(q, 'Sent to the owner.', 'ok')
            // The partner compares too (the switch for anyone who sees the page), with no card of its own.
            await q.getByRole('radiogroup', { name: 'Live or waiting' }).first().waitFor()
            assert.equal(await q.getByRole('heading', { name: /Your partner’s change/ }).count(), 0)
          } finally { await pia.ctx.close() }
          return openOne()
        }
        const before = await live()
        assert.equal(before.header, 'left')
        const card = () => p.locator('section').filter({ has: p.getByRole('heading', { name: /Your partner’s change/ }) })
        // Nothing waiting: no card and no switch.
        await p.goto(CONSOLE + '/console/brand/checkout')
        await p.getByRole('heading', { name: 'Preview' }).first().waitFor()
        assert.equal(await card().count(), 0); assert.equal(await p.getByRole('radiogroup', { name: 'Live or waiting' }).count(), 0)

        // A newer save replaces the card's change: Approve on the older card answers so, with Reload; nothing goes live.
        const a = await send('Thank you. Packed with care in Jaipur.')
        await p.goto(CONSOLE + '/console/brand/checkout')
        await card().getByText('Needs you', { exact: true }).waitFor()
        await card().getByText('Left → Centred').waitFor()
        await card().getByText('“Thank you. Packed with care in Jaipur.”', { exact: false }).waitFor()
        const sw = p.getByRole('radiogroup', { name: 'Live or waiting' }).locator('visible=true').first()
        assert.equal(await sw.getByRole('radio', { name: 'Waiting' }).getAttribute('aria-checked'), 'true')
        await sw.getByRole('radio', { name: 'Live' }).click()
        assert.equal(await sw.getByRole('radio', { name: 'Live' }).getAttribute('aria-checked'), 'true')
        await p.screenshot({ path: t.out('checkout-review'), fullPage: true })
        const b = await send('Thank you, truly.')
        assert.notEqual(a, b)
        await card().getByRole('button', { name: 'Approve change' }).click()
        const stale = await expectToast(p, 'Your partner sent a newer change.')
        await stale.getByRole('button', { name: 'Reload' }).waitFor()
        assert.equal((await live()).thanks, before.thanks, 'nothing went live')
        assert.equal((await db`select decision from brand_proposals where id = ${a}`)[0].decision, 'replaced')
        await p.reload()
        await card().getByText('“Thank you, truly.”', { exact: false }).waitFor()

        // Decided in Notices meanwhile: the card's answer says by whom and when, with Reload.
        const notices = await owner.ctx.newPage()
        await notices.goto(CONSOLE + '/console/notices')
        const row = notices.locator('li').filter({ hasText: 'Your partner changed your checkout' }).filter({ has: notices.getByRole('button', { name: 'Decline' }) })
        await row.getByRole('button', { name: 'Decline' }).click()
        await expectToast(notices, 'Declined. Nothing changed.', 'ok')
        await notices.close()
        await card().getByRole('button', { name: 'Decline' }).click()
        await expectToast(p, /^Already declined by you, today, \d/)

        // Decline on the card.
        await send('Thank you, again.')
        await p.reload()
        await card().getByRole('button', { name: 'Decline' }).click()
        await expectToast(p, 'Declined. Nothing changed.', 'ok')
        await until(async () => (await card().count()) === 0)

        // Staff read the card without buttons while a change waits.
        const c = await send('Thank you. Packed with care in Jaipur.')
        const staff = await open('staff')
        try {
          await staff.p.goto(CONSOLE + '/console/brand/checkout')
          const sc = staff.p.locator('section').filter({ has: staff.p.getByRole('heading', { name: /Your partner’s change/ }) })
          await sc.getByText('Waiting for the owner', { exact: true }).waitFor()
          assert.equal(await sc.getByRole('button').count(), 0, 'no buttons for staff')
        } finally { await staff.ctx.close() }

        // Phone: the card first, then the switch and preview, then the editor.
        const phone = await open('owner', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
        try {
          const q = phone.p
          await q.goto(CONSOLE + '/console/brand/checkout')
          const top = async (l) => (await l.boundingBox()).y
          const cardY = await top(q.getByRole('heading', { name: /Your partner’s change/ }))
          const swY = await top(q.getByRole('radiogroup', { name: 'Live or waiting' }).locator('visible=true').first())
          const formY = await top(q.getByRole('heading', { name: 'Header' }))
          assert.ok(cardY < swY && swY < formY, `card ${cardY} < switch ${swY} < editor ${formY}`)
          assert.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll')
          await q.screenshot({ path: t.out('checkout-review-phone'), fullPage: true })
        } finally { await phone.ctx.close() }

        // Approve on the card: live, then Undo is its own audited write.
        await p.reload()
        await card().getByRole('button', { name: 'Approve change' }).click()
        const done = await expectToast(p, 'Approved. It’s live.', 'ok')
        assert.equal((await live()).header, 'centre')
        assert.equal((await db`select decision from brand_proposals where id = ${c}`)[0].decision, 'approved')
        await done.getByRole('button', { name: 'Undo' }).click()
        await until(async () => (await live()).header === 'left')
        assert.equal((await db`select count(*)::int n from audit_events where tenant_id = ${KESAR} and action = 'brand.checkout.undo'`)[0].n >= 1, true)
      })

      await t.step('staff don’t open Brand', async () => {
        const staff = await open('staff')
        try {
          await staff.p.goto(CONSOLE + '/console/brand')
          await staff.p.getByText('Brand opens for the owner, a Manager or the store’s partner').waitFor()
        } finally { await staff.ctx.close() }
      })
    } finally {
      await owner.ctx.close()
      await db`delete from brand_proposals where tenant_id = ${KESAR}`
      await db`delete from brand_tokens where tenant_id = ${KESAR}`
      await db`delete from checkout_design where tenant_id = ${KESAR}`
      await db`delete from notices where tenant_id = ${KESAR} and source_kind = 'brand'`
      await db`update shop_settings set logo_url = ${store[0].logo_url}, published_at = ${store[0].published_at} where tenant_id = ${KESAR}`
      if (key) await db`delete from storefront_keys where id = ${key.id}`
    }
  },
}
