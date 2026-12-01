import { z } from 'zod'
import { routeOf } from './routes'
import { type PerfMetric, type SignedInSurface } from './targets'

// =============================================================================
// FILE: src/domains/speed/report.ts — WHAT THE SIGNED-IN REPORTER MAY SEND to /api/perf, and the batch it becomes for
// ingest_perf() (drizzle-analytics/0006). Plan 2026-11-29-speed SP·0 0·2 with the tenancy (H2) and security (M5)
// reviews: strict, NO tenant field (the tenant is the server's own check, never the body), no attribution strings,
// values clamped, at most 30 entries, a route kept only as a template from the allow-list. Pure.
// =============================================================================

/** The nil shop: what Admin's and the partner workspace's speed rows carry (they belong to no shop). */
export const NO_SHOP = '00000000-0000-0000-0000-000000000000'

export const REPORT_METRICS = ['lcp', 'inp', 'cls', 'ttfb', 'fcp', 'nav'] as const satisfies readonly PerfMetric[]
export const MAX_REPORT_ENTRIES = 30
export const MAX_REPORT_BYTES = 4 * 1024
/** ms 0–60 s; CLS (thousandths) 0–10 000. */
export const CLAMP: Readonly<Record<(typeof REPORT_METRICS)[number], number>> = { lcp: 60_000, inp: 60_000, ttfb: 60_000, fcp: 60_000, nav: 60_000, cls: 10_000 }

const Entry = z.strictObject({
  /** The page's path as location.pathname gives it: kept only as a template (routeOf), never as sent. */
  p: z.string().min(1).max(2000),
  m: z.enum(REPORT_METRICS),
  v: z.number().finite().min(0).max(600_000),
})
export const ReportZ = z.strictObject({ e: z.array(Entry).min(1).max(MAX_REPORT_ENTRIES) })
export type Report = z.infer<typeof ReportZ>

/** One row for ingest_perf: a template, a metric and a clamped whole value. */
export type PerfRow = { r: string; m: (typeof REPORT_METRICS)[number]; v: number }
/** What ingest_perf() takes: the surface the server's own check decided, the deployment, the rows. */
export type PerfBatch = { s: SignedInSurface; dep: string; e: PerfRow[] }

/**
 * The rows the server keeps from a checked report, for the one surface its own check passed: an entry on another
 * surface's path, or on a path that is no page of ours, is dropped.
 */
export function toPerfRows(report: Report, surface: SignedInSurface): PerfRow[] {
  const out: PerfRow[] = []
  const seen = new Set<string>()
  for (const e of report.e) {
    const hit = routeOf(e.p)
    if (!hit || hit.surface !== surface) continue
    // A landing has one TTFB, FCP, LCP and CLS, and a page one INP per report: a repeat is dropped, never counted twice
    // (security review of lane M, M1). nav is one per navigation, so it may repeat.
    const once = e.m === 'inp' ? `inp|${hit.route}` : e.m === 'nav' ? null : e.m
    if (once) { if (seen.has(once)) continue; seen.add(once) }
    out.push({ r: hit.route, m: e.m, v: Math.round(Math.min(CLAMP[e.m], e.v)) })
  }
  return out
}

/** The deployment a row belongs to: a commit's first 12 hex characters, or '' when unknown. */
export const deploymentOf = (sha: string | undefined): string => (sha && /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 12).toLowerCase() : '')
