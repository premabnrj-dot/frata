import 'server-only'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { withTenant } from '@/lib/db/tenant'
import type { Tx } from '@/lib/db'
import { siteDeployments, sites } from '@/lib/db/schema-sites'
import { deploymentState, type DeploymentCause, type DeploymentState } from '@/domains/sites/state'

// =============================================================================
// FILE: src/lib/queries/sites.ts — A STORE'S SITE AND ITS LATEST DEPLOYMENTS (V2a 1·2; plan
// docs/plans/2026-11-24-v2a-builds-and-previews.md § Phase 1, § Pilot re-cut). Studio's preview card and the
// preview_build tool read these. One short read; it closes before any outward call (the gate, GitHub). The columns are
// the ones a Builder's grant names (drizzle/0209_sites_access.sql), so `sitePreviewWith` is the one SQL both logins run:
// a Builder through src/lib/queries/builder.ts (frata_builder), everyone else here (withTenant). Lists never select
// `checks` (a 64 kB jsonb a row): the card reads the shown row's verdict alone, the app's login only (`sitePreview`; a
// Builder's grant has no `checks`, proof § 90). A deployment's state is derived (src/domains/sites/state.ts), never stored;
// so is its number (`version`: its place among the site's builds by created_at, row_number, never stored).
// =============================================================================

/** The deployments a card shows: the newest few (the plan's kept-10). */
export const SHOWN = 10

export type SiteDeployment = {
  id: string
  sessionId: string | null
  cause: DeploymentCause
  branch: string
  createdAt: Date
  commitSha: string | null
  pushedAt: Date | null
  url: string | null
  buildingAt: Date | null
  readyAt: Date | null
  failedAt: Date | null
  failedCode: string | null
  canceledAt: Date | null
  checksPassed: boolean | null
  checkedAt: Date | null
  /** The build's number among the site's builds, oldest first (v1, v2, …). */
  version: number
  state: DeploymentState
}
export type SitePreview<S> = { site: S | null; deployments: SiteDeployment[] }

/** The store's open site and its newest deployments, newest first, inside the caller's transaction (either login). */
export async function sitePreviewWith(tx: Tx, tenantId: string, now: Date): Promise<SitePreview<{ id: string; createdAt: Date }>> {
  const [site] = await tx.select({ id: sites.id, createdAt: sites.createdAt }).from(sites)
    .where(and(eq(sites.tenantId, tenantId), isNull(sites.closedAt))).limit(1)
  if (!site) return { site: null, deployments: [] }
  const rows = await tx.select({
    id: siteDeployments.id, sessionId: siteDeployments.sessionId, cause: siteDeployments.cause, branch: siteDeployments.branch,
    createdAt: siteDeployments.createdAt, commitSha: siteDeployments.commitSha, pushedAt: siteDeployments.pushedAt, url: siteDeployments.url,
    buildingAt: siteDeployments.buildingAt, readyAt: siteDeployments.readyAt, failedAt: siteDeployments.failedAt, failedCode: siteDeployments.failedCode,
    canceledAt: siteDeployments.canceledAt, checksPassed: siteDeployments.checksPassed, checkedAt: siteDeployments.checkedAt,
    // Over every row of the site (the window runs before the limit): the numbers stay put as newer builds arrive.
    version: sql<number>`(row_number() over (order by ${siteDeployments.createdAt}, ${siteDeployments.id}))::int`,
  }).from(siteDeployments)
    .where(and(eq(siteDeployments.tenantId, tenantId), eq(siteDeployments.siteId, site.id)))
    // site_deployments_latest (tenant_id, site_id, created_at desc, id desc): proof § 90 asserts the Index Scan.
    .orderBy(desc(siteDeployments.createdAt), desc(siteDeployments.id)).limit(SHOWN)
  // Newest first, so every row but the first has a later row of the site.
  const deployments = rows.map((r, i) => ({ ...r, cause: r.cause as DeploymentCause, state: deploymentState(r, i > 0, now) }))
  return { site, deployments }
}

/** Studio's card for the store's own people (the app's login): the site, whether its repository is registered yet (a
 *  request answers `not_registered` until then), and the newest deployments. */
export function sitePreview(tenantId: string, now: Date): Promise<SitePreview<{ id: string; createdAt: Date; registered: boolean }> & { checks: unknown }> {
  return withTenant(tenantId, async (tx) => {
    const p = await sitePreviewWith(tx, tenantId, now)
    if (!p.site) return { site: null, deployments: [], checks: null }
    const [r] = await tx.select({ registered: sql<boolean>`${sites.repositoryId} is not null` }).from(sites)
      .where(and(eq(sites.tenantId, tenantId), eq(sites.id, p.site.id)))
    // The shown preview's verdict (the newest ready row), one row by its key; parsed and worded by the card (preview.ts).
    const shown = p.deployments.find((d) => d.state === 'ready')
    const [c] = shown && shown.checksPassed !== null ? await tx.select({ checks: siteDeployments.checks }).from(siteDeployments)
      .where(and(eq(siteDeployments.tenantId, tenantId), eq(siteDeployments.id, shown.id))) : []
    return { site: { ...p.site, registered: r?.registered ?? false }, deployments: p.deployments, checks: c?.checks ?? null }
  })
}

/** The store's open site's GitHub repository id, once staff registered it (1·3), inside the caller's transaction (the app's
 *  login; Studio's Send reads it in the person's own bind, V2a 1·6). Null without a registered open site. */

/** The commit a new chat continues from (owner, 2026-12-04: "a new chat starts from the bare starter"): the site's newest
 *  commit that was pushed and not refused, cancelled or failed by the host (a 'stale' one, pushed and unheard of, counts:
 *  its build may well have finished). SQL text shared by the two readers below; null: none yet, main (the starter). */
const LATEST_COMMIT = (tenant: unknown, site: unknown, before: unknown) => sql`(select l.commit_sha from site_deployments l
  where l.tenant_id = ${tenant} and l.site_id = ${site} and l.created_at < ${before} and l.commit_sha is not null
    and l.canceled_at is null and (l.failed_code is null or l.failed_code = 'stale')
  order by l.created_at desc, l.id desc limit 1)`
/** The store's open site's repository and the commit a new chat starts from (one short read). */
export async function siteMountWith(tx: Tx, tenantId: string): Promise<{ repositoryId: number; baseSha: string | null } | null> {
  const [r] = await tx.select({
    repositoryId: sites.repositoryId,
    baseSha: sql<string | null>`${LATEST_COMMIT(sql`${sites.tenantId}`, sql`${sites.id}`, sql`'infinity'::timestamptz`)}`,
  }).from(sites).where(and(eq(sites.tenantId, tenantId), isNull(sites.closedAt))).limit(1)
  return r && r.repositoryId !== null ? { repositoryId: r.repositoryId, baseSha: r.baseSha ?? null } : null
}

export type BuildFacts = {
  siteId: string; sessionId: string | null; branch: string; createdAt: Date; pushedAt: Date | null; commitSha: string | null
  finished: boolean; repositoryId: number | null; siteClosed: boolean
  /** The site's build request before this one (its created_at), or null for the site's first: the archive this build
   *  reads must be newer (Studio pilot 2026-12-04). */
  previousAt: Date | null
  /** The site's newest good commit before this request (LATEST_COMMIT): a session's first push builds on it, not main. */
  baseSha: string | null
}
/** What the `site.build` sender needs of one deployment (V2a 1·7), the store's own (its id from the claimed outbox row):
 *  the branch, the request's time (the commit's fixed date), the site's request before it, what was pushed, and the
 *  repository from the site row (never from the outbox payload). One short read, closed before any download or GitHub call. */
export function deploymentForBuild(tenantId: string, deploymentId: string): Promise<BuildFacts | null> {
  return withTenant(tenantId, async (tx) => {
    const [r] = await tx.select({
      siteId: siteDeployments.siteId, sessionId: siteDeployments.sessionId, branch: siteDeployments.branch, createdAt: siteDeployments.createdAt,
      pushedAt: siteDeployments.pushedAt, commitSha: siteDeployments.commitSha,
      finished: sql<boolean>`(${siteDeployments.readyAt} is not null or ${siteDeployments.failedAt} is not null or ${siteDeployments.canceledAt} is not null)`,
      repositoryId: sites.repositoryId, siteClosed: sql<boolean>`${sites.closedAt} is not null`,
      // On site_deployments_latest (tenant_id, site_id, created_at desc): one index step.
      previousAt: sql<Date | null>`(select max(p.created_at) from site_deployments p where p.tenant_id = ${siteDeployments.tenantId}
        and p.site_id = ${siteDeployments.siteId} and p.created_at < ${siteDeployments.createdAt})`.mapWith(siteDeployments.createdAt),
      baseSha: sql<string | null>`${LATEST_COMMIT(sql`${siteDeployments.tenantId}`, sql`${siteDeployments.siteId}`, sql`${siteDeployments.createdAt}`)}`,
    }).from(siteDeployments)
      .innerJoin(sites, and(eq(sites.tenantId, siteDeployments.tenantId), eq(sites.id, siteDeployments.siteId)))
      .where(and(eq(siteDeployments.tenantId, tenantId), eq(siteDeployments.id, deploymentId)))
    return r ?? null
  })
}
