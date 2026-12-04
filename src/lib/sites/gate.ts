import 'server-only'
import { gzipSync } from 'node:zlib'
import { sql } from 'drizzle-orm'
import { cronDb, StudioCronDbMissing, withCronTenant } from '@/lib/db/studio-cron'
import { FRRATA_SITES_BYPASS_SECRET } from '@/lib/env'
import { readCapped } from '@/lib/http/capped'
import { fetchWithTimeout } from '@/lib/http/timeout'
import { errName } from '@/lib/log'
import {
  BYPASS_HEADER, CHECKS_VERSION, GATE_LIMITS, UNREACHABLE_RETRY_MINUTES, anyUnreachable, firstLink, hostRefused, judge, onOrigin, parseBypassSecrets,
  scriptSources, type GateInput, type Got, type Scripts, type Verdict,
} from '@/domains/sites/gate'
import { previewOrigin } from '@/domains/sites/team'

// =============================================================================
// FILE: src/lib/sites/gate.ts — THE GATE ON A READY PREVIEW (V2a 1·9, the pilot's cut of V2a·6; plan
// docs/plans/2026-11-24-v2a-builds-and-previews.md § Pilot re-cut, the 1·9 constraints; Q4, Q9; ADR-0006).
//   - The row before the request: a ready deployment with no verdict IS the gate's work (app_site_to_check, ids and the
//     kept URL only, as frata_studio_cron). It is read in its own short transaction, closed before any fetch; the
//     verdict is written in another, once (app_site_checks: `checked_at is null`), so two runners only waste a fetch.
//   - When: after app_site_deployment_seen committed `ready` — in the GitHub webhook's after() (that store) and from
//     /api/cron/drain (every store, after its events window, beside the sweeps). Never inside a transaction.
//   - Where: only the row's own preview origin (previewOrigin: `site-<8>-…-<team slug>.vercel.app`, https); every
//     request is re-checked against it before it is sent (and before any bypass header is attached); `redirect:
//     'manual'` (a redirect is a failed answer, never followed); 5 s a request, 20 s a preview, 1 MB a body, 30 scripts.
//   - The bypass secret: FRRATA_SITES_BYPASS_SECRET through secret() (src/lib/env.ts), named only here (check:studio);
//     a map of one secret per Vercel project (parseBypassSecrets, security MED-1), so a row gets only its own project's
//     (the site row's host_project_id, from app_site_to_check). Never logged, never in a verdict.
//   - No secret for the row's project (unset, as production is): the gate reads the same origin with NO bypass header
//     (owner 2026-12-04, "Link today, own address later": the sites project's previews have Deployment Protection off,
//     so a preview opens for whoever has its long random link). V2a 1b's own preview domain turns protection back on
//     and brings the server-side bypass back, before outside partners use Studio.
//   - A preview that did not answer at all (timeout, refused) is asked again by the next drain for 30 minutes after it
//     was ready, then judged as it is. Any answer (a 404; a 401 or 403 because protection is on and no bypass was sent
//     or it was refused) is judged at once: a failed verdict the card words as a page that asks for a sign-in.
// Logs carry our codes and error names only, never a page, a URL's secret or a header.
// =============================================================================

const BYPASS_SECRETS = parseBypassSecrets(FRRATA_SITES_BYPASS_SECRET)

/** The fetch the gate uses (tests hand a fake preview host here; production is fetchWithTimeout). */
export type Fetcher = (url: string, init: RequestInit, ms: number) => Promise<Response>
export type GateDeps = { fetcher?: Fetcher; secrets?: ReadonlyMap<string, string>; now?: () => number }
export type GateCode = 'passed' | 'failed' | 'waiting' | 'already' | 'error'
type Row = { tenant_id: string; site_id: string; project_id: string | null; deployment_id: string; url: string | null; ready_at: Date | string }

/** Reads one preview: home, its first product and collection, robots.txt, and the measured page's own scripts. The bypass
 *  header goes only with a secret, and only to `origin`; null sends none. */
export async function readPreview(origin: string, secret: string | null, fetcher: Fetcher = fetchWithTimeout): Promise<GateInput> {
  const total = new AbortController()
  const timer = setTimeout(() => total.abort(new Error('gate: 20 s')), GATE_LIMITS.totalMs)
  ;(timer as { unref?: () => void }).unref?.()
  const get = async (path: string): Promise<Got> => {
    const url = origin + path
    if (!onOrigin(url, origin)) return { kind: 'unreachable' } // a path is ours (firstLink, scriptSources); never another host
    try {
      const res = await fetcher(url, { method: 'GET', redirect: 'manual', cache: 'no-store', signal: total.signal,
        headers: secret ? { [BYPASS_HEADER]: secret, 'user-agent': 'FrrataGate/1' } : { 'user-agent': 'FrrataGate/1' } }, GATE_LIMITS.fetchMs)
      const html = /^text\/html\b/i.test(res.headers.get('content-type') ?? '')
      if (res.status !== 200) { await res.body?.cancel().catch(() => {}); return { kind: 'answer', status: res.status, html, body: null } }
      return { kind: 'answer', status: res.status, html, body: await readCapped(res, GATE_LIMITS.bodyBytes) }
    } catch {
      return { kind: 'unreachable' }
    }
  }
  try {
    const home = await get('/')
    const body = (g: Got | undefined) => (g?.kind === 'answer' && g.status === 200 && g.html ? g.body : null)
    const homeHtml = body(home)
    const productPath = homeHtml ? firstLink(homeHtml, 'products') : null
    const collectionPath = homeHtml ? firstLink(homeHtml, 'collections') : null
    const [product, collection, robots] = await Promise.all([
      productPath ? get(productPath) : undefined, collectionPath ? get(collectionPath) : undefined, get('/robots.txt')])
    const htmls = [homeHtml, body(product), body(collection)].filter((x): x is string => x !== null)
    const foreignScripts = htmls.reduce((a, h) => a + scriptSources(h, origin).foreign, 0)
    // First load is measured on the product page (the shop's budget is a product page's), else on home.
    const measured: Scripts['page'] | null = body(product) !== null ? 'product' : homeHtml !== null ? 'home' : null
    let scripts: Scripts | null = null
    if (measured) {
      const own = scriptSources(measured === 'product' ? body(product)! : homeHtml!, origin).own
      const read: Scripts['read'] = []
      let unread = 0
      const queue = own.slice(0, GATE_LIMITS.scripts)
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let src = queue.shift(); src !== undefined; src = queue.shift()) {
          const g = await get(new URL(src).pathname + new URL(src).search)
          if (g.kind === 'answer' && g.status === 200 && g.body !== null) read.push({ gzBytes: gzipSync(Buffer.from(g.body)).length, body: g.body })
          else unread++
        }
      }))
      scripts = { page: measured, found: own.length, read, unread }
    }
    return {
      home, robots, foreignScripts, scripts,
      product: productPath && product ? { path: productPath, got: product } : null,
      collection: collectionPath && collection ? { path: collectionPath, got: collection } : null,
    }
  } finally {
    clearTimeout(timer)
  }
}

/** One ready row: read (outside any transaction), judge, and write the verdict once as the runner's login. */
async function checkOne(r: Row, secrets: ReadonlyMap<string, string>, fetcher: Fetcher, now: () => number): Promise<GateCode> {
  const origin = previewOrigin(r.url, r.site_id)
  let verdict: Verdict
  if (!origin) verdict = hostRefused()
  else {
    // The row's own project's secret, never another's; none for it: read without one (owner 2026-12-04, protection off).
    const secret = (r.project_id ? secrets.get(r.project_id) : undefined) ?? null
    const input = await readPreview(origin, secret, fetcher)
    if (anyUnreachable(input) && now() - new Date(r.ready_at).getTime() < UNREACHABLE_RETRY_MINUTES * 60_000) return 'waiting'
    verdict = judge(input)
  }
  const [w] = await withCronTenant(r.tenant_id, (tx) => tx.execute<{ ok: boolean }>(
    sql`select app_site_checks(${r.deployment_id}::uuid, ${verdict.passed}, ${JSON.stringify(verdict.checks)}::jsonb, ${CHECKS_VERSION}) as ok`))
  return !w?.ok ? 'already' : verdict.passed ? 'passed' : 'failed'
}

/** The ready previews with no verdict yet: one store's (the webhook's after()) or every store's (the drain), at most
 *  `limit`, each started only while a whole 20 s still fits before `deadline`. Answers how many verdicts it wrote. */
export async function checkReadyPreviews(o: { tenantId?: string; limit: number; deadline: number }, deps: GateDeps = {}): Promise<number> {
  const secrets = deps.secrets ?? BYPASS_SECRETS
  const fetcher = deps.fetcher ?? fetchWithTimeout
  const now = deps.now ?? Date.now
  const list = sql`select tenant_id, site_id, project_id, deployment_id, url, ready_at from app_site_to_check(${o.limit})`
  let rows: Row[]
  try {
    rows = o.tenantId ? [...await withCronTenant(o.tenantId, (tx) => tx.execute<Row>(list))] : [...await cronDb().execute<Row>(list)]
  } catch (e) {
    if (!(e instanceof StudioCronDbMissing)) console.error('[sites] gate list', errName(e))
    return 0
  }
  let written = 0
  for (const r of rows) {
    if (now() + GATE_LIMITS.totalMs > o.deadline) break
    const code = await checkOne(r, secrets, fetcher, now).catch((e) => { console.error('[sites] gate', errName(e)); return 'error' as const })
    if (code === 'passed' || code === 'failed') written++
  }
  return written
}
