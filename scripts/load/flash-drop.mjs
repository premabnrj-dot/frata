// =============================================================================
// FILE: scripts/load/flash-drop.mjs — `npm run load [-- --rate 600 --seconds 60 --stock 300 --no-build]`
//
// THE FLASH DROP (speed plan 0·9; not a gate). On the e2e stack (e2e/stack.mjs: throwaway Postgres, fakes, a
// production build), one shop puts a limited-stock variant on sale and shoppers arrive at --rate a minute for
// --seconds: each asks for a quote, then places a pay-on-delivery order (one piece), and on a 503 "busy" waits the
// Retry-After and tries again, up to --retries times, as the shop's checkout does. Every shopper has its own network
// and phone, so the per-IP and per-phone limits are not what is measured. Meanwhile it samples the app's pool (its
// connections to Postgres from `ss`, the one Supavisor would count, and frata_app's active backends), and after the drop
// it waits for the outbox (the order emails, sent through `drainSoon` to the fake SES) to empty.
//
// It reports: orders a minute accepted, the 503 share, placement p50/p95, the most pool slots in use, the instance's
// connections, stock sold against stock (never oversold), outbox rows and their lag, and whether X1 holds (no
// CONNECTION_DESTROYED and no recycled pool in the app's log; src/lib/db/index.ts withFreshPool).
//
// Run it with its own port offset, never beside an e2e run on the same one:  E2E_PORT_OFFSET=1300 npm run load
// The client shares the machine with the server: on a busy box the numbers are a floor, so the load average is printed.
// =============================================================================
import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, readlinkSync, statSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { loadavg } from 'node:os'
import { OUT, PORTS, SHOP_DOMAIN } from '../../e2e/constants.mjs'
import { down, up } from '../../e2e/stack.mjs'

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? Number(process.argv[i + 1]) : d }
const RATE = arg('rate', 600), SECONDS = arg('seconds', 60), STOCK = arg('stock', 300), RETRIES = arg('retries', 3), DRAIN_WAIT = arg('drain-wait', 120)
const SHOP = 'kesar-studio', HOST = `${SHOP}.${SHOP_DOMAIN}`, TENANT = 'd7342b03-4f9e-45db-b5e0-3760967cb3c7'
const VARIANT = 'a31efee3-7d5b-4da6-9f48-5dcbffe26349' // Chanderi kurta set, S Rust (e2e/seed.sql): stock set to --stock
const agent = new http.Agent({ keepAlive: true, maxSockets: 256 })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const pct = (xs, p) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]) }

// node:http, not fetch: undici drops a Host header (frata-gotchas). One network and one phone per shopper.
function post(path, body, i) {
  return new Promise((done) => {
    const t0 = performance.now()
    const r = http.request({ host: '127.0.0.1', port: PORTS.app, path, method: 'POST', agent, headers: {
      host: HOST, origin: `http://${HOST}`, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json',
      'x-forwarded-for': `10.${(i >> 8) & 255}.${i & 255}.${1 + (i >> 16)}`,
    } }, (res) => {
      let b = ''; res.on('data', (c) => (b += c))
      res.on('end', () => { let json = null; try { json = JSON.parse(b) } catch {} done({ status: res.statusCode, json, ms: performance.now() - t0, retryAfter: Number(res.headers['retry-after'] ?? 2) }) })
    })
    r.on('error', (e) => done({ status: 0, json: { error: e.code ?? e.message }, ms: performance.now() - t0, retryAfter: 2 }))
    r.end(JSON.stringify(body))
  })
}

const placed = [], attempts = [], outcomes = {}
async function shopper(i) {
  const bag = [{ variantId: VARIANT, qty: 1 }]
  const q = await post('/api/shop/quote', { bag, pincode: '302001' }, i)
  if (q.status !== 200 || !q.json?.quote?.cod) { outcomes[`quote ${q.status}`] = (outcomes[`quote ${q.status}`] ?? 0) + 1; return }
  const body = {
    idempotencyKey: randomBytes(18).toString('base64url'), bag, method: 'cod', expectedTotal: q.json.quote.cod.total,
    address: { phone: `9${String(100_000_000 + i).slice(-9)}`, name: 'Load Shopper', pincode: '302001', addressLine: 'B-14, Tilak Marg', area: 'C-Scheme',
      city: 'Jaipur', state: 'Rajasthan', email: `load${i}@example.com` },
  }
  for (let n = 0; n <= RETRIES; n++) {
    const r = await post('/api/shop/orders', body, i)
    attempts.push({ status: r.status, ms: r.ms })
    if (r.status === 503 && n < RETRIES) { await sleep(r.retryAfter * 1000); continue }
    const key = r.status === 200 ? 'placed' : r.status === 409 ? 'changed (sold out)' : `${r.status} ${String(r.json?.error ?? '').slice(0, 60)}`
    outcomes[key] = (outcomes[key] ?? 0) + 1
    if (r.status === 200) placed.push({ at: Date.now(), ms: r.ms, tries: n + 1 })
    return
  }
}

// The app instance's own connections to Postgres (what Supavisor counts as clients), from the kernel's socket table:
// the process that listens on the app's port, and its sockets established to Postgres's port (no `ss` needed).
const tcpRows = () => ['/proc/net/tcp', '/proc/net/tcp6'].flatMap((f) => { try { return readFileSync(f, 'utf8').split('\n').slice(1) } catch { return [] } })
  .map((l) => l.trim().split(/\s+/)).filter((c) => c.length > 9)
  .map((c) => ({ local: parseInt(c[1].split(':')[1], 16), remote: parseInt(c[2].split(':')[1], 16), state: c[3], inode: c[9] }))
const socketsOf = (pid) => {
  try {
    return new Set(readdirSync(`/proc/${pid}/fd`).map((fd) => { try { return readlinkSync(`/proc/${pid}/fd/${fd}`) } catch { return '' } })
      .map((l) => l.match(/^socket:\[(\d+)\]$/)?.[1]).filter(Boolean))
  } catch { return new Set() }
}
let appPid = null
function appConnections() {
  const rows = tcpRows()
  if (!appPid) {
    const listen = new Set(rows.filter((r) => r.local === PORTS.app && r.state === '0A').map((r) => r.inode))
    for (const pid of readdirSync('/proc').filter((d) => /^\d+$/.test(d))) if ([...socketsOf(pid)].some((i) => listen.has(i))) { appPid = pid; break }
    if (!appPid) return null
  }
  const mine = socketsOf(appPid)
  return rows.filter((r) => r.remote === PORTS.pg && r.state === '01' && mine.has(r.inode)).length
}

let stack, failed = false
try {
  stack = await up({ build: !process.argv.includes('--no-build') })
  const { db } = stack
  const logPath = `${OUT}next.log`, logFrom = existsSync(logPath) ? statSync(logPath).size : 0
  await db`update variants set stock = ${STOCK}, when_out = 'stop' where id = ${VARIANT}`
  // A warm-up shopper (the first request compiles nothing in a production build, but opens the pool and the caches).
  await shopper(9_999_999); for (const k of Object.keys(outcomes)) delete outcomes[k]; placed.length = 0; attempts.length = 0
  await db`update variants set stock = ${STOCK} where id = ${VARIANT}`
  const before = new Date()
  const samples = []
  const sampler = setInterval(async () => {
    const [a] = await db`select count(*) filter (where state = 'active')::int active, count(*) filter (where state like 'idle in transaction%')::int idle_tx, count(*)::int total
      from pg_stat_activity where usename = 'frata_app' and datname = 'frata_e2e'`
    samples.push({ ...a, sockets: appConnections() })
  }, 250)
  const total = Math.round((RATE * SECONDS) / 60), gap = 60_000 / RATE, t0 = Date.now(), running = []
  const load0 = loadavg()[0]
  for (let i = 0; i < total; i++) {
    const due = t0 + i * gap; if (due > Date.now()) await sleep(due - Date.now())
    running.push(shopper(i))
  }
  await Promise.all(running)
  const dropSeconds = (Date.now() - t0) / 1000
  clearInterval(sampler)
  const load1 = loadavg()[0]

  // The outbox after the drop: every row this run made, sent (drainSoon after each order; no cron here).
  const waitUntil = Date.now() + DRAIN_WAIT * 1000
  let box
  for (;;) {
    ;[box] = await db`select count(*)::int made, count(sent_at)::int sent, count(dead_at)::int dead,
        percentile_cont(0.5) within group (order by extract(epoch from sent_at - created_at)) p50,
        percentile_cont(0.95) within group (order by extract(epoch from sent_at - created_at)) p95,
        extract(epoch from max(sent_at) - min(created_at)) span
      from outbox where tenant_id = ${TENANT} and created_at >= ${before}`
    if (box.sent + box.dead >= box.made || Date.now() > waitUntil) break
    await sleep(1000)
  }
  // No cron runs here: what went back (drain_time, Later) is sent by one run of /api/cron/drain once it is due, as
  // the 5-minute cron would, and the outbox is read again.
  const [due] = await db`select extract(epoch from max(next_attempt_at) - now()) s, count(*)::int n from outbox
    where tenant_id = ${TENANT} and created_at >= ${before} and sent_at is null and dead_at is null`
  let cron = null
  if (due.n > 0 && Number(due.s ?? 0) < DRAIN_WAIT) {
    await sleep(Math.max(0, Number(due.s ?? 0)) * 1000 + 1000)
    cron = await new Promise((done) => {
      http.get({ host: '127.0.0.1', port: PORTS.app, path: '/api/cron/drain', agent, headers: { host: `localhost:${PORTS.app}`, authorization: 'Bearer e2e-cron' } },
        (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { try { done({ status: res.statusCode, ...JSON.parse(b) }) } catch { done({ status: res.statusCode }) } }) })
        .on('error', (e) => done({ status: 0, error: e.code }))
    })
    ;[box] = await db`select count(*)::int made, count(sent_at)::int sent, count(dead_at)::int dead,
        percentile_cont(0.5) within group (order by extract(epoch from sent_at - created_at)) p50,
        percentile_cont(0.95) within group (order by extract(epoch from sent_at - created_at)) p95,
        extract(epoch from max(sent_at) - min(created_at)) span
      from outbox where tenant_id = ${TENANT} and created_at >= ${before}`
  }
  // Every placed order with an email has its one order email, and each ends sent; the fake SES saw each.
  const [mail] = await db`select count(*)::int orders, count(o.email)::int with_email,
      count(*) filter (where o.email is not null and not exists (select 1 from outbox x where x.tenant_id = o.tenant_id and x.kind = 'email.order' and x.payload->>'orderId' = o.id::text))::int missing,
      count(*) filter (where o.email is null)::int without_email
    from orders o where o.tenant_id = ${TENANT} and o.placed_at >= ${before}`
  const [rows] = await db`select count(*) filter (where sent_at is not null)::int sent, count(*) filter (where dead_at is not null)::int dead,
      count(*) filter (where sent_at is null and dead_at is null and next_attempt_at > now())::int waiting,
      count(*) filter (where sent_at is null and dead_at is null and next_attempt_at <= now())::int due
    from outbox where tenant_id = ${TENANT} and kind = 'email.order' and created_at >= ${before}`
  const ses = await new Promise((done) => {
    http.get({ host: '127.0.0.1', port: PORTS.ses, path: '/_test/sent', agent }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { try { done(JSON.parse(b).length) } catch { done(null) } }) })
      .on('error', () => done(null))
  })
  const kinds = await db`select kind, count(*)::int n, count(sent_at)::int sent, string_agg(distinct last_error, ', ') filter (where sent_at is null) waiting_why from outbox where tenant_id = ${TENANT} and created_at >= ${before} group by kind order by kind`
  const [stock] = await db`select v.stock, (select coalesce(sum(l.qty), 0)::int from order_lines l join orders o on o.id = l.order_id
      where l.variant_id = v.id and o.placed_at >= ${before}) sold from variants v where v.id = ${VARIANT}`
  const log = existsSync(logPath) ? readFileSync(logPath, 'utf8').slice(logFrom) : ''
  const busy = attempts.filter((a) => a.status === 503).length
  const placedMinutes = placed.length ? (Math.max(...placed.map((p) => p.at)) - t0) / 60_000 : 0
  const report = {
    asked: { ratePerMinute: RATE, seconds: SECONDS, shoppers: total, stock: STOCK, retries: RETRIES },
    loadAverage: { start: Number(load0.toFixed(2)), end: Number(load1.toFixed(2)), cpus: (await import('node:os')).cpus().length },
    dropSeconds: Number(dropSeconds.toFixed(1)),
    outcomes,
    ordersAccepted: placed.length,
    ordersPerMinute: placedMinutes ? Math.round(placed.length / Math.max(placedMinutes, 1 / 60)) : 0,
    placeAttempts: attempts.length,
    busyShare: attempts.length ? Number((busy / attempts.length).toFixed(3)) : 0,
    placeMs: { p50: pct(attempts.map((a) => a.ms), 0.5), p95: pct(attempts.map((a) => a.ms), 0.95), max: pct(attempts.map((a) => a.ms), 1) },
    placedMs: { p50: pct(placed.map((p) => p.ms), 0.5), p95: pct(placed.map((p) => p.ms), 0.95) },
    pool: { mostActive: Math.max(0, ...samples.map((s) => s.active)), mostIdleInTx: Math.max(0, ...samples.map((s) => s.idle_tx)), mostBackends: Math.max(0, ...samples.map((s) => s.total)) },
    instanceConnections: { most: Math.max(0, ...samples.map((s) => s.sockets ?? 0)), samples: samples.length },
    stock: { left: stock.stock, sold: stock.sold, oversold: stock.sold > STOCK },
    outbox: { ...box, p50: box.p50 === null ? null : Number(Number(box.p50).toFixed(2)), p95: box.p95 === null ? null : Number(Number(box.p95).toFixed(2)), span: box.span === null ? null : Number(Number(box.span).toFixed(1)),
      rowsPerSecond: box.span ? Number((box.sent / Number(box.span)).toFixed(1)) : null, kinds },
    orderEmails: { ...mail, rows, sesDeliveries: ses, cron },
    x1: { connectionDestroyed: (log.match(/CONNECTION_DESTROYED/g) ?? []).length, poolRecycled: (log.match(/a pooled connection did not answer/g) ?? []).length,
      serverErrors: attempts.filter((a) => a.status >= 500 && a.status !== 503).length },
  }
  report.x1.holds = report.x1.connectionDestroyed === 0 && report.x1.poolRecycled === 0
  console.log(JSON.stringify(report, null, 2))
  writeFileSync(`${OUT}load-report.json`, JSON.stringify(report, null, 2))
  console.log(`\nflash drop: ${report.ordersAccepted} orders (${report.ordersPerMinute}/min) of ${total} shoppers, stock ${STOCK} → ${stock.stock} left${report.stock.oversold ? ' OVERSOLD' : ''}; ` +
    `503 ${(report.busyShare * 100).toFixed(1)} % of ${attempts.length} tries; place p50 ${report.placeMs.p50} ms, p95 ${report.placeMs.p95} ms; ` +
    `pool ${report.pool.mostActive} active, ${report.instanceConnections.most} connections; outbox ${box.sent}/${box.made} sent, lag p95 ${report.outbox.p95} s; ` +
    `X1 ${report.x1.holds ? 'holds' : 'BROKEN'} (load ${report.loadAverage.start} → ${report.loadAverage.end} on ${report.loadAverage.cpus} CPUs). Report: e2e/.out/load-report.json`)
  failed = report.stock.oversold || !report.x1.holds
} catch (e) { failed = true; console.error('load:', e.message) } finally { await down(stack?.db, stack?.adb); agent.destroy() }
process.exit(failed ? 1 : 0)
