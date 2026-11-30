// =============================================================================
// FILE: src/domains/speed/vercel.ts — VERCEL'S PER-ROUTE SERVER NUMBERS, from its observability query's summaries (plan
// 2026-11-29-speed SP·0 0·8). Shape checked 2026-11-29 (POST /v2/observability/query through Vercel's MCP, read only):
// each summary row is { <dimension>: string …, <metric>_<aggregation>: number }, e.g.
//   { route: '/console/orders', vercel_function_invocation_ttfb_ms_p75: 40 }
//   { route: '/', http_status: '200', cache_result: 'STALE', vercel_request_count_sum: 1 }
// Rows we can't read are skipped, never guessed. Pure.
// =============================================================================

export type SummaryRow = Record<string, unknown>

export type VercelRoute = {
  route: string
  /** Function time to first byte, ms, over the window. */
  ttfbP75: number | null
  ttfbP95: number | null
  invocations: number
  /** Requests answered 5xx, and of them 504 (a function that ran out of time). */
  errors: number
  timeouts: number
}

export type VercelSpeedData = {
  /** The window's start and end (ISO). */
  from: string
  to: string
  routes: VercelRoute[]
  /** Of the requests the CDN could cache (HIT, STALE, PRERENDER, MISS), the share it answered without a function; null with none. */
  cacheHitShare: number | null
  cacheable: number
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v.length <= 300 ? v : null)

export const ROLLUP = {
  ttfbP75: 'vercel_function_invocation_ttfb_ms_p75',
  ttfbP95: 'vercel_function_invocation_ttfb_ms_p95',
  invocations: 'vercel_function_invocation_count_sum',
  requests: 'vercel_request_count_sum',
} as const

/** The four summaries (TTFB p75 and p95 by route, invocations by route, requests by route × status × cache) as one table. */
export function vercelSpeedOf(from: string, to: string, p75: readonly SummaryRow[], p95: readonly SummaryRow[], invocations: readonly SummaryRow[], requests: readonly SummaryRow[]): VercelSpeedData {
  const by = new Map<string, VercelRoute>()
  const row = (route: string) => {
    let r = by.get(route)
    if (!r) { r = { route, ttfbP75: null, ttfbP95: null, invocations: 0, errors: 0, timeouts: 0 }; by.set(route, r) }
    return r
  }
  for (const s of p75) { const r = str(s.route), v = num(s[ROLLUP.ttfbP75]); if (r && v !== null) row(r).ttfbP75 = v }
  for (const s of p95) { const r = str(s.route), v = num(s[ROLLUP.ttfbP95]); if (r && v !== null) row(r).ttfbP95 = v }
  for (const s of invocations) { const r = str(s.route), v = num(s[ROLLUP.invocations]); if (r && v !== null) row(r).invocations += v }
  let hit = 0, cacheable = 0
  for (const s of requests) {
    const r = str(s.route), v = num(s[ROLLUP.requests]), status = Number(s.http_status), cache = String(s.cache_result ?? '')
    if (v === null) continue
    if (r && status >= 500) { row(r).errors += v; if (status === 504) row(r).timeouts += v }
    if (['HIT', 'STALE', 'PRERENDER', 'MISS'].includes(cache)) { cacheable += v; if (cache !== 'MISS') hit += v }
  }
  const routes = [...by.values()].sort((a, b) => b.invocations - a.invocations || a.route.localeCompare(b.route))
  return { from, to, routes, cacheHitShare: cacheable ? hit / cacheable : null, cacheable }
}
