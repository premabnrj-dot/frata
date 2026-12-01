// Test-only stand-in for the GitHub REST API the Frrata session App uses (GITHUB_API_BASE in src/lib/studio tests and the
// local end-to-end run). Never deployed. Plan docs/plans/2026-11-24-v2a-builds-and-previews.md 1·5.
// The shapes and rules Frrata relies on, as GitHub's REST description and docs state them (frata-integrations
// § GitHub, read 2026-12-01):
//   - an App JWT is RS256, `iss` the App's client ID, `exp` no more than 10 minutes ahead; it is accepted only on
//     POST /app/installations/{id}/access_tokens (here: also checked against the public key it was started with);
//   - an installation token is minted for the repositories and permissions asked (`repository_ids`, `permissions`),
//     never beyond the installation's repositories or the App's permissions (422 otherwise), and lasts one hour; the
//     answer lists the token's permissions (metadata read added, as GitHub does) and repositories;
//   - DELETE /installation/token revokes the token that calls it (204); a revoked or expired token is a 401;
//   - the Git Data API: GET git/ref/heads/<branch>, GET git/commits/<sha>, GET git/trees/<sha>?recursive=1, POST git/blobs (base64), POST git/trees
//     (base_tree + entries; a null sha deletes, deleting a missing path is a 422), POST git/commits, POST git/refs,
//     PATCH git/refs/heads/<branch> (fast-forward only unless `force`: a 422 otherwise). Reads need contents read,
//     writes contents write (403 otherwise); a token works only on its own repositories (404 elsewhere, as GitHub).
// Every request is recorded in `state.requests` (method, route, auth kind, a body with blob content replaced by its
// length; never the Authorization value). `state.failNext[route] = n` (or { n, status }) fails the next n calls of a
// route with 502 (or that status). SHAs are 40 hex but not git's own for trees and commits (blobs are git's); the same tree, parents, message, author
// and committer (with their dates) make the same commit SHA, as in git.
import http from 'node:http'
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'

/** A directory's files as { path: text } (a repository seeded the way staff seed one from kit/starter: never
 *  node_modules, a build or an env file). */
export function filesOf(dir) {
  const out = {}
  const walk = (d) => { for (const n of readdirSync(d).sort()) { if (n === 'node_modules' || n === '.next' || n === '.git' || (n.startsWith('.env') && n !== '.env.example')) continue; const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else out[relative(dir, p).split('\\').join('/')] = readFileSync(p, 'utf8') } }
  walk(dir)
  return out
}

const APP_PERMISSIONS = { contents: 'write', metadata: 'read' }
const LEVEL = { read: 1, write: 2 }
const sha1 = (s) => createHash('sha1').update(s).digest('hex')
const b64url = (s) => Buffer.from(s, 'base64url')

/**
 * @param {{ port?: number, publicKey: string, clientId?: string, installationId?: number, owner?: string,
 *   repos?: { id: number, name: string, files?: Record<string, string> }[], installed?: number[] }} opts
 */
export function startFakeGitHub(opts) {
  const clientId = opts.clientId ?? 'Iv23liveTAm2Or8gyF2E'
  const installationId = opts.installationId ?? 185265239
  const owner = opts.owner ?? 'FrrataGit'
  const pub = createPublicKey(opts.publicKey)
  const state = {
    requests: [],
    /** value → { repoIds, permissions, expiresAt (ms), revoked } */
    tokens: new Map(),
    /** Every App JWT's claims, in order. */
    jwts: [],
    /** repo id → { id, name, objects: Map<sha, obj>, refs: Map<branch, sha> } */
    repos: new Map(),
    /** Repository ids the installation covers (default: every seeded repository). */
    installed: new Set(),
    failNext: {},
    /** Tests may move the fake's clock (ms added to Date.now()). */
    skewMs: 0,
  }
  const now = () => Date.now() + state.skewMs

  function blob(repo, bytes) {
    const sha = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
    repo.objects.set(sha, { type: 'blob', bytes })
    return sha
  }
  function tree(repo, entries) {
    const sorted = Object.fromEntries(Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : 1)))
    const sha = sha1('tree ' + JSON.stringify(sorted))
    repo.objects.set(sha, { type: 'tree', entries: sorted })
    return sha
  }
  function commit(repo, c) {
    const sha = sha1('commit ' + JSON.stringify(c))
    repo.objects.set(sha, { type: 'commit', ...c })
    return sha
  }
  for (const r of opts.repos ?? []) {
    const repo = { id: r.id, name: r.name, objects: new Map(), refs: new Map() }
    const entries = {}
    for (const [p, text] of Object.entries(r.files ?? { 'README.md': '# starter\n' })) entries[p] = { mode: '100644', sha: blob(repo, Buffer.from(text)) }
    repo.refs.set('main', commit(repo, { tree: tree(repo, entries), parents: [], message: 'starter' }))
    state.repos.set(r.id, repo)
  }
  for (const id of opts.installed ?? [...state.repos.keys()]) state.installed.add(id)

  const send = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
    res.end(body === undefined ? '' : JSON.stringify(body))
  }
  const err = (res, status, message) => send(res, status, { message, documentation_url: 'https://docs.github.com/rest', status: String(status) })

  function jwtOk(auth) {
    const m = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(auth ?? '')
    if (!m) return null
    try {
      const header = JSON.parse(b64url(m[1]).toString())
      const claims = JSON.parse(b64url(m[2]).toString())
      if (header.alg !== 'RS256') return null
      if (!verify('RSA-SHA256', Buffer.from(`${m[1]}.${m[2]}`), pub, b64url(m[3]))) return null
      const t = Math.floor(now() / 1000)
      if (claims.iss !== clientId || !(claims.exp > t) || claims.exp - t > 600 || !(claims.iat <= t + 60)) return null
      state.jwts.push({ header, claims })
      return claims
    } catch { return null }
  }
  function tokenOf(auth) {
    const m = /^(?:Bearer|token) (ghs_[\w]+)$/.exec(auth ?? '')
    const t = m && state.tokens.get(m[1])
    if (!t || t.revoked || t.expiresAt <= now()) return null
    return { value: m[1], ...t }
  }

  function route(method, p) {
    if (/^\/app\/installations\/\d+\/access_tokens$/.test(p)) return `${method} /app/installations/:id/access_tokens`
    if (p === '/installation/token') return `${method} /installation/token`
    const g = /^\/repos\/[^/]+\/[^/]+\/git\/(ref|refs|commits|blobs|trees)(\/.*)?$/.exec(p)
    if (g) return `${method} /repos/:owner/:repo/git/${g[1]}${g[2] ? '/*' : ''}`
    return `${method} ${p}`
  }
  function failing(r) {
    const f = state.failNext[r]
    if (!f) return 0
    const n = typeof f === 'number' ? f : f.n
    const status = typeof f === 'number' ? 502 : f.status
    if (n <= 1) delete state.failNext[r]
    else state.failNext[r] = typeof f === 'number' ? n - 1 : { ...f, n: n - 1 }
    return status
  }

  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString()
      const u = new URL(req.url, 'http://fake')
      const p = u.pathname
      const auth = req.headers.authorization
      let body = null
      try { body = raw ? JSON.parse(raw) : null } catch { return err(res, 400, 'Problems parsing JSON') }
      if (p === '/_test/state') {
        return send(res, 200, {
          requests: state.requests,
          repos: [...state.repos.values()].map((r) => ({ id: r.id, name: r.name, refs: Object.fromEntries(r.refs) })),
          tokens: [...state.tokens.values()].map((t) => ({ repoIds: t.repoIds, permissions: t.permissions, revoked: t.revoked })),
        })
      }
      const r = route(req.method, p)
      const recorded = body && typeof body.content === 'string' ? { ...body, content: body.content.length } : body
      state.requests.push({
        method: req.method, route: r, path: p, body: recorded,
        auth: /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth ?? '') ? 'jwt' : auth ? 'token' : 'none',
        headers: { accept: req.headers.accept ?? '', apiVersion: req.headers['x-github-api-version'] ?? '', userAgent: req.headers['user-agent'] ?? '' },
      })
      const f = failing(r)
      if (f) return err(res, f, 'Server Error')

      // ── An installation token from an App JWT ──
      if (r === 'POST /app/installations/:id/access_tokens') {
        if (!jwtOk(auth)) return err(res, 401, 'A JSON web token could not be decoded')
        if (p !== `/app/installations/${installationId}/access_tokens`) return err(res, 404, 'Not Found')
        const ids = body?.repository_ids
        if (body?.repositories) return err(res, 422, 'fake: name repositories by id')
        if (!Array.isArray(ids) || ids.length === 0) return err(res, 422, 'fake: Frrata always names its repositories')
        if (!ids.every((id) => state.installed.has(id) && state.repos.has(id))) return err(res, 422, 'There is at least one repository that does not exist or is not accessible to the parent installation.')
        const asked = body?.permissions ?? APP_PERMISSIONS
        for (const [k, v] of Object.entries(asked)) {
          if (!APP_PERMISSIONS[k] || LEVEL[v] > LEVEL[APP_PERMISSIONS[k]]) return err(res, 422, `The permissions requested are not granted to this installation.`)
        }
        const permissions = { ...asked, metadata: 'read' }
        const value = 'ghs_' + randomBytes(18).toString('hex')
        const expiresAt = now() + 3600_000
        state.tokens.set(value, { repoIds: ids, permissions, expiresAt, revoked: false })
        return send(res, 201, {
          token: value, expires_at: new Date(expiresAt).toISOString().replace(/\.\d{3}Z$/, 'Z'), permissions, repository_selection: 'selected',
          repositories: ids.map((id) => { const x = state.repos.get(id); return { id, name: x.name, full_name: `${owner}/${x.name}`, owner: { login: owner }, private: true } }),
        })
      }
      if (r === 'DELETE /installation/token') {
        const t = tokenOf(auth)
        if (!t) return err(res, 401, 'Bad credentials')
        state.tokens.get(t.value).revoked = true
        res.writeHead(204); return res.end()
      }

      // ── The Git Data API, with an installation token ──
      const g = /^\/repos\/([^/]+)\/([^/]+)\/git\/(ref|refs|commits|blobs|trees)(?:\/(.*))?$/.exec(p)
      if (!g) return err(res, 404, 'Not Found')
      const t = tokenOf(auth)
      if (!t) return err(res, 401, 'Bad credentials')
      const repo = [...state.repos.values()].find((x) => g[1] === owner && x.name === g[2])
      if (!repo || !t.repoIds.includes(repo.id)) return err(res, 404, 'Not Found')
      const need = req.method === 'GET' ? 'read' : 'write'
      if (!(LEVEL[t.permissions.contents] >= LEVEL[need])) return err(res, 403, 'Resource not accessible by integration')
      const [, , , kind, rest] = g
      const obj = (sha, type) => { const o = repo.objects.get(sha); return o && o.type === type ? o : null }

      if (req.method === 'GET' && kind === 'ref') {
        const m = /^heads\/(.+)$/.exec(decodeURIComponent(rest ?? ''))
        const sha = m && repo.refs.get(m[1])
        if (!sha) return err(res, 404, 'Not Found')
        return send(res, 200, { ref: `refs/heads/${m[1]}`, object: { type: 'commit', sha } })
      }
      if (req.method === 'GET' && kind === 'commits') {
        const c = obj(rest ?? '', 'commit')
        if (!c) return err(res, 404, 'Not Found')
        return send(res, 200, { sha: rest, tree: { sha: c.tree }, parents: c.parents.map((sha) => ({ sha })), message: c.message })
      }
      if (req.method === 'GET' && kind === 'trees' && rest) {
        // A recursive list (?recursive=1): this fake's trees are flat, so every entry is a file.
        const tr = obj(rest, 'tree')
        if (!tr) return err(res, 404, 'Not Found')
        const list = Object.entries(tr.entries).map(([path, e]) => ({ path, mode: e.mode, type: e.mode === '160000' ? 'commit' : 'blob', sha: e.sha, size: repo.objects.get(e.sha)?.bytes?.length ?? 0 }))
        return send(res, 200, { sha: rest, tree: list, truncated: false })
      }
      if (req.method === 'POST' && kind === 'blobs' && !rest) {
        if (body?.encoding !== 'base64' || typeof body.content !== 'string') return err(res, 422, 'fake: base64 only')
        return send(res, 201, { sha: blob(repo, Buffer.from(body.content, 'base64')) })
      }
      if (req.method === 'POST' && kind === 'trees' && !rest) {
        const base = body?.base_tree ? obj(body.base_tree, 'tree') : { entries: {} }
        if (!base) return err(res, 422, 'base_tree is not a tree')
        const entries = { ...base.entries }
        for (const e of body?.tree ?? []) {
          if (e.sha === null) {
            if (!entries[e.path]) return err(res, 422, 'GitRPC::BadObjectState')
            delete entries[e.path]
          } else {
            if (e.type !== 'blob' || !obj(e.sha, 'blob')) return err(res, 422, 'tree.sha is not a blob')
            entries[e.path] = { mode: e.mode, sha: e.sha }
          }
        }
        return send(res, 201, { sha: tree(repo, entries), truncated: false })
      }
      if (req.method === 'POST' && kind === 'commits' && !rest) {
        if (!obj(body?.tree, 'tree') || !Array.isArray(body.parents) || !body.parents.every((s) => obj(s, 'commit'))) return err(res, 422, 'Invalid tree or parents')
        // Without a date GitHub stamps now: two identical calls a second apart differ. The fake stamps now too.
        const who = (x) => ({ name: x?.name ?? 'fake[bot]', email: x?.email ?? 'fake@users.noreply.github.com', date: x?.date ?? new Date(now()).toISOString() })
        return send(res, 201, { sha: commit(repo, { tree: body.tree, parents: body.parents, message: String(body.message ?? ''), author: who(body.author), committer: who(body.committer ?? body.author) }) })
      }
      const ancestor = (of, sha) => { const seen = []; const walk = [of]; while (walk.length) { const s = walk.pop(); if (s === sha) return true; if (seen.includes(s)) continue; seen.push(s); walk.push(...(obj(s, 'commit')?.parents ?? [])) } return false }
      if (req.method === 'POST' && kind === 'refs' && !rest) {
        const m = /^refs\/heads\/(.+)$/.exec(body?.ref ?? '')
        if (!m || !obj(body.sha, 'commit')) return err(res, 422, 'Reference update failed')
        if (repo.refs.has(m[1])) return err(res, 422, 'Reference already exists')
        repo.refs.set(m[1], body.sha)
        return send(res, 201, { ref: body.ref, object: { type: 'commit', sha: body.sha } })
      }
      if (req.method === 'PATCH' && kind === 'refs') {
        const m = /^heads\/(.+)$/.exec(decodeURIComponent(rest ?? ''))
        const head = m && repo.refs.get(m[1])
        if (!head) return err(res, 422, 'Reference does not exist')
        if (!obj(body?.sha, 'commit')) return err(res, 422, 'Object does not exist')
        if (!body.force && !ancestor(body.sha, head)) return err(res, 422, 'Update is not a fast forward')
        repo.refs.set(m[1], body.sha)
        return send(res, 200, { ref: `refs/heads/${m[1]}`, object: { type: 'commit', sha: body.sha } })
      }
      return err(res, 404, 'Not Found')
    })
  })

  /** The files on a branch (path → text), for assertions. */
  const filesOn = (repoId, branch) => {
    const repo = state.repos.get(repoId)
    const head = repo?.refs.get(branch)
    if (!head) return null
    const c = repo.objects.get(head)
    const t = repo.objects.get(c.tree)
    return Object.fromEntries(Object.entries(t.entries).map(([p, e]) => [p, repo.objects.get(e.sha).bytes.toString()]))
  }

  return new Promise((resolve) => server.listen(opts.port ?? 0, '127.0.0.1', () => {
    const { port } = server.address()
    resolve({ url: `http://127.0.0.1:${port}`, state, filesOn, close: () => new Promise((r) => server.close(() => r())) })
  }))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // The e2e stack: the App's public key (PEM) and the site repositories as JSON ([{ id, name, files } or { id, name, dir }]).
  const repos = JSON.parse(process.env.REPOS || '[]').map((r) => (r.dir ? { id: r.id, name: r.name, files: filesOf(r.dir) } : r))
  const f = await startFakeGitHub({ port: Number(process.env.PORT), publicKey: process.env.PUBLIC_KEY ?? '', repos })
  console.log(`fake github on ${f.url}`)
}
