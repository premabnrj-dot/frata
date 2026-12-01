import { csvCell } from '@/domains/csv'
import { countOf, percentile, shareWithin } from '@/domains/speed/histogram'
import { byPeriod, bySurface, type RouteRollup } from '@/domains/speed/rollups'
import { shopRouteOf, surfaceOfPath } from '@/domains/speed/routes'
import type { StatementDelta } from '@/domains/speed/statements'
import { MIN_SAMPLES, SIGNED_IN, SURFACES, TARGETS, targetOf, type PerfMetric, type Surface, type Target } from '@/domains/speed/targets'
import { verdictOf, type Verdict } from '@/domains/speed/verdict'
import type { VercelRoute, VercelSpeedData } from '@/domains/speed/vercel'
import { speedNumber } from './speed-words'

// =============================================================================
// FILE: src/domains/admin/speed-view.ts — WHAT ADMIN › SPEED SHOWS, from the loaders' rows (plan 2026-11-29-speed SP·0 0·12;
// mockup docs/mockups/2026-11-29-admin-speed.html). Pure: periods, the four surface cards, the Pages table, the database
// and background figures, the timings export. The page only draws what this returns.
// =============================================================================

const DAY = 86_400_000
const IST_MS = 19_800_000

// ── Periods ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export const PERIODS = ['24h', '7d', '28d'] as const
export type PeriodKey = (typeof PERIODS)[number]
export const PERIOD_WORDS: Readonly<Record<PeriodKey, string>> = { '24h': '24 hours', '7d': '7 days', '28d': '28 days' }
export const periodOf = (v: string | undefined): PeriodKey => (PERIODS as readonly string[]).includes(v ?? '') ? v as PeriodKey : '28d'

const istDay = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10)

/** What admin_perf is asked for, and the first hour or day a row must carry to belong to the period. The 24 hours read
 *  two IST days by the hour (at most 7 are allowed) and keep the rows from this hour yesterday. */
export function periodWindow(p: PeriodKey, now: Date): { from: string; to: string; hourly: boolean; since: string } {
  if (p === '24h') {
    const back = new Date(now.getTime() - DAY)
    return { from: istDay(back), to: istDay(now), hourly: true, since: `${new Date(back.getTime() + IST_MS).toISOString().slice(0, 13)}:00` }
  }
  const days = p === '7d' ? 7 : 28
  const from = istDay(new Date(now.getTime() - (days - 1) * DAY))
  return { from, to: istDay(now), hourly: false, since: from }
}

export const inPeriod = (rows: readonly RouteRollup[], since: string): RouteRollup[] => rows.filter((r) => r.at >= since)

// ── Verdict, in the words a person reads ─────────────────────────────────────────────────────────────────────────────

export type Tone = 'inside' | 'near' | 'outside' | 'few'
/** A missed target is "near" when the p75 is within the limit and nine in ten events are too (mockup: 2.3 s against 2.0 / 2.5). */
export const NEAR_INSIDE = 0.9
export const TONE_WORDS: Readonly<Record<Tone, string>> = { inside: 'Inside target', near: 'Near target', outside: 'Outside target', few: 'Too few clicks' }
export const TONE_BADGE: Readonly<Record<Tone, 'ok' | 'warn' | 'danger' | 'neutral'>> = { inside: 'ok', near: 'warn', outside: 'danger', few: 'neutral' }

export function toneOf(v: Verdict, t: Pick<Target, 'limit'>): Tone {
  if (v.state === 'too_few') return 'few'
  if (v.state === 'met') return 'inside'
  return v.p75 !== null && v.p75 <= t.limit && v.inside !== null && v.inside >= NEAR_INSIDE ? 'near' : 'outside'
}

const RANK: Record<Tone, number> = { outside: 3, near: 2, inside: 1, few: 0 }
export const worst = (tones: readonly Tone[]): Tone => tones.reduce<Tone>((a, t) => RANK[t] > RANK[a] ? t : a, 'few')

/** "88.1 %" */
export const percentWords = (share: number | null): string => share === null ? '—' : `${(Math.floor(share * 1000) / 10).toFixed(1)} %`
/** "1,027 ms" for the figures (the words module's 1.0 s reads badly beside a table of ms). */
export const msWords = (v: number | null): string => v === null ? '—' : v < 10_000 ? `${Math.round(v).toLocaleString('en-IN')} ms` : speedNumber(v, 'ms')

// ── Pages and their names ────────────────────────────────────────────────────────────────────────────────────────────

const SURFACE_LABEL: Record<Surface, string> = { console: 'Console', admin: 'Frrata Admin', partner: 'Partner', shop: 'Store' }
export const surfaceLabel = (s: Surface): string => SURFACE_LABEL[s]
export const isSurface = (v: string | undefined): v is Surface => (SURFACES as readonly string[]).includes(v ?? '')

const ROOT: Record<Surface, string> = { console: 'Home', admin: 'Today', partner: 'Clients', shop: 'Home' }
const SINGULAR: Record<string, string> = { analytics: 'source', settings: 'section', apps: 'app', preview: 'page', 'theme-preview': 'page', 'studio-preview': 'page', clients: 'client', policies: 'policy', billing: 'invoice', plans: 'plan', themes: 'theme' }
const sentence = (s: string) => { const t = s.replace(/[-_]/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1) }
const article = (w: string) => (/^[aeiou]/i.test(w) ? 'an' : 'a') + ' ' + w

/** "/console/products/[handle]" → "Console › a product"; "/admin" → "Admin › Today"; "/" on a shop → "Shop › Home". */
export function pageName(surface: Surface, route: string): string {
  const segs = route.split('/').filter(Boolean).filter((_, i) => surface === 'shop' || i > 0)
  if (!segs.length) return `${SURFACE_LABEL[surface]} › ${ROOT[surface]}`
  const out: string[] = []
  segs.forEach((s, i) => {
    if (s.startsWith('[')) {
      const prev = segs[i - 1] ?? ''
      const one = SINGULAR[prev] ?? (prev.endsWith('ies') ? `${prev.slice(0, -3)}y` : prev.replace(/s$/, ''))
      if (out.length && segs[i - 1] === prev) out.pop()
      out.push(article((one || 'page').replace(/[-_]/g, ' ')))
    } else out.push(sentence(s))
  })
  return `${SURFACE_LABEL[surface]} › ${out.join(' › ')}`
}

/** A Vercel route as the page it is: signed-in templates as they are, a shop's under "/s/[host]". Anything else (an API route, sign-in): not a page. */
export function vercelPage(route: string): { surface: Surface; route: string } | null {
  if (route === '/s/[host]' || route.startsWith('/s/[host]/')) {
    const rest = route.slice('/s/[host]'.length) || '/'
    return { surface: 'shop', route: shopRouteOf(rest) === 'other' ? rest : shopRouteOf(rest) }
  }
  const surface = surfaceOfPath(route)
  return surface ? { surface, route } : null
}

export type PageRow = {
  key: string
  surface: Surface
  route: string
  name: string
  calls: number | null
  serverP75: number | null
  serverP95: number | null
  errors: number
  timeouts: number
  /** The click measure: the new page's content on signed-in pages, LCP on a shop's. */
  metric: 'nav' | 'lcp'
  clickN: number
  clickP75: number | null
  clickP95: number | null
  inside: number | null
  tone: Tone
  target: Target
}

export const rowKey = (surface: Surface, route: string) => `${surface}:${route}`

/** Every page seen by Vercel or by a browser, joined by surface and template. */
export function pageRows(routes: readonly RouteRollup[], vercel: VercelSpeedData | null): PageRow[] {
  const clicks = new Map<string, { surface: Surface; route: string; metric: 'nav' | 'lcp'; buckets: number[] }>()
  for (const r of routes) {
    const wanted = r.surface === 'shop' ? 'lcp' : 'nav'
    if (r.metric !== wanted) continue
    const key = rowKey(r.surface, r.route)
    const have = clicks.get(key)
    if (have) have.buckets = have.buckets.map((c, i) => c + (r.buckets[i] ?? 0))
    else clicks.set(key, { surface: r.surface, route: r.route, metric: wanted, buckets: [...r.buckets] })
  }
  const server = new Map<string, VercelRoute>()
  for (const v of vercel?.routes ?? []) {
    const p = vercelPage(v.route)
    if (!p) continue
    const k = rowKey(p.surface, p.route), had = server.get(k)
    server.set(k, had ? { ...had, invocations: had.invocations + v.invocations, errors: had.errors + v.errors, timeouts: had.timeouts + v.timeouts, ttfbP75: Math.max(had.ttfbP75 ?? 0, v.ttfbP75 ?? 0) || null, ttfbP95: Math.max(had.ttfbP95 ?? 0, v.ttfbP95 ?? 0) || null } : v)
  }
  const keys = new Set([...clicks.keys(), ...server.keys()])
  return [...keys].map((key): PageRow => {
    const c = clicks.get(key), s = server.get(key)
    const [surface, ...rest] = key.split(':') as [Surface, ...string[]]
    const route = rest.join(':')
    const metric = surface === 'shop' ? 'lcp' : 'nav'
    const target = targetOf(metric)!
    const buckets = c?.buckets ?? []
    const v = c ? verdictOf(buckets, target) : null
    return {
      key, surface, route, name: pageName(surface, route),
      calls: s ? s.invocations : null, serverP75: s?.ttfbP75 ?? null, serverP95: s?.ttfbP95 ?? null, errors: s?.errors ?? 0, timeouts: s?.timeouts ?? 0,
      metric, clickN: c ? countOf(buckets) : 0, clickP75: c ? percentile(buckets, 0.75) : null, clickP95: c ? percentile(buckets, 0.95) : null,
      inside: c ? shareWithin(buckets, target.limit) : null, tone: v ? toneOf(v, target) : 'few', target,
    }
  }).sort((a, b) => RANK[b.tone] - RANK[a.tone] || (b.clickP75 ?? -1) - (a.clickP75 ?? -1) || (b.serverP95 ?? -1) - (a.serverP95 ?? -1) || a.name.localeCompare(b.name))
}

export type PagesFilter = { surface: Surface | null; outside: boolean }
export const filterPages = (rows: readonly PageRow[], f: PagesFilter): PageRow[] =>
  rows.filter((r) => (!f.surface || r.surface === f.surface) && (!f.outside || r.tone === 'outside' || r.tone === 'near'))

/** "Outside target" in the filter chips counts a missed target, near or far. */
export const isMissed = (r: PageRow): boolean => r.tone === 'outside' || r.tone === 'near'

export const PAGE_SIZE = 20
export function pageSlice<T>(rows: readonly T[], page: number, size = PAGE_SIZE): { page: number; pages: number; first: number; shown: T[] } {
  const pages = Math.max(1, Math.ceil(rows.length / size))
  const p = Math.min(pages, Math.max(1, Math.floor(page) || 1))
  return { page: p, pages, first: (p - 1) * size + 1, shown: rows.slice((p - 1) * size, p * size) }
}

// ── The four surface cards ───────────────────────────────────────────────────────────────────────────────────────────

export const CARDS: readonly { surface: Surface; name: string; metric: PerfMetric; caption: string }[] = [
  { surface: 'shop', name: 'Shoppers', metric: 'lcp', caption: 'LCP p75' },
  { surface: 'console', name: 'Merchants', metric: 'nav', caption: 'Click to content p75' },
  { surface: 'partner', name: 'Partners', metric: 'nav', caption: 'Click to content p75' },
  { surface: 'admin', name: 'Staff', metric: 'nav', caption: 'Click to content p75' },
]

export type SurfaceCard = {
  surface: Surface
  name: string
  tone: Tone
  caption: string
  value: string | null
  at: number | null
  good: string
  limit: string
  goodMs: number
  limitMs: number
  trend: number[]
  inp: string
  serverP95: string
  inside: string
  events: number
}

/** The slowest server p95 among a surface's pages with enough calls (the page it is is named in the figures). */
export function slowestServer(rows: readonly PageRow[], surfaces: readonly Surface[]): PageRow | null {
  return rows.filter((r) => surfaces.includes(r.surface) && (r.calls ?? 0) >= MIN_SAMPLES && r.serverP95 !== null)
    .reduce<PageRow | null>((a, r) => (!a || r.serverP95! > a.serverP95! ? r : a), null)
}

export function surfaceCards(routes: readonly RouteRollup[], pages: readonly PageRow[]): SurfaceCard[] {
  const merged = bySurface(routes)
  const buckets = (surface: Surface, metric: PerfMetric) => merged.find((m) => m.surface === surface && m.metric === metric)?.buckets ?? null
  return CARDS.map((c) => {
    const target = targetOf(c.metric)!
    const b = buckets(c.surface, c.metric)
    const p75 = b ? percentile(b, 0.75) : null
    const inp = buckets(c.surface, 'inp')
    const tones: Tone[] = []
    for (const t of TARGETS) {
      if (t.source !== 'browser' || !t.metric || !t.surfaces.includes(c.surface)) continue
      const tb = buckets(c.surface, t.metric)
      tones.push(tb ? toneOf(verdictOf(tb, t), t) : 'few')
    }
    const server = slowestServer(pages, [c.surface])
    return {
      surface: c.surface, name: c.name, tone: worst(tones), caption: c.caption,
      value: p75 === null ? null : speedNumber(p75, target.unit), at: p75, good: speedNumber(target.good, target.unit), limit: speedNumber(target.limit, target.unit), goodMs: target.good, limitMs: target.limit,
      trend: byPeriod(routes, c.surface, c.metric).filter((p) => p.n > 0).map((p) => percentile(p.buckets, 0.75)).filter((v): v is number => v !== null),
      inp: inp && countOf(inp) >= MIN_SAMPLES ? msWords(percentile(inp, 0.75)) : '—',
      serverP95: server ? msWords(server.serverP95) : '—',
      inside: b && countOf(b) >= MIN_SAMPLES ? percentWords(shareWithin(b, target.limit)) : '—',
      events: b ? countOf(b) : 0,
    }
  })
}

/** The surfaces whose worst target is far outside, named as the cards name them. */
export const outsideCards = (cards: readonly SurfaceCard[]): SurfaceCard[] => cards.filter((c) => c.tone === 'outside')

/** The nav pill and the band: surfaces outside target, from a list of missed targets as Admin › Today reads them. */
export function outsideSurfaces(breaches: readonly { surface: Surface; verdict: Verdict; target: Pick<Target, 'limit'> }[]): Surface[] {
  return [...new Set(breaches.filter((b) => toneOf(b.verdict, b.target) === 'outside').map((b) => b.surface))]
}

export const bandWords = (n: number): string => (n === 1 ? '1 surface is outside target' : `${n} surfaces are outside target`)

// ── The four figures of the Overview ────────────────────────────────────────────────────────────────────────────────

export function clicksFigures(routes: readonly RouteRollup[]): { clicks: number; inside: number | null } {
  const merged = bySurface(routes).filter((m) => m.metric === 'nav' && (SIGNED_IN as readonly Surface[]).includes(m.surface))
  const limit = targetOf('nav')!.limit
  let n = 0, within = 0
  for (const m of merged) { const c = countOf(m.buckets); n += c; within += (shareWithin(m.buckets, limit) ?? 0) * c }
  return { clicks: n, inside: n ? within / n : null }
}

// ── The database ────────────────────────────────────────────────────────────────────────────────────────────────────────

const STATEMENT_NAMES: readonly [RegExp, string][] = [
  [/typarray/i, 'Type list on a new connection'],
  [/app_access_for/i, 'Sign-in access'],
  [/app_studio_due/i, 'Studio job'],
  [/app_shop_for_name/i, 'Store by address'],
  [/set_config|pgrst|authenticator/i, 'PostgREST role settings'],
]
export function statementName(s: Pick<StatementDelta, 'text' | 'role'>): string {
  for (const [re, name] of STATEMENT_NAMES) if (re.test(s.text) || (name.startsWith('PostgREST') && s.role === 'authenticator')) return name
  const t = s.text.replace(/\s+/g, ' ').trim()
  return t.length > 70 ? `${t.slice(0, 69)}…` : t
}

export const meanWords = (ms: number): string => `${ms < 10 ? ms.toFixed(2) : Math.round(ms).toLocaleString('en-IN')} ms`

/** Postgres.js asks for the type list on each new connection: its calls are the connections opened since the counters began. */
export function newConnections(statements: readonly StatementDelta[]): number | null {
  const n = statements.filter((s) => /typarray/i.test(s.text)).reduce((a, s) => a + s.calls, 0)
  return n > 0 ? n : null
}

/** The slowest statement by its mean over calls enough to mean something. */
export function slowestStatement(statements: readonly StatementDelta[]): StatementDelta | null {
  return statements.filter((s) => s.calls >= MIN_SAMPLES).reduce<StatementDelta | null>((a, s) => (!a || s.meanMs > a.meanMs ? s : a), null)
}

// ── The background jobs ──────────────────────────────────────────────────────────────────────────────────────────────

export type Cron = { path: string; schedule: string }
const JOB_NAMES: Record<string, string> = { studio: 'Studio', drain: 'Drain', domains: 'Domains', infra: 'Infrastructure', credits: 'Credits', outbox: 'Outbox safety net' }

/** How often a cron runs, in words, and how many runs a day that is. Only the shapes vercel.json uses. */
export function cronEvery(schedule: string): { words: string; perDay: number } {
  const [min = '*', hour = '*'] = schedule.trim().split(/\s+/)
  const step = /^\*\/(\d+)$/.exec(min)
  if (min === '*' && hour === '*') return { words: 'Every minute', perDay: 1440 }
  if (step && hour === '*') return { words: `Every ${step[1]} min`, perDay: Math.floor(1440 / Number(step[1])) }
  if (hour === '*') return { words: 'Every hour', perDay: 24 }
  return { words: 'Every day', perDay: 1 }
}

export type JobRow = { path: string; name: string; every: string; runs: number | null; p75: number | null; p95: number | null; late: boolean | null }

/** Late: a job that ran less than half as often as its schedule says in the last 24 hours. Unknown without Vercel's numbers. */
export function jobRows(crons: readonly Cron[], vercel: VercelSpeedData | null): JobRow[] {
  return crons.map((c) => {
    const every = cronEvery(c.schedule)
    const v = vercel?.routes.find((r) => r.route === c.path) ?? null
    const runs = vercel ? (v?.invocations ?? 0) : null
    return {
      path: c.path, name: JOB_NAMES[c.path.split('/').pop() ?? ''] ?? c.path, every: every.words, runs,
      p75: v?.ttfbP75 ?? null, p95: v?.ttfbP95 ?? null, late: runs === null ? null : runs < every.perDay / 2,
    }
  }).sort((a, b) => (b.runs ?? 0) - (a.runs ?? 0))
}

// ── Timings export ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** One page's click timings, a line per period and measure: the numbers behind the panel. CLS is in thousandths, as it is kept. */
export function timingsCsv(routes: readonly RouteRollup[], row: Pick<PageRow, 'surface' | 'route' | 'name'>): string {
  const mine = routes.filter((r) => r.surface === row.surface && r.route === row.route)
  const metrics = [...new Set(mine.map((r) => r.metric))].sort()
  const lines: (string | number)[][] = [['Period', 'Measure', 'Events', 'p75 (ms)', 'p95 (ms)']]
  for (const m of metrics) {
    for (const p of byPeriod(mine, row.surface, m)) {
      const q = (x: number) => { const v = percentile(p.buckets, x); return v === null ? '' : Math.round(v) }
      lines.push([p.at, m === 'cls' ? 'cls (thousandths)' : m, p.n, q(0.75), q(0.95)])
    }
  }
  return `${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}\r\n`
}

/** The chips of the Pages tab, in the drawn order. */
export const SURFACE_FILTERS: readonly (readonly [Surface, string])[] = [['console', 'Console'], ['admin', 'Frrata Admin'], ['partner', 'Partner'], ['shop', 'Store']]

/** A page's click target in its unit ("500 ms", "2.0 s"). */
export const speedNumberFor = (r: Pick<PageRow, 'target'>): string => speedNumber(r.target.good, r.target.unit)
