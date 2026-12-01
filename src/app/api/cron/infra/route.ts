import { NextResponse } from 'next/server'
import { pullMux, pullVercel } from '@/lib/admin/infra'
import { probeShops, pullVercelSpeed, snapshotDatabase } from '@/lib/admin/speed'
import { isCronRequest } from '@/lib/auth/cron'
import { errName } from '@/lib/log'

// ENTRY POINT credential: CRON_SECRET via isCronRequest (scripts/check-actions.mjs).
// Admin › Infrastructure (plan docs/plans/2026-11-11-guardrails-infra-a2.md I·1): the hourly read of what vendors bill
// Frrata. Reads only (no outbox: ADR-0006 amendment, plan MAJOR 7): every call deadlined, sources settled independently,
// no transaction open across a call, writes idempotent upserts of platform rows.
// Admin › Speed (plan docs/plans/2026-11-29-speed.md SP·0 0·7, 0·8, 0·10), the same rules: the database's statement
// counters (the next hour's deltas), Vercel's per-route server numbers (its own token; unset = "not_connected"), and a
// synthetic probe of three shop pages and one Storefront API path. Each writes one speed_snapshots row.

export const maxDuration = 60

export async function GET(request: Request) {
  if (!isCronRequest(request)) return new NextResponse(null, { status: 401 })
  const now = new Date(), deadline = Date.now() + 50_000
  const [vercel, mux, database, vercelSpeed, probe] = await Promise.allSettled([
    pullVercel(now, deadline), pullMux(now, deadline), snapshotDatabase(now), pullVercelSpeed(now, deadline), probeShops(now, deadline),
  ])
  const out = (name: string, r: PromiseSettledResult<{ ok: boolean; why: string | null }>) => {
    if (r.status === 'rejected') { console.error(`[cron] infra ${name}`, errName(r.reason)); return 'error' }
    return r.value.ok ? 'ok' : r.value.why
  }
  return NextResponse.json({
    vercel: out('vercel', vercel), mux: out('mux', mux),
    speed: { database: out('database', database), vercel: out('vercel speed', vercelSpeed), probe: out('probe', probe) },
  })
}
