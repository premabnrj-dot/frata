// =============================================================================
// FILE: src/domains/sites/gate.ts — WHAT A READY PREVIEW MUST SHOW BEFORE IT COUNTS AS CHECKED (V2a 1·9, the pilot's cut
// of V2a·6; plan docs/plans/2026-11-24-v2a-builds-and-previews.md § Pilot re-cut, the 1·9 constraints, Q4 and Q9). Pure:
// src/lib/sites/gate.ts fetches the pages and hands their text here; this file decides.
//   - Where: only the row's own preview host, `site-<first 8 of the site id>-…-<frrata-sites slug>.vercel.app` over https,
//     which is also app_site_url_ok's rule (drizzle/0209). The bypass secret goes to that origin and nowhere else.
//   - What (the plan's list, no more): home, a product and a collection page each answer 200 with HTML; no script from
//     another origin; the product page's first-load script ≤ 120 kB gzipped (the shop's budget, speed L10), summed over the
//     `<script src>` a module-capable browser fetches: a `nomodule` script (Next's ~39 kB polyfills) is neither summed nor
//     counted, but a `nomodule` script from another origin is still refused; no merchant
//     cost field (ADR-0003) and no storefront-key-shaped string in any page or script; for the pilot (Q9), every page
//     says `noindex` and robots.txt disallows everything.
//   - The verdict is codes, numbers and our own validated paths only: never a byte of the site's text, so a card renders
//     it as text with nothing of the site's to run (the 1·9 constraint).
// Pages are read with regular expressions over text, never an HTML parser that could run a script.
// The team slug and the preview-host rule are ./team.ts's (one constant, LOW-3).
// =============================================================================

/** The version written beside each verdict (`site_deployments.checks_version`): a new check is a new version. */
export const CHECKS_VERSION = 1
/** Vercel's Protection Bypass for Automation header (read in Vercel's docs, 2026-12-01:
 *  vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation). */
export const BYPASS_HEADER = 'x-vercel-protection-bypass'
/** FRRATA_SITES_BYPASS_SECRET is a map, never one shared value (security MED-1, 2026-12-01): JSON `{"prj_…": "<secret>"}`,
 *  one Vercel project per site and one unique secret per project, so one site's code that read its own secret opens no
 *  other site's previews. Anything else (not JSON, a key that isn't a project id, a value under 16 characters or one used
 *  by two projects) reads as no secrets at all: no bypass is sent (the gate reads the preview without one, owner 2026-12-04). Rotated at go-live (plan § 1·0). */
export function parseBypassSecrets(raw: string | null | undefined): ReadonlyMap<string, string> {
  const none = new Map<string, string>()
  if (!raw) return none
  let o: unknown
  try { o = JSON.parse(raw) } catch { return none }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return none
  const out = new Map<string, string>()
  const seen = new Set<string>()
  for (const [k, v] of Object.entries(o)) {
    if (!/^prj_[A-Za-z0-9]{1,64}$/.test(k) || typeof v !== 'string' || !/^[\x21-\x7e]{16,256}$/.test(v) || seen.has(v)) return none
    seen.add(v)
    out.set(k, v)
  }
  return out
}
/** The plan's limits: 5 s a request, 20 s a preview, 1 MB a body; at most 30 scripts read; 120 kB gzipped first load. */
export const GATE_LIMITS = { fetchMs: 5_000, totalMs: 20_000, bodyBytes: 1_048_576, scripts: 30, firstLoadKb: 120 } as const
/** A preview that did not answer at all is asked again for this long after it was ready, then judged as it is. */
export const UNREACHABLE_RETRY_MINUTES = 30
/** Q9: the pilot's test site blocks search engines (robots.txt and `noindex`) before it is promoted. */
export const PILOT_NOINDEX = true
/** The merchant-cost field names (ADR-0003): the same list as scripts/cost-sentinels.mjs (pinned by gate.test.ts). */
export const COST_FIELDS = ['cogs', 'forwardShipping', 'rtoShipping', 'courierCodFee', 'shipCostDelivery', 'shipCostReturn', 'shipCostCod',
  'gatewayBps', 'platformFee', 'adCost', 'codFee', 'unitCost', 'unit_cost', 'budgetLeft', 'useCount'] as const

/** True when `url` is exactly on `origin` (the only place the bypass header may go). */
export function onOrigin(url: string, origin: string): boolean {
  try { return new URL(url).origin === origin } catch { return false }
}

const HANDLE = '[a-z0-9][a-z0-9-]{0,79}'
/** The first link on a page to a product or a collection, as a path of ours (`/products/<handle>`), or null. */
export function firstLink(html: string, kind: 'products' | 'collections'): string | null {
  const m = new RegExp(`\\bhref\\s*=\\s*["'](/${kind}/${HANDLE})["'?#]`).exec(html)
  return m ? m[1]! : null
}

/** A script tag carries the boolean `nomodule` attribute (any case, bare or valued). Quoted values are blanked first so a
 *  src like `/nomodule.js` does not count. */
const hasNomodule = (tag: string): boolean =>
  /\snomodule(?=[\s=/>]|$)/i.test(tag.replace(/"[^"]*"|'[^']*'/g, '""'))

/** A page's `<script src>`: the ones on `origin` (absolute, unique) and how many point anywhere else. A `nomodule` script
 *  on `origin` is skipped (no module-capable browser fetches it); one on another origin still counts as foreign. */
export function scriptSources(html: string, origin: string): { own: string[]; foreign: number } {
  const own = new Set<string>()
  let foreign = 0
  for (const m of html.matchAll(/<script\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi)) {
    const src = (m[1] ?? m[2] ?? m[3] ?? '').trim()
    let abs: URL | null = null
    try { abs = new URL(src, origin + '/') } catch { abs = null }
    if (abs && abs.origin === origin) { if (!hasNomodule(m[0])) own.add(abs.origin + abs.pathname + abs.search) }
    else foreign++
  }
  return { own: [...own], foreign }
}

/** A `<meta name="robots">` (or googlebot) whose content says `noindex`. */
export function hasNoindexMeta(html: string): boolean {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0]
    const name = /\bname\s*=\s*["']?([a-z-]+)/i.exec(tag)?.[1]?.toLowerCase()
    const content = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1]?.toLowerCase() ?? ''
    if ((name === 'robots' || name === 'googlebot') && /\bnoindex\b/.test(content)) return true
  }
  return false
}

/** robots.txt has a `User-agent: *` group with `Disallow: /` (everything). */
export function robotsBlocksAll(txt: string): boolean {
  let star = false, inAgents = false
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim()
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line)
    if (!m) continue
    const key = m[1]!.toLowerCase(), value = m[2]!.trim()
    if (key === 'user-agent') { star = inAgents ? star || value === '*' : value === '*'; inAgents = true; continue }
    inAgents = false
    if (star && key === 'disallow' && value === '/') return true
  }
  return false
}

const COST = new RegExp(`\\b(${COST_FIELDS.join('|')})\\b`, 'g')
/** The merchant-cost field names a text carries (each once). */
export function costFieldsIn(text: string): string[] {
  return [...new Set([...text.matchAll(COST)].map((m) => m[1]!))]
}

/** A storefront key's shape (src/domains/storefront-api/keys.ts): a key belongs on the site's server, never in a page. */
export const hasKeyShape = (text: string): boolean => /frs_(?:pub|test|build)_[0-9A-Za-z]{38}(?![0-9A-Za-z])/.test(text)

/** One fetched page as the lib saw it: an answer (its body null when over the cap), or nothing (timeout, refused). */
export type Got = { kind: 'answer'; status: number; html: boolean; body: string | null } | { kind: 'unreachable' }
/** The scripts of the page measured for first load. */
export type Scripts = { page: 'home' | 'product'; found: number; read: { gzBytes: number; body: string }[]; unread: number }
export type GateInput = {
  home: Got
  product: { path: string; got: Got } | null
  collection: { path: string; got: Got } | null
  robots: Got
  /** Scripts from another origin, summed over the HTML pages. */
  foreignScripts: number
  scripts: Scripts | null
}

export type CheckId = 'host' | 'answers' | 'linked' | 'own_scripts' | 'first_load' | 'no_cost' | 'no_key' | 'noindex' | 'robots_blocks'
export type CheckPage = 'home' | 'product' | 'collection' | 'robots' | 'scripts'
/** One check: our code, the page, pass or not, and numbers or our own path only. */
export type CheckItem = { id: CheckId; page: CheckPage; ok: boolean; status?: number; kb?: number; count?: number; path?: string; skipped?: true }
export type Verdict = { passed: boolean; checks: { v: number; items: CheckItem[] } }

const answered = (g: Got): g is Extract<Got, { kind: 'answer' }> => g.kind === 'answer'
const textOk = (g: Got) => answered(g) && g.status === 200 && g.body !== null
const pageOk = (g: Got) => textOk(g) && answered(g) && g.html

/** Did any page not answer at all (a timeout or a refused connection)? The lib asks again a while before judging. */
export function anyUnreachable(i: GateInput): boolean {
  return [i.home, i.product?.got, i.collection?.got, i.robots].some((g) => g?.kind === 'unreachable')
}

/** The verdict from what was fetched. Every check is listed; the preview passes only when all pass. */
export function judge(i: GateInput): Verdict {
  const items: CheckItem[] = []
  const answer = (page: CheckPage, g: Got, path?: string) => items.push({ id: 'answers', page, ok: page === 'robots' ? textOk(g) : pageOk(g),
    ...(answered(g) ? { status: g.status } : {}), ...(path ? { path } : {}) })
  const content = (page: CheckPage, text: string) => {
    const cost = costFieldsIn(text).length
    items.push({ id: 'no_cost', page, ok: cost === 0, ...(cost ? { count: cost } : {}) })
    items.push({ id: 'no_key', page, ok: !hasKeyShape(text) })
  }
  const pages: [CheckPage, Got, string | undefined][] = [['home', i.home, undefined]]
  answer('home', i.home)
  if (i.product) { answer('product', i.product.got, i.product.path); pages.push(['product', i.product.got, i.product.path]) }
  else items.push({ id: 'linked', page: 'product', ok: false })
  if (i.collection) { answer('collection', i.collection.got, i.collection.path); pages.push(['collection', i.collection.got, i.collection.path]) }
  else items.push({ id: 'linked', page: 'collection', ok: true, skipped: true })
  for (const [page, g] of pages) {
    if (!pageOk(g) || !answered(g) || g.body === null) continue
    content(page, g.body)
    if (PILOT_NOINDEX) items.push({ id: 'noindex', page, ok: hasNoindexMeta(g.body) })
  }
  items.push({ id: 'own_scripts', page: 'scripts', ok: i.foreignScripts === 0, ...(i.foreignScripts ? { count: i.foreignScripts } : {}) })
  if (i.scripts) {
    const s = i.scripts
    const kb = Math.round((s.read.reduce((a, r) => a + r.gzBytes, 0) / 1024) * 10) / 10
    items.push({ id: 'first_load', page: s.page, ok: s.unread === 0 && s.found <= GATE_LIMITS.scripts && kb <= GATE_LIMITS.firstLoadKb, kb,
      ...(s.unread ? { count: s.unread } : {}) })
    content('scripts', s.read.map((r) => r.body).join('\n'))
  } else items.push({ id: 'first_load', page: 'product', ok: false })
  if (PILOT_NOINDEX) {
    answer('robots', i.robots)
    const r = i.robots
    items.push({ id: 'robots_blocks', page: 'robots', ok: textOk(r) && answered(r) && robotsBlocksAll(r.body ?? '') })
  }
  return { passed: items.every((x) => x.ok), checks: { v: CHECKS_VERSION, items } }
}

/** The verdict for a ready row whose URL is not this site's preview host (or was not kept): nothing is fetched. */
export const hostRefused = (): Verdict => ({ passed: false, checks: { v: CHECKS_VERSION, items: [{ id: 'host', page: 'home', ok: false }] } })
