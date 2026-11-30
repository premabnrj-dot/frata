import { countOf, percentile, shareWithin } from './histogram'
import { INSIDE_SHARE, MIN_SAMPLES, TARGETS, type PerfMetric, type Surface, type Target } from './targets'

// =============================================================================
// FILE: src/domains/speed/verdict.ts — WHETHER A TARGET IS MET (plan 2026-11-29-speed SP·0 0·1; architecture review H5:
// one rule for every row). Met = the p75 at or under the target's `good` AND at least 95 % of events inside its
// `limit`, read from merged bucket counts (histogram.ts). Too few events (MIN_SAMPLES): no verdict. Pure.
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

export type Breach = { targetId: string; surface: Surface; verdict: Verdict; target: Target }

/** Every browser target missed on a surface it applies to (Admin › Today's source; a quiet surface never counts). */
export function breaches(rows: readonly SurfaceMetric[]): Breach[] {
  const out: Breach[] = []
  for (const target of TARGETS) {
    if (target.source !== 'browser' || !target.metric) continue
    for (const surface of target.surfaces) {
      const row = rows.find((r) => r.surface === surface && r.metric === target.metric)
      if (!row) continue
      const verdict = verdictOf(row.buckets, target)
      if (verdict.state === 'missed') out.push({ targetId: target.id, surface, verdict, target })
    }
  }
  return out
}
