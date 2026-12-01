import 'server-only'
import type { SummaryRow } from '@/domains/speed/vercel'
import { VERCEL_API_BASE, VERCEL_OBSERVABILITY_TOKEN, VERCEL_PROJECT_ID, VERCEL_TEAM_ID, isVercelObservabilityConfigured } from '@/lib/env'
import { fetchWithTimeout } from '@/lib/http/timeout'
import { fakeBase } from '../http'

// =============================================================================
// FILE: src/lib/connectors/vercel/observability.ts — Vercel's per-route server numbers for Admin › Speed (plan
// 2026-11-29-speed SP·0 0·8; security review M9). A read with no effect at Vercel: no outbox (ADR-0006 amendment, as the
// billing pull). Its OWN token, VERCEL_OBSERVABILITY_TOKEN (never the billing or the domains token), refused if it can
// read the project's env, exactly as the billing pull refuses its token. POST /v2/observability/query, shape checked
// 2026-11-29 through Vercel's MCP (read only): body { metric, scope: { type: 'project', ownerId: <team id>,
// projectIds: [<project id>] }, aggregation, groupBy, startTime, endTime, granularity, limit }; the answer's `summary`
// is the window's rows (src/domains/speed/vercel.ts reads them). Capped, deadlined, fields we use only.
// =============================================================================

const BASE = fakeBase(VERCEL_API_BASE) ?? 'https://api.vercel.com'
const CAP = 2 * 1024 * 1024
const auth = () => ({ authorization: `Bearer ${VERCEL_OBSERVABILITY_TOKEN}` })
const team = () => new URLSearchParams({ teamId: VERCEL_TEAM_ID }).toString()

export type Why = 'not_connected' | 'token_too_wide' | 'refused' | 'too_large' | `query_${string}`
export type SummaryRead = { ok: true; rows: SummaryRow[] } | { ok: false; why: Why }

/** True when the token can read the project's environment variables, which this token must not. */
export async function tooWide(deadline: number): Promise<boolean | `env_check_${string}`> {
  try {
    const r = await fetchWithTimeout(`${BASE}/v9/projects/${encodeURIComponent(VERCEL_PROJECT_ID)}/env?${team()}`, { headers: auth(), redirect: 'error', cache: 'no-store' }, Math.min(5_000, deadline - Date.now()))
    await r.body?.cancel()
    // Only a clear answer decides (security review of lane M, L2): read = too wide; 401, 403, 404 = it can't read env.
    // Anything else (a 400, 429, 5xx) says nothing about the token: stop, never go ahead, and keep Vercel's status in the
    // snapshot's reason (2026-12-01: 15 pulls said only "unavailable" and nobody could tell why).
    if (r.ok) return true
    return r.status === 401 || r.status === 403 || r.status === 404 ? false : `env_check_${r.status}`
  } catch (e) { return `env_check_${failure(e)}` }
}

/** Why a call threw, in a word a snapshot can keep (no message text: it may carry a URL). */
const failure = (e: unknown) => (/timed out/.test(String((e as Error)?.message)) || (e as Error)?.name === 'TimeoutError' ? 'timeout' : /redirect/i.test(String((e as Error)?.message)) ? 'redirect' : 'error')

export type Query = { metric: string; aggregation: string; groupBy: string[] }

/** One query's summary rows over [from, to). */
export async function summary(q: Query, from: Date, to: Date, deadline: number): Promise<SummaryRead> {
  if (!isVercelObservabilityConfigured()) return { ok: false, why: 'not_connected' }
  const body = {
    metric: q.metric, aggregation: q.aggregation, groupBy: q.groupBy, limit: 200,
    scope: { type: 'project', ownerId: VERCEL_TEAM_ID, projectIds: [VERCEL_PROJECT_ID] },
    startTime: from.toISOString(), endTime: to.toISOString(), granularity: { minutes: 60 },
  }
  try {
    const r = await fetchWithTimeout(`${BASE}/v2/observability/query?${team()}`, {
      method: 'POST', headers: { ...auth(), 'content-type': 'application/json' }, body: JSON.stringify(body), redirect: 'error', cache: 'no-store',
    }, Math.max(1_000, Math.min(15_000, deadline - Date.now())))
    if (r.status === 401 || r.status === 403) { await r.body?.cancel(); return { ok: false, why: 'refused' } }
    // Vercel's status is kept in the reason (2026-12-01: "unavailable" alone hid it for a day).
    if (!r.ok || !r.body) { await r.body?.cancel(); return { ok: false, why: `query_${r.status}` } }
    const reader = r.body.getReader(), chunks: Uint8Array[] = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > CAP) { await reader.cancel(); return { ok: false, why: 'too_large' } }
      chunks.push(value)
    }
    const json = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { summary?: unknown }
    return { ok: true, rows: Array.isArray(json.summary) ? (json.summary.filter((x) => x && typeof x === 'object') as SummaryRow[]) : [] }
  } catch (e) { return { ok: false, why: `query_${failure(e)}` } }
}
