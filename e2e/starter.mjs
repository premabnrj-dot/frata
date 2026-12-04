// =============================================================================
// FILE: e2e/starter.mjs — THE STARTER, BUILT AND SERVED AGAINST THE E2E STACK (Starter 1 plan 0·1, 0·2;
// docs/plans/2026-12-04-starter-universal.md). Shared by 92-storefront-sale (its starter step) and 107-starter-pages.
//   - The starter is a partner's own app: it is built and run in a clean environment (nothing of the stack's: no database,
//     no public hosts), with FRRATA_KEY and FRRATA_API_ORIGIN only. A tiny proxy in front of the stack's app adds the API
//     host's `Host` header (the starter's fetch can't set one) and counts every read the starter makes.
//   - 0·2: `gateOn(origin)` reads the running starter as the 1·9 gate reads a preview (home, its first product and
//     collection, robots.txt, the measured page's scripts) and returns the gate's own `judge` verdict. The pure rules are
//     imported from src/domains/sites/gate.ts (Node strips the types); only the fetching is mirrored from
//     src/lib/sites/gate.ts, which is server-only.
// Test-only; nothing here is deployed.
// =============================================================================
import http from 'node:http'
import { execFileSync, spawn } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, rmSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { CONSOLE, OWN_DOMAIN, PORT_OFFSET, PORTS, USERS } from './constants.mjs'
import { expectToast, signedIn } from './lib.mjs'
import { GATE_LIMITS, firstLink, judge, scriptSources } from '../src/domains/sites/gate.ts'

export const ROOT = new URL('..', import.meta.url).pathname
export const STARTER_DIR = `${ROOT}kit/starter`
export const API_HOST = 'api.localhost'
const PROXY_PORT = 4092 + PORT_OFFSET
const START_PORT = 4093 + PORT_OFFSET

/**
 * The store's Website pointed at its own domain with one live key made in the Console, as a brand does it (a live key
 * answers only while the Website runs elsewhere: drizzle/0142). `domainId` is a row id of the caller's own. Runs `fn(key)`
 * and puts everything back THROUGH THE APP (its save purges the shop's cached settings; a bare database reset would leave
 * the cached siteOrigin moving every later flow's shop pages to the site), then resets the rows.
 */
export async function withWebsite(t, domainId, fn) {
  const { db, browser } = t
  const [{ id: T }] = await db`select id from tenants where slug = 'kesar-studio'`
  const reset = async () => {
    await db`delete from storefront_keys where tenant_id = ${T}`
    await db`update shop_settings set site_origin = null, site_domain_id = null where tenant_id = ${T}`
    await db`delete from shop_domains where id = ${domainId}`
  }
  await reset()
  await db`insert into shop_domains (id, tenant_id, host, apex, with_www, claimed_by, proved_at, cert_ok_at) values (${domainId}, ${T}, ${OWN_DOMAIN}, ${OWN_DOMAIN}, false, ${USERS.owner.id}, now(), now())`
  const owner = await signedIn(browser, 'owner', { viewport: { width: 1280, height: 900 } })
  const p = await owner.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e) => t.errors.push(e.message))
  try {
    await p.goto(`${CONSOLE}/console/settings/website`)
    await p.getByRole('radio', { name: /Your own website/ }).click()
    await p.getByLabel('Unsaved changes').getByRole('button', { name: /^Save/ }).click()
    await expectToast(p, 'Saved', 'ok')
    await p.getByRole('button', { name: 'Create key' }).click()
    const dialog = p.getByRole('dialog', { name: 'Create key' })
    await dialog.getByRole('button', { name: 'Create key' }).click()
    await dialog.getByText('Copy this key now. We show it once.').waitFor()
    const key = (await dialog.textContent()).match(/frs_pub_[0-9A-Za-z]{38}/)?.[0] ?? ''
    if (!key) throw new Error('the Console made no key')
    await dialog.getByRole('button', { name: 'Done' }).click()
    return await fn(key)
  } finally {
    try {
      await p.goto(`${CONSOLE}/console/settings/website`)
      if (await p.getByRole('radio', { name: /Runs on Frrata/ }).getAttribute('aria-checked') !== 'true') {
        await p.getByRole('radio', { name: /Runs on Frrata/ }).click()
        await p.getByLabel('Unsaved changes').getByRole('button', { name: /^Save/ }).click()
        await p.getByRole('dialog', { name: 'Run your website on Frrata?' }).getByRole('button', { name: 'Run on Frrata' }).click()
        await expectToast(p, 'Saved', 'ok')
      }
    } catch (e) { console.error('     starter › putting the Website back through the app failed:', e.message) }
    await owner.close()
    await reset()
  }
}

/** The starter's own Next (its node_modules, after `npm ci` there), else the root's: the e2e stack always has the root's. */
const nextBin = () => existsSync(`${STARTER_DIR}/node_modules/next/dist/bin/next`) ? `${STARTER_DIR}/node_modules/next/dist/bin/next` : `${ROOT}node_modules/next/dist/bin/next`

/**
 * Builds the starter (check, next build, scan-bundle) against the stack and returns `serve()`. `env` adds to the clean
 * environment (e.g. VERCEL_ENV for a preview). Every read the starter makes passes through the proxy: `reads` is the list
 * of API paths since the last `resetReads()`.
 */
export async function buildStarter({ key, env: extra = {} }) {
  const reads = [], refused = []
  // A fixture rewrites the JSON the API answers (a paused shop, a menu three levels deep): `(path, json) => json` with the
  // path as the starter asked it ("shop", "content", "products/x/..."). The answer is buffered only while one is set.
  let fixture = null
  const proxy = http.createServer((req, res) => {
    reads.push(req.url)
    const headers = { ...req.headers, host: API_HOST, ...(fixture ? { 'accept-encoding': 'identity' } : {}) }
    const up = http.request({ host: '127.0.0.1', port: PORTS.app, path: req.url, method: req.method, headers }, (r) => {
      if (r.statusCode !== 200) refused.push(`${r.statusCode} ${req.url.replace(/\/k\/[^/]+\//, '/k/…/')}`)
      if (!fixture || ![200, 404].includes(r.statusCode) || !/json/.test(r.headers['content-type'] ?? '')) { res.writeHead(r.statusCode, r.headers); r.pipe(res); return }
      const chunks = []
      r.on('data', (c) => chunks.push(c))
      r.on('end', () => {
        const path = req.url.replace(/^\/2026-12\/k\/[^/]+\//, '').split('?')[0]
        const raw = Buffer.concat(chunks)
        // A 404 the fixture can answer (`json` is null: a page the seed shop doesn't have) becomes a 200; any other stays a 404.
        const out = fixture(path, r.statusCode === 404 ? null : JSON.parse(raw.toString('utf8')), req.url)
        if (r.statusCode === 404 && !out) { res.writeHead(404, r.headers); res.end(raw); return }
        const body = Buffer.from(JSON.stringify(out))
        const { 'transfer-encoding': _t, 'content-encoding': _c, ...keep } = r.headers
        res.writeHead(200, { ...keep, 'content-length': body.length }); res.end(body)
      })
    })
    up.on('error', () => { res.writeHead(502); res.end() }); req.pipe(up)
  }).listen(PROXY_PORT)
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, FRRATA_KEY: key, FRRATA_API_ORIGIN: `http://127.0.0.1:${PROXY_PORT}`, NEXT_TELEMETRY_DISABLED: '1', ...extra }
  const run = (args) => { try { execFileSync(process.execPath, args, { cwd: STARTER_DIR, env, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }) } catch (e) { throw new Error(`${args.join(' ')}\n${String(e.stdout ?? '').slice(-2000)}\n${String(e.stderr ?? '').slice(-2000)}`) } }
  const t0 = Date.now()
  try {
    run(['scripts/check.mjs'])
    run([nextBin(), 'build'])
    run(['scripts/scan-bundle.mjs'])
  } catch (e) { proxy.close(); throw e }
  const buildMs = Date.now() - t0
  const origin = `http://127.0.0.1:${START_PORT}`
  let srv = null
  return {
    origin, buildMs, reads, refused, resetReads: () => { reads.length = 0 },
    /** Serve from a cold cache with this fixture (or none: `null`); the starter keeps answers across restarts otherwise. */
    async useFixture(fn) { fixture = fn; await this.stopServer(); await this.serve({ cold: true }) },
    /** `next start` on the built starter; resolves when /bag answers. */
    async serve({ cold = false } = {}) {
      if (srv) throw new Error('the starter is already running')
      // Next keeps fetched answers in .next/cache/fetch-cache across restarts: a count of reads starts from none of them.
      if (cold) rmSync(`${STARTER_DIR}/.next/cache/fetch-cache`, { recursive: true, force: true })
      mkdirSync(`${ROOT}e2e/.out`, { recursive: true })
      const log = openSync(`${ROOT}e2e/.out/starter-server.log`, 'a') // the starter's own errors (a render that throws says why here)
      srv = spawn(process.execPath, [nextBin(), 'start', '-p', String(START_PORT)], { cwd: STARTER_DIR, env, stdio: ['ignore', log, log] })
      closeSync(log)
      const until = Date.now() + 30_000
      // A path that renders no page: a probe through /bag would warm the shop read and hide it from the count.
      while (Date.now() < until) { if (await fetch(`${origin}/_next/static/none.js`).catch(() => null)) return; await new Promise((r) => setTimeout(r, 150)) }
      throw new Error('the starter did not start')
    },
    async stopServer() {
      if (!srv) return
      const p = srv; srv = null
      const gone = new Promise((r) => p.once('exit', r)); p.kill(); await gone
    },
    async close() { await this.stopServer(); proxy.close() },
  }
}

/** A page's own scripts, read and gzipped. `kb` is what a browser downloads (a `nomodule` script, the old-browser
 *  polyfills, is not fetched by one that runs modules); `gateKb` is what the 1·9 gate adds up (every <script src>). */
export async function firstLoad(origin, html) {
  const { own, foreign } = scriptSources(html, origin)
  const legacy = new Set()
  for (const m of html.matchAll(/<script\b[^>]*>/gi)) {
    const src = /\bsrc\s*=\s*"([^"]*)"/i.exec(m[0])?.[1]
    if (src && /\bnomodule\b/i.test(m[0])) legacy.add(new URL(src, origin + '/').pathname)
  }
  let gz = 0, gateGz = 0
  await Promise.all(own.map(async (u) => {
    const size = gzipSync(Buffer.from(await (await fetch(u)).arrayBuffer())).length
    gateGz += size
    if (!legacy.has(new URL(u).pathname)) gz += size
  }))
  const kb = (n) => Math.round((n / 1024) * 10) / 10
  return { kb: kb(gz), gateKb: kb(gateGz), files: own.length, foreign }
}

/** 0·2: what the 1·9 gate would read on this running starter, judged by the gate's own `judge`. */
export async function gateOn(origin) {
  const get = async (path) => {
    try {
      const res = await fetch(origin + path, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(GATE_LIMITS.fetchMs) })
      const html = /^text\/html\b/i.test(res.headers.get('content-type') ?? '')
      return { kind: 'answer', status: res.status, html, body: res.status === 200 ? (await res.text()).slice(0, GATE_LIMITS.bodyBytes) : null }
    } catch { return { kind: 'unreachable' } }
  }
  const home = await get('/')
  const body = (g) => (g?.kind === 'answer' && g.status === 200 && g.html ? g.body : null)
  const homeHtml = body(home)
  const productPath = homeHtml ? firstLink(homeHtml, 'products') : null
  const collectionPath = homeHtml ? firstLink(homeHtml, 'collections') : null
  const [product, collection, robots] = await Promise.all([productPath ? get(productPath) : undefined, collectionPath ? get(collectionPath) : undefined, get('/robots.txt')])
  const htmls = [homeHtml, body(product), body(collection)].filter((x) => x !== null)
  const foreignScripts = htmls.reduce((a, h) => a + scriptSources(h, origin).foreign, 0)
  const measured = body(product) !== null ? 'product' : homeHtml !== null ? 'home' : null
  let scripts = null
  if (measured) {
    const own = scriptSources(measured === 'product' ? body(product) : homeHtml, origin).own
    const read = []
    let unread = 0
    for (const src of own.slice(0, GATE_LIMITS.scripts)) {
      const u = new URL(src), g = await get(u.pathname + u.search)
      if (g.kind === 'answer' && g.status === 200 && g.body !== null) read.push({ gzBytes: gzipSync(Buffer.from(g.body)).length, body: g.body })
      else unread++
    }
    scripts = { page: measured, found: own.length, read, unread }
  }
  return judge({ home, robots, foreignScripts, scripts,
    product: productPath && product ? { path: productPath, got: product } : null,
    collection: collectionPath && collection ? { path: collectionPath, got: collection } : null })
}
