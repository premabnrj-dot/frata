import { addBuckets, emptyHistogram } from './histogram'
import type { PerfMetric, Surface } from './targets'
import type { SurfaceMetric } from './verdict'

// =============================================================================
// FILE: src/domains/speed/rollups.ts — admin_perf()'s rows (drizzle-analytics/0007) merged the ways Admin › Speed shows
// them: a surface over the window (its verdicts), a route (the Pages table), a day (the trend), a deployment (before and
// after a deploy). Merging is adding bucket counts, never averaging percentiles (histogram.ts). Pure.
// =============================================================================

/** One row of admin_perf's `routes`: a period (an IST day, or an IST hour) × surface × route × metric × deployment. */
export type RouteRollup = { at: string; surface: Surface; route: string; metric: PerfMetric; deployment: string; n: number; buckets: number[] }
/** One row of admin_perf's `shops`: a shop × surface × metric over the window. */
export type ShopRollup = { tenantId: string; surface: Surface; metric: PerfMetric; n: number; buckets: number[] }

export type Merged = { n: number; buckets: number[] }

function mergeBy<K extends string>(rows: readonly RouteRollup[], key: (r: RouteRollup) => K): Map<K, Merged> {
  const out = new Map<K, Merged>()
  for (const r of rows) {
    const k = key(r)
    const m = out.get(k) ?? { n: 0, buckets: emptyHistogram() }
    out.set(k, { n: m.n + r.n, buckets: addBuckets(m.buckets, r.buckets) })
  }
  return out
}

/** Each surface × metric over the whole window (what a verdict reads). */
export function bySurface(rows: readonly RouteRollup[]): SurfaceMetric[] {
  return [...mergeBy(rows, (r) => `${r.surface}|${r.metric}`)].map(([k, m]) => {
    const [surface, metric] = k.split('|') as [Surface, PerfMetric]
    return { surface, metric, buckets: m.buckets }
  })
}

/** One surface's routes × metric over the window, busiest first. */
export function byRoute(rows: readonly RouteRollup[], surface: Surface): ({ route: string; metric: PerfMetric } & Merged)[] {
  return [...mergeBy(rows.filter((r) => r.surface === surface), (r) => `${r.route}|${r.metric}`)]
    .map(([k, m]) => { const i = k.lastIndexOf('|'); return { route: k.slice(0, i), metric: k.slice(i + 1) as PerfMetric, ...m } })
    .sort((a, b) => b.n - a.n || a.route.localeCompare(b.route))
}

/** One surface × metric per period, oldest first (the trend). */
export function byPeriod(rows: readonly RouteRollup[], surface: Surface, metric: PerfMetric): ({ at: string } & Merged)[] {
  return [...mergeBy(rows.filter((r) => r.surface === surface && r.metric === metric), (r) => r.at)]
    .map(([at, m]) => ({ at, ...m })).sort((a, b) => a.at.localeCompare(b.at))
}

/** One surface × metric per deployment, in the order each was first seen. */
export function byDeployment(rows: readonly RouteRollup[], surface: Surface, metric: PerfMetric): ({ deployment: string; first: string } & Merged)[] {
  const first = new Map<string, string>()
  for (const r of rows) if (r.surface === surface && r.metric === metric && (!first.has(r.deployment) || r.at < first.get(r.deployment)!)) first.set(r.deployment, r.at)
  return [...mergeBy(rows.filter((r) => r.surface === surface && r.metric === metric), (r) => r.deployment)]
    .map(([deployment, m]) => ({ deployment, first: first.get(deployment)!, ...m })).sort((a, b) => a.first.localeCompare(b.first))
}
