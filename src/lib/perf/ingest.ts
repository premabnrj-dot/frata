import 'server-only'
import { after } from 'next/server'
import { MAX_REPORT_BYTES, ReportZ, deploymentOf, toPerfRows, type PerfBatch } from '@/domains/speed/report'
import { surfaceOfPath } from '@/domains/speed/routes'
import type { SignedInSurface } from '@/domains/speed/targets'
import { readCapped, windowCap } from '@/lib/analytics/ingest'
import { ingestPerf } from '@/lib/db/analytics'
import { DEPLOYMENT_SHA, isAnalyticsConfigured } from '@/lib/env'
import { ipBucket } from '@/lib/http/client-ip'
import { fromConsole } from '@/lib/http/same-origin'
import { errName } from '@/lib/log'
import { urlProblem } from '@/lib/db/url'

// =============================================================================
// FILE: src/lib/perf/ingest.ts — /api/perf, the signed-in speed reporter's ingest (plan 2026-11-29-speed SP·0 0·2, with
// the tenancy review H2 and the security review M5 folded in). Each rule, in the order it runs:
//   - counting off (no visits database): 404 before anything is read;
//   - the console host only, and Origin the very host it was sent to (fromConsole): a cookie POST checks Origin itself;
//   - text/plain or JSON, a declared size under the cap, then the body read with a running count (4 kB);
//   - per network (/64, /24) 60 a minute, in memory per instance: never a limiter write on the main database;
//   - strict Zod with NO tenant field (src/domains/speed/report.ts): a body naming a shop is refused whole;
//   - each surface the report touches is checked by the SERVER (the route's `identify`: requireMember's store for
//     Console, requireStaff for Admin, requirePartner for the workspace); a surface whose check fails is dropped. The
//     tenant is that check's answer, captured before after(), never the cookie's value or the body's;
//   - per person 120 a minute; only route templates from the allow-list are kept, values clamped;
//   - the insert runs after the answer, and a failure is logged by its name only.
// =============================================================================

/** The shop a surface's rows belong to (NO_SHOP for Admin and partners), and whose limit it counts on; null: not signed in there. */
export type Identity = { tenantId: string; userId: string } | null
export type Identify = (surface: SignedInSurface) => Promise<Identity>

const ipOk = windowCap(60)
const personOk = windowCap(120)

const empty = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } })

export async function ingestReport(request: Request, identify: Identify): Promise<Response> {
  if (!isAnalyticsConfigured()) return empty(404)
  if (!fromConsole(request)) return empty(403)
  const h = request.headers
  if (!/^(text\/plain|application\/json)\b/.test(h.get('content-type') ?? '')) return empty(415)
  if (Number(h.get('content-length') ?? 0) > MAX_REPORT_BYTES) return empty(413)
  const ip = (h.get('x-forwarded-for')?.split(',')[0] ?? h.get('x-real-ip') ?? '').trim()
  const now = Date.now()
  if (!ipOk(ipBucket(ip || 'unknown'), now)) return empty(429)
  const text = await readCapped(request, MAX_REPORT_BYTES).catch(() => null)
  if (text === null) return empty(413)
  let json: unknown
  try { json = JSON.parse(text) } catch { return empty(400) }
  const report = ReportZ.safeParse(json)
  if (!report.success) return empty(400)

  const surfaces = [...new Set(report.data.e.map((e) => surfaceOfPath(e.p)).filter((s): s is SignedInSurface => s !== null))]
  const dep = deploymentOf(DEPLOYMENT_SHA)
  const batches: { tenantId: string; batch: PerfBatch }[] = []
  let signedIn = false
  for (const s of surfaces) {
    let who: Identity
    try { who = await identify(s) } catch (e) { console.error('[perf] identify', errName(e)); return empty(503) }
    if (!who) continue
    signedIn = true
    if (!personOk(who.userId, now)) return empty(429)
    const rows = toPerfRows(report.data, s)
    if (rows.length) batches.push({ tenantId: who.tenantId, batch: { s, dep, e: rows } })
  }
  if (!signedIn) return empty(401)
  // Everything the insert needs is taken now (the tenant included): nothing is read from the request later.
  for (const { tenantId, batch } of batches) {
    after(() => ingestPerf(tenantId, batch).then(() => undefined, (e) => console.error('[perf]', errName(e), urlProblem(e))))
  }
  return empty(204)
}
