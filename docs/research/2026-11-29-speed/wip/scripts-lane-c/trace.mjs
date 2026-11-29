process.env.E2E_PORT_OFFSET = '500'
import { readFileSync } from 'node:fs'
const W = '/home/user/frata/.claude/worktrees/agent-a1264c0066eda6a92'
const lib = await import(W + '/e2e/lib.mjs')
const D = '/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad/lane-c'
const db = lib.adminSql(JSON.parse(readFileSync(`${D}/ready-new`, 'utf8')).adminUrl); lib.useStackDb(db)
const browser = await lib.playwright.chromium.launch()
const ctx = await lib.signedIn(browser, 'owner', { viewport: { width: 1280, height: 800 } })
const page = await ctx.newPage()
await page.goto(lib.CONSOLE + '/console')
await new Promise((r) => setTimeout(r, 6000))
let t0 = 0
const log = []
page.on('request', (rq) => { if (t0) log.push(['req', Date.now() - t0, rq.url().replace(lib.CONSOLE, ''), rq.headers()['next-router-prefetch'] ? 'prefetch' : '']) })
page.on('response', (rs) => { if (t0) log.push(['res', Date.now() - t0, rs.url().replace(lib.CONSOLE, ''), rs.status()]) })
t0 = Date.now()
await page.locator('a[data-nav][href="/console/customers"]').first().click()
await page.locator('h1:text-is("Customers")').first().waitFor(); log.push(['h1', Date.now() - t0]); await page.locator('[data-loading]').first().waitFor({ state: 'detached' })
log.push(['ready', Date.now() - t0])
await new Promise((r) => setTimeout(r, 500))
console.log(log.map((l) => l.join(' ')).join('\n'))
await browser.close(); await db.end()
