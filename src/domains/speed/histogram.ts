// =============================================================================
// FILE: src/domains/speed/histogram.ts — THE ONE PERCENTILE ENGINE (plan 2026-11-29-speed SP·0 0·1; architecture review
// H5). Percentiles don't merge, bucket counts do: every rollup keeps 64 fixed log-spaced buckets, and any window's
// percentile is read from the summed counts. The scheme is the shop beacon's own (vitals_daily, drizzle-analytics/0002:
// bucket i = floor(ln(v + 1) / ln 1.2), capped at 63), so the console's Traffic page and Admin › Speed read one engine.
// SQL computes the same index (perf_bucket(), drizzle-analytics/0006). Pure.
// =============================================================================

export const BUCKETS = 64
export const RATIO = 1.2
const LN = Math.log(RATIO)

/** The bucket a value falls in (values below 0 count as 0; the last bucket holds everything from ~97.7 s up). */
export const bucketOf = (v: number): number => Math.min(BUCKETS - 1, Math.max(0, Math.floor(Math.log(Math.max(0, v) + 1) / LN)))
/** A bucket's edges: [lower, upper). The last one has no upper edge. */
export const lowerOf = (i: number): number => Math.pow(RATIO, i) - 1
export const upperOf = (i: number): number => (i >= BUCKETS - 1 ? Infinity : Math.pow(RATIO, i + 1) - 1)
/** A bucket's geometric middle: what a percentile reads as (±10 % of any value in the bucket). */
export const middleOf = (i: number): number => Math.pow(RATIO, i + 0.5) - 1

export type Histogram = number[]

export const emptyHistogram = (): Histogram => Array.from({ length: BUCKETS }, () => 0)

/** Values into one histogram (tests, and the reporter's own sanity checks). */
export function histogramOf(values: readonly number[]): Histogram {
  const h = emptyHistogram()
  for (const v of values) h[bucketOf(v)]!++
  return h
}

/** Two histograms added bucket by bucket (any lengths: a shorter one is padded with zeros). */
export const addBuckets = (a: readonly number[], b: readonly number[]): Histogram =>
  Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? 0) + (b[i] ?? 0))

/** Many histograms (hours into a day, days into 28) merged. */
export const mergeBuckets = (all: readonly (readonly number[])[]): Histogram => all.reduce<Histogram>((acc, h) => addBuckets(acc, h), emptyHistogram())

export const countOf = (b: readonly number[]): number => b.reduce((a, x) => a + x, 0)

/** The q-th percentile (0 < q ≤ 1) as its bucket's geometric middle; null with no samples. */
export function percentile(b: readonly number[], q: number): number | null {
  const n = countOf(b)
  if (!n) return null
  let seen = 0
  for (let i = 0; i < b.length; i++) {
    seen += b[i]!
    if (seen >= n * q) return middleOf(i)
  }
  return middleOf(b.length - 1)
}

/**
 * The share of samples at or under `limit` (0–1), null with none. Buckets wholly under it count whole; the bucket the
 * limit falls in counts by where the limit sits between its edges (linear), so the answer is exact to one bucket.
 */
export function shareWithin(b: readonly number[], limit: number): number | null {
  const n = countOf(b)
  if (!n) return null
  const k = bucketOf(limit)
  let inside = 0
  for (let i = 0; i < Math.min(k, b.length); i++) inside += b[i]!
  const lo = lowerOf(k), hi = upperOf(k)
  const part = hi === Infinity ? 1 : Math.min(1, Math.max(0, (limit - lo) / (hi - lo)))
  inside += (b[k] ?? 0) * part
  return inside / n
}
