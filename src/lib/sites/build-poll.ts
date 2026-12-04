import 'server-only'
import { sql } from 'drizzle-orm'
import { cronDb, StudioCronDbMissing, withCronTenant } from '@/lib/db/studio-cron'
import { errName } from '@/lib/log'
import { findPreviewBuild, isSitesVercelConfigured, type BuildQuery, type PreviewBuild } from './vercel-builds'

// =============================================================================
// FILE: src/lib/sites/build-poll.ts — STUDIO'S CRON FILLS A PUSHED PREVIEW'S ROW FROM VERCEL (V2a 1·8c, drizzle/0213).
// The row before the request (ADR-0006): the work list IS the pushed rows with no end (app_site_builds_waiting, ids and
// facts only, across stores, as frata_studio_cron), read in its own statement, no transaction held across Vercel's call;
// each answer is written in that row's store transaction (app_site_build_polled, which locks and checks the row again).
// Called only by src/lib/studio/cron.ts (check:studio). Logs carry our codes and error names only.
// =============================================================================

export type PollReport = { polled: number; ready: number; failed: number; canceled: number; errors: number }
/** The stores a row went ready in this run: the cron hands them to the gate (checkReadyPreviews) once its other steps ran. */
export type PollResult = PollReport & { readyStores: string[] }
type Waiting = { deployment_id: string; tenant_id: string; host_project_id: string; commit_sha: string; branch: string }
export type Finder = (q: BuildQuery) => Promise<PreviewBuild | null | 'error'>

/** One Vercel read (≤ 5 s) and one short write; none begins unless this much is left before the deadline. */
const STEP_MS = 7_000
const LIMIT = 20

export async function pollPreviewBuilds(deadline: number, o: { find?: Finder; onlyStore?: string } = {}): Promise<PollResult> {
  const out: PollResult = { polled: 0, ready: 0, failed: 0, canceled: 0, errors: 0, readyStores: [] }
  // Unset token: nothing is asked and nothing is logged (a test hands its own finder).
  if (!o.find && !isSitesVercelConfigured()) return out
  const find = o.find ?? findPreviewBuild
  let rows: Waiting[]
  try {
    rows = [...await cronDb().execute<Waiting>(sql`select deployment_id, tenant_id, host_project_id, commit_sha, branch from app_site_builds_waiting(${LIMIT})`)]
  } catch (e) {
    if (!(e instanceof StudioCronDbMissing)) { out.errors++; console.error('[sites] poll list', errName(e)) }
    return out
  }
  // `onlyStore`: the int tests share one database across files; the cron never passes it.
  for (const r of rows.filter((x) => !o.onlyStore || x.tenant_id === o.onlyStore)) {
    if (Date.now() + STEP_MS > deadline) break
    try {
      const b = await find({ projectId: r.host_project_id, sha: r.commit_sha, branch: r.branch })
      if (b === 'error') { out.errors++; continue }
      out.polled++
      if (!b) continue
      const [w] = await withCronTenant(r.tenant_id, (tx) => tx.execute<{ code: string }>(
        sql`select app_site_build_polled(${r.deployment_id}::uuid, ${b.id}, ${b.state}, ${b.url}) as code`))
      const code = w?.code
      if (code === 'ready') { out.ready++; if (!out.readyStores.includes(r.tenant_id)) out.readyStores.push(r.tenant_id) }
      else if (code === 'failed') out.failed++
      else if (code === 'canceled') out.canceled++
      else if (code === 'bad_input' || code === 'taken' || code === 'other_deployment') console.error('[sites] poll', code)
    } catch (e) {
      out.errors++
      console.error('[sites] poll', errName(e))
    }
  }
  return out
}
