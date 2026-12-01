// =============================================================================
// FILE: e2e/speed/run.mjs — `npm run speed [-- --no-build | --plain-build] [--quick] [--only=pages,clicks,actions,shop] [--write-pins]`
//
// The speed plan's measuring tool (0·6, from the lab lane's scripts; method in docs/research/2026-11-29-speed/lab.md).
// Boots the e2e stack on its own Postgres (E2E_PORT_OFFSET honoured; the log is read from that server's data directory, so
// it never uses E2E_ADMIN_URL), loads the scaled dataset (e2e/fixtures/speed-scale.sql: 5,000 orders, 600 products, 60 other
// shops), turns on log_statement=all and measures:
//   pages    every main Console, Admin and partner page as one document request: statements, tenant transactions, Auth-server
//            calls, server time, and where the time went (e2e/.out/speed-breakdown.json, read by Admin › Speed);
//   clicks   the same pages by a click in the app: click → first visible change, click → content ([data-page-ready]);
//   actions  order confirm, a settings save, an Admin notice, a partner billing save: click → toast, statements, tx, auth;
//   shop     390 px, 4× CPU, Slow 4G: LCP, add to bag (frrata:add-to-bag), checkout tap, pay (frrata:pay).
// Writes e2e/.out/speed.json and prints a table, then runs `check:speed` (scripts/check-speed.mjs): the DETERMINISTIC numbers
// (statements, transactions, Auth calls per page and per action) against scripts/speed-pins.json. Times are reported only.
// `--write-pins` writes the pins from this run (the first run on a branch, or after a change meant to lower or move them).
// =============================================================================
import { execSync } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
// The log lives in the stack's own Postgres: never the CI service database.
delete process.env.E2E_ADMIN_URL
const { up, down } = await import('../stack.mjs')
const lib = await import('../lib.mjs')
const { RZP_KEYS, OUT, CONSOLE, SHOP, SHOP_DOMAIN, PORTS, USERS, EKCODE, OWN_DOMAIN, PORT_OFFSET, playwright, signedIn, partnerOn, useStackDb, FAKE_CHECKOUT } = lib
const { covered, PG_DIR, PG_SETTINGS, sleep, median, r1, mark, since, authReset, breakdown, parse, statementsOf, CLICK_INIT, clickMeasure } = await import('./lib.mjs')
const { compare } = await import('../../scripts/check-speed.mjs')

const args = process.argv.slice(2)
const flag = (k) => args.includes(k)
const only = (args.find((a) => a.startsWith('--only='))?.split('=')[1] ?? 'pages,clicks,actions,shop').split(',')
const quick = flag('--quick')
const want = (k) => only.includes(k) && !(quick && ['clicks', 'shop'].includes(k))
const KESAR = 'd7342b03-4f9e-45db-b5e0-3760967cb3c7'
const ROOT = new URL('../../', import.meta.url).pathname
const REPS = 3

const PAGES = {
  console: [
    ['Home', '/console', '/console/orders'], ['Orders', '/console/orders'], ['Order', { pick: ['/console/orders', /^\/console\/orders\/\d+$/] }, '/console/orders'],
    ['Products', '/console/products'], ['Product', { pick: ['/console/products', /^\/console\/products\/(?!new$|import$|photos$|tax$)[a-z0-9-]+$/] }, '/console/products'],
    ['Customers', '/console/customers'], ['Notices', '/console/notices'], ['Communication', '/console/apps/communication', '/console/apps'], ['Analytics', '/console/analytics'],
    ['Offers', '/console/offers'], ['Settings', '/console/settings'], ['Apps', '/console/apps'], ['Content', '/console/content'], ['Brand', '/console/brand'],
    ['Look', '/console/look'], ['Look customizer', '/console/look/customize', '/console/look'], ['Collections', '/console/collections'], ['Activity', '/console/activity'],
  ],
  admin: [
    ['Today', '/admin', '/admin/merchants'], ['Merchants', '/admin/merchants'], ['Merchant', `/admin/merchants/${KESAR}`, '/admin/merchants'], ['Plans', '/admin/plans'],
    ['Billing', '/admin/billing'], ['Activity', '/admin/activity'], ['Trials', '/admin/trials'], ['Partners', '/admin/partners'],
  ],
  partner: [
    ['Clients', '/partner', '/partner/details'], ['Client', { link: true }, '/partner'], ['Details', '/partner/details'], ['Team', '/partner/team'], ['Credits', '/partner/credits'], ['Developer', '/partner/developer'],
  ],
}
const WHO = { console: 'owner', admin: 'frata', partner: 'partner' }
const HOME = { console: '/console', admin: '/admin', partner: '/partner' }

const out = { meta: {}, pages: {}, clicks: {}, actions: {}, shop: {} }
const log = (...a) => console.log(...a)
let commit = 'unknown'; try { commit = execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim() } catch {}

mkdirSync(OUT, { recursive: true })
const t00 = Date.now()
// --plain-build: `next build` without the postbuild gates (a number measured on a build the size gates refuse is still a number).
if (flag('--plain-build')) {
  const { META } = lib
  execSync('npx next build', { cwd: ROOT, stdio: 'inherit', env: { ...process.env, NEXT_PUBLIC_SHOP_DOMAIN: SHOP_DOMAIN, NEXT_PUBLIC_CONSOLE_HOST: 'localhost', NEXT_PUBLIC_SUPABASE_URL: `http://localhost:${PORTS.auth}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-anon',
    NEXT_PUBLIC_META_APP_ID: META.appId, NEXT_PUBLIC_WA_CONFIG_ID: META.configId, NEXT_PUBLIC_EKCODE_HOST: EKCODE.host, NEXT_PUBLIC_API_HOST: 'api.localhost' } })
}
const stack = await up({ build: !flag('--no-build') && !flag('--plain-build') })
const { db } = stack
useStackDb(db)
const browser = await playwright.chromium.launch({ args: [`--host-resolver-rules=MAP *.${SHOP_DOMAIN} 127.0.0.1:${PORTS.app}, MAP ${OWN_DOMAIN} 127.0.0.1:${PORTS.app}, MAP www.${OWN_DOMAIN} 127.0.0.1:${PORTS.app}, MAP ${EKCODE.host} 127.0.0.1:${PORTS.app}`] })
try {
  // ---- the dataset, then the log -------------------------------------------------------------------------------
  execSync(`psql "${stack.adminUrl}" -q -v ON_ERROR_STOP=1 -f ${ROOT}e2e/fixtures/speed-scale.sql`, { stdio: 'inherit' })
  await db.unsafe('analyze')
  for (const [k, v] of Object.entries(PG_SETTINGS)) await db.unsafe(`alter system set ${k} = '${v}'`)
  await db.unsafe('select pg_reload_conf()')
  await sleep(500)
  const [counts] = await db`select (select count(*)::int from orders) orders, (select count(*)::int from products) products, (select count(*)::int from variants) variants, (select count(*)::int from tenants) tenants`
  out.meta = { commit, date: new Date().toISOString(), offset: PORT_OFFSET, dataset: counts, reps: REPS, quick }
  log(`stack up in ${Math.round((Date.now() - t00) / 1000)} s; dataset`, counts)

  // Warm every console's cached state the way a deployed instance would be: the first request after boot is not a page's cost.
  const P = USERS.partner
  await db`insert into auth.users (id, email, email_confirmed_at) values (${P.id}, ${P.email}, now()) on conflict (id) do nothing`
  await partnerOn(db, KESAR, P)
  const [plink] = await db`select id from partner_links where tenant_id = ${KESAR} and removed_at is null`

  const ctxs = {}
  for (const [surface, who] of Object.entries(WHO)) {
    ctxs[surface] = await signedIn(browser, who, { viewport: { width: 1280, height: 800 } })
    // The shell's own perf report (/api/perf) lands whenever the tab says so: its statements are not the page's, and a window that catches one is not the same number twice.
    await ctxs[surface].route('**/api/perf', (r) => r.abort())
  }

  // Resolve the pages whose path is picked from a list (an order, a product) or made by the run (a partner's client).
  const entries = []
  for (const [surface, list] of Object.entries(PAGES)) for (const [name, spec, from] of list) {
    let path = spec
    if (typeof spec === 'object' && spec.pick) {
      const p = await ctxs[surface].newPage(); await p.goto(CONSOLE + spec.pick[0], { waitUntil: 'load' })
      path = (await p.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')))).find((h) => spec.pick[1].test(h)); await p.close()
    } else if (typeof spec === 'object' && spec.link) path = `/partner/clients/${plink.id}`
    if (!path) throw new Error(`no link found for ${surface}/${name}`)
    entries.push({ key: `${surface}/${name}`, surface, name, path, from: from ?? HOME[surface] })
  }

  // ---- pages: one document request each, warm, three times ---------------------------------------------------------
  if (want('pages')) {
    const breakdowns = {}
    for (const e of entries) {
      const ctx = ctxs[e.surface]
      const r0 = await ctx.request.get(CONSOLE + e.path, { maxRedirects: 0 }); await r0.body(); await sleep(300)
      const runs = []
      for (let i = 0; i < REPS; i++) {
        await authReset()
        const m = mark(); const t0 = Date.now()
        const r = await ctx.request.get(CONSOLE + e.path, { maxRedirects: 0 }); const body = await r.body(); const t1 = Date.now()
        const w = await since(m, 300)
        runs.push({ status: r.status(), bytes: body.length, ms: t1 - t0, repeated: w.repeated, stmts: w.stmts, tx: w.tx, auth: w.auth, authByPath: w.authByPath, parts: breakdown(t0, t1, w) })
      }
      const mid = [...runs].sort((a, b) => a.ms - b.ms)[Math.floor((REPS - 1) / 2)]
      const same = (k) => runs.every((x) => x[k] === runs[0][k])
      out.pages[e.key] = { path: e.path.replace(/\/[0-9a-f-]{36}$/, '/:id'), status: mid.status, bytes: mid.bytes, ms: mid.ms, repeated: Math.max(...runs.map((x) => x.repeated)), stmts: Math.max(...runs.map((x) => x.stmts)), tx: Math.max(...runs.map((x) => x.tx)), auth: Math.max(...runs.map((x) => x.auth)), authByPath: mid.authByPath, stable: same('stmts') && same('tx') && same('auth'), runs: runs.map((x) => [x.stmts, x.tx, x.auth, x.ms]) }
      breakdowns[e.key] = mid.parts
      log(`page  ${e.key.padEnd(24)} ${mid.status} stmts ${String(out.pages[e.key].stmts).padStart(3)} tx ${String(out.pages[e.key].tx).padStart(2)} auth ${out.pages[e.key].auth} ${String(mid.ms).padStart(4)} ms${out.pages[e.key].stable ? '' : '  (varies: ' + runs.map((x) => x.stmts).join('/') + ')'}`)
    }
    // docs/research/2026-11-29-speed/lab-pages.json: what Admin › Speed's panel reads (src/lib/admin/speed-extra.ts, `labPages`).
    // parts (ms): auth = request → first statement (routing, the sign-in check); access = the reads, before the page's own transactions, that check the person's
    // right to be here; connect = the first connection a request had to open; database = the page's own transactions (time covered, parallel ones counted once); render =
    // app time between transactions plus last statement → answer. firstLoadKb = the page's first-load script, gzipped.
    {
      const { appBudgetRows } = await import('../../scripts/lib/app-budget.mjs')
      const { readFileSync } = await import('node:fs'); const { gzipSync } = await import('node:zlib')
      const build = JSON.parse(readFileSync(`${ROOT}.next/app-build-manifest.json`, 'utf8')).pages ?? {}
      const kb = new Map(appBudgetRows(build, (f) => gzipSync(readFileSync(`${ROOT}.next/${f}`)).length).map((r) => [r.page.replace(/\/\([a-z]+\)/g, '').replace(/\/page$/, '') || '/', r]))
      const routeOf = (path) => path.replace(/^\/console\/orders\/\d+$/, '/console/orders/[number]').replace(/^\/console\/products\/(?!new$|import$|photos$|tax$)[a-z0-9-]+$/, '/console/products/[handle]')
        .replace(/^\/admin\/merchants\/[0-9a-f-]{36}$/, '/admin/merchants/[id]').replace(/^\/partner\/clients\/[0-9a-f-]{36}$/, '/partner/clients/[link]')
            const lab = { ran: out.meta.date, pages: {} }
      for (const e of entries) {
        const b = breakdowns[e.key], pg = out.pages[e.key], row = kb.get(routeOf(e.path))
        if (!b || !pg || !row) continue
        lab.pages[`${e.surface}:${routeOf(e.path)}`] = {
          parts: { auth: b.pre, access: covered(b.tx.filter((t) => t.kind === 'access')), connect: 0, database: covered(b.tx.filter((t) => t.kind !== 'access')), render: b.between + b.tail },
          statements: pg.stmts, repeated: pg.repeated, transactions: pg.tx, firstLoadKb: Math.round(row.kb * 10) / 10, budgetKb: row.limit,
        }
      }
      writeFileSync(`${ROOT}docs/research/2026-11-29-speed/lab-pages.json`, JSON.stringify(lab, null, 1) + '\n')
    }
    writeFileSync(`${OUT}speed-breakdown.json`, JSON.stringify({ generated: out.meta.date, commit, dataset: counts, note: 'ms from the request sent. pre = request → first statement (routing, sign-in check, first connection); tx[] = each transaction (kind access | admin | data, role, atMs from the request, ms, statements); between = app time between transactions (render, other work); tail = last statement → answer complete.', pages: breakdowns }, null, 1))
  }

  // ---- clicks: in-app navigation ---------------------------------------------------------------------------------
  if (want('clicks')) {
    for (const surface of Object.keys(PAGES)) {
      let page
      const fresh = async () => { await page?.close().catch(() => {}); page = await ctxs[surface].newPage(); page.setDefaultTimeout(20000) }
      await ctxs[surface].addInitScript(CLICK_INIT)
      await fresh()
      for (const e of entries.filter((x) => x.surface === surface)) {
        const reps = []
        for (let i = 0; i < REPS; i++) {
          try {
            await page.goto(CONSOLE + e.from, { waitUntil: 'load' }); await sleep(1500)
            const link = page.locator(`a[href="${e.path}"]:visible`).first()
            // Not every page has a sidebar link in this shop (Brand: the sidebar shows Look); that is "not a click", not a failure.
            if (!(await link.count())) { reps.push({ err: `no link to ${e.path} on ${e.from}`, skip: true }); break }
            reps.push(await clickMeasure(page, () => link.click()))
          } catch (x) { reps.push({ err: String(x.message).split('\n')[0] }); if (/crash|closed/i.test(x.message)) await fresh() }
        }
        const ok = reps.filter((x) => !x.err)
        if (reps[0]?.skip) { out.clicks[e.key] = { skipped: reps[0].err }; log(`click ${e.key.padEnd(24)} skipped (${reps[0].err})`); continue }
        out.clicks[e.key] = ok.length ? { firstVisibleMs: r1(median(ok.map((x) => x.firstVisibleMs))), contentMs: r1(median(ok.map((x) => x.contentMs))), stmts: median(ok.map((x) => x.stmts)), tx: median(ok.map((x) => x.tx)), auth: median(ok.map((x) => x.auth)), reps: ok.length } : { err: reps[0]?.err }
        log(`click ${e.key.padEnd(24)} ${ok.length ? `first ${out.clicks[e.key].firstVisibleMs} ms · content ${out.clicks[e.key].contentMs} ms` : reps[0]?.err}`)
      }
      await page.close().catch(() => {})
    }
  }

  // ---- actions ------------------------------------------------------------------------------------------------------
  if (want('actions')) {
    const ARM = `window.__armToast = () => { const T = window.__toast = { t0: null, hit: null }; document.addEventListener('click', () => { T.t0 = performance.now(); T.hit = null }, true)
      const loop = () => { if (T.t0 != null && T.hit == null) { const t = document.querySelector('[data-toast]'); if (t) T.hit = performance.now() - T.t0 } requestAnimationFrame(loop) }; requestAnimationFrame(loop) }`
    const run = async (name, page, prep, click) => {
      const reps = []
      for (let i = 0; i < REPS; i++) {
        try {
          await prep(i)
          await page.evaluate(() => { document.querySelectorAll('[data-toast]').forEach((e) => e.remove()); window.__armToast() })
          await authReset()
          const m = mark()
          await click(i)
          const end = Date.now() + 15000; let T
          while (Date.now() < end) { T = await page.evaluate(() => window.__toast); if (T.hit != null) break; await sleep(25) }
          const w = await since(m, 1500)   // long enough for the action's own after-work; a late tail would land in the next window
          reps.push({ ms: T.hit, stmts: w.stmts, tx: w.tx, auth: w.auth, list: w.data.map((d) => d.sql.slice(0, 110)) })
        } catch (x) { reps.push({ err: String(x.message).split('\n')[0] }) }
      }
      const ok = reps.filter((x) => !x.err)
      const same = (k) => ok.every((x) => x[k] === ok[0][k])
      out.actions[name] = ok.length ? { errs: reps.filter((x) => x.err).map((x) => x.err), ms: r1(median(ok.map((x) => x.ms))), stmts: Math.max(...ok.map((x) => x.stmts)), tx: Math.max(...ok.map((x) => x.tx)), auth: Math.max(...ok.map((x) => x.auth)), stable: same('stmts') && same('tx') && same('auth'), runs: ok.map((x) => [x.stmts, x.tx, x.auth, r1(x.ms)]), lists: same('stmts') ? undefined : ok.map((x) => x.list) } : { err: reps[0]?.err }
      log(`action ${name.padEnd(34)} ${reps.some((x) => x.err) ? '[' + reps.filter((x) => x.err).length + ' rep(s) failed: ' + reps.find((x) => x.err).err + '] ' : ''}${ok.length ? `${out.actions[name].ms} ms · stmts ${out.actions[name].stmts} tx ${out.actions[name].tx} auth ${out.actions[name].auth}${out.actions[name].stable ? '' : '  (varies)'}` : reps[0]?.err}`)
    }
    const mk = async (surface) => { const p = await ctxs[surface].newPage(); p.setDefaultTimeout(15000); await p.addInitScript(ARM); return p }
    {
      const p = await mk('console')
      const nums = (await db`select number from orders where tenant_id = ${KESAR} and payment_method = 'cod' and confirmed_at is null and cancelled_at is null and shipped_at is null and number >= 5000 order by number limit 6`).map((r) => r.number)
      await run('console: confirm an order', p, async (i) => { await p.goto(`${CONSOLE}/console/orders/${nums[i]}`, { waitUntil: 'load' }); await sleep(1200) }, async () => {
        await p.getByRole('button', { name: 'Confirm', exact: true }).first().click()
        const d = p.getByRole('dialog').filter({ hasText: /Confirm/ })
        if (await d.first().waitFor({ timeout: 700 }).then(() => true, () => false)) await d.getByRole('button', { name: /^Confirm/ }).last().click()
      })
      const spot = '/console/settings/store'
      await run('console: a settings save', p, async () => { await p.goto(CONSOLE + spot, { waitUntil: 'load' }); await sleep(900) }, async (i) => {
        const f = p.locator('#content input[type=text], #content textarea, main input[type=text], main textarea').first()
        await f.click(); await f.press('End'); await f.pressSequentially(i % 2 ? 'x' : 'y')
        const save = p.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: /^Save/ })
        if (await save.count()) await save.first().click(); else await p.keyboard.press('Control+s')
      })
    }
    {
      const p = await mk('admin')
      await run('admin: send a notice to one store', p, async () => {
        await p.goto(CONSOLE + '/admin/notices', { waitUntil: 'load' }); await sleep(900); await p.getByRole('button', { name: 'New notice' }).click()
        const d = p.getByRole('dialog'); await d.waitFor(); await d.locator('select[name=audience]').selectOption('shop'); await d.locator('input[name=tenantId]').fill(KESAR)
        await d.locator('input[name=title]').fill('Speed run'); await d.locator('input[name=email]').uncheck()
      }, async () => { await p.getByRole('dialog').getByRole('button', { name: 'Send notice' }).click() })
    }
    {
      const p = await mk('partner')
      await run('partner: save a client’s billing', p, async (i) => {
        await p.goto(`${CONSOLE}/partner/clients/${plink.id}`, { waitUntil: 'load' }); await sleep(900); await p.getByRole('button', { name: /(Set|Change) billing/ }).click()
        const d = p.getByRole('dialog'); await d.waitFor(); await d.getByLabel('Amount a month (₹)').fill(String(12000 + i))
      }, async () => { await p.getByRole('dialog').getByRole('button', { name: 'Save billing' }).click() })
    }
  }

  // ---- the shop: 390 px, 4× CPU, Slow 4G ----------------------------------------------------------------------------
  if (want('shop')) {
    // Online payment on: the shop's own Razorpay keys, connected through the Console as an owner does (the fake Razorpay accepts them).
    { const c = await ctxs.console.newPage(); await c.goto(CONSOLE + '/console/settings/online-payments'); await c.fill('#key-id', RZP_KEYS.id); await c.fill('#key-secret', RZP_KEYS.secret)
      await c.getByRole('button', { name: 'Test and connect' }).click(); await c.locator('code', { hasText: '/api/webhooks/razorpay/' }).waitFor(); await c.close()
      await db`update payment_keys set webhook_seen_at = now()` /* the shop's first signed webhook, seeded: online payment is offered once Razorpay has called */ }
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36' })
    await ctx.addInitScript(CLICK_INIT)
    await ctx.route('https://checkout.razorpay.com/v1/checkout.js', (r) => r.fulfill({ contentType: 'application/javascript', body: FAKE_CHECKOUT }))
    const page = await ctx.newPage(); page.setDefaultTimeout(60000)
    const errs = []; page.on('pageerror', (e) => errs.push(e.message))
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 })
    const S = out.shop = { profile: '390 px, 4× CPU, Slow 4G (150 ms RTT, 1.6/0.75 Mbps)', lcp: {}, taps: {} }
    for (const [name, path] of [['Home', '/'], ['Collection', '/collections/kurtas'], ['Product', '/products/chanderi-kurta-set']]) {
      const lcps = []
      for (let i = 0; i < REPS + 1; i++) {
        await page.goto(SHOP + path, { waitUntil: 'load', timeout: 90000 }); await sleep(700)
        if (i) lcps.push(await page.evaluate(() => window.__lcp))   // the first load only warms the shop's cache
      }
      S.lcp[name] = r1(median(lcps)); log(`shop  LCP ${name.padEnd(11)} ${S.lcp[name]} ms`)
    }
    // A tap, timed from the click in the page (the page may navigate: the expression is re-armed from session storage).
    const tap = async (label, click, expr, timeout = 30000) => {
      await page.evaluate((e) => {
        sessionStorage.setItem('__expr', e); sessionStorage.removeItem('__t0')
        document.addEventListener('click', () => { sessionStorage.setItem('__t0', String(Date.now())) }, { capture: true, once: true })
        window.__startLoop()
      }, expr)
      await click()
      const end = Date.now() + timeout; let hit = null
      while (Date.now() < end) { try { hit = await page.evaluate(() => window.__hit) } catch { hit = null } if (hit != null) break; await sleep(30) }
      S.taps[label] = hit; log(`shop  tap ${label.padEnd(34)} ${hit} ms`)
    }
    try {
      await page.goto(SHOP + '/products/chanderi-kurta-set', { waitUntil: 'load' }); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() }); await page.reload({ waitUntil: 'load' }); await sleep(1500)
      await page.getByRole('button', { name: /^Indigo/ }).first().click(); await page.getByRole('button', { name: 'M', exact: true }).click()
      await page.getByRole('button', { name: /Add to bag|Pre-order/ }).click()
      await page.waitForFunction(() => performance.getEntriesByName('frrata:add-to-bag', 'measure').length > 0)
      S.taps['add to bag (frrata:add-to-bag)'] = r1(await page.evaluate(() => performance.getEntriesByName('frrata:add-to-bag', 'measure').at(-1).duration)); log(`shop  add to bag (frrata:add-to-bag)   ${S.taps['add to bag (frrata:add-to-bag)']} ms`)
      await sleep(800)
      await page.locator('dialog[open]').first().waitFor(); await tap('checkout tap → form visible', () => page.locator('dialog[open]').getByRole('button', { name: 'Checkout' }).click(), `(() => { const e = document.querySelector('#phone'); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && location.pathname === '/checkout' })()`)
      await sleep(1500)
      await page.fill('#phone', '9829043210'); await page.fill('#name', 'Speed Shopper'); await page.fill('#pincode', '302001'); await page.fill('#city', 'Jaipur')
      await page.fill('#addressLine', 'B-14, Tilak Marg'); await page.fill('#area', 'C-Scheme'); await page.selectOption('#state', 'Rajasthan'); await sleep(1500)
      await page.evaluate(() => { window.__rzpMode = 'frame' })
      await page.getByText('Pay online', { exact: true }).click(); await sleep(500)
      await page.getByRole('button', { name: /^Pay · / }).click()
      await page.waitForFunction(() => performance.getEntriesByName('frrata:pay', 'measure').length > 0)
      S.taps['pay (frrata:pay)'] = r1(await page.evaluate(() => performance.getEntriesByName('frrata:pay', 'measure').at(-1).duration)); log(`shop  pay (frrata:pay)                  ${S.taps['pay (frrata:pay)']} ms`)
    } catch (x) { S.error = String(x.message).split('\n')[0]; log('shop  ERROR', S.error); log('shop  page says', JSON.stringify(((await page.innerText('body').catch(() => '')).match(/[^\n]*(Pay|pay)[^\n]*/g) ?? []).slice(0, 8))); await page.screenshot({ path: `${OUT}speed-shop-error.png`, fullPage: true }).catch(() => {}) }
    S.pageErrors = errs
    await ctx.close()
  }
} finally {
  await browser.close().catch(() => {})
  await down(stack.db, stack.adb)
  try { execSync(`su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D ${PG_DIR}/data stop -m fast"`, { stdio: 'ignore' }) } catch {}
}

writeFileSync(`${OUT}speed.json`, JSON.stringify(out, null, 1))
// ---- the readable table ---------------------------------------------------------------------------------------------
const pad = (s, n) => String(s ?? '').padEnd(n)
const num = (s, n) => String(s ?? '').padStart(n)
const lines = [`\nSPEED — ${out.meta.commit} · ${out.meta.dataset?.orders} orders, ${out.meta.dataset?.products} products, ${out.meta.dataset?.tenants} shops · ${out.meta.date}`]
if (Object.keys(out.pages).length) {
  lines.push('\nPAGES (one document request, warm)', `${pad('page', 26)}${num('stmts', 6)}${num('tx', 4)}${num('auth', 5)}${num('server ms', 10)}${num('click→1st', 11)}${num('click→content', 15)}`)
  for (const [k, p] of Object.entries(out.pages)) lines.push(`${pad(k, 26)}${num(p.stmts, 6)}${num(p.tx, 4)}${num(p.auth, 5)}${num(p.ms, 10)}${num(out.clicks[k]?.firstVisibleMs ?? '', 11)}${num(out.clicks[k]?.contentMs ?? '', 15)}${p.stable ? '' : '  varies'}`)
}
if (Object.keys(out.actions).length) {
  lines.push('\nACTIONS', `${pad('action', 38)}${num('click→toast', 12)}${num('stmts', 6)}${num('tx', 4)}${num('auth', 5)}`)
  for (const [k, a] of Object.entries(out.actions)) lines.push(a.err ? `${pad(k, 38)}  ${a.err}` : `${pad(k, 38)}${num(a.ms, 12)}${num(a.stmts, 6)}${num(a.tx, 4)}${num(a.auth, 5)}${a.stable ? '' : '  varies'}`)
}
if (out.shop.lcp) {
  lines.push(`\nSHOP — ${out.shop.profile}`, ...Object.entries(out.shop.lcp).map(([k, v]) => `  LCP ${pad(k, 11)} ${v} ms`), ...Object.entries(out.shop.taps).map(([k, v]) => `  ${pad(k, 36)} ${v} ms`))
  if (out.shop.error) lines.push(`  ERROR: ${out.shop.error}`)
}
console.log(lines.join('\n'))
log('\nWrote e2e/.out/speed.json' + (out.pages && Object.keys(out.pages).length ? ' and e2e/.out/speed-breakdown.json' : ''))

if (flag('--write-pins')) {
  const { writePins } = await import('../../scripts/check-speed.mjs')
  writePins(out); log('Wrote scripts/speed-pins.json from this run.')
}
const { loadPins } = await import('../../scripts/check-speed.mjs')
const verdict = compare(out, loadPins())
console.log(verdict.lines.join('\n'))
process.exit(verdict.failed ? 1 : 0)
