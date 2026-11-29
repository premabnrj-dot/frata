// Shared helpers for the latency lab. Reads nothing under the repo except through imports of e2e/lib.mjs.
import { readFileSync, statSync, openSync, readSync, closeSync, writeFileSync, existsSync } from 'node:fs'
import { adminSql, useStackDb, playwright, SHOP_DOMAIN, PORTS, CONSOLE, SHOP, USERS, signedIn, partnerOn, OWN_DOMAIN, EKCODE } from '/home/user/frata/e2e/lib.mjs'
export { SHOP_DOMAIN, PORTS, CONSOLE, SHOP, USERS, signedIn, partnerOn, adminSql, playwright }

export const LAB = '/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad/lab'
export const PGLOG = '/var/tmp/frata-e2e/log'
export const AUTHLOG = `${LAB}/auth-requests.log`
export const KESAR = 'd7342b03-4f9e-45db-b5e0-3760967cb3c7'
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const median = (xs) => { const a = xs.filter((x) => x != null && !Number.isNaN(x)).sort((p, q) => p - q); return a.length ? a[Math.floor((a.length - 1) / 2)] : null }
export const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10)

export async function connect() {
  const ready = JSON.parse(readFileSync(`${LAB}/ready`, 'utf8'))
  const db = adminSql(ready.adminUrl); useStackDb(db)
  const browser = await playwright.chromium.launch({ args: [`--host-resolver-rules=MAP *.${SHOP_DOMAIN} 127.0.0.1:${PORTS.app}, MAP ${OWN_DOMAIN} 127.0.0.1:${PORTS.app}, MAP www.${OWN_DOMAIN} 127.0.0.1:${PORTS.app}, MAP ${EKCODE.host} 127.0.0.1:${PORTS.app}`] })
  return { ready, db, browser }
}

// ---- Postgres + auth log windows -------------------------------------------------------------
const size = (f) => { try { return statSync(f).size } catch { return 0 } }
export const mark = () => ({ pg: size(PGLOG), auth: size(AUTHLOG) })
function slice(f, from, to) { const n = to - from; if (n <= 0) return ''; const b = Buffer.alloc(n); const fd = openSync(f, 'r'); readSync(fd, b, 0, n, from); closeSync(fd); return b.toString('utf8') }
const CTRL = /^(begin|commit|rollback|set |reset|select set_config|discard|deallocate|savepoint|release)/i
export const normalize = (q) => q.replace(/'[^']*'/g, '?').replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/g, '?').replace(/\b\d+\b/g, '?').replace(/\s+/g, ' ').slice(0, 160)
export async function since(m, settle = 250) {
  await sleep(settle)
  const e = mark()
  const lines = slice(PGLOG, m.pg, e.pg).split('\n')
  const stmts = []
  for (const l of lines) { const x = /LOG:  (?:statement|execute [^:]*): (.*)$/.exec(l); if (x) stmts.push(x[1]) }
  const data = stmts.filter((s) => !CTRL.test(s))
  const norm = new Map(); for (const s of data) { const k = normalize(s); norm.set(k, (norm.get(k) ?? 0) + 1) }
  const dups = [...norm.entries()].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1])
  const authLines = slice(AUTHLOG, m.auth, e.auth).split('\n').filter(Boolean)
  return { total: stmts.length, data: data.length, ctrl: stmts.length - data.length, distinct: norm.size, dupExtra: dups.reduce((a, [, n]) => a + n - 1, 0), dups: dups.slice(0, 5), auth: authLines.length, authUrls: authLines.map((l) => l.split(' ').slice(1).join(' ')) }
}

// ---- in-page instrumentation ------------------------------------------------------------------
export const INIT = `
window.__arm = (opts) => {
  opts = opts || {}
  const m = window.__m = { t0: null, url: null, fb: null, cc: null, h1: null, h1text: null }
  const from = location.pathname + location.search
  const prevH = document.querySelector('h1')
  const content = () => document.getElementById('content') || document.querySelector('main')
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05 }
  const check = () => {
    if (m.t0 == null) return
    const now = performance.now() - m.t0
    if (m.url == null && location.pathname + location.search !== from) m.url = now
    const c = content()
    if (m.fb == null && ((c && c.getAttribute('aria-busy') === 'true') || document.querySelector('.animate-nav-run'))) m.fb = now
    if (m.h1 == null && m.url != null) { const hs = [...document.querySelectorAll('h1')]; const h = hs.find((x) => x !== prevH && x.isConnected && (x.textContent || '').trim() && vis(x)); if (h) { m.h1 = now; m.h1text = (h.textContent || '').trim().slice(0, 60) } }
  }
  new MutationObserver((recs) => { if (m.t0 == null) return; const c = content(); if (m.cc == null && c && recs.some((r) => r.type === 'childList' && c.contains(r.target) && !(r.target.closest && r.target.closest('[aria-hidden="true"]')))) m.cc = performance.now() - m.t0; check() }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
  document.addEventListener('click', () => { if (m.t0 == null) { m.t0 = performance.now(); check() } }, true)
  const loop = () => { check(); requestAnimationFrame(loop) }; requestAnimationFrame(loop)
}
window.__startLoop = () => { try { const e = sessionStorage.getItem('__expr'); if (!e) return; const f = new Function('return (' + e + ')'); window.__hit2 = null; const gen = window.__gen = (window.__gen || 0) + 1; const loop = () => { if (window.__gen !== gen) return; const t0 = +sessionStorage.getItem('__t0'); if (t0 && window.__hit2 == null) { try { if (f()) window.__hit2 = Date.now() - t0 } catch {} } requestAnimationFrame(loop) }; requestAnimationFrame(loop) } catch {} }
window.__startLoop()
window.__lcp = null
try { new PerformanceObserver((l) => { const e = l.getEntries(); window.__lcp = e[e.length - 1].startTime }).observe({ type: 'largest-contentful-paint', buffered: true }) } catch {}
`

export function watchRsc(page) {
  const rows = []
  page.on('response', (resp) => {
    const u = resp.url()
    if (!/[?&]_rsc=/.test(u)) return
    const req = resp.request()
    const h = req.headers()
    const p = (async () => {
      let dec = null; try { dec = (await resp.body()).length } catch {}
      let enc = null; try { enc = (await req.sizes()).responseBodySize } catch {}
      const t = req.timing()
      rows.push({ path: new URL(u).pathname, prefetch: !!h['next-router-prefetch'], status: resp.status(), dec, enc, waitMs: t.responseStart >= 0 ? t.responseStart : null, totalMs: t.responseEnd >= 0 ? t.responseEnd : null })
    })()
    page.__pending = (page.__pending ?? []).concat(p)
  })
  return { rows, async flush() { await Promise.allSettled(page.__pending ?? []); page.__pending = [] }, clear() { rows.length = 0 } }
}

/** One click navigation measurement. `click` is an async fn that performs the click. */
export async function clickMeasure(page, rsc, click, { timeout = 15000 } = {}) {
  rsc.clear()
  await page.evaluate(() => window.__arm())
  const m = mark()
  await click()
  const end = Date.now() + timeout
  let r
  while (Date.now() < end) { r = await page.evaluate(() => window.__m); if (r.h1 != null) break; await sleep(25) }
  const db = await since(m, 350)
  await rsc.flush()
  r = await page.evaluate(() => window.__m)
  const nav = rsc.rows.filter((x) => !x.prefetch)
  const pre = rsc.rows.filter((x) => x.prefetch)
  const visual = [r.fb, r.cc, r.url].filter((x) => x != null)
  return { url: r.url, fb: r.fb, cc: r.cc, visual: visual.length ? Math.min(...visual) : null, h1: r.h1, h1text: r.h1text, rsc: nav.map((x) => ({ dec: x.dec, enc: x.enc, wait: x.waitMs, total: x.totalMs })), prefetchRsc: pre.length, prefetchBytes: pre.reduce((a, x) => a + (x.dec ?? 0), 0), db }
}

export async function fullLoad(page, url) {
  const m = mark()
  const resp = await page.goto(url, { waitUntil: 'load', timeout: 60000 })
  await sleep(500)
  const t = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0]
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]
    return { ttfb: n.responseStart, dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd, enc: n.encodedBodySize, dec: n.decodedBodySize, fcp: fcp?.startTime ?? null, lcp: window.__lcp }
  })
  const db = await since(m, 300)
  return { status: resp?.status(), ...t, db }
}

/** One document request through the browser context's cookies, no browser: exact statements for that request alone. */
export async function oneRequest(ctx, url, headers = {}) {
  const m = mark()
  const t0 = performance.now()
  const r = await ctx.request.get(url, { headers, maxRedirects: 0, timeout: 60000 })
  const body = await r.body()
  const ms = performance.now() - t0
  const db = await since(m, 250)
  return { status: r.status(), ms, bytes: body.length, db }
}

export function save(name, obj) { writeFileSync(`${LAB}/${name}.json`, JSON.stringify(obj, null, 1)) }
export function load(name) { return JSON.parse(readFileSync(`${LAB}/${name}.json`, 'utf8')) }
