// =============================================================================
// FILE: src/domains/sites/state.ts — A SITE DEPLOYMENT'S STATE, FROM TIMESTAMPS (V2a phase 0, plan
// docs/plans/2026-11-24-v2a-builds-and-previews.md § Phase 0 and § Pilot re-cut). There is no status column: a row of
// `site_deployments` is what its times say. The SQL mirror is `app_site_deployment_state` (drizzle/0205_sites_access.sql),
// held equal by src/lib/db/__tests__/site-state.int.test.ts on a real Postgres and by sql-drift.test.ts on its numbers.
// Pure: no I/O, `now` always passed in.
// =============================================================================

export type DeploymentTimes = {
  createdAt: Date
  /** Frrata's server committed the turn's files to `studio/<session>` (the commit's SHA is written with it). */
  pushedAt: Date | null
  /** GitHub reported the build started (a `deployment_status` of queued, pending or in progress). */
  buildingAt: Date | null
  readyAt: Date | null
  failedAt: Date | null
  canceledAt: Date | null
}

/**
 * requested: Frrata asked for a build and GitHub has not reported one yet (pushed or not); building: reported started;
 * ready, failed, canceled: finished (at most one, a CHECK); superseded: unfinished while a later row of the site
 * exists (a finished one stays what it is: every ready row is a version, phase 2); stale: unfinished and nothing heard
 * for STALE_AFTER_MINUTES since the build started, else since the push, else since the request (the request's own
 * rule, `app_site_request`, measures a pushed row from its push too: security review LOW-4, 2026-12-01).
 */
export type DeploymentState = 'requested' | 'building' | 'ready' | 'failed' | 'canceled' | 'superseded' | 'stale'

export const STALE_AFTER_MINUTES = 15
/** Builds a site may request in any 24 hours (security and unit economics reviews, 2026-11-24). */
export const DAILY_CAP = 20
/** Who asked for a deployment: Studio's agent at a turn's end (phase 1); a person, a kit patch, a rollback later. */
export const DEPLOYMENT_CAUSES = ['agent', 'person', 'patch', 'rollback'] as const
export type DeploymentCause = (typeof DEPLOYMENT_CAUSES)[number]
/** What a `site_selections` row points at: the shown preview (phase 2) or the live site (phase 3). */
export const SELECTION_KINDS = ['preview', 'live'] as const
/** A Vercel team's job for Frrata (ADR-0017 rule 3): the console's own, the sites', the fleet's, staging. */
export const HOST_TEAM_ROLES = ['console', 'sites', 'fleet', 'staging'] as const
/** The gate's verdict is capped in the database (64 kB); lists never read it. */
export const CHECKS_MAX_BYTES = 65_536

export const finished = (t: Pick<DeploymentTimes, 'readyAt' | 'failedAt' | 'canceledAt'>) => !!(t.readyAt || t.failedAt || t.canceledAt)
/** Requested and not yet reported: the one-in-flight rule's rows (a partial unique index on the site). */
export const inFlight = (t: DeploymentTimes) => !finished(t) && !t.buildingAt

export function deploymentState(t: DeploymentTimes, hasLater: boolean, now: Date): DeploymentState {
  if (t.canceledAt) return 'canceled'
  if (t.failedAt) return 'failed'
  if (t.readyAt) return 'ready'
  if (hasLater) return 'superseded'
  const since = (t.buildingAt ?? t.pushedAt ?? t.createdAt).getTime()
  if (now.getTime() - since > STALE_AFTER_MINUTES * 60_000) return 'stale'
  return t.buildingAt ? 'building' : 'requested'
}

/** The site's repository on GitHub (`FrrataGit/<name>`): derived from the site's id, never stored. */
export const repoName = (siteId: string) => `site-${siteId.slice(0, 8)}`
/** The branch a Studio session's builds are pushed to. */
export const sessionBranch = (sessionId: string) => `studio/${sessionId}`
