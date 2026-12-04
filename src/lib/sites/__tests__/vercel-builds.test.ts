import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// V2a 1·8c (drizzle/0213): frrata-sites' preview state read from Vercel's /v6/deployments, with fetch faked. The picking
// rule (this sha, this branch, a preview, a well-formed id and state, the newest), the call's shape (team, project, sha,
// the token only in the header), caps, and "couldn't tell" as 'error'.
const SHA = 'a'.repeat(40)
const BRANCH = 'studio/s1'
const Q = { projectId: 'prj_site1', sha: SHA, branch: BRANCH }
const dep = (o: Record<string, unknown> = {}) => ({
  uid: 'dpl_abc123', url: 'site-12345678-q4ryv4bws-frrata-sites.vercel.app', readyState: 'READY', state: 'READY', target: null, created: 1000,
  meta: { githubCommitSha: SHA, githubCommitRef: BRANCH }, ...o,
})
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
let calls: { url: string; init?: RequestInit }[] = []
function fake(route: (url: string) => Response) {
  vi.stubGlobal('fetch', vi.fn(async (u: string, init?: RequestInit) => { calls.push({ url: u, init }); return route(u) }))
}
beforeEach(() => { calls = []; vi.resetModules(); process.env.FRRATA_SITES_VERCEL_TOKEN = 'tok-sites'; delete process.env.VERCEL; delete process.env.VERCEL_API_BASE })
afterEach(() => { vi.unstubAllGlobals(); delete process.env.FRRATA_SITES_VERCEL_TOKEN })

describe('pickPreviewBuild', () => {
  it('takes the newest preview of this commit on this branch', async () => {
    const { pickPreviewBuild } = await import('../vercel-builds')
    expect(pickPreviewBuild([dep({ uid: 'dpl_old', created: 1, readyState: 'ERROR' }), dep({ uid: 'dpl_new', created: 5, readyState: 'BUILDING' }), dep({ uid: 'dpl_mid', created: 3 })], Q))
      .toEqual({ id: 'dpl_new', state: 'BUILDING', url: 'https://site-12345678-q4ryv4bws-frrata-sites.vercel.app' })
  })
  it('ignores another sha, another branch, production, another project and malformed entries', async () => {
    const { pickPreviewBuild } = await import('../vercel-builds')
    expect(pickPreviewBuild([
      dep({ meta: { githubCommitSha: 'b'.repeat(40), githubCommitRef: BRANCH } }),
      dep({ meta: { githubCommitSha: SHA, githubCommitRef: 'studio/other' } }),
      dep({ target: 'production' }),
      dep({ projectId: 'prj_other' }),
      dep({ uid: 'not-a-dpl' }),
      dep({ uid: 'dpl_x', readyState: 'DELETED', state: 'DELETED' }),
      null, 'x', dep({ meta: null }),
    ], Q)).toBeNull()
    expect(pickPreviewBuild({ not: 'a list' }, Q)).toBeNull()
  })
  it('a preview target and the older `state` field are taken; a URL off *.vercel.app is dropped, not the build', async () => {
    const { pickPreviewBuild } = await import('../vercel-builds')
    expect(pickPreviewBuild([dep({ target: 'preview', readyState: undefined, state: 'CANCELED', url: 'evil.example.com' })], Q))
      .toEqual({ id: 'dpl_abc123', state: 'CANCELED', url: null })
    expect(pickPreviewBuild([dep({ url: 'a.vercel.app.evil.com' })], Q)?.url).toBeNull()
  })
})

describe('findPreviewBuild', () => {
  it('asks the frrata-sites team for this project and sha, the token only in the header', async () => {
    fake(() => json(200, { deployments: [dep()] }))
    const { findPreviewBuild } = await import('../vercel-builds')
    expect(await findPreviewBuild(Q)).toEqual({ id: 'dpl_abc123', state: 'READY', url: 'https://site-12345678-q4ryv4bws-frrata-sites.vercel.app' })
    const u = new URL(calls[0]!.url)
    expect(u.origin + u.pathname).toBe('https://api.vercel.com/v6/deployments')
    expect(Object.fromEntries(u.searchParams)).toEqual({ projectId: 'prj_site1', teamId: 'team_UX6jhs3fgQllUYDB5zss13eE', sha: SHA, limit: '5' })
    expect(calls[0]!.url).not.toContain('tok-sites')
    expect((calls[0]!.init?.headers as Record<string, string>).authorization).toBe('Bearer tok-sites')
  })
  it('none yet is null; a refusal, a wrong shape or an oversized reply is error', async () => {
    fake(() => json(200, { deployments: [] }))
    let v = await import('../vercel-builds')
    expect(await v.findPreviewBuild(Q)).toBeNull()
    for (const r of [json(403, { error: { code: 'forbidden' } }), json(200, { nope: 1 }), new Response('x'.repeat(300 * 1024), { status: 200 })]) {
      vi.resetModules(); fake(() => r)
      v = await import('../vercel-builds')
      expect(await v.findPreviewBuild(Q)).toBe('error')
    }
  })
  it('no token, or a query of the wrong shape: nothing is asked', async () => {
    fake(() => json(200, { deployments: [dep()] }))
    let v = await import('../vercel-builds')
    expect(await v.findPreviewBuild({ ...Q, projectId: '../v9/projects' })).toBe('error')
    expect(await v.findPreviewBuild({ ...Q, sha: 'abc' })).toBe('error')
    expect(await v.findPreviewBuild({ ...Q, branch: 'main' })).toBe('error')
    delete process.env.FRRATA_SITES_VERCEL_TOKEN; vi.resetModules()
    v = await import('../vercel-builds')
    expect(v.isSitesVercelConfigured()).toBe(false)
    expect(await v.findPreviewBuild(Q)).toBe('error')
    expect(calls).toEqual([])
  })
  it('a fake base is honoured only off Vercel and only on 127.0.0.1', async () => {
    process.env.VERCEL_API_BASE = 'http://127.0.0.1:4567'
    fake(() => json(200, { deployments: [] }))
    const v = await import('../vercel-builds')
    await v.findPreviewBuild(Q)
    expect(calls[0]!.url).toMatch(/^http:\/\/127\.0\.0\.1:4567\/v6\/deployments\?/)
  })
})
