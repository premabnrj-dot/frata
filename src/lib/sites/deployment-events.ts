import 'server-only'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { webhookEvents } from '@/lib/db/schema'
import { StudioCronDbMissing, withCronTenant } from '@/lib/db/studio-cron'
import { withTenant } from '@/lib/db/tenant'
import { errName } from '@/lib/log'

// =============================================================================
// FILE: src/lib/sites/deployment-events.ts — GITHUB'S STORED DELIVERIES FILL THEIR DEPLOYMENT ROWS (V2a 1·8; plan
// docs/plans/2026-11-24-v2a-builds-and-previews.md § Pilot re-cut, the 1·8 constraints; ADR-0006: stored, answered,
// processed later).
//   - Run in the webhook route's after() for the one delivery it stored, and by /api/cron/drain every 5 minutes for any
//     left (the stores from app_pending_event_shops('github'), ids only).
//   - The ids: frata_app's own read of its store's pending `github` rows (webhook_read: tenant_id = the store), ids only,
//     oldest first, closed before any definer runs.
//   - Each delivery: app_site_deployment_seen(id) as frata_studio_cron (withCronTenant; the store from that list or the
//     route's stored row, never a request). The definer checks the pins again, finds the site by the delivery's
//     repository among OPEN sites, fills only null timestamps and marks the event itself (frata_app updates no `github`
//     row). A `no_deployment` younger than 15 minutes is left pending (the push may not be recorded yet): the next drain
//     asks again, and after 15 minutes the definer marks it.
//   - The gate (1·9) runs after a `ready` row is committed, outside this window; nothing here fetches.
// Logs carry our codes and error names only, never a payload.
// =============================================================================

/** What one delivery did (the definer's code, or ours when it never ran). */
export type SeenCode = 'seen' | 'already_final' | 'ignored' | 'no_deployment' | 'no_site' | 'deployment_elsewhere' | 'bad_payload'
  | 'pinned_out' | 'not_found' | 'no_store' | 'not_configured' | 'error'

/** One stored delivery, as the runner's login. */
export async function seeDeploymentEvent(tenantId: string, eventId: string): Promise<SeenCode> {
  try {
    const rows = await withCronTenant(tenantId, (tx) => tx.execute<{ code: SeenCode }>(sql`select code from app_site_deployment_seen(${eventId}::uuid)`))
    return rows[0]?.code ?? 'error'
  } catch (e) {
    if (e instanceof StudioCronDbMissing) return 'not_configured'
    console.error('[sites] deployment event', errName(e))
    return 'error'
  }
}

/** The store's pending GitHub deliveries, ids only, oldest first. */
async function pendingIds(tenantId: string, limit: number): Promise<string[]> {
  const rows = await withTenant(tenantId, (tx) => tx.select({ id: webhookEvents.id }).from(webhookEvents)
    .where(and(eq(webhookEvents.tenantId, tenantId), eq(webhookEvents.provider, 'github'), isNull(webhookEvents.processedAt)))
    .orderBy(webhookEvents.receivedAt, webhookEvents.id).limit(limit))
  return rows.map((r) => r.id)
}

/** A store's pending deliveries, each once, until the deadline. Answers how many the definer answered. */
export async function processDeploymentEvents(tenantId: string, limit = 50, deadline = Number.POSITIVE_INFINITY): Promise<number> {
  let done = 0
  for (const id of await pendingIds(tenantId, limit)) {
    if (Date.now() > deadline) break
    const code = await seeDeploymentEvent(tenantId, id)
    if (code === 'not_configured' || code === 'error') break // the runner's login unset or failing: the next drain asks again
    done++
  }
  return done
}
