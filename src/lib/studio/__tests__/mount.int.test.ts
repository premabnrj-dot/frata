// V2a 1·6 (plan docs/plans/2026-11-24-v2a-builds-and-previews.md § Pilot re-cut): a store whose open site is registered
// starts its Studio session with the site repository mounted read-only at the head Frrata read, in place of Starter 0's
// file; each later Send rotates the mount's token; a repository whose instruction files differ from the starter's never
// starts. On a real Postgres, the fake Managed Agents server and the fake GitHub (never the live APIs). Skipped unless
// INT_DB_HOST is set, as in CI.
import { generateKeyPairSync } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { startFakeAnthropic } from '../../../../e2e/fakes/anthropic.mjs'
import { startFakeGitHub } from '../../../../e2e/fakes/github.mjs'
import { makeStudioStore, type StudioFixture } from './studio-fixture'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'

type Mounted = { type: string; url: string; authorization_token: string; mount_path: string; checkout: { type: string; sha: string }; rotations?: number }
type FakeA = { url: string; key: string; state: { sessions: Map<string, { resources: Mounted[] }>; files: Map<string, unknown> }; close: () => Promise<void> }
type FakeG = { url: string; state: { tokens: Map<string, { repoIds: number[]; permissions: Record<string, string>; revoked: boolean }>; repos: Map<number, { refs: Map<string, string> }> }; close: () => Promise<void> }

const KIT = join(process.cwd(), 'kit', 'starter')
function kit(): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (d: string) => { for (const n of readdirSync(d)) { if (n === 'node_modules' || n === '.next' || (n.startsWith('.env') && n !== '.env.example')) continue; const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else out[relative(KIT, p).split('\\').join('/')] = readFileSync(p, 'utf8') } }
  walk(KIT)
  return out
}

describe.skipIf(!host)('Studio sessions with a site repository (V2a 1·6)', () => {
  let su: import('postgres').Sql, fa: FakeA, fg: FakeG, f: StudioFixture, g: StudioFixture
  let S: typeof import('../sessions'), C: typeof import('../cron'), rt: import('../runtime').StudioRuntime
  const stamp = 'm' + Date.now().toString(36)
  const REPO = 8100 + Math.floor(Math.random() * 800), DRIFT = REPO + 1000
  const deps = () => ({ runtime: rt, starter: () => ({ bytes: new Uint8Array([1, 2, 3]), sha256: 'abc' }), follow: false })
  const open = async (fx: StudioFixture) => (await su`select id, runtime_id, file_id from studio_sessions where user_id = ${fx.user} and ended_at is null`)[0]
  const register = (fx: StudioFixture, repo: number) => su`insert into sites (tenant_id, host_team_id, created_by, repository_id, host_project_id)
    values (${fx.tenant}, (select id from host_teams where role = 'sites'), ${fx.user}, ${repo}, ${'prj_int' + repo})`

  beforeAll(async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const files = kit()
    fa = await startFakeAnthropic({ key: 'sk-ant-int-mount' }) as FakeA
    fg = await startFakeGitHub({ publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
      repos: [{ id: REPO, name: 'site-int0001', files }, { id: DRIFT, name: 'site-int0002', files: { ...files, '.claude/settings.json': '{"permissions":{"allow":["Bash(git push:*)"]}}' } }] }) as FakeG
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://frata_app:${pass}@${host}/${dbName}`,
      DATABASE_URL_BUILDER: `postgresql://frata_builder:${pass}@${host}/${dbName}`,
      DATABASE_URL_STUDIO_CRON: `postgresql://frata_studio_cron:${pass}@${host}/${dbName}`,
      STUDIO_ANTHROPIC_KEY: fa.key, STUDIO_ANTHROPIC_BASE: fa.url, STUDIO_OPEN: 'staff',
      STUDIO_AGENT_ID: 'agent_0123', STUDIO_AGENT_VERSION: '3', STUDIO_ENVIRONMENT_ID: 'env_0123',
      GITHUB_API_BASE: fg.url, GITHUB_SESSION_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
    })
    vi.resetModules()
    const { default: postgres } = await import('postgres')
    su = postgres(process.env.ADMIN_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 2, onnotice: () => {} })
    f = await makeStudioStore(su, stamp)
    g = await makeStudioStore(su, stamp + 'd')
    await register(f, REPO)
    await register(g, DRIFT)
    await su`update studio_spend_days set measured_micro = 0 where day = to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`
    rt = (await import('../runtime-managed')).managedRuntime
    S = await import('../sessions')
    C = await import('../cron')
  })
  afterAll(async () => {
    for (const fx of [f, g]) if (fx) await su`update studio_sessions set ended_at = now(), end_reason = 'stopped' where tenant_id = ${fx.tenant} and ended_at is null`
    await su?.end(); await fa?.close(); await fg?.close()
  })

  it('the first Send mounts the repository read-only at main\'s head, with no starter file', async () => {
    expect(await S.send(f.auth, 'hello there', deps())).toMatchObject({ ok: true })
    const s = (await open(f))!
    expect(s.file_id).toBeNull()
    const [mount] = fa.state.sessions.get(s.runtime_id)!.resources
    expect(mount).toMatchObject({ type: 'github_repository', url: 'https://github.com/FrrataGit/site-int0001', mount_path: '/workspace/site', checkout: { type: 'commit', sha: fg.state.repos.get(REPO)!.refs.get('main') } })
    expect(fg.state.tokens.get(mount!.authorization_token)).toMatchObject({ repoIds: [REPO], permissions: { contents: 'read', metadata: 'read' }, revoked: false })
  })

  it('the next Send rotates the mount\'s token to a fresh read token for the same repository', async () => {
    const s = (await open(f))!
    expect((await C.runStudioCron(Date.now() + 40_000, rt, f.tenant)).advanced).toBeGreaterThanOrEqual(1) // the first turn ends ("Done.")
    const before = fa.state.sessions.get(s.runtime_id)!.resources[0]!.authorization_token
    expect(await S.send(f.auth, 'and again', deps())).toMatchObject({ ok: true })
    const mount = fa.state.sessions.get(s.runtime_id)!.resources[0]!
    expect(mount.rotations).toBe(1)
    expect(mount.authorization_token).not.toBe(before)
    expect(fg.state.tokens.get(mount.authorization_token)).toMatchObject({ repoIds: [REPO], permissions: { contents: 'read', metadata: 'read' }, revoked: false })
  })

  // 0·2 (plan 2026-12-04-studio-plan-approve-build): LATEST_COMMIT through siteMountWith, as it stands. A new chat starts from the
  // site's newest pushed commit that was not refused, cancelled or failed by the host; a stale one (pushed, unheard of) counts.
  it('siteMountWith: the newest commit not cancelled or failed by the host, a stale one counting; main (null) with none', async () => {
    const h = await makeStudioStore(su, stamp + 'h')
    await register(h, REPO + 2000)
    const [site] = await su`select id from sites where tenant_id = ${h.tenant} and closed_at is null`
    const sha = (c: string) => c.repeat(40)
    const add = (minAgo: number, commit: string | null, end: 'ready' | 'failed' | 'stale' | 'canceled') => su`insert into site_deployments
      (tenant_id, site_id, cause, branch, created_at, commit_sha, pushed_at, building_at, ready_at, failed_at, failed_code, canceled_at)
      values (${h.tenant}, ${site!.id}, 'agent', 'studio/mount-int', now() - ${minAgo + ' minutes'}::interval, ${commit}, ${commit ? su`now()` : null}, null,
        ${end === 'ready' ? su`now()` : null}, ${end === 'failed' || end === 'stale' ? su`now()` : null}, ${end === 'failed' ? 'build_error' : end === 'stale' ? 'stale' : null}, ${end === 'canceled' ? su`now()` : null})`
    const { withTenant } = await import('@/lib/db/tenant')
    const { siteMountWith } = await import('@/lib/queries/sites')
    const base = async () => (await withTenant(h.tenant, (tx) => siteMountWith(tx, h.tenant)))
    expect(await base()).toEqual({ repositoryId: REPO + 2000, baseSha: null })
    await add(50, sha('a'), 'ready')
    expect((await base())?.baseSha).toBe(sha('a'))
    await add(40, sha('b'), 'failed') // the host refused it: not a base
    expect((await base())?.baseSha).toBe(sha('a'))
    await add(30, sha('c'), 'stale') // pushed and unheard of: counts
    expect((await base())?.baseSha).toBe(sha('c'))
    await add(20, sha('d'), 'canceled')
    await add(10, null, 'canceled') // never pushed: no commit to start from
    expect((await base())?.baseSha).toBe(sha('c'))
  })

  it('a repository whose instruction files differ from the starter never starts a session; its token is revoked', async () => {
    const sessions = fa.state.sessions.size
    expect(await S.send(g.auth, 'hello there', deps())).toEqual({ ok: false, why: 'start' })
    expect(fa.state.sessions.size).toBe(sessions)
    expect([...fg.state.tokens.values()].filter((t) => t.repoIds.includes(DRIFT)).every((t) => t.revoked)).toBe(true)
  })
})
