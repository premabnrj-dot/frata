// V2a 1·2 on a REAL Postgres migrated by scripts/verify/tenancy.sh: the store's site and its latest deployments, read by
// the app's login (withTenant) and by a Builder (frata_builder, the same SQL), each its own store only, never `checks`.
// The fixture is written as the database owner (ADMIN_URL: the tables have no INSERT for any app role) and removed after.
// Skipped unless INT_DB_HOST and ADMIN_URL are set.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import postgres from 'postgres'

vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ after: () => {} }))

const host = process.env.INT_DB_HOST
const admin = process.env.ADMIN_URL
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'

const A = 'c9200000-0000-0000-0000-000000000001'
const B = 'c9200000-0000-0000-0000-000000000002'
const C = 'c9200000-0000-0000-0000-000000000003'
const SA = 'c9200000-0000-0000-0000-0000000000d1'
const SB = 'c9200000-0000-0000-0000-0000000000d2'
const TEAM = 'c9200000-0000-0000-0000-0000000000e1'
const now = new Date()
const ago = (min: number) => new Date(now.getTime() - min * 60_000)

describe.skipIf(!host || !admin)('the store’s site on a real database', () => {
  let owner: postgres.Sql
  let sites: typeof import('../sites')
  let builder: typeof import('../builder')
  let actorLib: typeof import('@/lib/db/actor')
  beforeAll(async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    process.env.DATABASE_URL_BUILDER = `postgresql://frata_builder:${pass}@${host}/${dbName}`
    owner = postgres(admin!, { max: 1, onnotice: () => {} })
    await owner`insert into tenants (id, slug, name) values (${A}, 'proof-q92-a', 'Q92 A'), (${B}, 'proof-q92-b', 'Q92 B'), (${C}, 'proof-q92-c', 'Q92 C')`
    await owner`insert into host_teams (id, slug, external_id, role) values (${TEAM}, 'proof-q92-sites', 'team_proofq92', 'sites')`
    await owner`insert into sites (id, tenant_id, host_team_id, created_by, repository_id, host_project_id) values
      (${SA}, ${A}, ${TEAM}, gen_random_uuid(), 92001, 'prj_q92a'), (${SB}, ${B}, ${TEAM}, gen_random_uuid(), null, null)`
    // A closed site of A's: history, never the one shown.
    await owner`insert into sites (tenant_id, host_team_id, created_by, closed_at) values (${A}, ${TEAM}, gen_random_uuid(), now())`
    await owner`insert into site_deployments (tenant_id, site_id, cause, branch, created_at, commit_sha, pushed_at, building_at, ready_at, url, checks_passed, checks, checks_version, checked_at) values
      (${A}, ${SA}, 'agent', 'studio/one', ${ago(60)}, ${'a'.repeat(40)}, ${ago(59)}, ${ago(58)}, ${ago(55)}, 'https://site-one-confirm-at-1-0.vercel.app', true, '{"home":"ok"}', 1, ${ago(54)}),
      (${A}, ${SA}, 'agent', 'studio/one', ${ago(30)}, ${'b'.repeat(40)}, ${ago(29)}, ${ago(28)}, null, null, null, null, null, null),
      (${A}, ${SA}, 'agent', 'studio/one', ${ago(2)}, null, null, null, null, null, null, null, null, null),
      (${B}, ${SB}, 'agent', 'studio/two', ${ago(1)}, null, null, null, null, null, null, null, null, null)`
    sites = await import('../sites')
    builder = await import('../builder')
    actorLib = await import('@/lib/db/actor')
  })
  afterAll(async () => {
    if (!owner) return
    await owner`delete from site_deployments where tenant_id in (${A}, ${B})`
    await owner`delete from sites where tenant_id in (${A}, ${B})`
    await owner`delete from host_teams where id = ${TEAM}`
    await owner`delete from tenants where id in (${A}, ${B}, ${C})`
    await owner.end()
  })

  it('the app reads its own store’s open site and its latest deployments, newest first, with their states', async () => {
    const p = await sites.sitePreview(A, now)
    expect(p.site).toEqual({ id: SA, createdAt: expect.any(Date), registered: true })
    expect(p.deployments.map((d) => d.state)).toEqual(['requested', 'superseded', 'ready'])
    expect(p.deployments[2]).toMatchObject({ url: 'https://site-one-confirm-at-1-0.vercel.app', checksPassed: true, commitSha: 'a'.repeat(40) })
    for (const d of p.deployments) expect(d).not.toHaveProperty('checks')
    // Numbers are derived (oldest first), and only the shown (newest ready) row's verdict is read, apart from the list.
    expect(p.deployments.map((d) => d.version)).toEqual([3, 2, 1])
    expect(p.checks).toEqual({ home: 'ok' })
  })

  it('another store sees only its own; a store with no site sees none', async () => {
    const b = await sites.sitePreview(B, now)
    expect(b.site).toEqual({ id: SB, createdAt: expect.any(Date), registered: false })
    expect(b.deployments.map((d) => d.branch)).toEqual(['studio/two'])
    expect(b.checks).toBeNull()
    expect(await sites.sitePreview(C, now)).toEqual({ site: null, deployments: [], checks: null })
  })

  it('a Builder reads the same through its own grant, its store only', async () => {
    const p = await builder.builderSitePreview(actorLib.builderActor(A), now)
    expect(p.site).toEqual({ id: SA, createdAt: expect.any(Date) })
    expect(p.deployments.map((d) => d.state)).toEqual(['requested', 'superseded', 'ready'])
    expect(p.deployments.map((d) => d.version)).toEqual([3, 2, 1]) // the window reads only granted columns
    expect(p).not.toHaveProperty('checks')
    const c = await builder.builderSitePreview(actorLib.builderActor(C), now)
    expect(c).toEqual({ site: null, deployments: [] })
  })
})
