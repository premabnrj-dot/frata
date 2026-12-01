// GitHub's deployment_status deliveries end to end on a real Postgres (V2a 1·8): the signed route stores through
// app_site_event_store as frata_studio_cron, after() fills the row through app_site_deployment_seen, and the drain's
// path (app_pending_event_shops('github') → frata_app's ids → the seen definer) finishes what was left. Migrated by
// scripts/verify/tenancy.sh; skipped unless INT_DB_HOST is set (CI sets it). The fixture is GitHub's documented shape
// until spike 1·0 records a real delivery.
import { createHmac, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { deploymentStatusFixture, type FixtureOptions } from './deployment-status-fixture'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'
const SECRET = 'whsec-int-v2a8'

const afters: (() => unknown)[] = []
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: (f: () => unknown) => { afters.push(f) } }))

describe.skipIf(!host)('GitHub deliveries: stored by the route, processed after and by the drain', () => {
  let su: import('postgres').Sql
  let route: typeof import('../../../app/api/webhooks/github/route'), events: typeof import('../deployment-events'), platform: typeof import('@/lib/db/platform')
  const tenant = randomUUID(), site = randomUUID(), dep = randomUUID(), dep2 = randomUUID()
  const repo = 100_000 + Math.floor(Math.random() * 1e9), sha = 'a'.repeat(40), sha2 = 'b'.repeat(40), sha3 = 'd'.repeat(40)
  const branch = `studio/${randomUUID()}`
  const base = Math.floor(Math.random() * 1e9) * 100
  const delivery = (o: FixtureOptions) => deploymentStatusFixture({ repositoryId: repo, sha, ref: branch, deploymentId: base + 1,
    environmentUrl: 'https://site-abc12345-git-studio-x-confirm-at-1-0.vercel.app/', ...o })
  const post = async (body: unknown, event = 'deployment_status') => {
    const raw = JSON.stringify(body)
    const r = await route.POST(new Request('https://frata.vercel.app/api/webhooks/github', { method: 'POST', body: raw,
      headers: { 'x-github-event': event, 'x-hub-signature-256': 'sha256=' + createHmac('sha256', SECRET).update(raw).digest('hex') } }))
    return { status: r.status, ...(await r.json()) as { code?: string } }
  }
  const runAfters = async () => { const fs = afters.splice(0); for (const f of fs) await f() }
  const row = async (id: string) => (await su`select source_deployment_id::text as gh, building_at is not null as building, ready_at is not null as ready,
    failed_at is not null as failed, url from site_deployments where id = ${id}`)[0]
  const event = async (statusId: number) => (await su`select processed_at is not null as done, last_error, payload from webhook_events
    where event_key = ${'github:deployment_status:' + statusId}`)[0]

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://frata_app:${pass}@${host}/${dbName}`,
      DATABASE_URL_STUDIO_CRON: `postgresql://frata_studio_cron:${pass}@${host}/${dbName}`,
      GITHUB_WEBHOOK_SECRET: SECRET,
    })
    vi.resetModules()
    const { default: postgres } = await import('postgres')
    su = postgres(process.env.ADMIN_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 2, onnotice: () => {} })
    await su`insert into tenants (id, slug, name) values (${tenant}, ${'v2a8-' + tenant.slice(0, 8)}, 'V2a 1·8')`
    const [team] = await su`select id from host_teams where role = 'sites'`
    await su`insert into sites (id, tenant_id, host_team_id, created_by, repository_id, host_project_id)
      values (${site}, ${tenant}, ${team!.id}, ${randomUUID()}, ${repo}, ${'prj_v2a8' + String(repo)})`
    await su`insert into site_deployments (id, tenant_id, site_id, cause, branch, commit_sha, pushed_at)
      values (${dep}, ${tenant}, ${site}, 'agent', ${branch}, ${sha}, now())`
    route = await import('../../../app/api/webhooks/github/route')
    events = await import('../deployment-events')
    platform = await import('@/lib/db/platform')
  })
  afterAll(async () => { await su?.end() })

  it('in progress, then a redelivery, then success: the row fills once, its URL kept on the team\'s host', async () => {
    expect(await post(delivery({ statusId: base + 11, state: 'in_progress' }))).toMatchObject({ status: 200, code: 'stored' })
    expect(await post(delivery({ statusId: base + 11, state: 'in_progress' }))).toMatchObject({ status: 200, code: 'duplicate' })
    expect(afters).toHaveLength(1)
    await runAfters()
    expect(await row(dep)).toMatchObject({ gh: String(base + 1), building: true, ready: false })
    const e = (await event(base + 11))!
    expect(e).toMatchObject({ done: true, last_error: null })
    expect(JSON.stringify(e.payload)).not.toMatch(/sender|avatar|organization/)

    expect(await post(delivery({ statusId: base + 12, state: 'success' }))).toMatchObject({ code: 'stored' })
    await runAfters()
    expect(await row(dep)).toMatchObject({ ready: true, failed: false, url: 'https://site-abc12345-git-studio-x-confirm-at-1-0.vercel.app' })
    // a late failure for the same deployment changes nothing: the first end wins
    expect(await post(delivery({ statusId: base + 13, state: 'failure' }))).toMatchObject({ code: 'stored' })
    await runAfters()
    expect(await row(dep)).toMatchObject({ ready: true, failed: false })
    expect(await event(base + 13)).toMatchObject({ done: true })
  })

  it('outside the pins or another organisation: nothing stored', async () => {
    expect(await post(delivery({ statusId: base + 21, installationId: 1 }))).toMatchObject({ status: 200, code: 'pinned_out' })
    expect(await post(delivery({ statusId: base + 22, creator: 'someone' }))).toMatchObject({ code: 'pinned_out' })
    expect(await post(delivery({ statusId: base + 23, environment: 'Production' }))).toMatchObject({ code: 'pinned_out' })
    expect(await post(delivery({ statusId: base + 24, owner: 'NotFrrata' }))).toMatchObject({ status: 200 })
    expect(await post(delivery({ statusId: base + 25, repositoryId: repo + 1 }))).toMatchObject({ code: 'no_site' })
    expect(await post({ zen: 'hi' }, 'ping')).toMatchObject({ status: 200 })
    for (const id of [21, 22, 23, 24, 25]) expect(await event(base + id)).toBeUndefined()
    expect(afters).toHaveLength(0)
  })

  it('a delivery before its push is recorded waits; the drain\'s path fills it once the push is in', async () => {
    expect(await post(delivery({ statusId: base + 31, deploymentId: base + 2, sha: sha2, state: 'success' }))).toMatchObject({ code: 'stored' })
    await runAfters()
    expect(await event(base + 31)).toMatchObject({ done: false })
    expect(await platform.shopsWithPendingEvents('github')).toContain(tenant)
    // the sender records its push (1·7: app_site_push_result; here as postgres)
    await su`insert into site_deployments (id, tenant_id, site_id, cause, branch, commit_sha, pushed_at) values (${dep2}, ${tenant}, ${site}, 'agent', ${branch}, ${sha2}, now())`
    expect(await events.processDeploymentEvents(tenant)).toBe(1)
    expect(await row(dep2)).toMatchObject({ gh: String(base + 2), ready: true })
    expect(await event(base + 31)).toMatchObject({ done: true, last_error: null })
    expect(await platform.shopsWithPendingEvents('github')).not.toContain(tenant)
  })

  it('one never matched: retried while under 15 minutes old, then marked with our code', async () => {
    expect(await post(delivery({ statusId: base + 41, deploymentId: base + 3, sha: sha3 }))).toMatchObject({ code: 'stored' })
    await runAfters()
    expect(await events.processDeploymentEvents(tenant)).toBe(1)
    expect(await event(base + 41)).toMatchObject({ done: false })
    await su`update webhook_events set received_at = now() - interval '16 minutes' where event_key = ${'github:deployment_status:' + (base + 41)}`
    expect(await events.processDeploymentEvents(tenant)).toBe(1)
    expect(await event(base + 41)).toMatchObject({ done: true, last_error: 'no_deployment' })
    expect(await events.processDeploymentEvents(tenant)).toBe(0)
  })

  it('the runner\'s login unset: the route answers 503 and stores nothing', async () => {
    process.env.DATABASE_URL_STUDIO_CRON = ''
    vi.resetModules()
    const fresh = await import('../../../app/api/webhooks/github/route')
    const raw = JSON.stringify(delivery({ statusId: base + 51 }))
    const r = await fresh.POST(new Request('https://x.test/api/webhooks/github', { method: 'POST', body: raw,
      headers: { 'x-github-event': 'deployment_status', 'x-hub-signature-256': 'sha256=' + createHmac('sha256', SECRET).update(raw).digest('hex') } }))
    expect(r.status).toBe(503)
    expect(await event(base + 51)).toBeUndefined()
  })
})
