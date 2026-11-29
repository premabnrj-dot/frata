// Lane A: statements and transactions per signed-in page on the e2e stack (offset 100), log_statement=all.
//   ROOT=<checkout> E2E_PORT_OFFSET=100 BUILD=1 OUT=<json> node measure.mjs
import { execSync } from 'node:child_process'
import { statSync, openSync, readSync, closeSync, writeFileSync } from 'node:fs'
const ROOT = process.env.ROOT.replace(/\/$/, '')
const LANE = '/tmp/claude-0/-home-user-frata/d33e32af-55cc-5168-a384-fbf1dfb2be83/scratchpad'
const { up, down } = await import(`${ROOT}/e2e/stack.mjs`)
const lib = await import(`${ROOT}/e2e/lib.mjs`)
const { useStackDb, playwright, CONSOLE, USERS, signedIn, partnerOn } = lib
const PGLOG = `/var/tmp/frata-e2e-${process.env.E2E_PORT_OFFSET}/log`
const KESAR = 'd7342b03-4f9e-45db-b5e0-3760967cb3c7'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const t0 = Date.now()
if (process.env.BUILD === '1') {
  // next build without postbuild's checks (check:pdf-trace fails on a worktree's linked node_modules), with stack.mjs's public env.
  const { PORTS, SHOP_DOMAIN, META, EKCODE } = lib
  const PUBLIC_ENV = { NEXT_PUBLIC_SHOP_DOMAIN: SHOP_DOMAIN, NEXT_PUBLIC_CONSOLE_HOST: 'localhost', NEXT_PUBLIC_SUPABASE_URL: `http://localhost:${PORTS.auth}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-anon',
    NEXT_PUBLIC_META_APP_ID: META.appId, NEXT_PUBLIC_WA_CONFIG_ID: META.configId, NEXT_PUBLIC_EKCODE_HOST: EKCODE.host, NEXT_PUBLIC_API_HOST: 'api.localhost' }
  execSync('npx next build', { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...PUBLIC_ENV } })
  console.log('built in', Date.now() - t0)
}
const s = await up({ build: false })
console.log('up in', Date.now() - t0)
try {
  execSync(`psql "${s.adminUrl}" -q -v ON_ERROR_STOP=1 -f ${LANE}/lab/stress-big.sql`, { stdio: 'inherit' })
  await s.db.unsafe('analyze')
  useStackDb(s.db)
  const P = USERS.partner
  await s.db`insert into auth.users (id, email, email_confirmed_at) values (${P.id}, ${P.email}, now()) on conflict (id) do nothing`
  await partnerOn(s.db, KESAR, P)
  const [link] = await s.db`select id from partner_links where tenant_id = ${KESAR} and removed_at is null`
  await s.db.unsafe(`alter system set log_statement='all'`); await s.db.unsafe(`alter system set log_line_prefix='%m [%p] %u '`); await s.db.unsafe('select pg_reload_conf()')
  const size = () => statSync(PGLOG).size
  const slice = (a, b) => { const n = b - a; if (n <= 0) return ''; const buf = Buffer.alloc(n); const fd = openSync(PGLOG, 'r'); readSync(fd, buf, 0, n, a); closeSync(fd); return buf.toString() }
  const CTRL = /^(begin|commit|rollback|select set_config\('app\.tenant_id'|savepoint|release)/i
  const norm = (q) => q.replace(/'[^']*'/g, '?').replace(/\$\d+/g, '?').replace(/\b\d+\b/g, '?').replace(/\s+/g, ' ').slice(0, 200)
  const browser = await playwright.chromium.launch()
  const out = {}
  const only = process.env.ONLY?.split(',')
  const plan = {
    owner: ['/console', '/console/settings', '/console/orders', '/console/orders?page=2', '/console/orders/1008', '/console/products/stress-product-1', '/console/customers', '/console/customers?page=2', '/console/preview'],
    frata: ['/admin', '/admin/merchants', `/admin/merchants/${KESAR}`, '/admin/partners', '/admin/plans'],
    partner: ['/partner', `/partner/clients/${link.id}`, '/console'],
  }
  for (const [who, paths] of Object.entries(plan)) {
    const ctx = await signedIn(browser, who)
    for (const p of paths) {
      if (only && !only.includes(`${who} ${p}`)) continue
      const r0 = await ctx.request.get(CONSOLE + p, { maxRedirects: 0 }); await r0.body(); await sleep(400)
      const runs = []
      for (let i = 0; i < 3; i++) {
        const a = size(); const tt = performance.now()
        const r = await ctx.request.get(CONSOLE + p, { maxRedirects: 0 }); const body = await r.text(); const ms = performance.now() - tt
        await sleep(500)
        const lines = slice(a, size()).split('\n')
        const q = []
        for (const l of lines) { const x = /\[(\d+)\] (\S+) LOG:  (?:statement|execute [^:]*): (.*)$/.exec(l); if (x) q.push({ pid: x[1], user: x[2], s: x[3] }) }
        const data = q.filter((x) => !CTRL.test(x.s))
        const m = new Map(); for (const x of data) { const k = norm(x.s); m.set(k, (m.get(k) ?? 0) + 1) }
        const dups = [...m.entries()].filter(([, n]) => n > 1)
        runs.push({ status: r.status(), ms: Math.round(ms), bytes: body.length, stmts: q.length, data: data.length, tx: q.filter((x) => /^begin/i.test(x.s)).length,
          pids: new Set(q.map((x) => x.pid)).size,
          dupExtra: dups.reduce((t, [, n]) => t + n - 1, 0), dups: dups.map(([k, n]) => `${n}x ${k.slice(0, 140)}`),
          all: i === 0 ? q.map((x) => `${x.pid} ${x.user} ${x.s.slice(0, 200)}`) : undefined })
      }
      const med = (k) => runs.map((r) => r[k]).sort((x, y) => x - y)[1]
      out[`${who} ${p}`] = { status: runs[0].status, ms: med('ms'), stmts: med('stmts'), data: med('data'), tx: med('tx'), pids: med('pids'), dupExtra: med('dupExtra'), dups: runs[0].dups, all: runs[0].all }
      console.log(who, p, JSON.stringify({ ...out[`${who} ${p}`], all: undefined, dups: undefined }))
    }
    await ctx.close()
  }
  writeFileSync(process.env.OUT, JSON.stringify(out, null, 1))
  await browser.close()
} finally {
  if (process.env.KEEP !== '1') {
    await down(s.db, s.adb)
    try { execSync(`su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /var/tmp/frata-e2e-${process.env.E2E_PORT_OFFSET}/data stop -m fast"`) } catch {}
  }
}
process.exit(0)
