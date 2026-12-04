// The `site.build` sender's two pilot fixes (Studio pilot builds, 2026-12-04): (1) the archive counts only when it was
// created after the site's previous build request, else the row is retried until ARCHIVE_WAIT_MS, then `no_archive`; (2) a
// session's first preview with nothing changed makes the branch at main's head and records it as pushed. The store's
// rows and the runner's definers are stand-ins here (build.int.test.ts runs them on a real Postgres); GitHub is the fake
// (e2e/fakes/github.mjs), the runtime a fake with its own outputs, the clock a fake.
import { generateKeyPairSync } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { filesOf, startFakeGitHub } from '../../../../e2e/fakes/github.mjs'
import { tarOf } from '@/domains/studio/archive'
import type { BuildFacts } from '@/lib/queries/sites'
import type { OutboxRow } from '@/lib/outbox'

type FakeG = {
  url: string
  state: { repos: Map<number, { refs: Map<string, string> }>; requests: { route: string }[] }
  filesOn: (repoId: number, branch: string) => Record<string, string> | null
  close: () => Promise<void>
}

const REPO = 9301
const SESSION = '0b6b5c8e-1d2f-4a3b-9c8d-7e6f5a4b3c2d'
const BRANCH = `studio/${SESSION}`
const DEP = '7e13d8c4-0000-4000-8000-000000000001'
const T0 = new Date('2026-12-04T11:16:36.000Z') // this build's request
const PREV = new Date('2026-12-04T11:14:46.000Z') // the site's request before it

// The store's rows and the runner's definers (what build.int.test.ts proves on Postgres).
const db = {
  facts: null as BuildFacts | null,
  pushed: [] as { sha: string | null; code: string | null }[],
}
vi.mock('@/lib/queries/sites', () => ({ deploymentForBuild: vi.fn(async () => db.facts) }))
vi.mock('@/lib/db/studio-cron', () => ({
  withCronTenant: async (_t: string, work: (tx: unknown) => Promise<unknown>) => work({
    execute: async (q: { queryChunks: unknown[] }) => {
      const text = JSON.stringify(q.queryChunks)
      if (text.includes('app_studio_session_facts')) return [{ runtime_id: 'sesn_1' }]
      if (text.includes('app_site_push_result')) {
        const params = q.queryChunks.filter((c) => c === null || typeof c !== 'object')
        const [, sha, code] = params as [string, string | null, string | null]
        db.pushed.push({ sha, code })
        return [{ r: code ? 'failed' : 'pushed' }]
      }
      throw new Error('unexpected statement ' + text.slice(0, 80))
    },
  }),
}))

const kit = filesOf(new URL('../../../../kit/starter/', import.meta.url).pathname) as Record<string, string>
const enc = new TextEncoder()
const gz = (files: Record<string, string>) => new Uint8Array(gzipSync(tarOf(Object.entries(files).map(([path, text]) => ({ path, bytes: enc.encode(text) })))))

/** The session's outputs: archives with their created_at, the newest that counts (as runtime-managed.ts reads them). */
const outputs: { at: Date; bytes: Uint8Array }[] = []
const runtime = {
  outputFile: vi.fn(async (_id: string, _name: string, max: number, peek = false, newerThan: Date | null = null) => {
    const f = [...outputs].sort((a, b) => b.at.getTime() - a.at.getTime())[0]
    if (!f || (newerThan && !(f.at > newerThan))) return null
    if (f.bytes.byteLength > max) return 'too_large'
    return peek ? true : f.bytes
  }),
}

let fg: FakeG
let send: typeof import('../build-sender').sendSiteBuild
let WAIT: number

beforeAll(async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  fg = await startFakeGitHub({ publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(), repos: [{ id: REPO, name: 'site-7e13d8c4', files: kit }] }) as FakeG
  process.env.GITHUB_SESSION_APP_PRIVATE_KEY = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()
  process.env.GITHUB_API_BASE = fg.url
  vi.resetModules()
  ;({ sendSiteBuild: send, ARCHIVE_WAIT_MS: WAIT } = await import('../build-sender'))
})
afterAll(async () => { await fg?.close() })
beforeEach(() => {
  outputs.length = 0; db.pushed.length = 0
  fg.state.repos.get(REPO)!.refs.delete(BRANCH)
  db.facts = { siteId: 's', sessionId: SESSION, branch: BRANCH, createdAt: T0, pushedAt: null, commitSha: null, finished: false, repositoryId: REPO, siteClosed: false, previousAt: PREV, baseSha: null }
})

const row = { id: '11111111-1111-4111-8111-111111111111', tenantId: 't', kind: 'site.build', dedupeKey: `site.build:${DEP}`, payload: { deployment: DEP } } as unknown as OutboxRow
const at = (ms: number) => () => new Date(T0.getTime() + ms)
const refs = () => fg.state.repos.get(REPO)!.refs
const changed = { ...kit, 'app/page.tsx': 'export default function Home() { return <h1>Fresh</h1> }\n' }

describe('site.build: the archive must be newer than the last build (Studio pilot 2026-12-04)', () => {
  it('only the last build’s archive, then a fresh one: the first try is retried (nothing recorded), the second builds the fresh one', async () => {
    outputs.push({ at: new Date(PREV.getTime() - 5_000), bytes: gz({ ...kit, 'app/page.tsx': 'export default 1\n' }) })
    await expect(send(row, { runtime: runtime as never, now: at(1_000) })).rejects.toThrow('no_archive_yet')
    expect(db.pushed).toEqual([])
    expect(refs().has(BRANCH)).toBe(false)
    outputs.push({ at: new Date(T0.getTime() + 5_000), bytes: gz(changed) })
    await send(row, { runtime: runtime as never, now: at(65_000) })
    expect(db.pushed).toEqual([{ sha: expect.stringMatching(/^[0-9a-f]{40}$/), code: null }])
    expect(refs().get(BRANCH)).toBe(db.pushed[0]!.sha)
    expect(fg.filesOn(REPO, BRANCH)!['app/page.tsx']).toContain('Fresh')
    expect(runtime.outputFile).toHaveBeenLastCalledWith('sesn_1', 'site.tar.gz', expect.any(Number), false, PREV)
  })

  it('no archive at all, or only a stale one, for too long: `no_archive` recorded, nothing pushed', async () => {
    await expect(send(row, { runtime: runtime as never, now: at(WAIT - 1) })).rejects.toThrow('no_archive_yet')
    await send(row, { runtime: runtime as never, now: at(WAIT) })
    outputs.push({ at: PREV, bytes: gz(changed) }) // created exactly at the last request: that build's, not this one's
    await send(row, { runtime: runtime as never, now: at(WAIT + 60_000) })
    expect(db.pushed).toEqual([{ sha: null, code: 'no_archive' }, { sha: null, code: 'no_archive' }])
    expect(refs().has(BRANCH)).toBe(false)
    expect(WAIT).toBeGreaterThanOrEqual(60_000)
    expect(WAIT).toBeLessThanOrEqual(90_000)
  })

  it('the site’s first build ever: any archive counts', async () => {
    db.facts = { ...db.facts!, previousAt: null }
    outputs.push({ at: new Date('2026-12-01T00:00:00Z'), bytes: gz(changed) })
    await send(row, { runtime: runtime as never, now: at(1_000) })
    expect(db.pushed).toEqual([{ sha: expect.stringMatching(/^[0-9a-f]{40}$/), code: null }])
    expect(runtime.outputFile).toHaveBeenLastCalledWith('sesn_1', 'site.tar.gz', expect.any(Number), false, null)
  })
})

describe('site.build: a first preview with nothing changed builds the site as it stands', () => {
  it('no branch yet: the branch is made at main’s head and recorded as pushed with that SHA; main never moves', async () => {
    const main = refs().get('main')!
    outputs.push({ at: new Date(T0.getTime() + 1_000), bytes: gz(kit) })
    const commits = fg.state.requests.filter((q) => q.route === 'POST /repos/:owner/:repo/git/commits').length
    await send(row, { runtime: runtime as never, now: at(2_000) })
    expect(db.pushed).toEqual([{ sha: main, code: null }])
    expect(refs().get(BRANCH)).toBe(main)
    expect(refs().get('main')).toBe(main)
    expect(fg.state.requests.filter((q) => q.route === 'POST /repos/:owner/:repo/git/commits').length).toBe(commits) // no new commit
  })

  it('the branch exists at the same content: `no_changes`, the branch where it was', async () => {
    const main = refs().get('main')!
    refs().set(BRANCH, main)
    outputs.push({ at: new Date(T0.getTime() + 1_000), bytes: gz(kit) })
    await send(row, { runtime: runtime as never, now: at(2_000) })
    expect(db.pushed).toEqual([{ sha: null, code: 'no_changes' }])
    expect(refs().get(BRANCH)).toBe(main)
  })
})

describe('site.build: a new chat continues the website (owner, 2026-12-04)', () => {
  const B = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f'
  const commitsBody = () => (fg.state.requests as unknown as { route: string; body: { parents: string[] } }[])
    .filter((q) => q.route === 'POST /repos/:owner/:repo/git/commits').at(-1)!.body

  it('a session’s first push builds on the site’s newest good commit, not main', async () => {
    outputs.push({ at: new Date(T0.getTime() + 1_000), bytes: gz(changed) })
    await send(row, { runtime: runtime as never, now: at(2_000) })
    const first = db.pushed[0]!.sha!
    db.pushed.length = 0; outputs.length = 0
    db.facts = { ...db.facts!, sessionId: B, branch: `studio/${B}`, baseSha: first }
    outputs.push({ at: new Date(T0.getTime() + 3_000), bytes: gz({ ...changed, 'app/about/page.tsx': 'export default 2\n' }) })
    await send(row, { runtime: runtime as never, now: at(4_000) })
    expect(commitsBody().parents).toEqual([first])
    expect(fg.filesOn(REPO, `studio/${B}`)!['app/page.tsx']).toContain('Fresh')
    refs().delete(`studio/${B}`)
  })

  it('a recorded commit the repository does not have: built on main', async () => {
    db.facts = { ...db.facts!, baseSha: 'f'.repeat(40) }
    outputs.push({ at: new Date(T0.getTime() + 1_000), bytes: gz(changed) })
    await send(row, { runtime: runtime as never, now: at(2_000) })
    expect(commitsBody().parents).toEqual([refs().get('main')])
  })
})
