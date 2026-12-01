// =============================================================================
// FILE: src/domains/sites/preview.ts — WHAT STUDIO'S PREVIEW CARD SHOWS FOR A STORE'S SITE (V2a 1·10; plan
// docs/plans/2026-11-24-v2a-builds-and-previews.md § Pilot re-cut; workbench mockup 2026-11-22 screen 1, `.cbar` and the
// Versions rows). The card is read from the deployments' derived states (state.ts), newest first; it never sees `checks`
// (only whether they passed). The one link it may open is a host of this project's Vercel team. Pure.
// =============================================================================

import { PREVIEW_WORDS as P } from '@/domains/studio/preview-words'
import type { DeploymentState } from './state'

/** The Vercel team slug of the sites' project: a preview's host ends `-<slug>.vercel.app`.
 *  TODO CONFIRM AT 1·0: the team's real slug (the spike reads one real deployment's URL). One constant; the V2a·1b fix lane
 *  may replace it with its own. */
export const PREVIEW_TEAM_SLUG = 'frrata-sites'
export const PREVIEW_HOST_PATTERN = new RegExp(`^[a-z0-9][a-z0-9-]*-${PREVIEW_TEAM_SLUG}\\.vercel\\.app$`)

/** The address "Open preview" opens, or null. Fails closed: https only, this project's host, no sign-in, port or path. */
export function previewLink(url: string | null | undefined): string | null {
  if (!url) return null
  let u: URL
  try { u = new URL(url) } catch { return null }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !PREVIEW_HOST_PATTERN.test(u.hostname)) return null
  return `https://${u.hostname}`
}

/** A deployment as the card reads it: times as ISO strings (it crosses to the browser), no `checks`. */
export type PreviewRow = {
  id: string
  createdAt: string
  /** The server's wording of the build's time and of its ready time (`momentIN`): the browser formats nothing. */
  when: string
  readyAt: string | null
  readyWhen: string | null
  url: string | null
  checksPassed: boolean | null
  state: DeploymentState
}

/** none: draw nothing; not_set_up: the site has no repository yet. The rest follow the newest deployment. */
export type CardState = 'none' | 'not_set_up' | 'queued' | 'building' | 'ready' | 'failed' | 'stale' | 'canceled'
export type PreviewCard = {
  state: CardState
  /** The status chip's words (none once ready): said here so the browser carries no wording. */
  chip: string | null
  /** The newest ready preview, kept while a newer build runs or fails. */
  shown: { at: string; label: string; link: string | null; checksPassed: boolean | null } | null
}

const OF: Record<DeploymentState, CardState> = {
  requested: 'queued', building: 'building', ready: 'ready', failed: 'failed', canceled: 'canceled', stale: 'stale',
  // The newest row has no later row, so it is never superseded; a stray one reads as queued.
  superseded: 'queued',
}

/** `registered`: the site's repository is set (null: not known, a Builder's read). */
export function previewCardOf(p: { registered: boolean | null; rows: readonly PreviewRow[] }): PreviewCard {
  const latest = p.rows[0]
  if (!latest) return { state: p.registered === false ? 'not_set_up' : 'none', chip: p.registered === false ? P.chip.not_set_up : null, shown: null }
  const ready = p.rows.find((r) => r.state === 'ready')
  const state = OF[latest.state]
  return {
    state,
    chip: state === 'ready' || state === 'none' ? null : P.chip[state],
    shown: ready ? { at: ready.readyAt ?? ready.createdAt, label: ready.readyWhen ?? ready.when, link: previewLink(ready.url), checksPassed: ready.checksPassed } : null,
  }
}

/** What a Versions row wears for a build that is not (or no longer) the shown preview. */
export const ROW_TONE: Record<DeploymentState, 'ok' | 'info' | 'danger' | 'warn' | 'neutral'> = {
  requested: 'info', building: 'info', ready: 'ok', failed: 'danger', canceled: 'neutral', stale: 'warn', superseded: 'neutral',
}
