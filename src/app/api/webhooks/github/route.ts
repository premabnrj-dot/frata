import { after, NextResponse } from 'next/server'
import { sql } from 'drizzle-orm'
import { cronDb, StudioCronDbMissing } from '@/lib/db/studio-cron'
import { GITHUB_WEBHOOK_SECRET } from '@/lib/env'
import { readCapped } from '@/lib/http/capped'
import { errName } from '@/lib/log'
import { seeDeploymentEvent } from '@/lib/sites/deployment-events'
import { checkReadyPreviews } from '@/lib/sites/gate'
import { DEPLOYMENT_STATUS, MAX_BODY, REPOSITORY_DISPATCH, deploymentStatusDelivery, vercelDispatchDelivery, verifyGitHubSignature } from '@/lib/sites/webhook'

// Cost guardrails G·1 (scripts/check-duration.mjs): a route stops at its limit, never Vercel's 300 s.
export const maxDuration = 60

// ENTRY POINT credential: GitHub's X-Hub-Signature-256, an HMAC of the raw body with the Frrata fleet App's webhook secret
// (scripts/check-actions.mjs). V2a 1·8 (plan docs/plans/2026-11-24-v2a-builds-and-previews.md § Pilot re-cut, the 1·8
// constraints): the body read under a running cap, then the signature; `deployment_status` only; a repository of
// `FrrataGit` only. Stored through app_site_event_store as frata_studio_cron (drizzle/0209: it pins the installation,
// Vercel's bot and a Preview environment, trims, keys on `deployment_status.id`, and takes the store from the OPEN site
// that holds the repository; frata_app stores no `github` row). Answered at once (GitHub waits 10 s and never retries by
// itself); the row is filled in after() and by /api/cron/drain (src/lib/sites/deployment-events.ts). The body and the
// signature are never logged.
// 1·8b (owner 2026-12-04; plan § 1·8b): Vercel no longer creates GitHub Deployments for frrata-sites, so the same route
// also takes `repository_dispatch` (Vercel's `vercel.deployment.*`, the six DISPATCH_TYPES): the same cap, signature and
// `FrrataGit` owner; stored through app_site_dispatch_store (drizzle/0212: the installation, `vercel[bot]`, a preview and the
// site's own project pinned; keyed `dispatch:<type>:<deployment id>`) with provider `github`, so after(), the drain and
// app_site_deployment_seen fill it the same way.

export async function POST(request: Request) {
  if (!GITHUB_WEBHOOK_SECRET) return NextResponse.json({ error: 'not configured' }, { status: 503 })
  const raw = await readCapped(request, MAX_BODY)
  if (raw === null) return NextResponse.json({ error: 'too large' }, { status: 413 })
  if (!verifyGitHubSignature(raw, request.headers.get('x-hub-signature-256'), GITHUB_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: 'bad signature' }, { status: 401 })
  }
  // Another event (the App's `ping` when its webhook is saved): signed, so answered 200 and dropped.
  const kind = request.headers.get('x-github-event')
  if (kind !== DEPLOYMENT_STATUS && kind !== REPOSITORY_DISPATCH) return NextResponse.json({ ignored: true })
  let body: unknown
  try { body = JSON.parse(raw) } catch { return NextResponse.json({ error: 'bad json' }, { status: 400 }) }
  // 1·8b: Vercel's `repository_dispatch` (the same App, secret and pins, its own store definer, drizzle/0212).
  const delivery = kind === REPOSITORY_DISPATCH ? vercelDispatchDelivery(body) : deploymentStatusDelivery(body)
  if (!delivery) return NextResponse.json({ ignored: true })
  let row: { code: string; event_id: string | null; tenant_id: string | null } | undefined
  try {
    const payload = JSON.stringify(delivery)
    ;[row] = await cronDb().execute<{ code: string; event_id: string | null; tenant_id: string | null }>(kind === REPOSITORY_DISPATCH
      ? sql`select code, event_id, tenant_id from app_site_dispatch_store(${payload}::jsonb)`
      : sql`select code, event_id, tenant_id from app_site_event_store(${payload}::jsonb)`)
  } catch (e) {
    if (e instanceof StudioCronDbMissing) return NextResponse.json({ error: 'not configured' }, { status: 503 })
    console.error('[github webhook] store', errName(e))
    return NextResponse.json({ error: 'not stored' }, { status: 500 })
  }
  // 'stored': fill its row now. 'duplicate' (a redelivery), 'no_site', 'pinned_out', 'bad_payload': nothing to do, and
  // 200 so the delivery reads as received in the App's Recent deliveries (our code beside it, never the body).
  const { code, event_id: eventId, tenant_id: tenantId } = row ?? { code: 'error', event_id: null, tenant_id: null }
  // Then the gate (1·9) on that store's ready rows, once the seen transaction has committed: outside it, never inside.
  if (code === 'stored' && eventId && tenantId) {
    after(() => seeDeploymentEvent(tenantId, eventId)
      .then((seen) => seen === 'seen' ? checkReadyPreviews({ tenantId, limit: 1, deadline: Date.now() + 40_000 }) : 0).then(() => undefined))
  }
  return NextResponse.json({ ok: true, code })
}
