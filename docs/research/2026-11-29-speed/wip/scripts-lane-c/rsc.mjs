process.env.E2E_PORT_OFFSET = '500'
import { readFileSync } from 'node:fs'
const W = '/home/user/frata/.claude/worktrees/agent-a1264c0066eda6a92'
const lib = await import(W + '/e2e/lib.mjs')
const D = '/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad/lane-c'
const db = lib.adminSql(JSON.parse(readFileSync(`${D}/ready-new`, 'utf8')).adminUrl); lib.useStackDb(db)
const browser = await lib.playwright.chromium.launch()
const ctx = await lib.signedIn(browser, 'owner')
const r = []
for (const path of ['/console/customers', '/console/products', '/console/orders']) for (let i = 0; i < 3; i++) {
  const t0 = Date.now()
  const resp = await ctx.request.get(lib.CONSOLE + path, { headers: { RSC: '1' } })
  const b = await resp.body()
  r.push([path, resp.status(), Date.now() - t0, b.length])
}
console.log(r.map((x) => x.join(' ')).join('\n'))
await browser.close(); await db.end()
