// =============================================================================
// FILE: e2e/speed/lib.mjs — what `npm run speed` (run.mjs) measures with: the Postgres statement log read by byte offset,
// the fake auth's request counter, and the in-page click timers. Test-only; nothing here is deployed.
//
// Method (docs/research/2026-11-29-speed/lab.md): `log_statement = all` on the stack's throwaway Postgres; a window is
// the bytes the log grew by between `mark()` and `since()`. A "statement" is a logged statement of the app's own roles
// (not the tool's superuser) in the e2e database, minus BEGIN, COMMIT, ROLLBACK, SET and set_config (those are counted
// apart: `tx` is the number of BEGINs). Auth calls are the requests the fake Supabase auth answered in the window.
// =============================================================================
import { openSync, readSync, closeSync, statSync } from 'node:fs'
import { PORT_OFFSET, authCalls } from '../lib.mjs'

export const PG_DIR = `/var/tmp/frata-e2e${PORT_OFFSET ? `-${PORT_OFFSET}` : ''}`
export const PGLOG = `${PG_DIR}/log`
export const DB = 'frata_e2e'
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const median = (xs) => { const a = xs.filter((x) => x != null && !Number.isNaN(x)).sort((p, q) => p - q); return a.length ? a[Math.floor((a.length - 1) / 2)] : null }
export const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10)

const size = () => { try { return statSync(PGLOG).size } catch { return 0 } }
const slice = (from, to) => { const n = to - from; if (n <= 0) return ''; const b = Buffer.alloc(n); const fd = openSync(PGLOG, 'r'); readSync(fd, b, 0, n, from); closeSync(fd); return b.toString('utf8') }

/** Postgres settings the measurement needs (set by run.mjs through ALTER SYSTEM; the prefix is what `parse` reads). */
export const PG_SETTINGS = { log_statement: 'all', log_line_prefix: '%m [%p] %u %d ', log_timezone: 'UTC', log_connections: 'on' }

const HEAD = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}) UTC \[(\d+)\] (\S*) (\S*) (LOG|DETAIL|ERROR|FATAL|WARNING|STATEMENT):\s+([\s\S]*)$/
const CTRL = /^(begin|commit|rollback|end\b|set |reset|select set_config|discard|deallocate|savepoint|release)/i

/** The log's entries, one per timestamped line group (a statement spanning lines is one entry). */
export function parse(text) {
  const out = []
  for (const g of text.split(/\n(?=\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} UTC \[)/)) {
    const m = HEAD.exec(g.replace(/\n$/, ''))
    if (!m) continue
    out.push({ t: Date.parse(`${m[1].replace(' ', 'T')}Z`), pid: +m[2], user: m[3], db: m[4], level: m[5], msg: m[6] })
  }
  return out
}

/** What the app ran in a window: statements (control ones apart), transactions, new connections, in the order they ran. */
export function statementsOf(entries) {
  const stmts = []
  let connects = 0
  for (const e of entries) {
    if (e.level !== 'LOG') continue
    if (/^connection authorized: user=frata_/.test(e.msg)) connects++
    const x = /^(?:statement|execute [^:]*): ([\s\S]*)$/.exec(e.msg)
    if (!x || e.db !== DB || e.user === 'postgres') continue
    stmts.push({ t: e.t, pid: e.pid, user: e.user, sql: x[1].replace(/\s+/g, ' ').trim() })
  }
  const data = stmts.filter((s) => !CTRL.test(s.sql))
  return { all: stmts, data, tx: stmts.filter((s) => /^begin/i.test(s.sql)).length, connects }
}

// ---- windows ----------------------------------------------------------------------------------------------------
export const mark = () => ({ pg: size(), t: Date.now() })

/** Everything since `m`: the app's statements, transactions, connections and the fake auth's requests (call `authReset` before the work). */
export async function since(m, settle = 250) {
  await sleep(settle)
  const entries = parse(slice(m.pg, size()))
  const s = statementsOf(entries)
  const calls = await authCalls()
  const norm = new Map(); for (const d of s.data) { const k = d.sql.replace(/'[^']*'/g, '?').replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/g, '?').replace(/\$\d+/g, '?').replace(/\b\d+\b/g, '?'); norm.set(k, (norm.get(k) ?? 0) + 1) }
  const repeated = [...norm.values()].reduce((a, n) => a + n - 1, 0)
  return { stmts: s.data.length, repeated, tx: s.tx, connects: s.connects, auth: Object.values(calls).reduce((a, n) => a + n, 0), authByPath: calls, all: s.all, data: s.data }
}
export const authReset = () => authCalls({ reset: true })

/**
 * Where one request's time went, from its statement timeline: `pre` (request sent → first statement: routing, middleware,
 * the sign-in check, the first connection), each transaction (BEGIN → COMMIT as the app sent them) named by what it
 * opens with (access: the person and their right to be here; admin: the cross-tenant role; data: the page's reads),
 * `between` (time the app spent between transactions: render, other work) and `tail` (last statement → answer complete).
 * Times are ms; the whole is the request's `ms`.
 */
export function breakdown(t0, t1, w) {
  const stmts = w.all
  if (!stmts.length) return { ms: Math.round(t1 - t0), pre: Math.round(t1 - t0), tx: [], between: 0, tail: 0, connects: w.connects, authCalls: w.auth }
  const byPid = new Map()
  for (const s of stmts) { if (!byPid.has(s.pid)) byPid.set(s.pid, []); byPid.get(s.pid).push(s) }
  const units = []
  for (const list of byPid.values()) {
    let cur = null
    for (const [k, s] of list.entries()) {
      if (/^begin/i.test(s.sql)) { cur = { start: s.t, end: s.t, user: s.user, first: null, n: 0, begun: true }; continue }
      if (!cur) { if (!CTRL.test(s.sql)) units.push({ start: s.t, end: list[k + 1]?.t ?? s.t, user: s.user, first: s.sql, n: 1, begun: false }); continue }
      cur.end = s.t
      if (/^(commit|end|rollback)/i.test(s.sql)) { units.push(cur); cur = null; continue }
      if (!CTRL.test(s.sql)) { cur.n++; cur.first ??= s.sql }
    }
    if (cur) units.push(cur)
  }
  // (a lone statement lasts until its connection's next one)
  units.sort((a, b) => a.start - b.start)
  // access = the sign-in and right-to-be-here reads: a statement run outside a tenant transaction by the app's role before the page's
  // first tenant transaction (the session row, the person's membership, the staff or partner check). admin = the cross-tenant role.
  const firstTenantTx = Math.min(...units.filter((u) => u.begun).map((u) => u.start), Infinity)
  const kind = (u) => (u.user === 'frata_admin' ? 'admin' : !u.begun && u.start < firstTenantTx ? 'access' : /\b(members|platform_staff|app_pm_live|auth\.sessions|partner_members)\b/i.test(u.first ?? '') && u.start < firstTenantTx ? 'access' : 'data')
  const first = units[0].start, last = Math.max(...units.map((u) => u.end))
  let busy = 0, edge = first
  for (const u of units) { if (u.start > edge) edge = u.start; if (u.end > edge) { busy += u.end - Math.max(u.start, edge); edge = u.end } }
  return {
    ms: Math.round(t1 - t0), pre: Math.max(0, Math.round(first - t0)),
    tx: units.map((u) => ({ kind: kind(u), role: u.user, atMs: Math.round(u.start - t0), ms: Math.round(u.end - u.start), statements: u.n, first: (u.first ?? '').slice(0, 90) })),
    between: Math.max(0, Math.round(last - first - busy)), tail: Math.max(0, Math.round(t1 - last)), connects: w.connects, authCalls: w.auth,
  }
}

// ---- in-page click timers ---------------------------------------------------------------------------------------
/**
 * Installed in every page of a signed-in context. `__arm()` then a click starts the clock at the click itself (capture phase,
 * so the driver's overhead is out): `fb` is the first visible change (the busy mark, the progress bar, any change inside
 * #content, or the URL), `content` the page's real content: a new `[data-page-ready]` element (the page header; never a
 * skeleton, which carries `[data-loading]`) that is visible.
 */
export const CLICK_INIT = `
window.__arm = () => {
  const m = window.__m = { t0: null, url: null, fb: null, content: null }
  const from = location.pathname + location.search
  const prev = document.querySelector('[data-page-ready]')
  const area = () => document.getElementById('content') || document.querySelector('main')
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05 }
  const check = () => {
    if (m.t0 == null) return
    const now = performance.now() - m.t0
    if (m.url == null && location.pathname + location.search !== from) m.url = now
    const c = area()
    if (m.fb == null && ((c && c.getAttribute('aria-busy') === 'true') || document.querySelector('.animate-nav-run'))) m.fb = now
    if (m.content == null && m.url != null) { const h = [...document.querySelectorAll('[data-page-ready]')].find((x) => x !== prev && x.isConnected && !x.closest('[data-loading]') && vis(x)); if (h) m.content = now }
  }
  new MutationObserver((recs) => { if (m.t0 == null) return; const c = area(); if (m.fb == null && c && recs.some((r) => r.type === 'childList' && c.contains(r.target) && !(r.target.closest && r.target.closest('[aria-hidden="true"]')))) m.fb = performance.now() - m.t0; check() }).observe(document, { subtree: true, childList: true, attributes: true })
  document.addEventListener('click', () => { if (m.t0 == null) { m.t0 = performance.now(); check() } }, true)
  const loop = () => { check(); requestAnimationFrame(loop) }; requestAnimationFrame(loop)
}
// A tap that ends on another document: the expression and the click time live in sessionStorage; every new document re-arms the loop.
window.__startLoop = () => { try { const e = sessionStorage.getItem('__expr'); if (!e) return; const f = new Function('return (' + e + ')'); window.__hit = null; const gen = window.__gen = (window.__gen || 0) + 1; const loop = () => { if (window.__gen !== gen) return; const t0 = +sessionStorage.getItem('__t0'); if (t0 && window.__hit == null) { try { if (f()) window.__hit = Date.now() - t0 } catch {} } requestAnimationFrame(loop) }; requestAnimationFrame(loop) } catch {} }
window.__startLoop()
window.__lcp = null
try { new PerformanceObserver((l) => { const e = l.getEntries(); window.__lcp = e[e.length - 1].startTime }).observe({ type: 'largest-contentful-paint', buffered: true }) } catch {}
`

/** One click navigation: `click()` performs it; resolves with the timers and the window's statements, transactions, auth calls. */
export async function clickMeasure(page, click, { timeout = 15000 } = {}) {
  await page.evaluate(() => window.__arm())
  await authReset()
  const m = mark()
  await click()
  const end = Date.now() + timeout
  let r
  while (Date.now() < end) { r = await page.evaluate(() => window.__m); if (r.content != null) break; await sleep(25) }
  const w = await since(m, 350)
  r = await page.evaluate(() => window.__m)
  const visible = [r.fb, r.url].filter((x) => x != null)
  return { firstVisibleMs: visible.length ? Math.min(...visible) : null, contentMs: r.content, stmts: w.stmts, tx: w.tx, auth: w.auth }
}

/** Wall-clock ms covered by a set of transactions from `breakdown` (they overlap when a page reads in parallel, so never a sum). */
export function covered(txs) {
  let total = 0, edge = -Infinity
  for (const u of [...txs].sort((a, b) => a.atMs - b.atMs)) { const end = u.atMs + u.ms; if (end > edge) { total += end - Math.max(u.atMs, edge); edge = end } }
  return Math.round(total)
}
