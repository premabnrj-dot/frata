// =============================================================================
// FLOW: starter-pages (Starter 1 plan 0·1 and 0·2, docs/plans/2026-12-04-starter-universal.md; mockup
// docs/mockups/2026-12-04-starter-universal.html). Builds kit/starter against the stack (e2e/starter.mjs, the same build and
// proxy 92-storefront-sale uses), serves it, and holds what every Starter 1 task must keep true:
//   - each route answers what the plan says it should NOW (ROUTES: a page a later task adds flips its row in that task);
//   - the numbers the plan records: HTML bytes, first-load JS (gzip) and API reads per page, the last on a freshly started
//     server per page (a warm server keeps answers in its data cache, so a count there says nothing); the owner's budgets
//     (product ≤ 108 kB, every other route ≤ 106 kB) are asserted;
//   - 0·2: the 1·9 gate's verdict on the running starter (the gate's own `judge`), asserted item by item;
//   - screenshots of home, a collection, a product and the bag at 390 and 1280 px.
// A preview is not production: the starter runs with VERCEL_ENV=preview, as on the pilot's preview deployments.
// Writes e2e/.out/starter-pages.json (the numbers). Puts nothing in the stack's database but one key, removed after.
// =============================================================================
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { createRequire } from 'node:module'
import { OUT, playwright } from '../lib.mjs'
import { buildStarter, firstLoad, gateOn, withWebsite } from '../starter.mjs'

const PRODUCT = '/products/chanderi-kurta-set'
const COLLECTION = '/collections/kurtas'
/** path → the status it answers today. 1·3 added /collections and /products; 1·5 adds /search: it flips its row in its commit. */
const ROUTES = [
  ['/', 200], [COLLECTION, 200], [PRODUCT, 200], ['/bag', 200], ['/faq', 404] /* the seed has no FAQ page */,
  ['/collections', 200], ['/products', 200], ['/search?q=kurta', 200], ['/products/not-a-product', 404], ['/nowhere-at-all', 404],
]
/** Owner 2026-12-04, restating the plan's budgets after 0·1 measured Next and React alone at 104.4 kB gzip (a browser's load:
 *  the `nomodule` polyfills left out): the product page ≤ 108 kB first-load JS, every other route ≤ 106 kB. */
const JS_BUDGET_KB = (path) => (path.startsWith('/products/') ? 108 : 106)
/** What the gate says of the starter, item by item (0·2): `id:page` → ok. Since 1·1 (app/robots.ts and the noindex meta on a
 *  preview) the only check it fails is `first_load`: the gate counts every <script src> (the 39 kB `nomodule` polyfills
 *  too), 143.9 kB against its 120. That is the gate's own count (plan § 0·1 finding 2), not the starter's to fix. */
const GATE_ITEMS = {
  'answers:home': true, 'answers:product': true, 'answers:collection': true, 'answers:robots': true,
  'no_cost:home': true, 'no_key:home': true, 'no_cost:product': true, 'no_key:product': true, 'no_cost:collection': true, 'no_key:collection': true, 'no_cost:scripts': true, 'no_key:scripts': true,
  'noindex:home': true, 'noindex:product': true, 'noindex:collection': true,
  'own_scripts:scripts': true, 'first_load:product': true /* the gate leaves nomodule scripts out since c46728b2 */, 'robots_blocks:robots': true,
}
const GATE_SKIPPED = [] // home links a product and a collection (the menu, tiles from 1·3)


// Fixtures: the API's answers rewritten by the proxy (e2e/starter.mjs `useFixture`), for what the seed shop doesn't have.
const MENUS = {
  main: [
    { label: 'New in', link: '/collections/festive-edit', icon: null, children: [] },
    { label: 'Kurtas', link: '/collections/kurtas', icon: null, children: [
      { label: 'Silk kurtas', link: '/collections/kurtas', icon: null, children: [{ label: 'Chanderi', link: '/products/chanderi-kurta-set', icon: null }, { label: 'Banarasi', link: '/collections/kurtas', icon: null }] },
      { label: 'Cotton kurtas', link: '/collections/kurtas', icon: null, children: [] },
    ] },
    { label: 'Sale', link: '/collections/festive-edit', icon: null, children: [] },
  ],
  footer: [
    { label: 'Help', link: '/pages/about', icon: null, children: [{ label: 'Returns', link: '/policies/returns', icon: null }, { label: 'Track order', link: '/orders/track', icon: null }, { label: 'Elsewhere', link: '//elsewhere.example/x', icon: null }] },
  ],
  tabs: null,
}
const FIXTURE = (path, j) => {
  if (path === 'content') return { ...j, announcements: [{ text: 'Free delivery above ₹999', link: null, scheme: 'tint', endsAt: null }, { text: 'The festive edit is in', link: '/collections/festive-edit', scheme: 'ink', endsAt: null }], menus: MENUS, contact: 'Mon to Sat, 10 to 6' }
  if (path === 'offers') return { bar: { text: 'Extra ₹100 off on prepaid orders', endsAt: null } }
  return j
}
const PAUSED = (path, j) => (path === 'shop' ? { ...j, status: 'paused', pause: { from: '2026-12-01T00:00:00+05:30', to: '2026-12-12T00:00:00+05:30' } } : FIXTURE(path, j))
const HERO = { sizes: [{ width: 400, url: 'https://media.example/hero-400.jpg' }, { width: 800, url: 'https://media.example/hero-800.jpg' }], width: 800, height: 1000, alt: 'The festive edit', colour: null }
const HOME = (path, j) => {
  if (path === 'shop') return { ...j, social: { ...j.social, instagram: 'houseofayuda' } }
  if (path === 'content') return { ...j, pages: [...j.pages, { handle: 'home', title: 'Home', kind: 'about' }] }
  if (path === 'pages/home') return { handle: 'home', title: 'Home', kind: 'about', blocks: [
    { kind: 'image', ratio: '4:5', image: HERO }, { kind: 'heading', level: 2, text: 'Woven for the season' },
    { kind: 'text', paragraphs: [[{ text: 'Hand-block printed kurtas, made in Jaipur.', bold: false, italic: false, link: null }]] },
    { kind: 'button', label: 'Shop new in', link: '/collections/kurtas' }, { kind: 'button', label: 'Elsewhere', link: '//elsewhere.example/x' },
    { kind: 'heading', level: 2, text: 'Our story' },
  ] }
  return j
}
// Three pages of the kurtas collection (the seed has one product): the first page's answer, said to have 3 pages and 128 products.
const PAGES = (() => {
  let base = null
  return (path, j) => {
    const m = /^collections\/kurtas\/page\/(\d+)$/.exec(path)
    if (!m) return j
    base = j ?? base
    return base ? { ...base, page: Number(m[1]), pages: 3, total: 128 } : j
  }
})()
// A richer product than the seed's: two colours, three sizes (one low, one sold out), a size chart, a model line, an offer.
const RICH = (sold = false) => (path, j) => {
  if (path !== 'products/chanderi-kurta-set' || !j) return FIXTURE(path, j)
  const im = j.images[0] ?? { sizes: [{ width: 400, url: 'https://media.example/p-400.jpg' }, { width: 800, url: 'https://media.example/p-800.jpg' }], width: 800, height: 1000, alt: 'Chanderi kurta set' }
  const av = (kind, left = null) => ({ kind: sold ? 'sold_out' : kind, left: sold ? null : left, shipsBy: null, leadDays: null })
  const v = (id, size, colour, a) => ({ id, values: [size, colour], price: 249000, priorPrice: null, mrp: 349000, availability: a })
  return {
    ...j, options: ['Size', 'Colour'],
    colours: [{ value: 'Rust', family: null, hex: '#B5541C' }, { value: 'Sage', family: null, hex: '#8A9A7B' }],
    images: [{ ...im, colour: 'Rust' }, { ...im, colour: 'Rust' }, { ...im, colour: 'Sage' }],
    variants: [
      v('00000000-0000-4000-8000-000000000001', 'S', 'Rust', av('low_stock', 2)), v('00000000-0000-4000-8000-000000000002', 'M', 'Rust', { ...av('sold_out'), kind: 'sold_out' }),
      v('00000000-0000-4000-8000-000000000003', 'L', 'Rust', av('in_stock')), v('00000000-0000-4000-8000-000000000004', 'S', 'Sage', av('in_stock')), v('00000000-0000-4000-8000-000000000005', 'L', 'Sage', av('in_stock')),
    ],
    sizeChart: { columns: ['Bust', 'Waist'], rows: [{ size: 'S', values: [86, 70] }, { size: 'M', values: [90, 74] }, { size: 'L', values: [94, 78] }], howToMeasure: 'Bust: around the fullest part.' },
    model: { height: '5′7″', size: 'S' },
    offers: [{ label: 'Extra ₹100 off on prepaid orders', endsAt: '2026-12-10T00:00:00.000Z' }],
    pairs: [], stories: [],
  }
}
const phone = (t, extra = {}) => t.browser.newContext({ ...playwright.devices['Pixel 7'], viewport: { width: 390, height: 844 }, ...extra })
const open = (c) => c.newPage().then((p) => { p.setDefaultTimeout(15_000); return p })

export default {
  name: 'starter-pages',
  async run(t) {
    const { db } = t
    const [{ id: T }] = await db`select id from tenants where slug = 'kesar-studio'`
    const [{ legal_name: legal }] = await db`select legal_name from shop_settings where tenant_id = ${T}` // 62-billing renames it: read, never assumed
    const record = { routes: {}, reads: {}, gate: null }
    await withWebsite(t, '0f0f0f0f-0000-4000-8000-000000000107', async (key) => {
      let starter
      try {
        await t.step('the starter builds on the stack (check, next build, key scan)', async () => {
          starter = await buildStarter({ key, env: { VERCEL_ENV: 'preview' } })
          record.buildMs = starter.buildMs
          await starter.serve()
          return `${Math.round(starter.buildMs / 1000)} s`
        })

        await t.step('every route answers what the plan says it should', async () => {
          for (const [path, want] of ROUTES) {
            const res = await fetch(starter.origin + path)
            const html = await res.text()
            assert.equal(res.status, want, `${path} answers ${res.status}, wanted ${want}`)
            assert.ok(!html.includes(key), `${path}: the key never reaches a page`)
            if (res.status === 200) assert.ok(html.includes(legal), `${path}: the legal block on every page (the API refused: ${starter.refused.join(', ') || 'nothing'})`)
          }
        })

        await t.step('HTML bytes and first-load JS per route are within the plan’s budgets', async () => {
          for (const [path, want] of ROUTES) {
            if (want !== 200) continue
            const html = await (await fetch(starter.origin + path)).text()
            const load = await firstLoad(starter.origin, html)
            const bytes = Buffer.byteLength(html)
            record.routes[path] = { htmlBytes: bytes, htmlGzBytes: gzipSync(html).length, jsGzKb: load.kb, gateJsGzKb: load.gateKb, scripts: load.files }
            assert.equal(load.foreign, 0, `${path}: no script from another origin`)
            assert.ok(load.kb <= JS_BUDGET_KB(path), `${path}: first-load JS ${load.kb} kB gzip over its ${JS_BUDGET_KB(path)} kB`)
          }
          return Object.entries(record.routes).map(([p, r]) => `${p} ${r.htmlBytes} B · ${r.jsGzKb} kB (gate counts ${r.gateJsGzKb})`).join(' | ')
        })

        await t.step('API reads per page, counted on a fresh server each (the plan’s targets: home ≈ 6, collection ≈ 5, product ≈ 4, search ≈ 4, bag 3)', async () => {
          for (const path of ['/', COLLECTION, PRODUCT, '/bag']) {
            await starter.stopServer(); await starter.serve({ cold: true }); starter.resetReads()
            assert.equal((await fetch(starter.origin + path)).status, 200)
            record.reads[path] = { count: starter.reads.length, paths: starter.reads.map((r) => r.replace(/^\/2026-12\/k\/[^/]+\//, '')) }
          }
          return Object.entries(record.reads).map(([p, r]) => `${p} ${r.count}`).join(' | ')
        })

        await t.step('the 1·9 gate’s verdict on the running starter, each check', async () => {
          await starter.stopServer(); await starter.serve()
          const v = await gateOn(starter.origin)
          record.gate = v
          const got = Object.fromEntries(v.checks.items.filter((i) => !i.skipped).map((i) => [`${i.id}:${i.page}`, i.ok]))
          const skipped = v.checks.items.filter((i) => i.skipped).map((i) => `${i.id}:${i.page}`)
          assert.deepEqual(got, GATE_ITEMS, 'the gate’s checks, one by one')
          assert.deepEqual(skipped, GATE_SKIPPED)
          assert.equal(v.passed, Object.values(GATE_ITEMS).every(Boolean), 'the verdict follows its items')
          return v.passed ? 'passed' : 'failed: ' + Object.entries(got).filter(([, ok]) => !ok).map(([k]) => k).join(', ')
        })

        await t.step('screenshots: home, a collection, a product and the bag at 390 and 1280', async () => {
          for (const [name, vp] of [['390', { width: 390, height: 844 }], ['1280', { width: 1280, height: 900 }]]) {
            const ctx = await t.browser.newContext({ viewport: vp, ...(name === '390' ? { ...playwright.devices['Pixel 7'], viewport: vp } : {}) })
            const p = await ctx.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => t.errors.push(e.message))
            try {
              for (const [shot, path] of [['home', '/'], ['collection', COLLECTION], ['product', PRODUCT], ['bag', '/bag']]) {
                await p.goto(starter.origin + path)
                await p.locator('footer.legal, footer').first().waitFor()
                assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${shot} at ${name}: no sideways scroll`)
                await p.screenshot({ path: t.out(`${shot}-${name}`), fullPage: true })
              }
            } finally { await ctx.close() }
          }
        })

        await t.step('1·2 chrome: brand font weights; the bar, the menu drawer (three levels, Back, Escape, focus returns), the panel, the footer, the paused band', async () => {
          const html = await (await fetch(starter.origin + '/')).text()
          assert.ok(html.includes('wght@400;500;600'), 'the brand’s fonts load at 400, 500 and 600')
          assert.ok(!html.includes('--font-default'), 'no built-in fonts')
          await starter.useFixture(FIXTURE)
          const ctx = await phone(t)
          const p = await open(ctx); p.on('pageerror', (e) => t.errors.push(e.message))
          try {
            await p.goto(starter.origin + '/')
            const bar = p.locator('.ann')
            assert.match(await bar.innerText(), /Extra ₹100 off on prepaid orders/, 'the running offer leads the bar')
            await bar.locator('summary').click()
            await bar.getByText('The festive edit is in').waitFor()
            await p.getByRole('button', { name: 'Menu', exact: true }).click()
            const menu = p.locator('#menu')
            await p.waitForFunction(() => document.querySelector('#menu')?.matches(':popover-open'))
            await menu.getByRole('button', { name: 'Kurtas' }).click()
            const l2 = p.locator('#m1')
            await l2.getByRole('link', { name: 'View all kurtas' }).waitFor()
            await l2.getByRole('button', { name: 'Silk kurtas' }).click()
            await p.locator('#m1-0').getByRole('link', { name: 'View all silk kurtas' }).waitFor()
            await p.locator('#m1-0').getByRole('link', { name: 'Chanderi' }).waitFor()
            await p.screenshot({ path: t.out('menu-level3-390') })
            await p.locator('#m1-0 .back').click()
            assert.equal(await p.evaluate(() => document.querySelector('#m1-0').matches(':popover-open')), false, 'Back leaves level 3')
            assert.equal(await p.evaluate(() => document.querySelector('#m1').matches(':popover-open')), true, 'and stays on level 2')
            await p.keyboard.press('Escape')
            await p.keyboard.press('Escape')
            assert.equal(await p.evaluate(() => document.querySelector('#menu').matches(':popover-open')), false, 'Escape closes the menu')
            await p.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Menu', null, { timeout: 3000 }).catch(() => { throw new Error('focus does not return to the Menu button') })
            // The footer: columns from the footer menu; a policy is the shop's policy page, any other store path the store's own, a link with a host is dropped.
            const foot = p.locator('footer.ft .cols')
            assert.match(await foot.getByRole('link', { name: 'Returns' }).getAttribute('href'), /^https?:\/\/[^/]+\/.*return/i, 'a policy link goes to the shop’s policy page')
            assert.match(await foot.getByRole('link', { name: 'Track order' }).getAttribute('href'), /^https:\/\/[^/]+\/orders\/track$/, 'any other store path is the store’s own')
            assert.equal(await foot.getByRole('link', { name: 'Elsewhere' }).count(), 0, 'a link that is not a store path is not drawn')
            assert.match(await foot.innerText(), /Mon to Sat, 10 to 6/)
            await p.screenshot({ path: t.out('chrome-390'), fullPage: true })
          } finally { await ctx.close() }
          // Without scripts (Studio's pane runs none): the menu still opens and the legal block reads.
          const bare = await phone(t, { javaScriptEnabled: false })
          const b = await open(bare)
          try {
            await b.goto(starter.origin + '/')
            await b.getByRole('button', { name: 'Menu', exact: true }).click()
            await b.waitForFunction(() => document.querySelector('#menu')?.matches(':popover-open'), null, { polling: 100 }).catch(() => { throw new Error('the menu does not open without scripts') })
            assert.ok((await b.locator('footer.ft').innerText()).includes(legal), 'no scripts: the legal block reads')
          } finally { await bare.close() }
          const wide = await t.browser.newContext({ viewport: { width: 1280, height: 900 } })
          const w = await open(wide); w.on('pageerror', (e) => t.errors.push(e.message))
          try {
            await w.goto(starter.origin + '/')
            assert.equal(await w.getByRole('button', { name: 'Menu', exact: true }).isVisible(), false, 'no menu button on a desktop')
            await w.locator('.l1 > .mi', { hasText: 'Kurtas' }).first().hover()
            await w.getByRole('link', { name: 'View all silk kurtas' }).waitFor()
            await w.locator('.s1').getByRole('link', { name: 'Chanderi', exact: true }).waitFor()
            await w.screenshot({ path: t.out('menu-panel-1280') })
            await w.mouse.move(600, 700)
            await w.screenshot({ path: t.out('chrome-1280'), fullPage: true })
          } finally { await wide.close() }
          await starter.useFixture(PAUSED)
          const pc = await phone(t)
          const pp = await open(pc)
          try {
            await pp.goto(starter.origin + '/')
            await pp.getByText('Orders are paused. Back on 12 Dec.').waitFor()
            await pp.screenshot({ path: t.out('paused-390') })
          } finally { await pc.close() }
          await starter.useFixture(null)
        })

        await t.step('1·3 home and collections: sections from the data, the home page as the hero, one priority image, tiles, New in, promises, Instagram', async () => {
          // The seed shop has no home page and no menus: the automatic sections only.
          const ctx = await phone(t)
          const p = await open(ctx); p.on('pageerror', (e) => t.errors.push(e.message))
          try {
            await p.goto(starter.origin + '/')
            await p.getByRole('heading', { name: 'Shop by category' }).waitFor()
            assert.ok(await p.locator('.tiles a[href="/collections/kurtas"]').count(), 'a tile for each collection')
            await p.getByRole('heading', { name: 'New in' }).waitFor()
            assert.ok(await p.locator('.rail a[href^="/products/"]').count(), 'New in has a product')
            assert.equal(await p.getByRole('link', { name: 'View all' }).getAttribute('href'), '/products')
            assert.ok(await p.locator('.prom', { hasText: 'Pay on delivery' }).count(), 'the promises: pay on delivery')
            assert.ok(await p.locator('.prom', { hasText: /Delivered in \d/ }).count(), 'the promises: delivery days')
            assert.equal(await p.locator('h1').count(), 1, 'one h1 even with no hero')
            await p.goto(starter.origin + '/collections')
            assert.ok(await p.locator('.tiles a[href="/collections/kurtas"]').count(), '/collections lists the tiles')
            await p.screenshot({ path: t.out('collections-390'), fullPage: true })
          } finally { await ctx.close() }
          await starter.useFixture(HOME)
          for (const [name, mk] of [['390', () => phone(t)], ['1280', () => t.browser.newContext({ viewport: { width: 1280, height: 900 } })]]) {
            const c = await mk()
            await c.route('https://media.example/**', (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#c8704b"/></svg>' }))
            const pg = await open(c)
            try {
              await pg.goto(starter.origin + '/')
              assert.equal(await pg.locator('h1').innerText(), 'Woven for the season', 'the home page’s heading is the h1')
              assert.equal(await pg.locator('.hero a.btn').getAttribute('href'), '/collections/kurtas')
              assert.equal(await pg.getByText('Elsewhere').count(), 0, 'a button with a host is not drawn')
              assert.equal(await pg.locator('img[fetchpriority="high"]').count(), 1, 'one priority image')
              await pg.getByRole('heading', { name: 'Our story' }).waitFor()
              await pg.getByRole('heading', { name: '@houseofayuda' }).waitFor()
              assert.equal(await pg.getByRole('link', { name: 'Follow on Instagram' }).getAttribute('href'), 'https://www.instagram.com/houseofayuda')
              assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `home at ${name}: no sideways scroll`)
              await pg.screenshot({ path: t.out(`home-hero-${name}`), fullPage: true })
            } finally { await c.close() }
          }
          await starter.useFixture(null)
        })

        await t.step('1·4 collection: filters as a GET form in a sheet, chips that remove, sort sheet, page numbers, bad values 404 with no filter read', async () => {
          const base = `${starter.origin}/collections/kurtas`
          for (const bad of ['?size=zz-nope', '?foo=1', '?size=m&size=s', '?page=14', '?page=0', '?sort=price', '?stock=out', '?price=zzzz']) {
            starter.resetReads()
            assert.equal((await fetch(base + bad)).status, 404, `${bad} is a 404`)
            assert.equal(starter.reads.filter((r) => /\/filter\//.test(r)).length, 0, `${bad} reads no list`)
          }
          assert.equal((await fetch(base + '?size=m&page=2')).status, 404, 'a page past the last is a 404')
          const ctx = await phone(t)
          const p = await open(ctx); p.on('pageerror', (e) => t.errors.push(e.message))
          try {
            await p.goto(base)
            assert.equal(await p.locator('.grid .cd').count(), 1)
            await p.getByRole('button', { name: /^Filter/ }).click()
            await p.waitForFunction(() => document.querySelector('#filters')?.matches(':popover-open'))
            await p.screenshot({ path: t.out('filter-sheet-390') })
            await p.locator('#filters .pill label', { hasText: /^M$/ }).click()
            await p.locator('#filters .frow input[name="colour"]').first().check({ force: true })
            await p.locator('#filters input[name="stock"]').check({ force: true })
            await p.getByRole('button', { name: /^Show \d+ products?$/ }).click()
            await p.waitForURL(/\/collections\/kurtas\?size=m&colour=[a-z0-9-]+&stock=in$/)
            const chips = await p.locator('.ch span').allInnerTexts()
            assert.ok(chips.some((c) => /^Size M/.test(c)) && chips.some((c) => /^Colour /.test(c)) && chips.some((c) => /^In stock/.test(c)), `chips: ${chips.join(' | ')}`)
            assert.equal(await p.getByRole('button', { name: /^Filter/ }).locator('b').innerText(), '3', 'the Filter button counts the filters')
            await p.getByRole('link', { name: 'Remove Size M' }).click()
            await p.waitForURL(/\/collections\/kurtas\?colour=[a-z0-9-]+&stock=in$/)
            await p.getByRole('link', { name: 'Clear all' }).first().click()
            await p.waitForURL(base)
            await p.getByRole('button', { name: 'Sort' }).click()
            await p.getByRole('link', { name: 'Price, low to high' }).click()
            await p.waitForURL(/\/collections\/kurtas\?sort=price_asc$/)
            await p.goto(base + '?price=p1')
            await p.getByText('No products match these filters.').waitFor()
            await p.getByRole('link', { name: 'Clear all filters' }).click()
            await p.waitForURL(base)
          } finally { await ctx.close() }
          // Without scripts: the sheet opens, the form submits.
          const bare = await phone(t, { javaScriptEnabled: false })
          const b = await open(bare)
          try {
            await b.goto(base)
            await b.getByRole('button', { name: /^Filter/ }).click()
            await b.locator('#filters .pill label', { hasText: /^S$/ }).click()
            await b.getByRole('button', { name: /^Show \d+ products?$/ }).click()
            await b.waitForURL(/\?size=s$/)
          } finally { await bare.close() }
          await starter.useFixture(PAGES)
          const wide = await t.browser.newContext({ viewport: { width: 1280, height: 900 } })
          const w = await open(wide); w.on('pageerror', (e) => t.errors.push(e.message))
          try {
            await w.goto(base + '?size=m')
            assert.ok(await w.locator('aside #filters').isVisible(), 'the filters are a side column on a desktop')
            assert.equal(await w.getByRole('button', { name: /^Filter/ }).count(), 0, 'no Filter button on a desktop')
            await w.getByRole('button', { name: /^Sort:/ }).click()
            await w.getByRole('link', { name: 'New', exact: true }).waitFor()
            await w.screenshot({ path: t.out('collection-sort-1280') })
            await w.keyboard.press('Escape')
            await w.goto(base)
            const pg = w.getByRole('navigation', { name: 'Pages' })
            assert.equal(await pg.locator('[aria-current="page"]').innerText(), '1')
            await pg.getByRole('link', { name: '2', exact: true }).click()
            await w.waitForURL(/\?page=2$/)
            assert.equal(await w.getByRole('navigation', { name: 'Pages' }).locator('[aria-current="page"]').innerText(), '2', 'page 2 loads')
            assert.match(await w.locator('h1').first().innerText(), /Kurtas/)
            assert.ok((await w.locator('.h1b .mut').innerText()).startsWith('128'), 'the count is the API’s total')
            await w.goto(base)
            await w.screenshot({ path: t.out('collection-1280'), fullPage: true })
          } finally { await wide.close() }
          const ph = await phone(t)
          const q = await open(ph)
          try { await q.goto(base); await q.screenshot({ path: t.out('collection-390'), fullPage: true }) } finally { await ph.close() }
          await starter.useFixture(null)
        })

        await t.step('1·5 search: a GET form with no script, one read, suggestions from titles on the page, empty and busy states, never indexed', async () => {
          const bare = await phone(t, { javaScriptEnabled: false })
          const b = await open(bare)
          try {
            await b.goto(starter.origin + '/search')
            assert.ok(await b.locator('#search-options option').count() > 0, 'suggestions come from the collection and menu titles')
            await b.locator('.sbar input[name="q"]').fill('  KURTA   set ')
            await b.getByRole('button', { name: 'Search', exact: true }).click()
            await b.waitForURL(/\/search\?q=/)
            await b.getByRole('heading', { name: /^Results for/ }).waitFor()
            assert.ok(await b.locator('.grid .cd').count() >= 1, 'the seed kurta is found')
            assert.ok(!/<title>[^<]*kurta/i.test(await b.content()), 'the words are not in the title')
            assert.match(await b.locator('meta[name="robots"]').getAttribute('content'), /noindex/)
            await b.screenshot({ path: t.out('search-390'), fullPage: true })
            await b.goto(starter.origin + '/search?q=zzqxv')
            await b.getByText('No results for “zzqxv”.').waitFor()
            await b.getByText('Check the spelling or pick a category.').waitFor()
            assert.ok(await b.locator('.tile, [class*="tile"]').count() >= 1, 'collection tiles under the empty state')
            await b.screenshot({ path: t.out('search-empty-390'), fullPage: true })
          } finally { await bare.close() }
          starter.resetReads()
          assert.equal((await fetch(starter.origin + '/search?q=a')).status, 200)
          assert.equal(starter.reads.filter((r) => /\/search/.test(r)).length, 0, 'under 2 characters reads no search')
        })

        await t.step('1·6 product: photos by scroll-snap and anchors, colour links, sizes (low, sold out), size guide sheet, sticky Add, paused hides Add', async () => {
          const base = starter.origin + PRODUCT
          await starter.useFixture(RICH())
          assert.equal((await fetch(base + '?colour=Nope')).status, 404, 'a colour the product does not have is a 404')
          assert.equal((await fetch(base + '?colour=Sage&utm_source=x')).status, 200, 'other parameters are left alone')
          const ctx = await phone(t)
          const p = await open(ctx); p.on('pageerror', (e) => t.errors.push(e.message))
          try {
            await p.goto(base)
            assert.equal(await p.locator('.slide').count(), 2, 'the Rust photos only')
            assert.equal(await p.locator('.slide img[fetchpriority="high"]').count(), 1, 'one priority image')
            assert.ok((await p.locator('.price').innerText()).includes('2,490'))
            assert.match(await p.locator('.small').innerText(), /^MRP ₹3,490 · Inclusive of all taxes$/)
            assert.match(await p.locator('.offers').innerText(), /Extra ₹100 off on prepaid orders · Ends 10 Dec/)
            const add = p.getByRole('button', { name: 'Pick a size' })
            assert.ok(await add.isDisabled(), 'no size picked: Pick a size')
            await p.getByRole('button', { name: 'Size guide' }).click()
            await p.waitForFunction(() => document.querySelector('#sg')?.matches(':popover-open'))
            assert.equal(await p.locator('#sg tbody tr').count(), 3)
            await p.locator('#sg').getByText('The model is 5′7″ and wears S.').waitFor()
            await p.screenshot({ path: t.out('size-guide-390') })
            await p.keyboard.press('Escape')
            await p.waitForFunction(() => !document.querySelector('#sg')?.matches(':popover-open'))
            assert.ok(await p.getByRole('radio', { name: 'M, sold out' }).isDisabled(), 'a sold-out size is disabled')
            await p.getByRole('radio', { name: 'S', exact: true }).click()
            await p.getByText('Only 2 left in S').waitFor()
            await p.getByRole('button', { name: 'Add to bag' }).click()
            await p.getByRole('button', { name: 'Added to bag' }).waitFor()
            assert.equal(await p.locator('.hd .cnt').innerText(), '1')
            await p.keyboard.press('Escape')
            await p.screenshot({ path: t.out('product-top-390') })
            await p.getByRole('link', { name: 'Sage' }).click()
            await p.waitForURL(/\?colour=Sage$/)
            assert.equal(await p.locator('.slide').count(), 1, 'the Sage photo')
            assert.equal(await p.getByRole('radio').count(), 2, 'Sage comes in S and L')
          } finally { await ctx.close() }
          const bare = await phone(t, { javaScriptEnabled: false })
          const b = await open(bare)
          try {
            await b.goto(base)
            await b.locator('.slide').first().getByRole('link', { name: 'Next photo' }).click()
            await b.waitForURL(/#ph1$/)
            await b.getByRole('button', { name: 'Size guide' }).click()
            assert.ok(await b.locator('#sg').isVisible(), 'the size guide opens with no script')
          } finally { await bare.close() }
          const wide = await t.browser.newContext({ viewport: { width: 1280, height: 900 } })
          const w = await open(wide)
          try { await w.goto(base); assert.ok(await w.locator('.thumbs a').count() === 2, 'thumbnails'); await w.screenshot({ path: t.out('product-1280'), fullPage: true }) } finally { await wide.close() }
          const ph = await phone(t)
          const q = await open(ph)
          try { await q.goto(base); await q.screenshot({ path: t.out('product-390'), fullPage: true }) } finally { await ph.close() }
          await starter.useFixture(RICH(true))
          const so = await phone(t); const s = await open(so)
          try { await s.goto(base); assert.ok(await s.getByRole('button', { name: 'Sold out' }).isDisabled(), 'a whole product sold out') } finally { await so.close() }
          await starter.useFixture((path, j) => (path === 'shop' ? PAUSED(path, j) : RICH()(path, j)))
          const pa = await phone(t); const pp = await open(pa)
          try { await pp.goto(base); assert.equal(await pp.locator('.buy').count(), 0, 'a paused shop shows no Add to bag'); await pp.getByText('Orders are paused. Back on 12 Dec.').waitFor() } finally { await pa.close() }
          await starter.useFixture(null)
        })

        await t.step('1·7 bag: the drawer on Add (focus held, Escape closes), quantity within the shop’s limits, Remove, the line limit’s words, checkout link, /bag the same view', async () => {
          const base = starter.origin + PRODUCT
          await starter.useFixture((path, j) => (path === 'shop' ? { ...j, cart: { url: `${j.checkoutOrigin}/cart`, maxLines: 2, maxQty: 3 } } : RICH()(path, j)))
          const ctx = await phone(t)
          const p = await open(ctx); p.on('pageerror', (e) => t.errors.push(e.message))
          try {
            const scripts = []
            p.on('request', (r) => { if (r.resourceType() === 'script') scripts.push(r.url()) })
            await p.goto(base)
            await p.waitForLoadState('networkidle')
            const before = scripts.length
            await p.getByRole('radio', { name: 'S', exact: true }).click()
            await p.getByRole('button', { name: 'Add to bag' }).click()
            const d = p.locator('dialog.bagd[open]')
            await d.waitFor()
            assert.ok(scripts.length > before, 'the drawer’s code loads on the first Add, not before')
            await d.getByText('Added to bag').first().waitFor()
            assert.ok(await p.evaluate(() => document.querySelector('dialog.bagd')?.contains(document.activeElement)), 'focus is inside the drawer')
            assert.equal(await d.locator('.bl li').count(), 1)
            assert.match(await d.locator('.bl li').innerText(), /Chanderi kurta set[\s\S]*S · Rust[\s\S]*₹2,490/)
            await d.getByText('Total at checkout').waitFor()
            await d.locator('.bw').getByText(/Free above ₹1,999/).waitFor()
            await p.screenshot({ path: t.out('bag-drawer-390') })
            const plus = d.getByRole('button', { name: /^One more/ })
            await plus.click(); await plus.click()
            assert.equal(await d.locator('.qty span').innerText(), '3')
            assert.ok(await plus.isDisabled(), 'no more than the shop’s maxQty')
            await d.getByRole('button', { name: /^One less/ }).click()
            assert.equal(await d.locator('.qty span').innerText(), '2')
            await p.keyboard.press('Escape')
            await p.waitForFunction(() => !document.querySelector('dialog.bagd')?.open)
            await p.waitForFunction(() => document.activeElement?.textContent === 'Added to bag' || /^Add/.test(document.activeElement?.textContent ?? ''), null, { timeout: 3000 })
            assert.equal(await p.locator('.hd .cnt').innerText(), '1', 'the header counts lines')
            await p.getByRole('radio', { name: 'L', exact: true }).click()
            await p.getByRole('button', { name: 'Add to bag' }).click()
            await d.waitFor()
            await d.getByRole('button', { name: 'Close' }).click()
            await p.getByRole('link', { name: 'Sage' }).click()
            await p.waitForURL(/colour=Sage/)
            await p.getByRole('radio', { name: 'S', exact: true }).click()
            await p.getByRole('button', { name: 'Add to bag' }).click()
            await p.getByRole('alert').getByText('You can add up to 2 items. Remove one to add this.').waitFor()
            assert.equal(await p.locator('.hd .cnt').innerText(), '2', 'the third line was not added')
            // The header's bag opens the drawer on any page, and /bag shows the same view.
            await p.goto(starter.origin + '/')
            await p.getByRole('link', { name: /^Bag, 2 items$/ }).click()
            await d.waitFor()
            const sent = p.waitForRequest((r) => /\/cart\?l=/.test(r.url()))
            await p.route(/\/cart\?l=/, (route) => route.fulfill({ status: 200, body: 'checkout', contentType: 'text/plain' }))
            await d.getByRole('button', { name: 'Go to checkout' }).click()
            const url = new URL((await sent).url())
            assert.equal(url.searchParams.get('l'), '00000000-0000-4000-8000-000000000001:2,00000000-0000-4000-8000-000000000003:1', 'the bag link carries the lines and quantities')
            await p.goto(starter.origin + '/bag')
            await p.getByRole('button', { name: 'Go to checkout' }).waitFor()
            assert.equal(await p.locator('.bl li').count(), 2, '/bag shows the same lines')
            await p.screenshot({ path: t.out('bag-page-390'), fullPage: true })
            await p.getByRole('button', { name: 'Remove Chanderi kurta set' }).first().click()
            await p.getByRole('button', { name: 'Remove Chanderi kurta set' }).first().click()
            await p.getByText('Your bag is empty').waitFor()
            await p.getByRole('link', { name: 'Continue shopping' }).waitFor()
            await p.screenshot({ path: t.out('bag-empty-390'), fullPage: true })
          } finally { await ctx.close() }
          const wide = await t.browser.newContext({ viewport: { width: 1280, height: 900 } })
          const w = await open(wide)
          try {
            await w.goto(base)
            await w.getByRole('radio', { name: 'S', exact: true }).click()
            await w.getByRole('button', { name: 'Add to bag' }).click()
            await w.locator('dialog.bagd[open]').waitFor()
            await w.screenshot({ path: t.out('bag-drawer-1280') })
          } finally { await wide.close() }
          await starter.useFixture(null)
        })

        await t.step('1·8 states: 404 with its way home, a page that fails says so and keeps the legal footer, empty bag and empty collection (earlier steps)', async () => {
          const ctx = await phone(t)
          const p = await open(ctx); p.on('pageerror', (e) => { if (!/did not load|Cannot read|null/.test(e.message)) t.errors.push(e.message) })
          try {
            const res = await p.goto(starter.origin + '/products/not-a-product')
            assert.equal(res.status(), 404)
            await p.getByRole('heading', { name: 'Page not found' }).waitFor()
            await p.getByText('404').waitFor()
            await p.getByText('Kesar Studio LLP').waitFor()
            await p.screenshot({ path: t.out('404-390'), fullPage: true })
            await p.getByRole('link', { name: 'Back to home' }).click()
            await p.waitForURL(starter.origin + '/')
          } finally { await ctx.close() }
          await starter.useFixture((path, j) => (/^collections\/kurtas\/page\//.test(path) && j ? { ...j, products: null } : FIXTURE(path, j)))
          const c2 = await phone(t)
          const q = await open(c2); q.on('pageerror', () => {})
          try {
            await q.goto(starter.origin + '/collections/kurtas')
            await q.getByRole('heading', { name: 'This page did not load. Try again.' }).waitFor()
            await q.getByRole('link', { name: 'Try again' }).waitFor()
            await q.getByText('Kesar Studio LLP').waitFor()
            await q.getByText('Grievance officer:').waitFor()
            await q.screenshot({ path: t.out('error-390'), fullPage: true })
          } finally { await c2.close() }
          await starter.useFixture(null)
        })
        await t.step('1·10 the starter bar: budgets, one priority image, sized images, the checkout handoff, axe and a keyboard pass on each page, screenshots of every page and state at 390 and 1280 (e2e/.out/starter1/)', async () => {
          const axeSrc = createRequire(import.meta.url)('axe-core').source
          const dir = `${OUT}starter1/`
          mkdirSync(dir, { recursive: true })
          const shots = []
          const shoot = async (p, name, w, full = true) => { await p.screenshot({ path: `${dir}${name}-${w}.png`, fullPage: full }); shots.push(`${name}-${w}.png`) }
          const wideCtx = () => t.browser.newContext({ viewport: { width: 1280, height: 900 } })
          await starter.useFixture((path, j) => HOME(path, RICH()(path, j)))
          const PAGES_ = [['home', '/'], ['collection', COLLECTION], ['collections', '/collections'], ['products', '/products'], ['product', PRODUCT], ['bag', '/bag'], ['search', '/search?q=kurta'], ['search-empty', '/search?q=zzqxv'], ['404', '/nowhere-at-all']]
          const bar = { budgets: {}, axe: {}, keyboard: {} }
          for (const [w, mk] of [[390, () => phone(t)], [1280, wideCtx]]) {
            const ctx = await mk()
            await ctx.route('https://media.example/**', (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#ddd"/></svg>' }))
            const p = await open(ctx); p.on('pageerror', (e) => t.errors.push(e.message))
            try {
              for (const [name, path] of PAGES_) {
                const res = await p.goto(starter.origin + path)
                await p.waitForLoadState('networkidle')
                if (res.status() === 200) {
                  const html = await (await fetch(starter.origin + path)).text()
                  const kb = Buffer.byteLength(html) / 1024
                  bar.budgets[name] = { htmlKb: Math.round(kb * 10) / 10 }
                  if (name === 'home') assert.ok(kb <= 270, `home HTML ${kb.toFixed(1)} kB over 270`)
                  const load = await firstLoad(starter.origin, html)
                  assert.ok(load.kb <= JS_BUDGET_KB(path), `${name}: first-load ${load.kb} kB over its budget`)
                  bar.budgets[name].jsKb = load.kb
                  const imgs = await p.$$eval('img', (l) => l.map((i) => ({ w: i.getAttribute('width'), h: i.getAttribute('height'), src: i.currentSrc || i.src, hi: i.getAttribute('fetchpriority') === 'high' })))
                  const unsized = imgs.filter((i) => !(Number(i.w) > 0 && Number(i.h) > 0))
                  assert.equal(unsized.length, 0, `${name}@${w}: every <img> has width and height (${unsized.map((i) => i.src).join(', ')})`)
                  assert.ok(imgs.filter((i) => i.hi).length <= 1, `${name}@${w}: at most one priority image`)
                  bar.budgets[name].images = imgs.length; bar.budgets[name].priority = imgs.filter((i) => i.hi).length
                }
                // axe (WCAG 2.x A and AA) on the rendered page.
                await p.evaluate(axeSrc)
                const r = await p.evaluate(() => axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }))
                bar.axe[`${name}@${w}`] = r.violations.map((v) => `${v.id}(${v.nodes.length})`)
                assert.deepEqual(r.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`), [], `${name}@${w}: axe violations`)
                // Keyboard pass: Tab reaches real controls and each shows a focus ring (on itself, or on the field or the pill that holds a native input).
                const seen = new Set()
                for (let i = 0; i < 60; i++) {
                  await p.keyboard.press('Tab')
                  const f = await p.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const has = (n) => !!n && (getComputedStyle(n).outlineStyle !== 'none' || getComputedStyle(n).boxShadow !== 'none'); const ring = has(e) || has(e.parentElement) || has(e.parentElement?.parentElement) || [...(e.parentElement?.children ?? [])].some(has); return { id: e.tagName + (e.id ? '#' + e.id : '') + ':' + (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 20), ring } })
                  if (f) { seen.add(f.id); assert.ok(f.ring, `${name}@${w}: ${f.id} shows no focus ring`) }
                }
                assert.ok(seen.size >= 5 || name === '404', `${name}@${w}: Tab reaches ${seen.size} controls`)
                bar.keyboard[`${name}@${w}`] = seen.size
                await p.evaluate(() => scrollTo(0, 0))
                await shoot(p, name, w)
              }
              // States.
              if (w === 390) {
                await p.goto(starter.origin + '/')
                await p.getByRole('button', { name: 'Menu', exact: true }).click()
                await p.waitForFunction(() => document.querySelector('#menu')?.matches(':popover-open'))
                await shoot(p, 'menu-open', w, false)
                await p.keyboard.press('Escape')
                await p.goto(starter.origin + COLLECTION)
                await p.getByRole('button', { name: /^Filter/ }).click()
                await p.waitForFunction(() => document.querySelector('#filters')?.matches(':popover-open'))
                await shoot(p, 'filter-sheet', w, false)
                await p.keyboard.press('Escape')
                await p.getByRole('button', { name: 'Sort' }).click()
                await shoot(p, 'sort-sheet', w, false)
                await p.keyboard.press('Escape')
              } else {
                await p.goto(starter.origin + '/')
                await p.locator('.l1 > .mi', { hasText: 'Kurtas' }).first().hover().catch(() => {})
                await shoot(p, 'menu-panel', w, false)
              }
              await p.goto(starter.origin + PRODUCT)
              await p.getByRole('button', { name: 'Size guide' }).click()
              await shoot(p, 'size-guide', w, false)
              await p.keyboard.press('Escape')
              // The checkout handoff end to end: pick a size, Add, open the drawer, go to checkout: one request to the store's own /cart?l=.
              await p.getByRole('radio', { name: 'S', exact: true }).click()
              await p.getByRole('button', { name: 'Add to bag' }).click()
              const d = p.locator('dialog.bagd[open]')
              await d.waitFor()
              await shoot(p, 'bag-drawer', w, false)
              const sent = p.waitForRequest((r) => /\/cart\?l=/.test(r.url()))
              await p.route(/\/cart\?l=/, (route) => route.fulfill({ status: 200, body: 'checkout', contentType: 'text/plain' }))
              await d.getByRole('button', { name: 'Go to checkout' }).click()
              const url = new URL((await sent).url())
              assert.equal(url.pathname, '/cart', 'the handoff goes to the store’s /cart')
              assert.equal(url.searchParams.get('l'), '00000000-0000-4000-8000-000000000001:1', 'the bag link carries the chosen variant')
              bar.checkout = `${url.origin}${url.pathname}?l=${url.searchParams.get('l')}`
              await p.unroute(/\/cart\?l=/)
              await p.goto(starter.origin + '/bag')
              await p.locator('.bl li').first().waitFor()
              await shoot(p, 'bag-with-line', w)
              await p.evaluate(() => localStorage.clear())
              await p.goto(starter.origin + '/bag')
              await p.getByText('Your bag is empty').waitFor()
              await shoot(p, 'bag-empty', w)
            } finally { await ctx.close() }
          }
          await starter.useFixture(PAUSED)
          for (const [w, mk] of [[390, () => phone(t)], [1280, wideCtx]]) {
            const c = await mk(); const q = await open(c)
            try { await q.goto(starter.origin + '/'); await q.getByText('Orders are paused. Back on 12 Dec.').waitFor(); await shoot(q, 'paused', w, false) } finally { await c.close() }
          }
          await starter.useFixture((path, j) => (/^collections\/kurtas\/page\//.test(path) && j ? { ...j, products: null } : FIXTURE(path, j)))
          for (const [w, mk] of [[390, () => phone(t)], [1280, wideCtx]]) {
            const c = await mk(); const q = await open(c); q.on('pageerror', () => {})
            try { await q.goto(starter.origin + COLLECTION); await q.getByRole('heading', { name: 'This page did not load. Try again.' }).waitFor(); await shoot(q, 'error', w) } finally { await c.close() }
          }
          await starter.useFixture(null)
          record.bar = bar
          writeFileSync(`${dir}index.json`, JSON.stringify({ shots, bar }, null, 2))
          return `${shots.length} screenshots`
        })
      } finally {
        mkdirSync(OUT, { recursive: true })
        writeFileSync(`${OUT}starter-pages.json`, JSON.stringify(record, null, 2))
        await starter?.close()
      }
    })
  },
}
