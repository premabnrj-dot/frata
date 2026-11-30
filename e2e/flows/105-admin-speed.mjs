// =============================================================================
// FLOW: Admin › Speed (speed plan docs/plans/2026-11-29-speed.md SP·0 0·12; mockup docs/mockups/2026-11-29-admin-speed.html).
// Staff open each of its four tabs on real rollups seeded in the visits database: the Overview's outside-target band and four
// surface cards, a page opened beside the Pages list with its timings exported, the Database figures, the Background jobs.
// Then the states: no clicks yet, the visits database not answering, Vercel not connected; a merchant gets no page; phone.
// Guards: a card judged on the wrong measure, a band naming the wrong surfaces, a panel that shows another page, a tab that
// scrolls sideways on a phone, a failed source that takes the whole page down.
// =============================================================================
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { CONSOLE, USERS, signedIn } from '../lib.mjs'

/** The histogram bucket a value falls in (src/domains/speed/histogram.ts: floor(ln(v + 1) / ln 1.2), capped at 63). */
const bucket = (v) => Math.min(63, Math.max(0, Math.floor(Math.log(v + 1) / Math.log(1.2))))
const buckets = (v, n) => { const b = Array(64).fill(0); b[bucket(v)] = n; return `{${b.join(',')}}` }
/** Admin › Speed's lab file (lane T, `npm run speed`); the stack's `next start` reads it from this checkout. */
const LAB = new URL('../../docs/research/2026-11-29-speed/lab-pages.json', import.meta.url)
const noSideways = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)

export default {
  name: 'admin-speed',
  async run(t) {
    const { db, adb } = t
    const F = USERS.frata
    await db`insert into platform_staff (user_id, email, role) values (${F.id}, ${F.email}, 'admin') on conflict (user_id) do nothing`
    const open = async (who, opts) => { const ctx = await signedIn(t.browser, who, opts); const p = await ctx.newPage(); p.setDefaultTimeout(10_000); p.on('pageerror', (e) => t.errors.push(e.message)); return { ctx, p } }
    const seed = async (rows) => {
      await adb`delete from perf_hourly`
      for (const [surface, route, metric, value] of rows) {
        await adb.unsafe(`insert into perf_hourly (hour, surface, route, metric, deployment, n, buckets) values (date_trunc('hour', now()), '${surface}', '${route}', '${metric}', 'dpl_e2e', 40, '${buckets(value, 40)}')`)
      }
    }
    try {
      await seed([
        ['console', '/console/products/[handle]', 'nav', 1180], ['console', '/console/orders', 'nav', 300], ['console', '/console', 'inp', 150],
        ['admin', '/admin', 'nav', 1120], ['admin', '/admin', 'inp', 150],
        ['partner', '/partner/team', 'nav', 300], ['partner', '/partner/team', 'inp', 90],
        ['shop', '/collections/[handle]', 'lcp', 2300], ['shop', '/collections/[handle]', 'inp', 90],
      ])

      await t.step('Overview: the band names the two surfaces outside target; four cards, each on its own measure', async () => {
        const { ctx, p } = await open('frata', { viewport: { width: 1280, height: 900 } })
        await p.goto(CONSOLE + '/admin')
        await p.getByRole('link', { name: /^Speed/ }).first().click()
        await p.getByRole('heading', { name: 'Speed', level: 1 }).waitFor()
        const band = p.locator('[data-needs-band]').filter({ hasText: 'outside target' })
        await band.waitFor()
        assert.match(await band.innerText(), /2 surfaces are outside target\s+· Merchants · Staff/)
        for (const [name, badge, caption] of [['Shoppers', 'Near target', 'LCP p75'], ['Merchants', 'Outside target', 'Click to content p75'], ['Partners', 'Near target|Inside target', 'Click to content p75'], ['Staff', 'Outside target', 'Click to content p75']]) {
          const card = p.getByRole('region', { name, exact: true })
          await card.waitFor()
          assert.match(await card.innerText(), new RegExp(`${badge}[\\s\\S]*${caption}`), name)
        }
        assert.match(await p.getByRole('region', { name: 'Merchants' }).innerText(), /1\.[12] s[\s\S]*Target 500 ms[\s\S]*Limit 1\.0 s/)
        assert.match(await p.locator('[data-figure]').first().innerText(), /Clicks measured/)
        await p.getByRole('region', { name: 'Slowest pages' }).getByText('Console › a product').waitFor()
        assert.ok(await noSideways(p), 'no sideways scroll at 1280')
        await p.screenshot({ path: t.out('overview-1280'), fullPage: true })
        // The period is in the address: 24 hours reads by the hour and still has the rows seeded for this hour.
        await p.getByRole('link', { name: '24 hours' }).click()
        await p.waitForURL(/period=24h/)
        await p.getByRole('region', { name: 'Merchants' }).waitFor()
        await ctx.close()
      })

      await t.step('Pages: filter chips, a row opens its panel, the panel names its page, Export timings downloads that page only', async () => {
        const { ctx, p } = await open('frata', { viewport: { width: 1280, height: 900 } })
        await p.goto(CONSOLE + '/admin/speed?tab=pages')
        const list = p.getByRole('region', { name: 'Pages' })
        await list.getByText('Console › a product').waitFor()
        await list.getByText('Console › Orders').waitFor()
        await p.getByRole('link', { name: /^Outside target/ }).click()
        await p.waitForURL(/state=outside/)
        await list.getByText('Console › a product').waitFor()
        assert.equal(await list.getByText('Console › Orders').count(), 0, 'a page inside target is not in the missed list')
        await p.getByRole('link', { name: /^Console/ }).first().click()
        await p.waitForURL(/surface=console/)
        await p.getByRole('region', { name: 'Pages' }).getByText('Console › a product').click()
        const panel = p.getByRole('dialog', { name: /Quick look: Console › a product/ })
        await panel.waitFor()
        const text = await panel.innerText()
        assert.match(text, /Outside target/); assert.match(text, /\/console\/products\/\[handle\]/); assert.match(text, /Click to content p75/)
        // The lab's breakdown (src/lib/admin/speed-extra.ts) comes from the committed lab file `npm run speed` writes; no file, no breakdown.
        const lab = existsSync(LAB) ? JSON.parse(readFileSync(LAB, 'utf8')).pages['console:/console/products/[handle]'] : null
        if (lab) {
          assert.match(text, /Where the time went/, 'the lab file is there: its breakdown shows')
          assert.match(text, new RegExp(`${lab.statements} · ${lab.repeated} repeated`), 'the breakdown is this page\'s, from the lab file')
        } else assert.ok(!/Where the time went/.test(text), 'no lab file: no breakdown')
        await p.screenshot({ path: t.out('pages-panel-1280'), fullPage: true })
        const href = await panel.getByRole('link', { name: 'Export timings' }).getAttribute('href')
        const r = await ctx.request.get(CONSOLE + href)
        assert.equal(r.status(), 200)
        assert.match(r.headers()['content-type'], /text\/csv/)
        const csv = await r.text()
        assert.match(csv, /"Period","Measure","Events","p75 \(ms\)","p95 \(ms\)"/); assert.match(csv, /"nav","40"/)
        assert.ok(!/inp/.test(csv), 'only this page\'s measures')
        assert.equal((await ctx.request.get(CONSOLE + '/admin/speed/export?surface=console&route=nope')).status(), 400)
        await p.keyboard.press('Escape')
        await p.waitForURL((u) => !u.search.includes('open='))
        await ctx.close()
      })

      await t.step('Database and Background tabs show their figures and tables', async () => {
        const { ctx, p } = await open('frata', { viewport: { width: 1280, height: 900 } })
        await p.goto(CONSOLE + '/admin/speed?tab=database')
        for (const label of ['Connections', 'New connections', 'Cache hit', 'Foreign keys without an index']) await p.locator('[data-figure]').filter({ has: p.getByText(label, { exact: true }) }).waitFor()
        await p.getByRole('region', { name: 'Statements' }).waitFor()
        assert.match(await p.locator('[data-figure]').filter({ has: p.getByText('Foreign keys without an index', { exact: true }) }).innerText(), /\d/)
        await p.screenshot({ path: t.out('database-1280'), fullPage: true })
        await p.goto(CONSOLE + '/admin/speed?tab=background')
        for (const label of ['Oldest message waiting', 'Webhooks waiting', 'Jobs late', 'Job runs']) await p.locator('[data-figure]').filter({ has: p.getByText(label, { exact: true }) }).waitFor()
        const jobs = p.getByRole('region', { name: 'Scheduled jobs' })
        for (const job of ['Studio', 'Drain', 'Domains', 'Infrastructure', 'Credits', 'Outbox safety net']) await jobs.getByText(job, { exact: true }).waitFor()
        await p.getByText('Vercel isn’t connected').waitFor()
        await p.screenshot({ path: t.out('background-1280'), fullPage: true })
        await ctx.close()
      })

      await t.step('Vercel not connected: its band and a link to Infrastructure, and the rest of the page still shows', async () => {
        const { ctx, p } = await open('frata')
        await p.goto(CONSOLE + '/admin/speed')
        await p.getByText('Vercel isn’t connected').waitFor()
        await p.getByRole('link', { name: 'Open Infrastructure' }).waitFor()
        await p.getByRole('region', { name: 'Staff' }).waitFor()
        await ctx.close()
      })

      await t.step('Phone: every tab fits 390 px, cards stacked, tables as rows', async () => {
        const { ctx, p } = await open('frata', { viewport: { width: 390, height: 844 } })
        for (const tab of ['', '?tab=pages', '?tab=database', '?tab=background']) {
          await p.goto(CONSOLE + '/admin/speed' + tab)
          await p.locator('[data-page-ready]').waitFor()
          assert.ok(await noSideways(p), `no sideways scroll on ${tab || 'overview'}`)
          await p.screenshot({ path: t.out(`${tab.replace(/\W/g, '') || 'overview'}-390`), fullPage: true })
        }
        await p.goto(CONSOLE + '/admin/speed')
        const [a, b] = await Promise.all([p.getByRole('region', { name: 'Shoppers' }).boundingBox(), p.getByRole('region', { name: 'Merchants' }).boundingBox()])
        assert.ok(b.y > a.y + a.height - 1, 'cards stack')
        await ctx.close()
      })

      await t.step('No clicks yet: the empty state; the tabs stay', async () => {
        await adb`delete from perf_hourly`
        const { ctx, p } = await open('frata', { viewport: { width: 1280, height: 900 } })
        await p.goto(CONSOLE + '/admin/speed')
        await p.getByText('No clicks measured yet').waitFor()
        await p.getByText('Figures appear an hour after the first visit.').waitFor()
        await p.getByRole('link', { name: 'Database' }).waitFor()
        await p.screenshot({ path: t.out('empty-1280'), fullPage: true })
        await ctx.close()
      })

      await t.step('The visits database not answering: its band, nothing else fails', async () => {
        await adb`alter function admin_perf(date, date, boolean) rename to admin_perf_e2e`
        try {
          const { ctx, p } = await open('frata', { viewport: { width: 1280, height: 900 } })
          await p.goto(CONSOLE + '/admin/speed')
          await p.getByText('The visits database didn’t answer').waitFor()
          await p.getByRole('link', { name: 'Try again' }).or(p.getByText('Try again')).first().waitFor()
          await p.screenshot({ path: t.out('unavailable-1280'), fullPage: true })
          await p.goto(CONSOLE + '/admin/speed?tab=database')
          await p.locator('[data-figure]').filter({ has: p.getByText('Cache hit', { exact: true }) }).waitFor()
          await ctx.close()
        } finally { await adb`alter function admin_perf_e2e(date, date, boolean) rename to admin_perf` }
      })

      await t.step('A merchant gets no Speed page', async () => {
        const { ctx, p } = await open('owner')
        await p.goto(CONSOLE + '/admin/speed')
        await p.getByText('Frrata Admin is for Frrata staff').waitFor()
        assert.equal(await p.getByText('Clicks measured').count(), 0)
        await ctx.close()
      })
    } finally {
      await adb`delete from perf_hourly`
    }
  },
}
