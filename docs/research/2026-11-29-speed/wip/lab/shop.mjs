// node shop.mjs  -> results-shop.json
import { connect, SHOP, CONSOLE, INIT, sleep, median, save, oneRequest, mark, since, SHOP_DOMAIN, signedIn } from './lab.mjs'
const { db, browser } = await connect()
const ADD = ['/', '/collections/kurtas', '/products/chanderi-kurta-set']
const PAGES = [['Home', '/'], ['Collection', '/collections/kurtas'], ['Product', '/products/chanderi-kurta-set'], ['Bag', '/bag'], ['Checkout', '/checkout']]
const PROFILES = [
  { name: 'desktop 1280, no throttle', ctx: { viewport: { width: 1280, height: 800 } } },
  { name: 'phone 390, 4x CPU, Slow 4G (150ms RTT, 1.6/0.75 Mbps)', mobile: true, cpu: 4, net: { latency: 150, down: 1.6e6 / 8, up: 750e3 / 8 } },
  { name: 'phone 390, 4x CPU, Fast 3G (562ms RTT, 1.6/0.75 Mbps)', mobile: true, cpu: 4, net: { latency: 562.5, down: 1.6e6 / 8, up: 750e3 / 8 } },
]
import { existsSync, readFileSync } from 'node:fs'
const ONLY = process.env.ONLY != null ? +process.env.ONLY : null
const out = ONLY != null && existsSync('results-shop.json') ? JSON.parse(readFileSync('results-shop.json', 'utf8')) : { profiles: {} }
const FILL = async (p, phone) => {
  await p.fill('#phone', phone); await p.fill('#name', 'Lab Shopper'); await p.fill('#pincode', '302001'); await p.fill('#city', 'Jaipur')
  await p.fill('#addressLine', 'B-14, Tilak Marg'); await p.fill('#area', 'C-Scheme'); await p.selectOption('#state', 'Rajasthan')
}
async function tap(page, click, expr, timeout = 30000) {
  await page.evaluate((e) => {
    sessionStorage.setItem('__expr', e); sessionStorage.removeItem('__t0')
    document.addEventListener('click', () => { sessionStorage.setItem('__t0', String(Date.now())) }, { capture: true, once: true })
    window.__startLoop()
  }, expr)
  const m = mark(); const w0 = Date.now()
  await click()
  const end = Date.now() + timeout
  let hit = null
  while (Date.now() < end) { try { hit = await page.evaluate(() => window.__hit2) } catch { hit = null } if (hit != null) break; await sleep(30) }
  const db = await since(m, 300)
  try { await page.evaluate(() => { sessionStorage.removeItem('__expr'); sessionStorage.removeItem('__t0') }) } catch {}
  return { ms: hit, wallMs: Date.now() - w0, db: { total: db.total, data: db.data, auth: db.auth } }
}
async function load(page, url) {
  const m = mark()
  const resp = await page.goto(url, { waitUntil: 'load', timeout: 90000 })
  await sleep(700)
  const t = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0]
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]
    const rs = performance.getEntriesByType('resource')
    const js = rs.filter((r) => r.initiatorType === 'script' || /\.js(\?|$)/.test(r.name))
    return { ttfb: n.responseStart, dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd, htmlEnc: n.encodedBodySize, htmlDec: n.decodedBodySize, fcp: fcp?.startTime ?? null, lcp: window.__lcp, reqs: rs.length + 1, jsEnc: js.reduce((a, r) => a + r.encodedBodySize, 0), jsDec: js.reduce((a, r) => a + r.decodedBodySize, 0), totalEnc: rs.reduce((a, r) => a + r.encodedBodySize, 0) + n.encodedBodySize }
  })
  const d = await since(m, 200)
  return { status: resp?.status(), ...t, db: { total: d.total, data: d.data, auth: d.auth } }
}
let phoneSeq = 0
for (const [pi, prof] of PROFILES.entries()) {
  if (ONLY != null && pi !== ONLY) continue
  const ctxOpts = prof.mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36' } : prof.ctx
  const ctx = await browser.newContext(ctxOpts)
  await ctx.addInitScript(INIT)
  const page = await ctx.newPage(); page.setDefaultTimeout(60000)
  const cdp = await ctx.newCDPSession(page)
  if (prof.cpu) await cdp.send('Emulation.setCPUThrottlingRate', { rate: prof.cpu })
  if (prof.net) { await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: prof.net.latency, downloadThroughput: prof.net.down, uploadThroughput: prof.net.up }) }
  const R = { loads: {}, taps: {}, one: {} }
  out.profiles[prof.name] = R
  const errs = []; page.on('pageerror', (e) => errs.push(e.message))
  // Document loads of the three public pages: hit 1 (first since boot for desktop) then 3 more.
  const reps = prof.mobile ? 3 : 4
  for (const [name, path] of PAGES.slice(0, 3)) {
    R.loads[name] = []
    for (let i = 0; i < reps; i++) { try { R.loads[name].push(await load(page, SHOP + path)) } catch (x) { R.loads[name].push({ err: x.message.split('\n')[0] }) } }
  }
  // Statements/auth for one shop document request (desktop only; no throttling effect on APIRequest)
  if (!prof.mobile) for (const [name, path] of PAGES.slice(0, 3)) {
    R.one[name] = []
    for (let i = 0; i < 2; i++) { const m = mark(); const t0 = performance.now(); const r = await ctx.request.get(`http://localhost:3077${path}`, { headers: { host: `kesar-studio.${SHOP_DOMAIN}` } }); const body = await r.body(); const ms = performance.now() - t0; const d = await since(m, 250); R.one[name].push({ status: r.status(), ms, bytes: body.length, db: d }) }
  }
  // Add to bag
  try {
    await page.goto(SHOP + '/products/chanderi-kurta-set', { waitUntil: 'load' }); await sleep(1500)
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear() }); await page.reload({ waitUntil: 'load' }); await sleep(1500)
    await page.getByRole('button', { name: /^Indigo/ }).first().click(); await page.getByRole('button', { name: 'M', exact: true }).click()
    R.taps['add to bag -> bag drawer open'] = await tap(page, () => page.getByRole('button', { name: /Add to bag|Pre-order/ }).click(), `(() => { const d = document.querySelector('dialog[aria-label="Your bag"][open]'); if (!d) return false; const r = d.getBoundingClientRect(); return r.width > 0 && /Chanderi/.test(d.textContent || '') })()`)
    await sleep(800)
    // Checkout tap (drawer -> /checkout)
    R.taps['Checkout tap -> checkout form visible'] = await tap(page, () => page.getByRole('button', { name: 'Checkout' }).click(), `(() => { const e = document.querySelector('#phone'); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && location.pathname === '/checkout' })()`)
    await sleep(1500)
    await FILL(page, `98${String(7000000 + ++phoneSeq * 37 + Math.floor(Math.random() * 1e5)).padStart(8, '0')}`)
    await sleep(1500)
    R.taps['tap Pay on delivery -> Place-order button reads COD'] = await tap(page, () => page.getByText('Pay on delivery', { exact: true }).click(), `[...document.querySelectorAll('button')].some((b) => /Place order|Pay on delivery ·/.test(b.textContent || '') && b.getAttribute('aria-disabled') !== 'true')`)
    await sleep(800)
    R.taps['Place order tap -> order confirmation (/orders)'] = await tap(page, () => page.getByRole('button', { name: /Place order/ }).click(), `location.pathname === '/orders' && /Keep|ready|Thank|placed/i.test(document.body.textContent || '')`, 60000)
  } catch (x) { R.taps.error = x.message.split('\n')[0] }
  await sleep(2500)
  // Bag + checkout as full document loads: needs a bag again (localStorage persists in this context only until order placed)
  try {
    await page.goto(SHOP + '/products/chanderi-kurta-set', { waitUntil: 'load' }); await sleep(1200)
    await page.getByRole('button', { name: /^Indigo/ }).first().click(); await page.getByRole('button', { name: 'M', exact: true }).click()
    await page.getByRole('button', { name: /Add to bag|Pre-order/ }).click(); await page.locator('dialog[open]').first().waitFor(); await sleep(800)
    for (const [name, path] of PAGES.slice(3)) {
      R.loads[name] = []
      for (let i = 0; i < reps; i++) { try { R.loads[name].push(await load(page, SHOP + path)) } catch (x) { R.loads[name].push({ err: x.message.split('\n')[0] }) } }
    }
  } catch (x) { R.taps.error2 = x.message.split('\n')[0] }
  R.pageErrors = errs
  save('results-shop', out)
  await ctx.close()
}
await browser.close(); await db.end(); console.log('shop done'); process.exit(0)
