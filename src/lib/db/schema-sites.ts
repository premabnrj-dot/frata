// =============================================================================
// FILE: src/lib/db/schema-sites.ts — SHOP WEBSITES AS CODE: THE HOST TEAMS, A STORE'S SITE, ITS DEPLOYMENTS AND WHICH
// ONE IS SHOWN (V2a phase 0; plan docs/plans/2026-11-24-v2a-builds-and-previews.md § Phase 0 and § Pilot re-cut;
// ADR-0017, ADR-0016 as amended, ADR-0020). Access, policies and every writer: drizzle/0209_sites_access.sql.
// - `host_teams` is platform scope: no role holds a grant; definers read it. The console's team is a row, so the
//   create-site rules can refuse it (ADR-0017 rule 3).
// - `sites`, `site_deployments`, `site_selections` are the store's: frata_app may only SELECT (definers write), a
//   Builder reads named columns. A deployment's state is its timestamps (src/domains/sites/state.ts); the shown
//   preview is the newest `site_selections` row of its kind. The repository name is derived from the site id.
// =============================================================================

import { sql } from 'drizzle-orm'
import { bigint, boolean, check, foreignKey, index, integer, jsonb, pgTable, text, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { at, createdAt, id, tenants } from './schema'
import { partners } from './schema-partners'
import { studioSessions } from './schema-studio'
import { CHECKS_MAX_BYTES, DEPLOYMENT_CAUSES, HOST_TEAM_ROLES, SELECTION_KINDS } from '@/domains/sites/state'
import { sqlList } from '@/domains/tenancy/roles'

export const hostTeams = pgTable('host_teams', {
  id: id(),
  slug: text('slug').notNull(),
  /** Vercel's team id (`team_…`). */
  externalId: text('external_id').notNull(),
  role: text('role').notNull(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('host_teams_slug').on(t.slug),
  uniqueIndex('host_teams_external').on(t.externalId),
  uniqueIndex('host_teams_one_console').on(t.role).where(sql`${t.role} = 'console'`),
  check('host_teams_role', sql`${t.role} in (${sql.raw(sqlList(HOST_TEAM_ROLES))})`),
  check('host_teams_external_shape', sql`${t.externalId} ~ '^team_[A-Za-z0-9]{1,64}$'`),
  check('host_teams_slug_shape', sql`${t.slug} ~ '^[a-z0-9][a-z0-9-]{0,62}$'`),
])

export const sites = pgTable('sites', {
  id: id(),
  /** RESTRICT: a store with a site (open or closed) is not deleted until an erase flow decides what becomes of it. */
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'restrict' }),
  hostTeamId: uuid('host_team_id').notNull().references(() => hostTeams.id, { onDelete: 'restrict' }),
  /** GitHub's numeric repository id and Vercel's project id (`prj_…`), set once by `app_site_register`. */
  repositoryId: bigint('repository_id', { mode: 'number' }),
  hostProjectId: text('host_project_id'),
  createdAt: createdAt(),
  /** The person bound in Studio who made it (from the bind, never an argument). */
  createdBy: uuid('created_by').notNull(),
  /** History only: the partner whose person made it. No check reads it. */
  builtByPartnerId: uuid('built_by_partner_id').references(() => partners.id, { onDelete: 'set null' }),
  closedAt: at('closed_at'),
}, (t) => [
  unique('sites_scope').on(t.tenantId, t.id),
  uniqueIndex('sites_one_open').on(t.tenantId).where(sql`${t.closedAt} is null`),
  uniqueIndex('sites_repository').on(t.repositoryId),
  uniqueIndex('sites_host_project').on(t.hostProjectId),
  check('sites_repository_positive', sql`${t.repositoryId} is null or ${t.repositoryId} > 0`),
  check('sites_host_project_shape', sql`${t.hostProjectId} is null or ${t.hostProjectId} ~ '^prj_[A-Za-z0-9]{1,64}$'`),
  check('sites_registered_together', sql`(${t.repositoryId} is null) = (${t.hostProjectId} is null)`),
])

export const siteDeployments = pgTable('site_deployments', {
  id: id(),
  tenantId: uuid('tenant_id').notNull(),
  siteId: uuid('site_id').notNull(),
  /** Studio's session whose turn asked for it (null for a person's, a patch's or a rollback's, later). */
  sessionId: uuid('session_id'),
  cause: text('cause').notNull(),
  branch: text('branch').notNull(),
  createdAt: createdAt(),
  /** The commit Frrata's server pushed, written with `pushed_at` (`app_site_push_result`, 1·7). */
  commitSha: text('commit_sha'),
  pushedAt: at('pushed_at'),
  /** GitHub's deployment id, from the first `deployment_status` that names it. */
  sourceDeploymentId: bigint('source_deployment_id', { mode: 'number' }),
  /** Vercel's deployment id (`dpl_…`). CONFIRM AT SPIKE 1·0: whether a `deployment_status` delivery carries it (the plan
   *  draws it nullable and unique; nothing writes it until the payload is read). */
  hostDeploymentId: text('host_deployment_id'),
  /** The preview's address, host only: https on `*-<frrata-sites team slug>.vercel.app` (or the preview domain, 1b). Its
   *  CHECK (`site_deployments_url`) is in drizzle/0209_sites_access.sql, built on the one slug constant
   *  `app_sites_team_slug()` there (CONFIRM AT 1·0), so drizzle-kit does not own it. */
  url: text('url'),
  buildingAt: at('building_at'),
  readyAt: at('ready_at'),
  failedAt: at('failed_at'),
  /** Our code, never a provider's words. */
  failedCode: text('failed_code'),
  canceledAt: at('canceled_at'),
  /** The gate's verdict (1·9): written once by `app_site_checks`. Lists read `checks_passed`, never `checks`. */
  checksPassed: boolean('checks_passed'),
  checks: jsonb('checks'),
  checksVersion: integer('checks_version'),
  checkedAt: at('checked_at'),
}, (t) => [
  foreignKey({ name: 'site_deployments_site', columns: [t.tenantId, t.siteId], foreignColumns: [sites.tenantId, sites.id] }).onDelete('restrict'),
  foreignKey({ name: 'site_deployments_session', columns: [t.tenantId, t.sessionId], foreignColumns: [studioSessions.tenantId, studioSessions.id] }).onDelete('restrict'),
  unique('site_deployments_scope').on(t.tenantId, t.siteId, t.id),
  // latest(), Versions' keyset and the kept-10 count.
  index('site_deployments_latest').on(t.tenantId, t.siteId, t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst()),
  // One in flight a site: requested and not yet reported (never every push).
  uniqueIndex('site_deployments_one_in_flight').on(t.siteId)
    .where(sql`${t.buildingAt} is null and ${t.readyAt} is null and ${t.failedAt} is null and ${t.canceledAt} is null`),
  // The webhook's match: the pushed commit on the site.
  index('site_deployments_commit').on(t.siteId, t.commitSha).where(sql`${t.commitSha} is not null`),
  uniqueIndex('site_deployments_source').on(t.sourceDeploymentId),
  uniqueIndex('site_deployments_host').on(t.hostDeploymentId),
  // The drain's look-up of builds heard of but not finished (GitHub does not redeliver).
  index('site_deployments_unfinished').on(t.buildingAt)
    .where(sql`${t.buildingAt} is not null and ${t.readyAt} is null and ${t.failedAt} is null and ${t.canceledAt} is null`),
  check('site_deployments_cause', sql`${t.cause} in (${sql.raw(sqlList(DEPLOYMENT_CAUSES))})`),
  check('site_deployments_branch', sql`${t.branch} ~ '^studio/[a-z0-9-]{1,64}$'`),
  check('site_deployments_sha', sql`${t.commitSha} is null or ${t.commitSha} ~ '^[0-9a-f]{40}$'`),
  check('site_deployments_pushed', sql`(${t.commitSha} is null) = (${t.pushedAt} is null)`),
  check('site_deployments_source_positive', sql`${t.sourceDeploymentId} is null or ${t.sourceDeploymentId} > 0`),
  check('site_deployments_host_shape', sql`${t.hostDeploymentId} is null or ${t.hostDeploymentId} ~ '^dpl_[A-Za-z0-9]{1,64}$'`),
  check('site_deployments_one_end', sql`num_nonnulls(${t.readyAt}, ${t.failedAt}, ${t.canceledAt}) <= 1`),
  check('site_deployments_failed', sql`(${t.failedAt} is null) = (${t.failedCode} is null)`),
  check('site_deployments_failed_code', sql`${t.failedCode} is null or ${t.failedCode} ~ '^[a-z_]{1,40}$'`),
  check('site_deployments_checked', sql`(${t.checkedAt} is null) = (${t.checksPassed} is null) and (${t.checkedAt} is null) = (${t.checksVersion} is null)
    and (${t.checkedAt} is null or ${t.readyAt} is not null) and (${t.checks} is null or ${t.checkedAt} is not null)`),
  check('site_deployments_checks_size', sql`${t.checks} is null or octet_length(${t.checks}::text) <= ${sql.raw(String(CHECKS_MAX_BYTES))}`),
])

/** Append-only: the shown preview is the newest `preview` row of the site; phase 3's live, the newest `live` one. */
export const siteSelections = pgTable('site_selections', {
  id: id(),
  tenantId: uuid('tenant_id').notNull(),
  siteId: uuid('site_id').notNull(),
  deploymentId: uuid('deployment_id').notNull(),
  kind: text('kind').notNull(),
  at: at('at').notNull().defaultNow(),
  /** The person who chose it, or null when a newer ready build selected itself. */
  by: uuid('by'),
}, (t) => [
  foreignKey({ name: 'site_selections_deployment', columns: [t.tenantId, t.siteId, t.deploymentId],
    foreignColumns: [siteDeployments.tenantId, siteDeployments.siteId, siteDeployments.id] }).onDelete('restrict'),
  index('site_selections_latest').on(t.tenantId, t.siteId, t.kind, t.at.desc().nullsFirst()),
  check('site_selections_kind', sql`${t.kind} in (${sql.raw(sqlList(SELECTION_KINDS))})`),
])
