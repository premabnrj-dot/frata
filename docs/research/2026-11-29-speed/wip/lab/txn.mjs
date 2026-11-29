import { connect, signedIn, CONSOLE, mark, sleep, PGLOG, save } from './lab.mjs'
import { openSync, readSync, closeSync, statSync } from 'node:fs'
const { db, browser } = await connect()
const ctx = await signedIn(browser, 'owner')
const out = {}
for (const path of ['/console', '/console/orders', '/console/orders/1008', '/console/products', '/console/analytics', '/console/content', '/console/customers']) {
  await ctx.request.get(CONSOLE + path); await sleep(200)
  const a = statSync(PGLOG).size
  const t0 = performance.now(); const r = await ctx.request.get(CONSOLE + path); await r.body(); const ms = performance.now() - t0
  await sleep(300)
  const b = statSync(PGLOG).size; const buf = Buffer.alloc(b - a); const fd = openSync(PGLOG, 'r'); readSync(fd, buf, 0, b - a, a); closeSync(fd)
  const lines = buf.toString().split('\n').filter((l) => /LOG:  (statement|execute)/.test(l))
  const q = lines.map((l) => ({ pid: /\[(\d+)\]/.exec(l)[1], s: /LOG:  (?:statement|execute [^:]*): (.*)$/.exec(l)?.[1] ?? '' }))
  out[path] = { ms: Math.round(ms), stmts: q.length, begins: q.filter((x) => /^begin/i.test(x.s)).length, setcfg: q.filter((x) => /set_config/i.test(x.s)).length, pids: new Set(q.map((x) => x.pid)).size, selects: q.filter((x) => /^select/i.test(x.s) && !/set_config/i.test(x.s)).length, writes: q.filter((x) => /^(insert|update|delete)/i.test(x.s)).length }
}
console.log(out); save('results-txn', out)
await browser.close(); await db.end(); process.exit(0)
