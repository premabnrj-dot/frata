// =============================================================================
// FLOW: owner-only settings after handover (partner publishing PP1, docs/specs/2026-11-16-partner-publishing.md § PP1
// plan; mockup docs/mockups/2026-11-16-pp1-owner-only.html, approved 2026-11-16). On 89-content's partner-after-handover
// store: the partner sees Policies, Business and GST, the grievance officer and the invoice signatory and series as
// facts with the chip; customer care still saves; Ask the owner tells the owner (and not staff) once, then reads "Asked
// today"; a save from a tab opened before handover is refused in words with Reload, nothing changed; the owner edits all
// of it. Store details' What you sell (C1b) reads locked with the chip, its Ask the owner in the header, and a save from
// before handover is refused. Phone and desktop. Puts the store back.
// =============================================================================
import assert from 'node:assert/strict'
import http from 'node:http'
import { CONSOLE, PORTS, USERS, expectToast, partnerOn, signedIn, until } from '../lib.mjs'

const KESAR = 'd7342b03-4f9e-45db-b5e0-3760967cb3c7'
const CHIP = 'Only the owner or a Manager can edit'
/** A store page as a shopper's browser gets it (Kesar by its host; node:http keeps the Host header). */
const get = (path) => new Promise((res, rej) => http.get(`http://localhost:${PORTS.app}${path}`, { headers: { host: 'kesar-studio.frata.test' } }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => res({ status: r.statusCode, body: b })) }).on('error', rej))

export default {
  name: 'owner-only',
  async run(t) {
    const { db } = t
    const open = async (who, opts = { viewport: { width: 1280, height: 900 } }) => { const ctx = await signedIn(t.browser, who, opts); const p = await ctx.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => t.errors.push(`${e.message} at ${p.url()}`)); return { ctx, p } }
    const settings = async () => (await db`select legal_name, grievance_name, grievance_phone, instagram, doc_signatory, invoice_series, order_prefix, return_kind, version from shop_settings where tenant_id = ${KESAR}`)[0]
    const before = await settings()
    await db`delete from notices where tenant_id = ${KESAR} and source_kind = 'ask_owner'`
    await partnerOn(db, KESAR, USERS.partner)
    const pia = await open('partner')
    // Pia may build other stores (earlier flows): this flow is about Kesar Studio.
    await pia.ctx.addCookies([{ name: 'frata_tenant', value: KESAR, domain: 'localhost', path: '/' }])
    const owner = await open('owner')
    try {
      await t.step('Contact: the grievance officer reads as facts with the chip and Ask the owner; customer care still saves', async () => {
        const p = pia.p
        await p.goto(CONSOLE + '/console/settings/contact')
        const card = p.locator('section').filter({ has: p.getByRole('heading', { name: 'Grievance officer' }) })
        await card.getByText(CHIP, { exact: true }).waitFor()
        await card.getByRole('button', { name: 'Ask the owner' }).waitFor()
        await card.getByText(before.grievance_name, { exact: true }).waitFor()
        assert.equal(await card.getByRole('textbox').count(), 0, 'no field for the grievance officer')
        assert.equal(await p.getByRole('textbox', { name: 'Name' }).count(), 0)
        await p.screenshot({ path: t.out('owner-only-contact'), fullPage: true })
        await p.getByRole('textbox', { name: /^Instagram handle/ }).fill('kesar.partner')
        await p.getByRole('button', { name: /^Save/ }).click()
        await expectToast(p, 'Saved. Your store shows it now.', 'ok')
        const now = await settings()
        assert.equal(now.instagram, 'kesar.partner')
        assert.equal(now.grievance_name, before.grievance_name, 'the grievance officer is never written by the partner')
        assert.equal(now.grievance_phone, before.grievance_phone)
        await p.setViewportSize({ width: 390, height: 844 })
        await p.reload()
        await card.getByText(CHIP, { exact: true }).waitFor()
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390), 'no sideways scroll on a phone')
        await p.screenshot({ path: t.out('owner-only-contact-phone'), fullPage: true })
        await p.setViewportSize({ width: 1280, height: 900 })
      })

      await t.step('Policies: the chip and Ask the owner in the header; Refund time a fact with the chip; no select, Write or save bar; the pages still pick', async () => {
        const p = pia.p
        await db`update shop_settings set return_kind = 'exchange_or_refund' where tenant_id = ${KESAR}`
        await p.goto(CONSOLE + '/console/settings/policies')
        await p.getByRole('heading', { level: 1, name: 'Policies' }).waitFor()
        await p.locator('header').getByText(CHIP, { exact: true }).waitFor()
        await p.locator('header').getByRole('button', { name: 'Ask the owner' }).waitFor()
        for (const name of ['Write your own words', 'Use my settings again', 'Change']) assert.equal(await p.getByRole('button', { name, exact: true }).count(), 0, `no ${name}`)
        assert.equal(await p.getByRole('link', { name: 'Change', exact: true }).count(), 0, 'no editing links')
        assert.equal(await p.locator('main#content').getByRole('combobox').count(), 0, 'the return choices are facts')
        await p.getByText('What shoppers can ask for', { exact: true }).waitFor()
        // S5a·4: Refund time stays as a Facts row, its value beside the chip, never hidden.
        const returnsCard = p.locator('section').filter({ has: p.getByRole('heading', { name: 'Returns', exact: true }) })
        await returnsCard.locator('dd').filter({ hasText: 'working days' }).getByText(CHIP, { exact: true }).waitFor()
        const pages = p.getByRole('tablist', { name: 'Policy pages' })
        await p.waitForLoadState('networkidle')
        await pages.getByRole('tab', { name: 'Shipping', exact: true }).click()
        assert.equal(await pages.getByRole('tab', { name: 'Shipping', exact: true }).getAttribute('aria-selected'), 'true', 'a page still picks the screen')
        await p.getByRole('region', { name: 'Preview of Shipping' }).waitFor()
        assert.equal(await p.locator('[role="region"][aria-label="Unsaved changes"]').count(), 0)
        await p.screenshot({ path: t.out('owner-only-policies'), fullPage: true })
        await p.setViewportSize({ width: 390, height: 844 })
        await p.reload()
        await p.getByRole('heading', { level: 1, name: 'Policies' }).waitFor()
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390), 'no sideways scroll on a phone')
        await p.screenshot({ path: t.out('owner-only-policies-phone'), fullPage: true })
        await p.setViewportSize({ width: 1280, height: 900 })
      })

      await t.step('Business and GST: every card as facts, its legal line kept; Invoices and slips: the signatory and series as facts', async () => {
        const p = pia.p
        await p.goto(CONSOLE + '/console/settings/business')
        await p.locator('header').getByText(CHIP, { exact: true }).waitFor()
        await p.locator('main#content form').getByText(before.legal_name, { exact: true }).waitFor()
        await p.getByText('Shown on your store’s Contact page and footer, as the Consumer Protection (E-Commerce) Rules ask.').waitFor()
        assert.equal(await p.locator('main#content').getByRole('textbox').count(), 0, 'no fields on a locked page')
        assert.equal(await p.locator('main#content').getByRole('radio').count(), 0, 'no radio cards on a locked page')
        await p.screenshot({ path: t.out('owner-only-business'), fullPage: true })
        await p.setViewportSize({ width: 390, height: 844 })
        await p.reload()
        await p.locator('header').getByText(CHIP, { exact: true }).waitFor()
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390), 'no sideways scroll on a phone')
        await p.screenshot({ path: t.out('owner-only-business-phone'), fullPage: true })
        await p.setViewportSize({ width: 1280, height: 900 })
        await p.goto(CONSOLE + '/console/settings/invoices')
        // The seed store's series is blank, so the order prefix stands in for it and is locked too (security review
        // 2026-11-16 MED-1); the note at the foot of each invoice stays the partner's.
        await p.getByRole('textbox', { name: /^Note at the foot of each invoice/ }).waitFor()
        assert.equal(await p.getByRole('textbox', { name: /^Order number prefix/ }).count(), 0, 'the prefix is the series while the series is blank')
        assert.equal(await p.getByRole('textbox', { name: /^Series prefix/ }).count(), 0)
        assert.equal(await p.getByRole('textbox', { name: /^Authorised signatory/ }).count(), 0)
        // Numbers (prefix and series) is locked whole, so its chip sits once by the block's title; the signatory's beside it.
        assert.equal(await p.locator('main#content form').getByText(CHIP, { exact: true }).count(), 2, 'one chip on Numbers, one by the signatory')
        await p.locator('header').getByRole('button', { name: 'Ask the owner' }).waitFor()
        await p.screenshot({ path: t.out('owner-only-invoices'), fullPage: true })
      })

      await t.step('Ask the owner: an ok toast, then Off with "Asked today", still so after a reload; one line to the owner, not to staff', async () => {
        const p = pia.p
        await p.goto(CONSOLE + '/console/settings/contact')
        await p.getByRole('button', { name: 'Ask the owner' }).click()
        await expectToast(p, 'Asked the owner.', 'ok')
        const off = p.getByRole('button', { name: 'Ask the owner' })
        assert.equal(await off.getAttribute('aria-disabled'), 'true')
        await p.getByText('Asked today', { exact: true }).waitFor()
        await p.screenshot({ path: t.out('owner-only-asked') })
        await p.reload()
        await p.getByText('Asked today', { exact: true }).waitFor()
        await off.click({ force: true }) // Off: pressing it asks nothing
        const lines = await db`select href, by, title from notices where tenant_id = ${KESAR} and source_kind = 'ask_owner'`
        assert.deepEqual(lines.map((r) => ({ ...r })), [{ href: '/console/settings/contact', by: USERS.partner.id, title: null }])
        await owner.p.goto(CONSOLE + '/console/notices')
        const row = owner.p.locator('li').filter({ hasText: 'Your partner asks you to update the grievance officer' })
        await row.waitFor()
        await row.getByText('See it in Settings.').waitFor()
        await row.getByRole('button').click() // opens the detail drawer (D·1); the row itself carries no link
        const drawer = owner.p.getByRole('dialog')
        await drawer.waitFor()
        const link = drawer.getByRole('link', { name: 'See settings' }) // noticeLinkLabel: a /console/settings/* href, not /console/settings/billing or /people
        assert.match(await link.getAttribute('href') ?? '', /\/console\/settings\/contact$/)
        await owner.p.screenshot({ path: t.out('owner-only-notices') })
        await owner.p.keyboard.press('Escape')
        await db`insert into members (tenant_id, user_id, role) values (${KESAR}, ${USERS.staff.id}, 'staff') on conflict do nothing`
        const staff = await open('staff')
        try {
          await staff.p.goto(CONSOLE + '/console/notices')
          await staff.p.getByRole('heading', { level: 1, name: 'Notices' }).waitFor()
          assert.equal(await staff.p.getByText(/Your partner asks you/).count(), 0, 'staff are not shown a partner’s ask')
        } finally { await staff.ctx.close(); await db`delete from members where tenant_id = ${KESAR} and user_id = ${USERS.staff.id}` }
        await pia.p.goto(CONSOLE + '/console/notices')
        await pia.p.getByRole('heading', { level: 1, name: 'Notices' }).waitFor()
        assert.equal(await pia.p.getByText(/Your partner asks you/).count(), 0, 'the partner is not shown its own ask')
      })

      await t.step('A save from a tab opened before handover is refused in words, with Reload; nothing changes', async () => {
        const p = pia.p
        // Before handover: the store's owner is, for a moment, a Manager.
        await db`update members set role = 'admin' where tenant_id = ${KESAR} and user_id = ${USERS.owner.id}`
        try {
          await p.goto(CONSOLE + '/console/settings/business')
          await p.getByRole('textbox', { name: /^Legal business name/ }).waitFor()
        } finally { await db`update members set role = 'owner' where tenant_id = ${KESAR} and user_id = ${USERS.owner.id}` }
        await p.getByRole('textbox', { name: /^Legal business name/ }).fill('Someone Else Pvt Ltd')
        await p.getByRole('button', { name: /^Save/ }).click()
        const toast = await expectToast(p, 'Only the owner or a Manager can change this now.')
        await toast.getByText('Nothing was changed.').waitFor()
        await toast.getByRole('button', { name: 'Reload' }).waitFor()
        assert.equal(await p.getByRole('textbox', { name: /^Legal business name/ }).inputValue(), 'Someone Else Pvt Ltd', 'nothing typed is cleared until Reload')
        await p.screenshot({ path: t.out('owner-only-stale') })
        assert.equal((await settings()).legal_name, before.legal_name, 'the stale save changed nothing')
        await toast.getByRole('button', { name: 'Reload' }).click()
        await p.locator('header').getByText(CHIP, { exact: true }).waitFor()
      })

      await t.step('C1b: Store details › What you sell locked with the chip, Ask the owner in the header; a save from before handover is refused', async () => {
        const p = pia.p
        const sells = async () => (await db`select sells from shop_settings where tenant_id = ${KESAR}`)[0].sells
        const was = await sells()
        await p.goto(CONSOLE + '/console/settings/store')
        const card = p.getByRole('region', { name: 'What you sell' })
        await card.getByText(CHIP, { exact: true }).waitFor()
        assert.equal(await card.getByRole('button', { name: 'Save what you sell' }).count(), 0, 'no save when locked')
        assert.equal(await card.getByRole('button', { name: 'Women', exact: true }).isDisabled(), true, 'the tiles are disabled')
        assert.equal(await card.getByRole('button', { name: 'Women', exact: true }).getAttribute('aria-pressed'), String(was.includes('women')))
        await p.getByRole('textbox', { name: /^One line about your brand/ }).waitFor() // the rest of the page stays the partner's
        await p.screenshot({ path: t.out('owner-only-sell-1280'), fullPage: true })
        await p.setViewportSize({ width: 390, height: 844 })
        await p.reload()
        await card.getByText(CHIP, { exact: true }).waitFor()
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390), 'no sideways scroll on a phone')
        // The fixed bottom bar covers a full-page shot's card header: scroll the chip clear of it and shoot the viewport.
        await card.getByText(CHIP, { exact: true }).evaluate((el) => el.scrollIntoView({ block: 'center' }))
        await p.screenshot({ path: t.out('owner-only-sell-390') })
        await p.setViewportSize({ width: 1280, height: 900 })
        await p.reload()
        await p.locator('header').getByRole('button', { name: 'Ask the owner' }).click()
        await expectToast(p, 'Asked the owner.', 'ok')
        assert.equal((await db`select count(*)::int n from notices where tenant_id = ${KESAR} and source_kind = 'ask_owner' and href = '/console/settings/store'`)[0].n, 1)
        // A tab opened before handover: the tiles and the save are there; the save is refused in words, nothing changes.
        await db`update members set role = 'admin' where tenant_id = ${KESAR} and user_id = ${USERS.owner.id}`
        try {
          await p.goto(CONSOLE + '/console/settings/store')
          await card.getByRole('button', { name: 'Save what you sell' }).waitFor()
        } finally { await db`update members set role = 'owner' where tenant_id = ${KESAR} and user_id = ${USERS.owner.id}` }
        await card.getByRole('button', { name: 'Kids', exact: true }).click()
        await card.getByRole('button', { name: 'Save what you sell' }).click()
        const toast = await expectToast(p, 'Only the owner or a Manager can change this now.')
        await toast.getByText('Nothing was changed.').waitFor()
        assert.deepEqual(await sells(), was, 'the refused save changed nothing')
        await toast.getByRole('button', { name: 'Reload' }).click()
        await card.getByText(CHIP, { exact: true }).waitFor()
      })

      await t.step('The owner edits all of it, as today', async () => {
        const p = owner.p
        await p.goto(CONSOLE + '/console/settings/contact')
        assert.equal(await p.getByText(CHIP, { exact: true }).count(), 0)
        assert.equal(await p.getByRole('button', { name: 'Ask the owner' }).count(), 0)
        await p.getByRole('textbox', { name: /^Name/ }).fill('Riya M. Mehta')
        await p.getByRole('button', { name: /^Save/ }).click()
        await expectToast(p, 'Saved. Your store shows it now.', 'ok')
        assert.equal((await settings()).grievance_name, 'Riya M. Mehta')
        await p.goto(CONSOLE + '/console/settings/policies')
        await p.getByRole('button', { name: 'Write your own words' }).waitFor()
        await p.getByRole('combobox', { name: 'Refund time' }).waitFor()
        await p.goto(CONSOLE + '/console/settings/business')
        await p.getByRole('textbox', { name: /^Legal business name/ }).waitFor()
      })

      await t.step('S5a·4: a support visit sees Refund time as the same Facts row, with no Ask the owner', async () => {
        // Meera is Frrata staff only where a flow makes her so (90-ux's fixture): here for this step, as she was after.
        const wasStaff = await db`select role from platform_staff where user_id = ${USERS.frata.id}`
        await db`insert into platform_staff (user_id, email, role) values (${USERS.frata.id}, ${USERS.frata.email}, 'support') on conflict (user_id) do nothing`
        const fc = await signedIn(t.browser, 'frata', { viewport: { width: 1280, height: 900 } })
        const q = await fc.newPage(); q.setDefaultTimeout(15_000)
        try {
          await q.goto(CONSOLE + `/admin/merchants/${KESAR}/support`)
          await q.getByRole('button', { name: /^Open .+ console$/ }).click().catch(async (e) => { await q.screenshot({ path: t.out('support-start-failed'), fullPage: true }); throw e })
          await q.locator('[data-support-banner]').waitFor()
          await q.goto(CONSOLE + '/console/settings/policies')
          await q.getByRole('heading', { level: 1, name: 'Policies' }).waitFor()
          const returnsCard = q.locator('section').filter({ has: q.getByRole('heading', { name: 'Returns', exact: true }) })
          await returnsCard.locator('dd').filter({ hasText: 'working days' }).getByText(CHIP, { exact: true }).waitFor()
          assert.equal(await q.getByRole('button', { name: 'Ask the owner' }).count(), 0, 'no Ask the owner on a support visit')
          assert.equal(await q.getByRole('button', { name: 'Write your own words' }).count(), 0)
          await q.screenshot({ path: t.out('policies-support'), fullPage: true })
        } finally {
          await db`update support_sessions set ended_at = now() where staff_user_id = ${USERS.frata.id} and ended_at is null`
          await fc.close()
          if (!wasStaff.length) await db`delete from platform_staff where user_id = ${USERS.frata.id}`.catch(() => {})
        }
      })

      await t.step('S5a·4: the owner writes own words with a # heading; <script> stays text; Use my settings again, then Undo', async () => {
        const p = owner.p
        const scripts = []
        p.on('dialog', (d) => { scripts.push(d.message()); void d.dismiss() })
        const body = async () => (await db`select body from shop_policies where tenant_id = ${KESAR} and kind = 'returns'`)[0]?.body ?? null
        await p.goto(CONSOLE + '/console/settings/policies')
        await p.waitForLoadState('networkidle') // a button pressed before the page hydrates does nothing
        await p.getByRole('button', { name: 'Write your own words' }).click()
        const words = p.getByRole('textbox', { name: 'Your words' })
        await words.waitFor()
        await until(async () => (await p.evaluate(() => document.activeElement?.id)) === 'f-own-words', 3000)
        await p.getByText('These words stop following your settings.', { exact: true }).waitFor()
        await words.fill('We take back unworn items within 10 days.\n\n# Sizes\n\nAsk us before you order. <script>alert(1)</script>')
        // The preview draws it as text, a heading as a heading.
        const preview = p.getByRole('region', { name: 'Preview of Returns and exchanges' })
        await preview.getByRole('heading', { name: 'Sizes' }).waitFor()
        await preview.getByText('Ask us before you order. <script>alert(1)</script>', { exact: true }).waitFor()
        await p.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ }).click()
        await expectToast(p, 'Saved.', 'ok')
        await p.getByText('Your own words', { exact: true }).first().waitFor()
        assert.match(await body(), /^We take back unworn items/)
        await until(async () => /<h2[^>]*>Sizes<\/h2>/.test((await get('/policies/returns')).body), 90_000)
        const live = (await get('/policies/returns')).body
        assert.ok(live.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'the characters as text on the live page')
        assert.ok(!live.includes('<script>alert(1)'), 'never markup')
        // Use my settings again: the page follows the settings; Undo puts the words back.
        await p.getByRole('button', { name: 'Use my settings again' }).click()
        const toast = await expectToast(p, 'Following your settings again.', 'ok')
        await until(async () => (await body()) === null, 10_000)
        await p.getByText('Follows your settings', { exact: true }).first().waitFor()
        await toast.getByRole('button', { name: 'Undo' }).click()
        await until(async () => /^We take back unworn items/.test((await body()) ?? ''), 10_000)
        assert.deepEqual(scripts, [], 'no script ran')
      })

      await t.step('S5a·4: own words over the cap: the error at the textarea, the typed text kept, nothing saved', async () => {
        const p = owner.p
        await p.goto(CONSOLE + '/console/settings/policies')
        await p.waitForLoadState('networkidle')
        const words = p.getByRole('textbox', { name: 'Your words' })
        await words.waitFor()
        await words.fill('x'.repeat(20_001))
        await p.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ }).click()
        await p.getByText('Too long. Keep it to 20,000 characters.', { exact: true }).waitFor()
        assert.equal(await words.getAttribute('aria-invalid'), 'true')
        assert.equal((await words.inputValue()).length, 20_001, 'nothing typed is cleared')
        assert.match((await db`select body from shop_policies where tenant_id = ${KESAR} and kind = 'returns'`)[0]?.body ?? '', /^We take back unworn items/, 'nothing saved')
        await p.screenshot({ path: t.out('policies-over-cap'), fullPage: true })
        await p.setViewportSize({ width: 390, height: 844 })
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 391), 'nothing scrolls sideways on a phone')
        await p.screenshot({ path: t.out('policies-own-390'), fullPage: true })
        await p.setViewportSize({ width: 1280, height: 900 })
        await p.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: 'Discard' }).click()
      })
    } finally {
      await pia.ctx.close(); await owner.ctx.close()
      await db`delete from members where tenant_id = ${KESAR} and user_id = ${USERS.partner.id}`
      await db`delete from notices where tenant_id = ${KESAR} and source_kind = 'ask_owner'`
      await db`update shop_settings set legal_name = ${before.legal_name}, grievance_name = ${before.grievance_name}, instagram = ${before.instagram}, return_kind = ${before.return_kind} where tenant_id = ${KESAR}`
      await db`delete from shop_policies where tenant_id = ${KESAR} and kind = 'returns'`
    }
  },
}
