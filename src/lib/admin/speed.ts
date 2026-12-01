import 'server-only'
import { cache } from 'react'
import { and, desc, eq, lt, sql } from 'drizzle-orm'
import { z } from 'zod'
import { bySurface, type RouteRollup, type ShopRollup } from '@/domains/speed/rollups'
import { statementDeltas, type StatementCounter, type StatementDelta } from '@/domains/speed/statements'
import { PERF_METRICS, SURFACES, TARGET_WINDOW_DAYS } from '@/domains/speed/targets'
import { breaches, surfaceVerdicts, type Breach, type SurfaceVerdict } from '@/domains/speed/verdict'
import { vercelSpeedOf, type VercelSpeedData } from '@/domains/speed/vercel'
import { istDayKey } from '@/domains/time/day'
import type { StaffOk } from '@/lib/auth/require-staff'
import { summary, tooWide, type Query } from '@/lib/connectors/vercel/observability'
import { adminDb } from '@/lib/db/admin'
import { adminPerf } from '@/lib/db/analytics'
import { tenants } from '@/lib/db/schema'
import { speedSnapshots } from '@/lib/db/schema-infra'
import { API_HOST, shopHost } from '@/lib/public-env'
import { VERCEL_ENV, isAnalyticsAdminConfigured, isVercelObservabilityConfigured } from '@/lib/env'
import { fetchWithTimeout } from '@/lib/http/timeout'
import { errName } from '@/lib/log'

// =============================================================================
// FILE: src/lib/admin/speed.ts — ADMIN › SPEED's reads, and the infra cron's three hourly pulls for it (plan
// docs/plans/2026-11-29-speed.md SP·0 0·5, 0·7, 0·8, 0·10, 0·11). Staff only: every loader takes the caller's StaffOk.
// The page (0·12) is built on the loaders below; each answers a typed state, never throws, so one source down shows its
// own band and nothing else fails:
//
//   realUsers(staff, from, to, hourly?)  → RealUsers     the visits database's rollups through admin_perf() (frata_admin's
//                                                       ONE definer there, ANALYTICS_ADMIN_DATABASE_URL): routes per
//                                                       period × surface × route × metric × deployment, and shops over the
//                                                       window, as 64-bucket histograms. Merge with src/domains/speed/
//                                                       rollups.ts, judge with verdict.ts. Windows: ≤ 92 days, hours ≤ 7.
//   speedWindow(now)                     → { from, to }  the 28 IST days a verdict reads (TARGET_WINDOW_DAYS).
//   vercelSpeed(staff)                   → VercelSpeed   the latest hourly pull: per-route TTFB p75/p95, invocations,
//                                                       5xx and timeouts over the last 24 h, the CDN's hit share.
//   databaseSpeed(staff)                 → DatabaseSpeed admin_db_health() now (connections by role and state, cache and
//                                                       index hit) and the statements' last hour, from the two newest
//                                                       snapshots (resets counted whole).
//   probeHistory(staff, hours?)          → ProbeRun[]    the synthetic probe's runs, newest first.
//   speedVerdicts(staff, now)            → SpeedVerdicts every browser target × surface over the window, each with its
//                                                       counts: events (n), stores judged and the busiest store's share.
//                                                       Console and the store websites are judged on the MEDIAN of stores'
//                                                       own numbers (security review of lane M, M1); show n beside it.
//   speedBreaches(staff, now)            → Breach[]      the same verdicts, missed only (Admin › Today's source).
//
// The cron (src/app/api/cron/infra/route.ts) calls snapshotDatabase, pullVercelSpeed and probeShops: reads only, each
// deadlined, each writes one speed_snapshots row (drizzle/0197) and prunes rows past 35 days.
// =============================================================================

export type Pull = { at: Date; ok: boolean; why: string | null }
const KEEP_DAYS = 35
const DAY = 86_400_000

async function saveSnapshot(source: 'database' | 'vercel' | 'probe', ok: boolean, why: string | null, data: unknown) {
  await adminDb().insert(speedSnapshots).values({ source, ok, why: why?.slice(0, 40) ?? null, data: data ?? null })
  await adminDb().delete(speedSnapshots).where(and(eq(speedSnapshots.source, source), lt(speedSnapshots.at, new Date(Date.now() - KEEP_DAYS * DAY))))
}
const latest = (source: 'database' | 'vercel' | 'probe', n: number) =>
  adminDb().select().from(speedSnapshots).where(eq(speedSnapshots.source, source)).orderBy(desc(speedSnapshots.at)).limit(n)

// ── Real users (the visits database) ───────────────────────────────────────────────────────────────────────────────

export type RealUsers =
  | { ok: true; from: string; to: string; hourly: boolean; routes: RouteRollup[]; shops: ShopRollup[] }
  | { ok: false; why: 'not_connected' | 'unavailable' }

const Buckets = z.array(z.number().int().min(0)).length(64)
const Surface = z.enum(SURFACES), Metric = z.enum(PERF_METRICS)
const PerfZ = z.object({
  routes: z.array(z.object({ at: z.string(), surface: Surface, route: z.string().max(200), metric: Metric, deployment: z.string().max(12), n: z.number().int(), buckets: Buckets })),
  shops: z.array(z.object({ tenant_id: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/), surface: Surface, metric: Metric, n: z.number().int(), buckets: Buckets })),
})

/** The 28 IST days ending today. */
export function speedWindow(now: Date): { from: string; to: string } {
  return { from: istDayKey(new Date(now.getTime() - (TARGET_WINDOW_DAYS - 1) * DAY)), to: istDayKey(now) }
}

/** Per request, per window (React cache: the layout's Today count and the page share one read). */
export const realUsers = cache(async (staff: StaffOk, from: string, to: string, hourly = false): Promise<RealUsers> => {
  void staff
  if (!isAnalyticsAdminConfigured()) return { ok: false, why: 'not_connected' }
  try {
    const p = PerfZ.parse(await adminPerf(from, to, hourly))
    return { ok: true, from, to, hourly, routes: p.routes, shops: p.shops.map(({ tenant_id, ...s }) => ({ tenantId: tenant_id, ...s })) }
  } catch (e) {
    console.error('[speed] real users', errName(e))
    return { ok: false, why: 'unavailable' }
  }
})

export type SpeedVerdicts =
  | { ok: true; from: string; to: string; verdicts: SurfaceVerdict[] }
  | { ok: false; why: 'not_connected' | 'unavailable' }

/** Every browser target judged over the 28-day window, with its counts. */
export async function speedVerdicts(staff: StaffOk, now: Date): Promise<SpeedVerdicts> {
  const w = speedWindow(now)
  const r = await realUsers(staff, w.from, w.to, false)
  if (!r.ok) return r
  return { ok: true, from: w.from, to: w.to, verdicts: surfaceVerdicts(bySurface(r.routes), r.shops) }
}

/** The last answer, kept 10 minutes per instance: the same for every staff member (no shop, no person in it), and Today's
 *  counts run on every Admin page, so a 28-day read is not one more connection per click. */
let breachMemo: { until: number; value: Breach[] } | null = null

/** Every browser target missed over the window, per surface, with its counts. Not connected: none. Unreadable: throws,
 *  so Today says it couldn't check (never a silent 0). */
export async function speedBreaches(staff: StaffOk, now: Date): Promise<Breach[]> {
  if (breachMemo && breachMemo.until > now.getTime()) return breachMemo.value
  const w = speedWindow(now)
  const r = await realUsers(staff, w.from, w.to, false)
  if (!r.ok) { if (r.why === 'not_connected') return []; throw new Error('speed: the visits database is unreadable') }
  const value = breaches(bySurface(r.routes), r.shops)
  breachMemo = { until: now.getTime() + 10 * 60_000, value }
  return value
}

// ── Vercel (0·8) ───────────────────────────────────────────────────────────────────────────────────────────────────

export type VercelSpeed =
  | { state: 'not_connected' }
  | { state: 'never' }
  | { state: 'ok'; at: Date; data: VercelSpeedData }
  | { state: 'failing'; at: Date; why: string; lastOk: { at: Date; data: VercelSpeedData } | null }

const QUERIES: Record<'p75' | 'p95' | 'invocations' | 'requests', Query> = {
  p75: { metric: 'vercel.function_invocation.ttfb_ms', aggregation: 'p75', groupBy: ['route'] },
  p95: { metric: 'vercel.function_invocation.ttfb_ms', aggregation: 'p95', groupBy: ['route'] },
  invocations: { metric: 'vercel.function_invocation.count', aggregation: 'sum', groupBy: ['route'] },
  requests: { metric: 'vercel.request.count', aggregation: 'sum', groupBy: ['route', 'http_status', 'cache_result'] },
}

/** The hourly pull: the last 24 hours' per-route numbers, one snapshot. Unset token: "not_connected", nothing stored. */
export async function pullVercelSpeed(now: Date, deadline: number): Promise<Pull> {
  if (!isVercelObservabilityConfigured()) return { at: now, ok: false, why: 'not_connected' }
  const fail = async (why: string) => { await saveSnapshot('vercel', false, why, null); return { at: now, ok: false, why } }
  const wide = await tooWide(deadline)
  if (typeof wide === 'string') return fail(wide)
  if (wide) return fail('token_too_wide')
  const from = new Date(now.getTime() - DAY)
  const [p75, p95, inv, req] = await Promise.all([QUERIES.p75, QUERIES.p95, QUERIES.invocations, QUERIES.requests].map((q) => summary(q, from, now, deadline)))
  for (const r of [p75, p95, inv, req]) if (!r!.ok) return fail(r!.why)
  const rows = (r: typeof p75) => (r!.ok ? r!.rows : [])
  const data = vercelSpeedOf(from.toISOString(), now.toISOString(), rows(p75), rows(p95), rows(inv), rows(req))
  await saveSnapshot('vercel', true, null, data)
  return { at: now, ok: true, why: null }
}

const VercelDataZ = z.object({
  from: z.string(), to: z.string(), cacheHitShare: z.number().nullable(), cacheable: z.number(),
  routes: z.array(z.object({ route: z.string(), ttfbP75: z.number().nullable(), ttfbP95: z.number().nullable(), invocations: z.number(), errors: z.number(), timeouts: z.number() })),
})

export async function vercelSpeed(staff: StaffOk): Promise<VercelSpeed> {
  void staff
  if (!isVercelObservabilityConfigured()) return { state: 'not_connected' }
  try {
    const [last] = await latest('vercel', 1)
    if (!last) return { state: 'never' }
    if (last.ok) return { state: 'ok', at: last.at, data: VercelDataZ.parse(last.data) }
    const [ok] = await adminDb().select().from(speedSnapshots).where(and(eq(speedSnapshots.source, 'vercel'), eq(speedSnapshots.ok, true))).orderBy(desc(speedSnapshots.at)).limit(1)
    return { state: 'failing', at: last.at, why: last.why ?? 'unavailable', lastOk: ok ? { at: ok.at, data: VercelDataZ.parse(ok.data) } : null }
  } catch (e) {
    console.error('[speed] vercel', errName(e))
    return { state: 'failing', at: new Date(), why: 'unreadable', lastOk: null }
  }
}

// ── The database (0·7) ─────────────────────────────────────────────────────────────────────────────────────────────

const n = z.coerce.number()
const StatementZ = z.object({ id: z.string().max(30), role: z.string().max(40), text: z.string().max(300), calls: n, total_ms: n, mean_ms: n, max_ms: n, rows: n })
const HealthZ = z.object({
  cache_hit: n.nullable(), index_hit: n.nullable().optional(), max_connections: n,
  connections: z.array(z.object({ role: z.string(), open: n, busy: n, idle: n.optional(), idle_tx: n.optional() })),
  outbox_waiting: n, outbox_oldest_s: n.nullable(), webhooks_waiting: n,
  statements: z.array(StatementZ).optional(), statements_reset: z.string().nullable().optional(),
})
type Health = z.infer<typeof HealthZ>
const SnapshotZ = z.object({ statements: z.array(z.object({ id: z.string(), role: z.string(), text: z.string(), calls: z.number(), totalMs: z.number(), maxMs: z.number() })), reset: z.string().nullable() })

const health = async (): Promise<Health> => {
  const [row] = await adminDb().execute<{ h: unknown }>(sql`select admin_db_health() as h`) as unknown as { h: unknown }[]
  return HealthZ.parse(row?.h)
}
const counters = (h: Health): StatementCounter[] => (h.statements ?? []).map((s) => ({ id: s.id, role: s.role, text: s.text, calls: s.calls, totalMs: s.total_ms, maxMs: s.max_ms }))

/** The hourly snapshot of the statements' counters (the next hour's deltas read it). */
export async function snapshotDatabase(now: Date): Promise<Pull> {
  try {
    const h = await health()
    await saveSnapshot('database', true, null, { statements: counters(h), reset: h.statements_reset ?? null })
    return { at: now, ok: true, why: null }
  } catch (e) {
    console.error('[speed] database snapshot', errName(e))
    return { at: now, ok: false, why: 'unavailable' }
  }
}

export type DatabaseSpeed = {
  cacheHit: number | null
  indexHit: number | null
  maxConnections: number
  connections: { role: string; open: number; busy: number; idle: number; idleTx: number }[]
  outboxWaiting: number
  outboxOldestS: number | null
  webhooksWaiting: number
  /** The statements between the two newest snapshots (about an hour), most total time first; null before two exist. */
  lastHour: { from: Date; to: Date; statements: StatementDelta[] } | null
  /** Since pg_stat_statements last reset, as now. */
  sinceReset: { at: string | null; statements: StatementDelta[] }
}

export async function databaseSpeed(staff: StaffOk): Promise<DatabaseSpeed | null> {
  void staff
  try {
    const [h, snaps] = await Promise.all([health(), latest('database', 2)])
    const [b, a] = snaps.map((s) => ({ at: s.at, ...SnapshotZ.parse(s.data) }))
    const lastHour = a && b ? { from: a.at, to: b.at, statements: statementDeltas(a.statements, b.statements, a.reset !== b.reset) } : null
    return {
      cacheHit: h.cache_hit, indexHit: h.index_hit ?? null, maxConnections: h.max_connections,
      connections: h.connections.map((c) => ({ role: c.role, open: c.open, busy: c.busy, idle: c.idle ?? 0, idleTx: c.idle_tx ?? 0 })),
      outboxWaiting: h.outbox_waiting, outboxOldestS: h.outbox_oldest_s, webhooksWaiting: h.webhooks_waiting,
      lastHour, sinceReset: { at: h.statements_reset ?? null, statements: statementDeltas(null, counters(h)) },
    }
  } catch (e) {
    console.error('[speed] database', errName(e))
    return null
  }
}

// ── The synthetic probe (0·10) ─────────────────────────────────────────────────────────────────────────────────────

export type ProbeResult = { what: 'shop' | 'api'; target: string; status: number | null; ttfbMs: number | null; cache: string | null }
export type ProbeRun = { at: Date; ok: boolean; why: string | null; results: ProbeResult[] }

/** Three open shops' home pages (Frrata's own stores first, then the longest open) and the Storefront API's description. */
async function probeTargets(): Promise<{ what: 'shop' | 'api'; target: string; url: string }[]> {
  const shops = await adminDb().select({ slug: tenants.slug }).from(tenants).where(sql`${tenants.firstOpenedAt} is not null`)
    .orderBy(desc(tenants.isInternal), tenants.firstOpenedAt).limit(3)
  const out: { what: 'shop' | 'api'; target: string; url: string }[] = shops.map((s) => ({ what: 'shop' as const, target: s.slug, url: `https://${shopHost(s.slug)}/` }))
  if (API_HOST) out.push({ what: 'api', target: '/2026-12/openapi.json', url: `https://${API_HOST}/2026-12/openapi.json` })
  return out
}

/** One GET each, in parallel: time to the response's headers, its status and Vercel's cache verdict. The body is never read.
 *  Production only (a preview or the e2e stack would probe the real shops from outside them): elsewhere 'off', nothing stored,
 *  unless a test hands its own targets. */
export async function probeShops(now: Date, deadline: number, targets?: { what: 'shop' | 'api'; target: string; url: string }[]): Promise<Pull> {
  if (!targets && VERCEL_ENV !== 'production') return { at: now, ok: false, why: 'off' }
  try {
    const list = targets ?? await probeTargets()
    const results = await Promise.all(list.map(async (t): Promise<ProbeResult> => {
      const t0 = performance.now()
      try {
        const r = await fetchWithTimeout(t.url, { redirect: 'manual', cache: 'no-store', headers: { 'user-agent': 'FrrataProbe/1 (+speed)' } }, Math.max(1_000, Math.min(10_000, deadline - Date.now())))
        const ttfbMs = Math.round(performance.now() - t0)
        await r.body?.cancel()
        return { what: t.what, target: t.target, status: r.status, ttfbMs, cache: r.headers.get('x-vercel-cache')?.slice(0, 20) ?? null }
      } catch { return { what: t.what, target: t.target, status: null, ttfbMs: null, cache: null } }
    }))
    const ok = results.length > 0 && results.every((r) => r.status !== null && r.status < 500)
    await saveSnapshot('probe', ok, ok ? null : results.length ? 'failed' : 'no_targets', { results })
    return { at: now, ok, why: ok ? null : results.length ? 'failed' : 'no_targets' }
  } catch (e) {
    console.error('[speed] probe', errName(e))
    return { at: now, ok: false, why: 'unavailable' }
  }
}

const ProbeZ = z.object({ results: z.array(z.object({ what: z.enum(['shop', 'api']), target: z.string(), status: z.number().nullable(), ttfbMs: z.number().nullable(), cache: z.string().nullable() })) })

export async function probeHistory(staff: StaffOk, hours = 24): Promise<ProbeRun[] | null> {
  void staff
  try {
    const rows = await latest('probe', Math.min(24 * 7, Math.max(1, hours)))
    return rows.map((r) => ({ at: r.at, ok: r.ok, why: r.why, results: r.data ? ProbeZ.parse(r.data).results : [] }))
  } catch (e) {
    console.error('[speed] probe history', errName(e))
    return null
  }
}
