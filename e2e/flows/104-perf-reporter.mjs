// =============================================================================
// FLOW: perf reporter (speed plan docs/plans/2026-11-29-speed.md SP·0 0·2). A store owner opens the Console and moves
// between three pages by the sidebar; when the tab hides, the shell's reporter sends one report to /api/perf, which keeps
// ONE nav row per navigation under the store requireMember chose, with the page's template, and the landing's TTFB.
// Then the refusals: a body naming another store (400, nothing written), another Origin (403), nobody signed in (401).
// Guards: a reporter that stops sending or counts a click twice, a row under another store, a raw path kept.
// =============================================================================
import assert from 'node:assert/strict'
import { request as httpRequest } from 'node:http'
import { CONSOLE, PORTS, signedIn, until } from '../lib.mjs'

const KESAR = 'd7342b03-4f9e-45db-b5e0-3760967cb3c7'
const OTHER = '22222222-2222-4222-8222-222222222222'
const hide = (p) => p.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
})
/** A POST with a chosen Origin (node:http: fetch can't set it). */
function post(path, body, origin) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body))
    const r = httpRequest({ host: '127.0.0.1', port: PORTS.app, path, method: 'POST', headers: { host: `localhost:${PORTS.app}`, origin, 'content-type': 'text/plain;charset=UTF-8', 'content-length': data.length } },
      (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)) })
    r.on('error', reject); r.end(data)
  })
}

export default {
  name: 'perf-reporter',
  async run(t) {
    const { adb } = t
    await adb`delete from perf_events`
    const rows = () => adb`select tenant_id::text, surface, route, metric, value from perf_events order by at, metric`

    await t.step('Three sidebar moves, one hide: one nav row per navigation, under the owner\'s store, as templates', async () => {
      const ctx = await signedIn(t.browser, 'owner')
      const p = await ctx.newPage()
      p.on('pageerror', (e) => t.errors.push(e))
      await p.goto(CONSOLE + '/console')
      await p.locator('#content h1').first().waitFor()
      await p.waitForFunction(() => window.__perf === 1) // the shell's reporter has started
      for (const [href, url] of [['/console/orders', /\/console\/orders$/], ['/console/products', /\/console\/products$/], ['/console/customers', /\/console\/customers$/]]) {
        await p.locator(`aside a[href="${href}"]`).first().click()
        await p.waitForURL(url)
        // The page's own header, never a skeleton's title (an h1 inside [data-loading]): the next click waits for the page.
        await p.locator('[data-page-ready]').first().waitFor()
        // The reporter puts its mark on the frame after the content arrives.
        await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      }
      await hide(p)
      await until(async () => (await rows()).filter((r) => r.metric === 'nav').length >= 3, 10_000)
      // a little longer: a fourth row would be a click counted twice
      await p.waitForTimeout(500)
      const all = await rows()
      const nav = all.filter((r) => r.metric === 'nav')
      // One report, one insert: the rows share a time, so they are compared as a set.
      assert.deepEqual(nav.map((r) => r.route).sort(), ['/console/customers', '/console/orders', '/console/products'])
      assert.ok(nav.every((r) => r.value > 0 && r.value < 60_000), `nav values ${nav.map((r) => r.value)}`)
      assert.ok(all.every((r) => r.tenant_id === KESAR && r.surface === 'console'), `rows under ${[...new Set(all.map((r) => r.tenant_id))]}`)
      assert.ok(all.some((r) => r.metric === 'ttfb' && r.route === '/console'), 'the landing\'s TTFB')
      assert.ok(all.every((r) => !/\d{4,}/.test(r.route)), 'templates only')
      await ctx.close()
    })

    await t.step('A body naming another store is refused whole, from the owner\'s own signed-in page', async () => {
      const ctx = await signedIn(t.browser, 'owner')
      const p = await ctx.newPage()
      await p.goto(CONSOLE + '/console')
      const before = (await rows()).length
      const status = await p.evaluate((other) => fetch('/api/perf', { method: 'POST', headers: { 'content-type': 'text/plain' },
        body: JSON.stringify({ tenantId: other, e: [{ p: '/console/orders', m: 'nav', v: 100 }] }) }).then((r) => r.status), OTHER)
      assert.equal(status, 400)
      await p.waitForTimeout(300)
      assert.equal((await rows()).length, before, 'nothing written')
      assert.equal((await rows()).filter((r) => r.tenant_id === OTHER).length, 0)
      await ctx.close()
    })

    await t.step('Another Origin is refused; nobody signed in is refused', async () => {
      assert.equal(await post('/api/perf', { e: [{ p: '/console', m: 'nav', v: 1 }] }, 'https://evil.example'), 403)
      assert.equal(await post('/api/perf', { e: [{ p: '/console', m: 'nav', v: 1 }] }, `http://localhost:${PORTS.app}`), 401)
    })
  },
}
