// Lane C measure: click -> skeleton visible, click -> content, Auth calls per prefetch. Needs boot.mjs running (offset 500).
import { readFileSync, statSync, openSync, readSync, closeSync, writeFileSync } from 'node:fs'
process.env.E2E_PORT_OFFSET = '500'
const W = '/home/user/frata/.claude/worktrees/agent-a1264c0066eda6a92'
const lib = await import(W + '/e2e/lib.mjs')
const { adminSql, useStackDb, playwright, SHOP_DOMAIN, PORTS, CONSOLE, OWN_DOMAIN, EKCODE, signedIn } = lib
const D = '/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad/lane-c'
const tag = process.argv[2] ?? 'base'
const ready = JSON.parse(readFileSync(`${D}/ready-${tag}`, 'utf8'))
const db = adminSql(ready.adminUrl); useStackDb(db)
const AUTH = `${D}/auth-requests.log`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const authCount = () => { try { return readFileSync(AUTH, 'utf8').split('\n').filter((l) => l.includes('/auth/v1/user')).length } catch { return 0 } }
const median = (xs) => { const a = xs.filter((x) => x != null).sort((p, q) => p - q); return a.length ? a[Math.floor((a.length - 1) / 2)] : null }
const browser = await playwright.chromium.launch({ args: [`--host-resolver-rules=MAP *.${SHOP_DOMAIN} 127.0.0.1:${PORTS.app}, MAP ${OWN_DOMAIN} 127.0.0.1:${PORTS.app}`] })

// In-page: t0 at click; skeleton = a visible [aria-busy=true] inside #content-ish main; ready = [data-page-ready] present (after) or a new h1 (before).
const INIT = `
window.__arm = (from) => {
  const m = window.__m = { t0: null, url: null, skel: null, ready: null }
  const prevH = document.querySelector('h1')
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }
  const check = () => {
    if (m.t0 == null) return
    const now = performance.now() - m.t0
    if (m.url == null && location.pathname + location.search !== from) m.url = now
    if (m.skel == null && [...document.querySelectorAll('[data-loading]')].some(vis)) m.skel = now
    if (m.ready == null && m.url != null) {
      const pr = document.querySelector('[data-page-ready]')
      const hs = [...document.querySelectorAll('h1')].filter((x) => x !== prevH && x.isConnected && (x.textContent || '').trim() && vis(x) && !x.closest('[data-loading]'))
      if ((pr && vis(pr) && !pr.closest('[data-loading]')) || (!document.querySelector('[data-page-ready]') && hs.length && !document.querySelector('[data-loading]'))) m.ready = now
    }
  }
  new MutationObserver(check).observe(document, { subtree: true, childList: true, attributes: true })
  document.addEventListener('click', () => { if (m.t0 == null) { m.t0 = performance.now(); check() } }, true)
  const loop = () => { check(); requestAnimationFrame(loop) }; requestAnimationFrame(loop)
}`

async function run(who, start, steps, label) {
  const ctx = await signedIn(browser, who, { viewport: { width: 1280, height: 800 } })
  await ctx.addInitScript(INIT)
  const out = []
  for (const s of steps) {
    const res = []
    for (let rep = 0; rep < 3; rep++) {
      const page = await ctx.newPage()
      const a0 = authCount()
      await page.goto(CONSOLE + start, { waitUntil: 'load' })
      await sleep(Number(process.env.SETTLE ?? 1800))
      const prefetchAuth = authCount() - a0
      await page.evaluate((f) => window.__arm(f), start)
      await page.locator(s.link).first().click()
      const end = Date.now() + 20000
      let m
      while (Date.now() < end) { m = await page.evaluate(() => window.__m); if (m.ready != null) break; await sleep(30) }
      res.push({ ...m, prefetchAuth })
      await page.close()
    }
    out.push({ page: s.name, skel: median(res.map((r) => r.skel)), url: median(res.map((r) => r.url)), ready: median(res.map((r) => r.ready)), authOnLoad: median(res.map((r) => r.prefetchAuth)), raw: res.map((r) => [r.skel && Math.round(r.skel), r.url && Math.round(r.url), r.ready && Math.round(r.ready)]) })
    console.log(label, s.name, JSON.stringify(out.at(-1)))
  }
  await ctx.close()
  return out
}
const nav = (name, href) => ({ name, link: `nav a[href="${href}"], a[data-nav][href="${href}"]` })
const results = {}
results.console = await run('owner', '/console', [nav('Orders', '/console/orders'), nav('Products', '/console/products'), nav('Settings', '/console/settings'), nav('Analytics', '/console/analytics'), nav('Customers', '/console/customers')], 'console')
writeFileSync(`${D}/measure-${tag}.json`, JSON.stringify(results, null, 1))
await browser.close(); await db.end()
