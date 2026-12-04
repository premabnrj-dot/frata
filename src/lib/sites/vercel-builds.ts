import 'server-only'
import { FRRATA_SITES_VERCEL_TOKEN, VERCEL_API_BASE } from '@/lib/env'
import { cappedJson, fakeBase } from '@/lib/connectors/http'
import { SITES_TEAM_ID } from '@/domains/sites/team'

// =============================================================================
// FILE: src/lib/sites/vercel-builds.ts — A PUSHED PREVIEW'S STATE, READ FROM VERCEL (V2a 1·8c, drizzle/0213; owner
// 2026-12-04). Neither GitHub's deployment_status nor Vercel's repository_dispatch reaches the Fleet App for frrata-sites,
// so Studio's per-minute cron (src/lib/sites/build-poll.ts) asks: GET /v6/deployments on the frrata-sites team, the
// site's project, the pushed sha (frata-integrations § Vercel platform, checked 2026-12-04). The one reader of
// FRRATA_SITES_VERCEL_TOKEN. Every field is re-checked for its shape; a reply is capped at 256 kB and deadlined at 5 s;
// neither the token nor a body is ever logged.
// =============================================================================

const BASE = fakeBase(VERCEL_API_BASE) ?? 'https://api.vercel.com'
const MS = 5_000
const CAP = 256 * 1024
const PROJECT = /^prj_[A-Za-z0-9]{1,64}$/
const SHA = /^[0-9a-f]{40}$/
const BRANCH = /^studio\/[a-z0-9-]{1,64}$/
const DPL = /^dpl_[A-Za-z0-9]{1,64}$/
const HOST = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/

export const BUILD_STATES = ['QUEUED', 'INITIALIZING', 'BLOCKED', 'BUILDING', 'READY', 'ERROR', 'CANCELED'] as const
export type BuildState = (typeof BUILD_STATES)[number]
export type PreviewBuild = { id: string; state: BuildState; url: string | null }
export type BuildQuery = { projectId: string; sha: string; branch: string }

export const isSitesVercelConfigured = () => FRRATA_SITES_VERCEL_TOKEN !== ''

/** The newest deployment in `list` that is this commit on this branch as a preview (target null or `preview`), in its
 *  checked shape; null when none is. Pure: the picking rule, tested on its own. */
export function pickPreviewBuild(list: unknown, q: BuildQuery): PreviewBuild | null {
  if (!Array.isArray(list)) return null
  let best: { at: number; build: PreviewBuild } | null = null
  for (const d of list as unknown[]) {
    if (!d || typeof d !== 'object') continue
    const x = d as Record<string, unknown>
    const meta = (x.meta && typeof x.meta === 'object' ? x.meta : {}) as Record<string, unknown>
    if (meta.githubCommitSha !== q.sha || meta.githubCommitRef !== q.branch) continue
    if (!(x.target === null || x.target === undefined || x.target === 'preview')) continue
    if (x.projectId !== undefined && x.projectId !== q.projectId) continue
    if (typeof x.uid !== 'string' || !DPL.test(x.uid)) continue
    const state = (typeof x.readyState === 'string' ? x.readyState : x.state) as BuildState
    if (!BUILD_STATES.includes(state)) continue
    const at = typeof x.created === 'number' ? x.created : typeof x.createdAt === 'number' ? x.createdAt : 0
    const url = typeof x.url === 'string' && HOST.test(x.url) ? `https://${x.url}` : null
    if (!best || at > best.at) best = { at, build: { id: x.uid, state, url } }
  }
  return best?.build ?? null
}

/** This commit's preview on frrata-sites: the build, null (none yet), or 'error' (not configured, refused, timed out,
 *  or an answer of the wrong shape: the next minute asks again). */
export async function findPreviewBuild(q: BuildQuery): Promise<PreviewBuild | null | 'error'> {
  if (!isSitesVercelConfigured()) return 'error'
  if (!PROJECT.test(q.projectId) || !SHA.test(q.sha) || !BRANCH.test(q.branch)) return 'error'
  const p = new URLSearchParams({ projectId: q.projectId, teamId: SITES_TEAM_ID, sha: q.sha, limit: '5' })
  const r = await cappedJson(`${BASE}/v6/deployments?${p}`, { headers: { authorization: `Bearer ${FRRATA_SITES_VERCEL_TOKEN}` } }, { ms: MS, cap: CAP })
  if (r.status !== 200) return 'error'
  const list = (r.json as { deployments?: unknown } | null)?.deployments
  if (!Array.isArray(list)) return 'error'
  return pickPreviewBuild(list, q)
}
