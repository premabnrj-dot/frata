// Studio's cron fills a pushed preview's row from Vercel on a real Postgres (V2a 1·8c, drizzle/0213): the waiting list and
// the recorded answer as frata_studio_cron, through pollPreviewBuilds with a fake Vercel. Another store's row is untouched,
// a final row is never overwritten, frata_app runs neither definer. Migrated by scripts/verify/tenancy.sh; skipped unless
// INT_DB_HOST is set (CI sets it).
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { BuildQuery, PreviewBuild } from '../vercel-builds'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'

describe.skipIf(!host)('the preview poll: Vercel\'s answer recorded in the row\'s own store, once', () => {
  let su: import('postgres').Sql, app: import('postgres').Sql, runner: import('postgres').Sql
  let poll: typeof import('../build-poll')
  const tenant = randomUUID(), other = randomUUID(), site = randomUUID(), otherSite = randomUUID()
  const dep = randomUUID(), done = randomUUID(), otherDep = randomUUID()
  const n = Math.floor(Math.random() * 1e9), project = `prj_poll${n}`, otherProject = `prj_pollo${n}`
  const sha = 'c'.repeat(40), shaDone = 'd'.repeat(40), branch = `studio/${randomUUID()}`
  const url = `site-${site.slice(0, 8)}-q4ryv4bws-frrata-sites.vercel.app`
  const asked: BuildQuery[] = []
  const answers = new Map<string, PreviewBuild | null | 'error'>()
  const find = async (q: BuildQuery) => { asked.push(q); return answers.get(q.sha) ?? null }
  const row = async (id: string) => (await su`select host_deployment_id as dpl, building_at is not null as building, ready_at is not null as ready,
    failed_at is not null as failed, failed_code, canceled_at is not null as canceled, url from site_deployments where id = ${id}`)[0]
  const polled = (t: string, d: string, dpl: string, state: string, u: string | null) => runner.begin(async (tx) => {
    await tx`select set_config('app.tenant_id', ${t}, true)`
    return (await tx`select app_site_build_polled(${d}::uuid, ${dpl}, ${state}, ${u}) as code`)[0]!.code as string
  })

  beforeAll(async () => {
    Object.assign(process.env, { DATABASE_URL_STUDIO_CRON: `postgresql://frata_studio_cron:${pass}@${host}/${dbName}` })
    const { default: postgres } = await import('postgres')
    su = postgres(process.env.ADMIN_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 2, onnotice: () => {} })
    app = postgres(`postgresql://frata_app:${pass}@${host}/${dbName}`, { max: 1, onnotice: () => {} })
    runner = postgres(`postgresql://frata_studio_cron:${pass}@${host}/${dbName}`, { max: 1, onnotice: () => {} })
    await su`insert into tenants (id, slug, name) values (${tenant}, ${'v2a8p-' + tenant.slice(0, 8)}, 'V2a 1·8c'), (${other}, ${'v2a8q-' + other.slice(0, 8)}, 'V2a 1·8c other')`
    const [team] = await su`select id from host_teams where role = 'sites'`
    await su`insert into sites (id, tenant_id, host_team_id, created_by, repository_id, host_project_id) values
      (${site}, ${tenant}, ${team!.id}, ${randomUUID()}, ${n}, ${project}), (${otherSite}, ${other}, ${team!.id}, ${randomUUID()}, ${n + 1}, ${otherProject})`
    await su`insert into site_deployments (id, tenant_id, site_id, cause, branch, commit_sha, pushed_at) values
      (${dep}, ${tenant}, ${site}, 'agent', ${branch}, ${sha}, now()), (${otherDep}, ${other}, ${otherSite}, 'agent', ${branch}, ${sha}, now())`
    await su`insert into site_deployments (id, tenant_id, site_id, cause, branch, commit_sha, pushed_at, building_at, failed_at, failed_code) values
      (${done}, ${tenant}, ${site}, 'agent', ${branch}, ${shaDone}, now(), now(), now(), 'build_error')`
    poll = await import('../build-poll')
  })
  afterAll(async () => { await Promise.all([su?.end(), app?.end(), runner?.end()]) })

  it('frata_app runs neither definer', async () => {
    await expect(app`select * from app_site_builds_waiting(5)`).rejects.toMatchObject({ code: '42501' })
    await expect(app.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenant}, true)`
      await tx`select app_site_build_polled(${dep}::uuid, 'dpl_x1', 'READY', null)`
    })).rejects.toMatchObject({ code: '42501' })
  })

  it('the waiting list is ids and facts of pushed rows with no end; a final row is not on it', async () => {
    const rows = await runner`select * from app_site_builds_waiting(50)`
    expect(rows.find((r) => r.deployment_id === dep)).toEqual({ deployment_id: dep, tenant_id: tenant, host_project_id: project, commit_sha: sha, branch })
    expect(rows.some((r) => r.deployment_id === done)).toBe(false)
  })

  it('building, then ready: the row fills in its own store with the URL; the gate is handed the store', async () => {
    answers.set(sha, { id: `dpl_poll${n}`, state: 'BUILDING', url: null })
    expect(await poll.pollPreviewBuilds(Date.now() + 30_000, { find, onlyStore: tenant })).toMatchObject({ polled: 1, ready: 0, errors: 0, readyStores: [] })
    expect(asked).toEqual([{ projectId: project, sha, branch }])
    expect(await row(dep)).toMatchObject({ dpl: `dpl_poll${n}`, building: true, ready: false })
    answers.set(sha, { id: `dpl_poll${n}`, state: 'READY', url: `https://${url}` })
    expect(await poll.pollPreviewBuilds(Date.now() + 30_000, { find, onlyStore: tenant })).toMatchObject({ polled: 1, ready: 1, readyStores: [tenant] })
    expect(await row(dep)).toMatchObject({ ready: true, failed: false, url: `https://${url}` })
    // ready: no longer waiting, nothing more asked
    asked.length = 0
    expect(await poll.pollPreviewBuilds(Date.now() + 30_000, { find, onlyStore: tenant })).toMatchObject({ polled: 0 })
    expect(asked).toEqual([])
  })

  it('another store\'s row is untouched; a final row is never overwritten; Vercel unreachable is counted, nothing written', async () => {
    expect(await polled(tenant, otherDep, `dpl_pollo${n}`, 'READY', null)).toBe('not_found')
    expect(await row(otherDep)).toMatchObject({ dpl: null, building: false, ready: false })
    expect(await polled(tenant, done, `dpl_polld${n}`, 'READY', `https://${url}`)).toBe('already_final')
    expect(await row(done)).toMatchObject({ dpl: null, ready: false, failed: true, failed_code: 'build_error' })
    answers.set(sha, 'error')
    expect(await poll.pollPreviewBuilds(Date.now() + 30_000, { find, onlyStore: other })).toMatchObject({ polled: 0, errors: 1 })
    expect(await row(otherDep)).toMatchObject({ dpl: null, building: false })
  })

  it('an error fails the row as build_error; a deadline with no room asks nothing', async () => {
    asked.length = 0
    expect(await poll.pollPreviewBuilds(Date.now() + 1_000, { find, onlyStore: other })).toMatchObject({ polled: 0, errors: 0 })
    expect(asked).toEqual([])
    answers.set(sha, { id: `dpl_pollo${n}`, state: 'ERROR', url: null })
    expect(await poll.pollPreviewBuilds(Date.now() + 30_000, { find, onlyStore: other })).toMatchObject({ polled: 1, failed: 1 })
    expect(await row(otherDep)).toMatchObject({ dpl: `dpl_pollo${n}`, building: true, failed: true, failed_code: 'build_error' })
  })
})
