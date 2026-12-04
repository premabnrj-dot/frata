// Vercel's repository_dispatch end to end on a real Postgres (V2a 1·8b, drizzle/0212): the signed GitHub route stores
// through app_site_dispatch_store as frata_studio_cron, after() fills the row through app_site_deployment_seen (which hands
// a dispatch row to app_site_dispatch_seen), and the drain's path finishes what was left. Migrated by
// scripts/verify/tenancy.sh; skipped unless INT_DB_HOST is set (CI sets it). The fixture is the documented shape.
import { createHmac, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { repositoryDispatchFixture, type DispatchOptions } from './repository-dispatch-fixture'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'
const SECRET = 'whsec-int-v2a8b'

const afters: (() => unknown)[] = []
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: (f: () => unknown) => { afters.push(f) } }))

describe.skipIf(!host)('Vercel dispatches: stored by the GitHub route, processed after and by the drain', () => {
  let su: import('postgres').Sql
  let route: typeof import('../../../app/api/webhooks/github/route'), events: typeof import('../deployment-events')
  const tenant = randomUUID(), site = randomUUID(), dep = randomUUID(), dep2 = randomUUID(), dep3 = randomUUID()
  const closedTenant = randomUUID(), closedSite = randomUUID()
  const repo = 100_000 + Math.floor(Math.random() * 1e9), project = `prj_dsp${repo}`
  const sha = 'a'.repeat(40), sha2 = 'b'.repeat(40), sha3 = 'e'.repeat(40)
  const branch = `studio/${randomUUID()}`
  const dpl = (n: number) => `dpl_int${repo}x${n}`
  const url = `https://site-${site.slice(0, 8)}-q4ryv4bws-frrata-sites.vercel.app`
  const dispatch = (o: DispatchOptions) => repositoryDispatchFixture({ repositoryId: repo, projectId: project, sha, ref: branch, deploymentId: dpl(1), url, ...o })
  const post = async (body: unknown) => {
    const raw = JSON.stringify(body)
    const r = await route.POST(new Request('https://frata.vercel.app/api/webhooks/github', { method: 'POST', body: raw,
      headers: { 'x-github-event': 'repository_dispatch', 'x-hub-signature-256': 'sha256=' + createHmac('sha256', SECRET).update(raw).digest('hex') } }))
    return { status: r.status, ...(await r.json()) as { code?: string } }
  }
  const runAfters = async () => { const fs = afters.splice(0); for (const f of fs) await f() }
  const row = async (id: string) => (await su`select host_deployment_id as dpl, building_at is not null as building, ready_at is not null as ready,
    failed_at is not null as failed, failed_code, canceled_at is not null as canceled, checked_at is not null as checked, url from site_deployments where id = ${id}`)[0]
  const event = async (key: string) => (await su`select processed_at is not null as done, last_error, payload, provider from webhook_events where event_key = ${key}`)[0]

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://frata_app:${pass}@${host}/${dbName}`,
      DATABASE_URL_STUDIO_CRON: `postgresql://frata_studio_cron:${pass}@${host}/${dbName}`,
      GITHUB_WEBHOOK_SECRET: SECRET,
    })
    vi.resetModules()
    const { default: postgres } = await import('postgres')
    su = postgres(process.env.ADMIN_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 2, onnotice: () => {} })
    await su`insert into tenants (id, slug, name) values (${tenant}, ${'v2a8b-' + tenant.slice(0, 8)}, 'V2a 1·8b'), (${closedTenant}, ${'v2a8c-' + closedTenant.slice(0, 8)}, 'V2a 1·8b closed')`
    const [team] = await su`select id from host_teams where role = 'sites'`
    await su`insert into sites (id, tenant_id, host_team_id, created_by, repository_id, host_project_id)
      values (${site}, ${tenant}, ${team!.id}, ${randomUUID()}, ${repo}, ${project})`
    await su`insert into sites (id, tenant_id, host_team_id, created_by, repository_id, host_project_id, closed_at)
      values (${closedSite}, ${closedTenant}, ${team!.id}, ${randomUUID()}, ${repo + 1}, ${project + 'c'}, now())`
    await su`insert into site_deployments (id, tenant_id, site_id, cause, branch, commit_sha, pushed_at)
      values (${dep}, ${tenant}, ${site}, 'agent', ${branch}, ${sha}, now())`
    route = await import('../../../app/api/webhooks/github/route')
    events = await import('../deployment-events')
  })
  afterAll(async () => { await su?.end() })

  it('pending, then success: the row moves to ready with its URL, waiting for the gate; a duplicate is a duplicate', async () => {
    expect(await post(dispatch({ type: 'vercel.deployment.pending', url: null }))).toMatchObject({ status: 200, code: 'stored' })
    await runAfters()
    expect(await row(dep)).toMatchObject({ dpl: dpl(1), building: true, ready: false })
    expect(await post(dispatch({}))).toMatchObject({ status: 200, code: 'stored' })
    expect(await post(dispatch({}))).toMatchObject({ status: 200, code: 'duplicate' })
    expect(afters).toHaveLength(1)
    await runAfters()
    expect(await row(dep)).toMatchObject({ ready: true, failed: false, url, checked: false })
    const e = (await event(`dispatch:vercel.deployment.success:${dpl(1)}`))!
    expect(e).toMatchObject({ done: true, last_error: null, provider: 'github' })
    expect(JSON.stringify(e.payload)).not.toMatch(/avatar|alias|exited|organization|shortSha/)
  })

  it('a replayed or late error after ready changes nothing: the first end wins', async () => {
    expect(await post(dispatch({ type: 'vercel.deployment.error', deploymentId: null, url: null }))).toMatchObject({ code: 'stored' })
    await runAfters()
    expect(await row(dep)).toMatchObject({ ready: true, failed: false, url })
    expect(await event(`dispatch:vercel.deployment.error:${project}:${sha}`)).toMatchObject({ done: true, last_error: null })
  })

  it('an error event (no deployment id) finds its row by the commit and fails it; a canceled one cancels', async () => {
    await su`insert into site_deployments (id, tenant_id, site_id, cause, branch, commit_sha, pushed_at) values (${dep2}, ${tenant}, ${site}, 'agent', ${branch}, ${sha2}, now())`
    expect(await post(dispatch({ type: 'vercel.deployment.failed', sha: sha2, deploymentId: null, url: null }))).toMatchObject({ code: 'stored' })
    await runAfters()
    expect(await row(dep2)).toMatchObject({ failed: true, failed_code: 'build_failure', ready: false })
    // a later success for the same commit cannot overwrite it
    expect(await post(dispatch({ sha: sha2, deploymentId: dpl(2) }))).toMatchObject({ code: 'stored' })
    await runAfters()
    expect(await row(dep2)).toMatchObject({ failed: true, ready: false })
    await su`insert into site_deployments (id, tenant_id, site_id, cause, branch, commit_sha, pushed_at) values (${dep3}, ${tenant}, ${site}, 'agent', ${branch}, ${sha3}, now())`
    expect(await post(dispatch({ type: 'vercel.deployment.canceled', sha: sha3, deploymentId: dpl(3) }))).toMatchObject({ code: 'stored' })
    await runAfters()
    expect(await row(dep3)).toMatchObject({ canceled: true, ready: false, dpl: dpl(3) })
  })

  it('a closed or unknown site is no_site; another installation, sender, environment or project is pinned_out; nothing stored', async () => {
    expect(await post(dispatch({ repositoryId: repo + 1, projectId: project + 'c', deploymentId: dpl(10) }))).toMatchObject({ status: 200, code: 'no_site' })
    expect(await post(dispatch({ repositoryId: repo + 2, deploymentId: dpl(11) }))).toMatchObject({ code: 'no_site' })
    expect(await post(dispatch({ installationId: 1, deploymentId: dpl(12) }))).toMatchObject({ code: 'pinned_out' })
    expect(await post(dispatch({ sender: 'someone', deploymentId: dpl(13) }))).toMatchObject({ code: 'pinned_out' })
    expect(await post(dispatch({ environment: 'production', deploymentId: dpl(14) }))).toMatchObject({ code: 'pinned_out' })
    expect(await post(dispatch({ projectId: 'prj_another1', deploymentId: dpl(15) }))).toMatchObject({ code: 'pinned_out' })
    expect(await post(dispatch({ url: 'https://evil.example.com', deploymentId: 'not-a-dpl' }))).toMatchObject({ code: 'bad_payload' })
    for (const n of [10, 11, 12, 13, 14, 15]) expect(await event(`dispatch:vercel.deployment.success:${dpl(n)}`)).toBeUndefined()
    expect(afters).toHaveLength(0)
  })

  it('a dispatch before its push is recorded waits; the drain\'s path fills it, a URL off the team\'s hosts is not kept', async () => {
    const sha4 = 'f'.repeat(40), dep4 = randomUUID()
    expect(await post(dispatch({ sha: sha4, deploymentId: dpl(4), url: 'https://site-x-frrata-sites.vercel.app.evil.com' }))).toMatchObject({ code: 'stored' })
    await runAfters()
    expect(await event(`dispatch:vercel.deployment.success:${dpl(4)}`)).toMatchObject({ done: false })
    await su`insert into site_deployments (id, tenant_id, site_id, cause, branch, commit_sha, pushed_at) values (${dep4}, ${tenant}, ${site}, 'agent', ${branch}, ${sha4}, now())`
    expect(await events.processDeploymentEvents(tenant)).toBe(1)
    expect(await row(dep4)).toMatchObject({ ready: true, url: null, dpl: dpl(4) })
    expect(await event(`dispatch:vercel.deployment.success:${dpl(4)}`)).toMatchObject({ done: true, last_error: null })
  })
})
