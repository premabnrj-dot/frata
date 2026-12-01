import { countOf, percentile, shareWithin } from './histogram'
import { INSIDE_SHARE, MIN_SAMPLES, TARGETS, type PerfMetric, type Surface, type Target } from './targets'

// =============================================================================
// FILE: src/domains/speed/verdict.ts — WHETHER A TARGET IS MET (plan 2026-11-29-speed SP·0 0·1; architecture review H5:
// one rule for every row). Met = the p75 at or under the target's `good` AND at least 95 % of events inside its
// `limit`, read from merged bucket counts (histogram.ts). Too few events (MIN_SAMPLES): no verdict. Console and the
// store websites are judged on the median of stores (security review of lane M, M1: surfaceVerdicts). Pure.
// =============================================================================

export type Verdict = {
  n: number
  p75: number | null
  p95: number | null
  /** 0–1: the share of events at or under the limit. */
  inside: number | null
  state: 'met' | 'missed' | 'too_few'
}

export function verdictOf(buckets: readonly number[], target: Pick<Target, 'good' | 'limit'>, min = MIN_SAMPLES): Verdict {
  const n = countOf(buckets)
  const p75 = percentile(buckets, 0.75), p95 = percentile(buckets, 0.95), inside = shareWithin(buckets, target.limit)
  if (n < min || p75 === null || inside === null) return { n, p75, p95, inside, state: 'too_few' }
  return { n, p75, p95, inside, state: p75 <= target.good && inside >= INSIDE_SHARE ? 'met' : 'missed' }
}

/** A surface's merged buckets for one browser metric over the window. */
export type SurfaceMetric = { surface: Surface; metric: PerfMetric; buckets: readonly number[] }
/** One store's merged buckets for a surface × metric over the window (admin_perf's `shops`). */
export type ShopMetric = { tenantId: string; surface: Surface; metric: PerfMetric; buckets: readonly number[] }

/**
 * Surfaces judged on the MEDIAN of stores (security review of lane M, M1): any member can open a store and any visitor
 * can send a beacon, so pooled events would let one store steer every store's verdict. Each store with enough events
 * gets its own p75 and share inside; the surface's are their medians, so one store moves them by one place at most.
 * Admin and the partner workspace are Frrata's own people and approved partners: pooled.
 */
export const PER_SHOP_SURFACES: readonly Surface[] = ['console', 'shop']

export type SurfaceVerdict = {
  targetId: string
  surface: Surface
  target: Target
  verdict: Verdict
  /** How it was read: pooled events, or the median of stores' own numbers. */
  basis: 'pooled' | 'median_of_shops'
  /** Every event in the window on this surface and metric (show a verdict with its count). */
  n: number
  /** Stores with enough events to be judged (median_of_shops only). */
  shops: number | null
  /** The busiest store's share of the events (median_of_shops only). */
  topShare: number | null
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

function shopVerdict(rows: readonly ShopMetric[], target: Target): Pick<SurfaceVerdict, 'verdict' | 'n' | 'shops' | 'topShare'> {
  const each = rows.map((r) => ({ n: countOf(r.buckets), v: verdictOf(r.buckets, target) }))
  const n = each.reduce((a, e) => a + e.n, 0)
  const judged = each.filter((e) => e.v.state !== 'too_few')
  const topShare = n ? Math.max(...each.map((e) => e.n)) / n : null
  const p75 = median(judged.map((e) => e.v.p75!)), p95 = median(judged.map((e) => e.v.p95!)), inside = median(judged.map((e) => e.v.inside!))
  const state: Verdict['state'] = p75 === null || inside === null ? 'too_few' : p75 <= target.good && inside >= INSIDE_SHARE ? 'met' : 'missed'
  return { verdict: { n, p75, p95, inside, state }, n, shops: judged.length, topShare }
}

/** Every browser target on every surface it applies to, with its counts (Admin › Speed's Overview, Admin › Today). */
export function surfaceVerdicts(pooled: readonly SurfaceMetric[], shops: readonly ShopMetric[]): SurfaceVerdict[] {
  const out: SurfaceVerdict[] = []
  for (const target of TARGETS) {
    if (target.source !== 'browser' || !target.metric) continue
    for (const surface of target.surfaces) {
      if (PER_SHOP_SURFACES.includes(surface)) {
        const rows = shops.filter((r) => r.surface === surface && r.metric === target.metric)
        if (rows.length) out.push({ targetId: target.id, surface, target, basis: 'median_of_shops', ...shopVerdict(rows, target) })
      } else {
        const row = pooled.find((r) => r.surface === surface && r.metric === target.metric)
        if (!row) continue
        const verdict = verdictOf(row.buckets, target)
        out.push({ targetId: target.id, surface, target, verdict, basis: 'pooled', n: verdict.n, shops: null, topShare: null })
      }
    }
  }
  return out
}

/** A missed target (Admin › Today's source), with its counts (added after the security review of lane M, M1). */
export type Breach = { targetId: string; surface: Surface; verdict: Verdict; target: Target } & Partial<Pick<SurfaceVerdict, 'basis' | 'n' | 'shops' | 'topShare'>>

/**
 * Every browser target missed on a surface it applies to (a quiet surface never counts). With `shops`, Console and the
 * store websites are judged on the median of stores (surfaceVerdicts); without, every surface is pooled, as before.
 */
export function breaches(rows: readonly SurfaceMetric[], shops?: readonly ShopMetric[]): Breach[] {
  if (shops) return surfaceVerdicts(rows, shops).filter((v) => v.verdict.state === 'missed')
  const out: Breach[] = []
  for (const target of TARGETS) {
    if (target.source !== 'browser' || !target.metric) continue
    for (const surface of target.surfaces) {
      const row = rows.find((r) => r.surface === surface && r.metric === target.metric)
      if (!row) continue
      const verdict = verdictOf(row.buckets, target)
      if (verdict.state === 'missed') out.push({ targetId: target.id, surface, verdict, target, basis: 'pooled', n: verdict.n, shops: null, topShare: null })
    }
  }
  return out
}
