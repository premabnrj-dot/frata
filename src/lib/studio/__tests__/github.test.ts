import { generateKeyPairSync } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { startFakeGitHub } from '../../../../e2e/fakes/github.mjs'
import type * as GitHub from '../github'

// The session App's client (plan docs/plans/2026-11-24-v2a-builds-and-previews.md 1·5) against the fake GitHub
// (e2e/fakes/github.mjs): never the real API, never the real key. The env module reads its settings at import, so they
// are set first and the module imported after.

type Req = { method: string; route: string; path: string; auth: string; body: Record<string, unknown> | null; headers: { accept: string; apiVersion: string; userAgent: string } }
type Fake = {
  url: string
  state: {
    requests: Req[]; jwts: { header: Record<string, unknown>; claims: { iat: number; exp: number; iss: string } }[]
    tokens: Map<string, { repoIds: number[]; permissions: Record<string, string>; expiresAt: number; revoked: boolean }>
    failNext: Record<string, number | { n: number; status: number }>; installed: Set<number>; skewMs: number
    repos: Map<number, { refs: Map<string, string> }>
  }
  filesOn: (repoId: number, branch: string) => Record<string, string> | null
  close: () => Promise<void>
}

const SITE = { id: 9001, name: 'site-7e13d8c4' }
const OTHER = { id: 9002, name: 'site-0b6b5c8e' }
const BRANCH = 'studio/0b6b5c8e-1d2f-4a3b-9c8d-7e6f5a4b3c2d'
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
// GitHub hands out a PKCS#1 key; Vercel's variable holds it with its newlines escaped.
const PEM = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()

let fake: Fake
let gh: typeof GitHub

beforeAll(async () => {
  fake = await startFakeGitHub({
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    repos: [{ id: SITE.id, name: SITE.name, files: { 'README.md': '# starter\n', 'app/page.tsx': 'export default 1\n' } }, { id: OTHER.id, name: OTHER.name }],
  }) as Fake
  process.env.GITHUB_SESSION_APP_PRIVATE_KEY = PEM.replace(/\n/g, '\\n')
  process.env.GITHUB_API_BASE = fake.url
  vi.resetModules()
  gh = await import('../github')
})
afterAll(async () => { await fake.close() })
beforeEach(() => { fake.state.requests.length = 0; fake.state.failNext = {}; fake.state.skewMs = 0 })

const live = () => [...fake.state.tokens.values()].filter((t) => !t.revoked && t.expiresAt > Date.now())

describe('the App JWT', () => {
  it('is RS256, issued by the client id, 60 s in the past, and lives no more than 10 minutes', async () => {
    await gh.withRepoRead(SITE.id, async () => {})
    const { header, claims } = fake.state.jwts.at(-1)!
    expect(header).toMatchObject({ alg: 'RS256', typ: 'JWT' })
    expect(claims.iss).toBe(gh.SESSION_APP.clientId)
    const t = Math.floor(Date.now() / 1000)
    expect(claims.iat).toBeLessThanOrEqual(t - 59)
    expect(claims.exp - claims.iat).toBeLessThanOrEqual(600)
    expect(claims.exp).toBeGreaterThan(t)
  })

  it('sends GitHub\'s headers on every call: the API version, the JSON accept and a plain user agent', async () => {
    await gh.withRepoRead(SITE.id, (git) => git.head('main'))
    expect(fake.state.requests.length).toBeGreaterThan(0)
    for (const r of fake.state.requests) {
      expect(r.headers.apiVersion).toBe('2022-11-28')
      expect(r.headers.accept).toBe('application/vnd.github+json')
      expect(r.headers.userAgent).toBe('Frrata-Studio')
    }
  })
})

describe('installation tokens: one repository, contents only, revoked after use', () => {
  it('asks for exactly one repository by id and contents read for a read', async () => {
    await gh.withRepoRead(SITE.id, async () => {})
    const mint = fake.state.requests.find((r) => r.route === 'POST /app/installations/:id/access_tokens')!
    expect(mint.path).toBe(`/app/installations/${gh.SESSION_APP.installationId}/access_tokens`)
    expect(mint.auth).toBe('jwt')
    expect(mint.body).toEqual({ repository_ids: [SITE.id], permissions: { contents: 'read' } })
  })

  it('asks for contents write only for a write, and revokes it when the work ends', async () => {
    await gh.withRepoWrite(SITE.id, async () => {})
    const mint = fake.state.requests.find((r) => r.route === 'POST /app/installations/:id/access_tokens')!
    expect(mint.body).toEqual({ repository_ids: [SITE.id], permissions: { contents: 'write' } })
    expect(fake.state.requests.at(-1)).toMatchObject({ route: 'DELETE /installation/token', auth: 'token' })
    expect(live()).toHaveLength(0)
  })

  it('revokes even when the work throws, and the error is the work\'s', async () => {
    await expect(gh.withRepoWrite(SITE.id, async () => { throw new Error('boom') })).rejects.toThrow('boom')
    expect(fake.state.requests.at(-1)!.route).toBe('DELETE /installation/token')
    expect(live()).toHaveLength(0)
  })

  it('a revoke that fails does not hide the work\'s result (the token ends within the hour anyway)', async () => {
    fake.state.failNext['DELETE /installation/token'] = 1
    await expect(gh.withRepoRead(SITE.id, (git) => git.head('main'))).resolves.toMatch(/^[0-9a-f]{40}$/)
    for (const t of live()) t.revoked = true
  })

  it('the mount\'s read token is handed out (to give Managed Agents), revoked by rotation', async () => {
    const t = await gh.mintReadToken(SITE.id)
    expect(t.access).toBe('read')
    expect(t.repository).toEqual({ id: SITE.id, owner: 'FrrataGit', name: SITE.name })
    expect(t.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 3600_000 + 1000)
    expect(t.reveal()).toMatch(/^ghs_/)
    expect(live()).toHaveLength(1)
    await gh.revokeToken(t)
    expect(live()).toHaveLength(0)
    await expect(gh.revokeToken(t)).resolves.toBeUndefined() // already gone is fine
  })

  it('never shows the token: not in JSON, a string, inspection or an error', async () => {
    const t = await gh.mintReadToken(SITE.id)
    const value = t.reveal()
    const { inspect } = await import('node:util')
    expect(JSON.stringify({ t })).not.toContain(value)
    expect(String(t)).not.toContain(value)
    expect(inspect(t, { depth: 5, showHidden: true })).not.toContain(value)
    expect(Object.keys(t)).not.toContain('value')
    await gh.revokeToken(t)
    fake.state.failNext['GET /repos/:owner/:repo/git/ref/*'] = { n: 1, status: 401 }
    const e = await gh.withRepoRead(SITE.id, (git) => git.head('main')).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(gh.GitHubError)
    expect(JSON.stringify(e) + String(e) + inspect(e)).not.toMatch(/ghs_|BEGIN|eyJ/)
  })

  /** Answers the next mint with `change` applied to what GitHub minted (the real token stays in the fake, to see it revoked). */
  function widen(change: (j: Record<string, unknown>) => Record<string, unknown>) {
    const real = globalThis.fetch
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const res = await real(input, init)
      if (!String(input).endsWith('/access_tokens')) return res
      return new Response(JSON.stringify(change(await res.json() as Record<string, unknown>)), { status: 201 })
    })
  }

  it.each([
    ['a permission beyond contents', (j: Record<string, unknown>) => ({ ...j, permissions: { contents: 'read', metadata: 'read', administration: 'write' } })],
    ['write when read was asked', (j: Record<string, unknown>) => ({ ...j, permissions: { contents: 'write', metadata: 'read' } })],
    ['workflows', (j: Record<string, unknown>) => ({ ...j, permissions: { contents: 'read', workflows: 'write' } })],
    ['no contents at all', (j: Record<string, unknown>) => ({ ...j, permissions: { metadata: 'read' } })],
    ['a second repository', (j: Record<string, unknown>) => ({ ...j, repositories: [...(j.repositories as unknown[]), { id: OTHER.id, name: OTHER.name, owner: { login: 'FrrataGit' } }] })],
    ['another repository id', (j: Record<string, unknown>) => ({ ...j, repositories: [{ id: OTHER.id, name: OTHER.name, owner: { login: 'FrrataGit' } }] })],
    ['another owner', (j: Record<string, unknown>) => ({ ...j, repositories: [{ id: SITE.id, name: SITE.name, owner: { login: 'someone' } }] })],
    ['an unsafe repository name', (j: Record<string, unknown>) => ({ ...j, repositories: [{ id: SITE.id, name: '../x', owner: { login: 'FrrataGit' } }] })],
    ['every repository', (j: Record<string, unknown>) => ({ ...j, repository_selection: 'all' })],
    ['a lifetime past an hour', (j: Record<string, unknown>) => ({ ...j, expires_at: new Date(Date.now() + 2 * 3600_000).toISOString() })],
  ])('refuses a token GitHub answered with %s, and revokes it', async (_why, change) => {
    const spy = widen(change)
    try {
      await expect(gh.mintReadToken(SITE.id)).rejects.toMatchObject({ code: 'bad_answer' })
    } finally { spy.mockRestore() }
    expect(fake.state.requests.at(-1)!.route).toBe('DELETE /installation/token')
    expect(live()).toHaveLength(0)
  })

  it('refuses an id that is not a repository id before any call', async () => {
    for (const id of [0, -1, 1.5, Number.NaN, 2 ** 60]) {
      await expect(gh.withRepoRead(id, async () => {})).rejects.toMatchObject({ code: 'refused_input' })
    }
    expect(fake.state.requests).toHaveLength(0)
  })

  it('addresses the repository GitHub named for the id (never a name the caller derived)', async () => {
    await gh.withRepoRead(OTHER.id, (git) => git.head('main'))
    expect(fake.state.requests.find((r) => r.route === 'GET /repos/:owner/:repo/git/ref/*')!.path).toBe(`/repos/FrrataGit/${OTHER.name}/git/ref/heads/main`)
  })

  it('a revoke the session\'s end can call with the value it kept; anything not shaped like a token is never sent', async () => {
    const t = await gh.mintReadToken(SITE.id)
    await gh.revokeTokenValue(t.reveal())
    expect(live()).toHaveLength(0)
    const n = fake.state.requests.length
    await gh.revokeTokenValue('not a token')
    await gh.revokeTokenValue('')
    expect(fake.state.requests.length).toBe(n)
  })

  it('a repository the installation does not cover is refused by GitHub, in our code', async () => {
    fake.state.installed.delete(OTHER.id)
    await expect(gh.withRepoRead(OTHER.id, async () => {})).rejects.toMatchObject({ code: 'refused', status: 422 })
    fake.state.installed.add(OTHER.id)
  })

  it('a token for one repository cannot read another', async () => {
    await gh.withRepoRead(SITE.id, async () => {})
    const t = await gh.mintReadToken(SITE.id)
    const res = await fetch(`${fake.url}/repos/FrrataGit/${OTHER.name}/git/ref/heads/main`, { headers: { authorization: `Bearer ${t.reveal()}` } })
    expect(res.status).toBe(404)
    await gh.revokeToken(t)
  })
})

describe('the Git Data calls 1·7 makes', () => {
  it('reads a branch head, or null when the branch does not exist', async () => {
    const out = await gh.withRepoRead(SITE.id, async (git) => ({ main: await git.head('main'), none: await git.head(BRANCH) }))
    expect(out.main).toBe(fake.state.repos.get(SITE.id)!.refs.get('main'))
    expect(out.none).toBeNull()
  })

  const AT = new Date('2026-12-01T10:00:00.123Z')

  it('commits files onto a new studio branch from main, then fast-forwards it', async () => {
    const first = await gh.withRepoWrite(SITE.id, async (git) => {
      const main = (await git.head('main'))!
      const base = await git.commit(main)
      const page = await git.blob(Buffer.from('export default 2\n'))
      const tree = await git.tree(base.tree, [{ path: 'app/page.tsx', sha: page }, { path: 'README.md', sha: null }])
      const sha = await git.createCommit({ message: 'Studio turn 1', tree, parent: main, at: AT })
      expect(await git.moveRef(BRANCH, sha, null)).toBe('moved')
      return sha
    })
    expect(fake.filesOn(SITE.id, BRANCH)).toEqual({ 'app/page.tsx': 'export default 2\n' })
    expect(fake.filesOn(SITE.id, 'main')).toEqual({ 'README.md': '# starter\n', 'app/page.tsx': 'export default 1\n' })
    expect(fake.state.requests.find((r) => r.route === 'POST /repos/:owner/:repo/git/blobs')!.body).toMatchObject({ encoding: 'base64' })
    const tree = fake.state.requests.find((r) => r.route === 'POST /repos/:owner/:repo/git/trees')!.body as { tree: { mode: string; type: string }[] }
    expect(tree.tree.map((e) => [e.mode, e.type])).toEqual([['100644', 'blob'], ['100644', 'blob']])
    const commit = fake.state.requests.find((r) => r.route === 'POST /repos/:owner/:repo/git/commits')!.body
    const who = { ...gh.COMMIT_IDENTITY, date: '2026-12-01T10:00:00Z' }
    expect(commit).toMatchObject({ parents: [expect.stringMatching(/^[0-9a-f]{40}$/)], author: who, committer: who })

    const second = await gh.withRepoWrite(SITE.id, async (git) => {
      const head = (await git.head(BRANCH))!
      expect(head).toBe(first)
      const t = await git.tree((await git.commit(head)).tree, [{ path: 'app/about/page.tsx', sha: await git.blob(Buffer.from('x')) }])
      const sha = await git.createCommit({ message: 'Studio turn 2', tree: t, parent: head, at: AT })
      expect(await git.moveRef(BRANCH, sha, head)).toBe('moved')
      return sha
    })
    expect(fake.state.repos.get(SITE.id)!.refs.get(BRANCH)).toBe(second)
    const patch = fake.state.requests.find((r) => r.route === 'PATCH /repos/:owner/:repo/git/refs/*')!
    expect(patch.path).toBe(`/repos/FrrataGit/${SITE.name}/git/refs/heads/${BRANCH}`)
    expect(patch.body).toEqual({ sha: second, force: false })
  })

  it('a retry makes the same commit: same files, parent, message and date give the same SHA, and nothing moves', async () => {
    const make = () => gh.withRepoWrite(SITE.id, async (git) => {
      const head = (await git.head(BRANCH))!
      const t = await git.tree((await git.commit(head)).tree, [{ path: 'app/retry.tsx', sha: await git.blob(Buffer.from('r')) }])
      return { head, sha: await git.createCommit({ message: 'Studio turn 3', tree: t, parent: head, at: AT }) }
    })
    const a = await make()
    const b = await make()
    expect(b.sha).toBe(a.sha)
    expect(fake.state.repos.get(SITE.id)!.refs.get(BRANCH)).toBe(a.head) // createCommit moves no branch
  })

  it('never forces: a branch moved since it was read answers `moved_since`, and a branch that appeared answers the same', async () => {
    const out = await gh.withRepoWrite(SITE.id, async (git) => {
      const head = (await git.head(BRANCH))!
      const main = (await git.head('main'))!
      const side = await git.createCommit({ message: 'side', tree: (await git.commit(main)).tree, parent: main, at: AT })
      return { stale: await git.moveRef(BRANCH, side, head), exists: await git.moveRef(BRANCH, side, null) }
    })
    expect(out).toEqual({ stale: 'moved_since', exists: 'moved_since' })
  })

  it('refuses to move main or any branch outside studio/, before a request', async () => {
    await gh.withRepoWrite(SITE.id, async (git) => {
      const main = (await git.head('main'))!
      const n = fake.state.requests.length
      for (const b of ['main', 'master', 'studio/../main', 'refs/heads/studio/x', 'studio/a/b', 'gh-pages']) {
        await expect(git.moveRef(b, main, null)).rejects.toMatchObject({ code: 'refused_input' })
        await expect(git.moveRef(b, main, main)).rejects.toMatchObject({ code: 'refused_input' })
      }
      await expect(git.head('gh-pages')).rejects.toMatchObject({ code: 'refused_input' })
      expect(fake.state.requests.length).toBe(n)
    })
  })

  it('refuses a tree path outside the repository, a bad sha, a bad parent or date, before a request', async () => {
    await gh.withRepoWrite(SITE.id, async (git) => {
      const base = (await git.commit((await git.head('main'))!)).tree
      const sha = 'a'.repeat(40)
      const n = fake.state.requests.length
      for (const entry of [{ path: '.git/config', sha }, { path: '../x', sha }, { path: '/etc/x', sha }, { path: 'a\\b', sha }, { path: 'a', sha: 'nope' }]) {
        await expect(git.tree(base, [entry])).rejects.toMatchObject({ code: 'refused_input' })
      }
      await expect(git.tree(base, [])).rejects.toMatchObject({ code: 'refused_input' })
      await expect(git.tree('zz', [{ path: 'a', sha }])).rejects.toMatchObject({ code: 'refused_input' })
      await expect(git.createCommit({ message: 'm', tree: base, parent: 'x', at: AT })).rejects.toMatchObject({ code: 'refused_input' })
      await expect(git.createCommit({ message: '', tree: base, parent: sha, at: AT })).rejects.toMatchObject({ code: 'refused_input' })
      await expect(git.createCommit({ message: 'm', tree: base, parent: sha, at: new Date(NaN) })).rejects.toMatchObject({ code: 'refused_input' })
      expect(fake.state.requests.length).toBe(n)
    })
  })

  it('refuses a blob over the cap before sending it', async () => {
    await gh.withRepoWrite(SITE.id, async (git) => {
      const n = fake.state.requests.length
      await expect(git.blob(new Uint8Array(gh.BLOB_MAX_BYTES + 1))).rejects.toMatchObject({ code: 'too_large' })
      expect(fake.state.requests.length).toBe(n)
    })
  })

  it('a read token cannot write: the reader has no write call, and GitHub refuses one', async () => {
    await gh.withRepoRead(SITE.id, async (git) => { expect('blob' in git || 'moveRef' in git).toBe(false) })
    const t = await gh.mintReadToken(SITE.id)
    const res = await fetch(`${fake.url}/repos/FrrataGit/${SITE.name}/git/blobs`, { method: 'POST', headers: { authorization: `Bearer ${t.reveal()}` }, body: JSON.stringify({ content: 'eA==', encoding: 'base64' }) })
    expect(res.status).toBe(403)
    await gh.revokeToken(t)
  })

  it('GitHub down is `unavailable` (the outbox retries), 401/403 `refused`, a missing object `not_found`', async () => {
    fake.state.failNext['POST /app/installations/:id/access_tokens'] = 1
    await expect(gh.withRepoRead(SITE.id, async () => {})).rejects.toMatchObject({ code: 'unavailable', status: 502 })
    fake.state.failNext['GET /repos/:owner/:repo/git/ref/*'] = { n: 1, status: 403 }
    await expect(gh.withRepoRead(SITE.id, (git) => git.head('main'))).rejects.toMatchObject({ code: 'refused', status: 403 })
    await expect(gh.withRepoRead(SITE.id, (git) => git.commit('b'.repeat(40)))).rejects.toMatchObject({ code: 'not_found', status: 404 })
    expect(live()).toHaveLength(0)
  })
})

describe('the commit author (owner, 2026-12-04: the sites team builds only commits by a GitHub account on it)', () => {
  it('reads `Name <email>`, and refuses anything else', () => {
    expect(gh.parseCommitAuthor('Prem <12345+someone@users.noreply.github.com>')).toEqual({ name: 'Prem', email: '12345+someone@users.noreply.github.com' })
    expect(gh.parseCommitAuthor('"prem-a <1+prem-a@users.noreply.github.com>"')).toEqual({ name: 'prem-a', email: '1+prem-a@users.noreply.github.com' })
    expect(gh.parseCommitAuthor('Prem<a@b.co>')).toEqual({ name: 'Prem', email: 'a@b.co' })
    expect(gh.parseCommitAuthor(' 12345+someone@users.noreply.github.com ')).toEqual({ name: 'someone', email: '12345+someone@users.noreply.github.com' })
    expect(gh.parseCommitAuthor('<a@b.co>')).toEqual({ name: 'a', email: 'a@b.co' })
    for (const bad of ['', 'Prem', 'Prem <no-at>', 'P\n <a@b.co>', 'Prem <a@b.co> extra']) expect(gh.parseCommitAuthor(bad)).toBeNull()
  })
  it('defaults to Frrata Studio when unset', () => {
    expect(gh.COMMIT_IDENTITY).toEqual(gh.DEFAULT_COMMIT_IDENTITY)
  })
})
