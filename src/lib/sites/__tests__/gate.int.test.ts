// The gate on a real Postgres (V2a 1·9): the ready row with no verdict is listed by app_site_to_check as
// frata_studio_cron, the fake preview host is read outside any transaction, and app_site_checks writes the verdict once.
// Migrated by scripts/verify/tenancy.sh; skipped unless INT_DB_HOST is set.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { SITES_TEAM_SLUG } from '@/domains/sites/team'
import { FAKE_SECRET, fakePreview, starterPages } from './preview-fake'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'

describe.skipIf(!host)('the gate: listed, read, written once', () => {
  let su: import('postgres').Sql
  let gate: typeof import('../gate')
  const tenant = randomUUID(), other = randomUUID(), site = randomUUID(), otherSite = randomUUID()
  const origin = `https://site-${site.slice(0, 8)}-k3j9x2m1q-${SITES_TEAM_SLUG}.vercel.app`
  const repo = 200_000 + Math.floor(Math.random() * 1e9)
  const ready = async (siteId: string, tenantId: string, url: string | null, readyAgo = '1 minute') => {
    const id = randomUUID()
    await su`insert into site_deployments (id, tenant_id, site_id, cause, branch, commit_sha, pushed_at, building_at, ready_at, url)
      values (${id}, ${tenantId}, ${siteId}, 'agent', ${'studio/' + randomUUID()}, ${'e'.repeat(40)}, now(), now(), now() - ${readyAgo}::interval, ${url})`
    return id
  }
  const verdict = async (id: string) => (await su`select checks_passed, checks, checks_version, checked_at is not null as checked from site_deployments where id = ${id}`)[0]
  const deps = (pages = starterPages()) => ({ ...fakePreview(origin, pages), secrets: new Map([['prj_v2a9a' + repo, FAKE_SECRET], ['prj_v2a9b' + repo, 'bypass-test-secret-other']]) })

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://frata_app:${pass}@${host}/${dbName}`,
      DATABASE_URL_STUDIO_CRON: `postgresql://frata_studio_cron:${pass}@${host}/${dbName}`,
    })
    vi.resetModules()
    const { default: postgres } = await import('postgres')
    su = postgres(process.env.ADMIN_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 2, onnotice: () => {} })
    // Other runs' ready rows would be listed first: they are this database's leftovers, checked here out of the way.
    await su`update site_deployments set checked_at = now(), checks_passed = false, checks = '{}', checks_version = 1 where ready_at is not null and checked_at is null`
    await su`insert into tenants (id, slug, name) values (${tenant}, ${'v2a9-' + tenant.slice(0, 8)}, 'V2a 1·9'), (${other}, ${'v2a9-' + other.slice(0, 8)}, 'V2a 1·9 other')`
    const [team] = await su`select id from host_teams where role = 'sites'`
    await su`insert into sites (id, tenant_id, host_team_id, created_by, repository_id, host_project_id) values
      (${site}, ${tenant}, ${team!.id}, ${randomUUID()}, ${repo}, ${'prj_v2a9a' + repo}),
      (${otherSite}, ${other}, ${team!.id}, ${randomUUID()}, ${repo + 1}, ${'prj_v2a9b' + repo})`
    gate = await import('../gate')
  })
  afterAll(async () => { await su?.end() })

  it('a passing preview: one verdict, our codes only; a second run writes nothing', async () => {
    const dep = await ready(site, tenant, origin)
    const d = deps()
    expect(await gate.checkReadyPreviews({ tenantId: tenant, limit: 1, deadline: Date.now() + 60_000 }, d)).toBe(1)
    const v = (await verdict(dep))!
    expect(v).toMatchObject({ checks_passed: true, checks_version: 1, checked: true })
    expect((v.checks as { v: number }).v).toBe(1)
    expect(JSON.stringify(v.checks)).not.toContain(FAKE_SECRET)
    expect(d.calls.every((c) => new URL(c.url).origin === origin && c.redirect === 'manual')).toBe(true)
    d.calls.length = 0
    expect(await gate.checkReadyPreviews({ tenantId: tenant, limit: 1, deadline: Date.now() + 60_000 }, d)).toBe(0)
    expect(d.calls).toEqual([])
  })

  it('a failing preview is written failed; another store\'s row is not this store\'s to check', async () => {
    const mine = await ready(site, tenant, origin)
    const theirs = await ready(otherSite, other, `https://site-${otherSite.slice(0, 8)}-zz-${SITES_TEAM_SLUG}.vercel.app`)
    const d = deps(starterPages({ '/robots.txt': { type: 'text/plain', body: 'User-agent: *\nAllow: /\n' } }))
    expect(await gate.checkReadyPreviews({ tenantId: tenant, limit: 5, deadline: Date.now() + 60_000 }, d)).toBe(1)
    expect(await verdict(mine)).toMatchObject({ checks_passed: false, checked: true })
    expect(await verdict(theirs)).toMatchObject({ checked: false })
    // the drain's list (no store) reaches it; its host is not the fake's, so it reads as unreachable and waits. (The count
    // is not asserted: the drain lists every store's rows, and other int files running beside this one write their own.)
    await gate.checkReadyPreviews({ limit: 20, deadline: Date.now() + 60_000 }, d)
    expect(await verdict(theirs)).toMatchObject({ checked: false })
  })

  it('a URL off the site\'s project is failed without a fetch; an old ready row is left alone', async () => {
    const dep = await ready(site, tenant, null)
    const old = await ready(site, tenant, origin, '2 days')
    const d = deps()
    expect(await gate.checkReadyPreviews({ tenantId: tenant, limit: 5, deadline: Date.now() + 60_000 }, d)).toBe(1)
    expect(d.calls).toEqual([])
    expect(await verdict(dep)).toMatchObject({ checks_passed: false, checked: true, checks: { v: 1, items: [{ id: 'host', page: 'home', ok: false }] } })
    expect(await verdict(old)).toMatchObject({ checked: false })
  })

  it('no secret (owner 2026-12-04, protection off): read without the bypass header and written once', async () => {
    const dep = await ready(site, tenant, origin)
    const f = fakePreview(origin, starterPages(), null)
    expect(await gate.checkReadyPreviews({ tenantId: tenant, limit: 1, deadline: Date.now() + 60_000 }, { fetcher: f.fetcher, secrets: new Map() })).toBe(1)
    expect(f.calls.length).toBeGreaterThan(0)
    expect(f.calls.every((c) => !c.bypass && new URL(c.url).origin === origin)).toBe(true)
    expect(await verdict(dep)).toMatchObject({ checks_passed: true, checked: true })
  })
})
