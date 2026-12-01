// =============================================================================
// FLOW: loading-boundary — the proof behind the speed plan's call 1 (docs/plans/2026-11-29-speed.md, task 1·1).
// Ekatan found that a link which only changes the search params, under a `loading.tsx`, committed nothing in production
// (Next 15.x), so the console had none. This flow reproduces that failure on the Next we run (15.5.29) with the
// boundaries in the tree. Red here = the failure is still real: take the boundary out, use page-level Suspense (1·2b).
//   A. a search-param link on Orders (a tab) commits: URL, current tab and rows all move;
//   B. the same on Products (a status tab), and a path change (Orders to Products) still commits;
//   C. a link whose page redirect()s under the boundary lands on the new address (an old product handle);
//   D. a link whose page 404s under the boundary shows the 404, not a skeleton for ever;
//   E. a soft move shows the skeleton first when the page is slow to answer, then the real page (data-page-ready);
//   F. Products' search asks the rows route (1·10): the rows change and ?q= is set with no render of the page.
// =============================================================================
import assert from 'node:assert/strict'
import { CONSOLE, signedIn } from '../lib.mjs'

const KESAR = 'd7342b03-4f9e-45db-b5e0-3760967cb3c7'
const T = 'LB '

export default {
  name: 'loading-boundary',
  async run(t) {
    const { db } = t
    const cleanup = async () => {
      await db.begin(async (x) => {
        await x`set local session_replication_role = replica`
        await x`delete from variants where tenant_id = ${KESAR} and product_id in (select id from products where tenant_id = ${KESAR} and title like ${T + '%'})`
        await x`delete from product_handle_history where tenant_id = ${KESAR} and handle like 'lb-%'`
        await x`delete from products where tenant_id = ${KESAR} and title like ${T + '%'}`
      })
    }
    const make = async (title, handle) => {
      const [p] = await db`insert into products (tenant_id, handle, title, status) values (${KESAR}, ${handle}, ${title}, 'draft') returning id`
      await db`insert into variants (tenant_id, product_id, option_values, price, stock) values (${KESAR}, ${p.id}, ${[]}, ${0}, ${0})`
      return p.id
    }
    await cleanup()
    const stay = await make(T + 'Stays put', 'lb-stays')
    const moved = await make(T + 'Moved handle', 'lb-old')
    const gone = await make(T + 'Gone soon', 'lb-gone')
    const ctx = await signedIn(t.browser, 'owner', { viewport: { width: 1280, height: 900 } })
    const p = await ctx.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => t.errors.push(`${e.message} at ${p.url()}`))
    // A document load never counts as a soft move: mark the window, and fail if it was replaced (a hard load is a bug here).
    const mark = () => p.evaluate(() => { window.__soft = true })
    const stillSoft = async (what) => assert.equal(await p.evaluate(() => window.__soft === true), true, `${what}: the page did a full load, not a soft move`)
    const noSkeleton = () => p.locator('[data-loading]').waitFor({ state: 'detached' })
    try {
      await t.step('A. A search-param link on Orders (a tab) commits: address, current tab, no skeleton left', async () => {
        await p.goto(CONSOLE + '/console/orders')
        await p.locator('[data-page-ready]').first().waitFor()
        await mark()
        const views = p.getByRole('navigation', { name: 'Order views' })
        await views.getByRole('link', { name: /^On hold/ }).click()
        await p.waitForURL(/tab=on_hold/)
        await views.getByRole('link', { name: /^On hold/ }).and(p.locator('[aria-current=page]')).waitFor()
        await noSkeleton()
        await p.locator('[data-page-ready]').first().waitFor()
        await views.getByRole('link', { name: /^All/ }).click()
        await p.waitForURL(/tab=all/)
        await views.getByRole('link', { name: /^All/ }).and(p.locator('[aria-current=page]')).waitFor()
        await stillSoft('Orders tabs')
      })

      await t.step('B. Products: a status tab commits, and a path change (Orders to Products and back) commits', async () => {
        await p.goto(CONSOLE + '/console/products')
        await p.locator('[data-page-ready]').first().waitFor()
        await mark()
        await p.getByRole('link', { name: /^Low stock/ }).click()
        await p.waitForURL(/status=low/)
        await p.getByRole('link', { name: /^Low stock/ }).and(p.locator('[aria-current=page]')).waitFor()
        await noSkeleton()
        await p.getByRole('navigation', { name: 'Console' }).getByRole('link', { name: 'Orders' }).first().click()
        await p.waitForURL(/\/console\/orders/)
        await p.getByRole('navigation', { name: 'Order views' }).waitFor()
        await noSkeleton()
        await stillSoft('Products then Orders')
      })

      await t.step('C. A redirect() under the boundary lands on the new address (an old product handle)', async () => {
        await p.goto(CONSOLE + '/console/products?q=LB%20Moved')
        await p.getByRole('link', { name: T + 'Moved handle' }).first().waitFor()
        await mark()
        // Rename after the list was drawn: its link still points at the old handle, which now redirects.
        await db`insert into product_handle_history (tenant_id, handle, product_id) values (${KESAR}, 'lb-old', ${moved})`
        await db`update products set handle = 'lb-new' where id = ${moved}`
        await p.getByRole('link', { name: T + 'Moved handle' }).first().click()
        await p.waitForURL(/\/console\/products\/lb-new$/)
        await p.getByRole('heading', { name: T + 'Moved handle' }).first().waitFor()
        await noSkeleton()
        await stillSoft('redirect')
      })

      await t.step('D. A 404 under the boundary shows the 404, not a skeleton for ever', async () => {
        await p.goto(CONSOLE + '/console/products?q=LB%20Gone')
        await p.getByRole('link', { name: T + 'Gone soon' }).first().waitFor()
        await mark()
        await db.begin(async (x) => {
          await x`set local session_replication_role = replica`
          await x`delete from variants where product_id = ${gone}`
          await x`delete from products where id = ${gone}`
        })
        await p.getByRole('link', { name: T + 'Gone soon' }).first().click()
        await p.getByText('This page does not exist').waitFor()
        await noSkeleton()
      })

      await t.step('E. A slow page shows its skeleton at once, then the real page (data-page-ready tells them apart)', async () => {
        await p.goto(CONSOLE + '/console/products')
        await p.locator('[data-page-ready]').first().waitFor()
        await mark()
        // Hold every server render of Analytics back by 1.5 s: the skeleton must be on screen before it arrives. (Analytics,
        // not Orders: Orders lost its skeleton, 2026-11-30 — under it an order page's own reply sometimes never drew.)
        await p.route(/\/console\/analytics(\?|$)/, async (r) => { if (r.request().headers().rsc) await new Promise((res) => setTimeout(res, 1500)); await r.continue() })
        await p.getByRole('navigation', { name: 'Console' }).getByRole('link', { name: 'Analytics' }).first().click()
        await p.locator('[data-loading]').first().waitFor({ timeout: 1400 })
        assert.equal(await p.locator('[data-page-ready]').count(), 0, 'the skeleton is not the page: no data-page-ready yet')
        await p.waitForURL(/\/console\/analytics/)
        await p.locator('[data-page-ready]').first().waitFor()
        await noSkeleton()
        await stillSoft('Analytics')
        await p.unroute(/\/console\/analytics(\?|$)/)
      })

      await t.step('F. Products search asks the rows route, not the page: rows change, ?q= is set, no page render', async () => {
        await p.goto(CONSOLE + '/console/products')
        await p.getByRole('link', { name: T + 'Stays put' }).first().waitFor()
        await mark()
        const pageRenders = []
        p.on('request', (r) => { if (r.headers().rsc && /\/console\/products(\?|$)/.test(r.url())) pageRenders.push(r.url()) })
        await p.getByRole('searchbox', { name: 'Search products' }).fill('LB Stays')
        await p.waitForURL(/q=LB\+Stays|q=LB%20Stays/)
        await p.getByRole('link', { name: T + 'Stays put' }).first().waitFor()
        await p.getByRole('link', { name: T + 'Moved handle' }).first().waitFor({ state: 'detached' }) // the other products leave the list
        await p.getByRole('searchbox', { name: 'Search products' }).fill('zzz-no-such-product')
        await p.getByText('No product matches').waitFor()
        assert.deepEqual(pageRenders, [], 'typing never rendered the products page')
        await stillSoft('Products search')
      })
    } finally { await ctx.close(); await cleanup() }
    void stay
  },
}
