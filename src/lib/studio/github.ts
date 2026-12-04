import 'server-only'
import { createPrivateKey, sign, type KeyObject } from 'node:crypto'
import { inspect } from 'node:util'
import { FILE_MODE, isReadableBranch, isStudioBranch, treePathOk } from '@/domains/sites/refs'
import { cappedJson, fakeBase } from '@/lib/connectors/http'
import { GITHUB_API_BASE, GITHUB_SESSION_APP_PRIVATE_KEY, STUDIO_COMMIT_AUTHOR } from '@/lib/env'

// =============================================================================
// FILE: src/lib/studio/github.ts — THE ONE OWNER OF THE FRRATA SESSION APP'S KEY (plan
// docs/plans/2026-11-24-v2a-builds-and-previews.md 1·5; § Security rules 2, 4 and 7; the security review of V2a·1–2,
// 2026-12-01, constraints for 1·5; frata-integrations § GitHub).
//
// - The App's private key (GITHUB_SESSION_APP_PRIVATE_KEY, Production only, through secret()) signs a short App JWT
//   (RS256, `iss` the client ID, 60 s back for clock drift, 10 minutes in all) used ONLY to mint an installation token,
//   on the one installation, a constant here.
// - Every installation token names ONE repository by GitHub's numeric id (`sites.repository_id` of the bound store; never
//   a name: names are derived from 8 hex of a site id and could collide) and `contents` only: `read` for the session's
//   mount (1·6), `write` for the server's push (1·7). The answer is checked: exactly that repository, owned by
//   FrrataGit, and exactly the permission asked (plus `metadata: read`, which every token carries); otherwise the token
//   is revoked and refused. The calls then address the repository GitHub named for that id.
// - GitHub ends a token after one hour; Frrata revokes it as soon as the work is done, in `finally`. A write token never
//   leaves this file (withRepoWrite). The mount's read token is handed out (to Managed Agents) and Frrata does NOT keep
//   its value (src/lib/studio/mount.ts, DECIDED V2a·6): a token that was handed on is never revoked at a rotation or at the
//   session's end; it ends by itself within its hour. Only a token that was NOT handed on (a refused mount, a failed
//   update) is revoked at once (revokeToken). Proposed for the owner in docs/decisions/accepted-findings.md.
// - The Git Data calls a push needs (1·7, in this order): a branch's head, a commit's tree, blobs, a tree on a base tree
//   (every entry mode 100644), a commit with one parent and a fixed author, committer and date (a retry makes the same
//   SHA); then, only after `app_site_push_result` answers `pushed`, moveRef: a `studio/*` branch, never forced, never
//   `main` (refused here before a request, and by the ruleset on GitHub).
// - Every call through cappedJson (fetchWithTimeout, no redirects, a capped answer); on Vercel the base is always
//   api.github.com. A token, the JWT, the key and GitHub's answer bodies are never logged and never in an error
//   (GitHubError carries our code and GitHub's status only), never in JSON or inspect().
// - ADR-0006: this is a library. Its callers make the call a row first: 1·7's `site.build` outbox sender pushes; 1·6's
//   mount mints the read token at the session's start and each turn, when the person's turn is already a row.
// Tests: src/lib/studio/__tests__/github.test.ts against e2e/fakes/github.mjs (GITHUB_API_BASE, loopback, off Vercel).
// =============================================================================

/** The Frrata session App (ids, not secrets; plan § Accounts and ids). */
export const SESSION_APP = { clientId: 'Iv23liveTAm2Or8gyF2E', appId: 5899215, installationId: 185265239 } as const
/** The one organisation site repositories live in (ADR-0016 as amended). */
export const SITES_OWNER = 'FrrataGit'
/** GitHub's REST version this client was written against (supported, read 2026-12-01). */
export const API_VERSION = '2022-11-28'
/** Who every Studio commit names as its author and committer: Frrata, on a domain Frrata holds, unless
 *  STUDIO_COMMIT_AUTHOR names a GitHub account on the sites team (owner, 2026-12-04: the team's Vercel blocks a commit
 *  whose author email matches no GitHub account; a stopgap until Frrata starts each build itself). */
export const DEFAULT_COMMIT_IDENTITY = { name: 'Frrata Studio', email: 'studio@noreply.frrata.shop' } as const
/** `Name <email>`, or a bare email (named by its login part), quotes around either ignored → an identity; anything else
 *  (unset, a newline or angle bracket in the name, no @) → null. */
export function parseCommitAuthor(v: string): { name: string; email: string } | null {
  const t = v.trim().replace(/^["']+|["']+$/g, '').trim()
  const EMAIL = '[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9.-]{1,128}\\.[A-Za-z]{2,24}'
  const full = new RegExp(`^([^<>\\r\\n"]{1,64}?) *<(${EMAIL})>$`).exec(t)
  if (full && full[1] && full[2] && full[1].trim()) return { name: full[1].trim(), email: full[2] }
  const bare = new RegExp(`^<?(${EMAIL})>?$`).exec(t)
  if (!bare || !bare[1]) return null
  const local = bare[1].split('@')[0] ?? ''
  return { name: local.replace(/^\d+\+/, '') || 'Frrata Studio', email: bare[1] }
}
export const COMMIT_IDENTITY = parseCommitAuthor(STUDIO_COMMIT_AUTHOR) ?? DEFAULT_COMMIT_IDENTITY
/** A blob's bytes at most (a site file; GitHub's own limit is far above). */
export const BLOB_MAX_BYTES = 4 * 1024 * 1024
/** GitHub's own API; the local fake only off Vercel and only on loopback (fakeBase). */
const BASE = fakeBase(GITHUB_API_BASE) ?? 'https://api.github.com'
const MS = 10_000
const BLOB_MS = 30_000
const CAP = 2 * 1024 * 1024
const SHA = /^[0-9a-f]{40}$/
const TOKEN = /^ghs_[A-Za-z0-9_.-]{20,2048}$/
const REPO_NAME = /^[A-Za-z0-9._-]{1,100}$/

export type Access = 'read' | 'write'
export type GitHubCode =
  | 'not_configured' // no key here (a preview, or unset): nothing was sent
  | 'refused_input' // a ref, path, SHA, date or repository id this client never sends: nothing was sent
  | 'too_large' // a blob over BLOB_MAX_BYTES: nothing was sent
  | 'unavailable' // GitHub did not answer, answered 5xx or 429, or past the cap: retry later
  | 'refused' // 401 or 403, or a token GitHub would not mint (422): our set-up, not a retry
  | 'not_found' // 404
  | 'rejected' // another 4xx (409, 422)
  | 'bad_answer' // GitHub answered something this client does not accept (a wider token, another repository)

/** An error that carries our code and GitHub's status, never a body, a token or a URL. */
export class GitHubError extends Error {
  constructor(readonly code: GitHubCode, readonly status: number = 0) {
    super(`github: ${code}${status ? ` (${status})` : ''}`)
    this.name = 'GitHubError'
  }
}

export const isGitHubConfigured = () => key() !== null

let keyMade: KeyObject | null | undefined
function key(): KeyObject | null {
  if (keyMade !== undefined) return keyMade
  // Vercel's variable may hold the PEM with its newlines escaped.
  const pem = GITHUB_SESSION_APP_PRIVATE_KEY.replace(/\\n/g, '\n').trim()
  try { keyMade = pem ? createPrivateKey(pem) : null } catch { keyMade = null }
  if (keyMade && keyMade.asymmetricKeyType !== 'rsa') keyMade = null
  return keyMade
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')
/** The App JWT: RS256; issued 60 s back (GitHub's advice for clock drift); 10 minutes in all, GitHub's limit. */
function appJwt(k: KeyObject, nowS: number): string {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const body = b64url(JSON.stringify({ iat: nowS - 60, exp: nowS + 540, iss: SESSION_APP.clientId }))
  return `${head}.${body}.${b64url(sign('RSA-SHA256', Buffer.from(`${head}.${body}`), k))}`
}

const HIDDEN = '[hidden]'
/** An installation token. Its value is reached only through reveal() (the mount hands it to Managed Agents); it is
 *  never in JSON, a string or inspect(). */
export class RepoToken {
  readonly #value: string
  constructor(value: string, readonly access: Access, readonly repository: { id: number; owner: string; name: string }, readonly expiresAt: Date) {
    this.#value = value
  }
  reveal(): string { return this.#value }
  toJSON() { return { access: this.access, repository: this.repository, expiresAt: this.expiresAt, token: HIDDEN } }
  toString() { return HIDDEN }
  [inspect.custom]() { return `RepoToken(${this.access}, ${this.repository.owner}/${this.repository.name}, ${HIDDEN})` }
}

function fail(status: number): GitHubError {
  if (status === 0 || status === 429 || status >= 500) return new GitHubError('unavailable', status)
  if (status === 401 || status === 403) return new GitHubError('refused', status)
  if (status === 404) return new GitHubError('not_found', status)
  return new GitHubError('rejected', status)
}

function call(method: string, path: string, auth: string, body?: unknown, ms = MS) {
  return cappedJson(`${BASE}${path}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${auth}`,
      'x-github-api-version': API_VERSION,
      'user-agent': 'Frrata-Studio',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }, { ms, cap: CAP })
}

async function mint(repositoryId: number, access: Access): Promise<RepoToken> {
  if (!Number.isSafeInteger(repositoryId) || repositoryId <= 0) throw new GitHubError('refused_input')
  const k = key()
  if (!k) throw new GitHubError('not_configured')
  const r = await call('POST', `/app/installations/${SESSION_APP.installationId}/access_tokens`, appJwt(k, Math.floor(Date.now() / 1000)), {
    repository_ids: [repositoryId],
    permissions: { contents: access },
  })
  if (r.status !== 201) throw r.status === 422 ? new GitHubError('refused', 422) : fail(r.status)
  const j = r.json as {
    token?: unknown; expires_at?: unknown; permissions?: Record<string, unknown>; repository_selection?: unknown
    repositories?: { id?: unknown; name?: unknown; owner?: { login?: unknown } }[]
  } | null
  const value = typeof j?.token === 'string' && TOKEN.test(j.token) ? j.token : null
  if (!value) throw new GitHubError('bad_answer', r.status)
  const expiresAt = new Date(typeof j?.expires_at === 'string' ? j.expires_at : NaN)
  const perms = Object.entries(j?.permissions ?? {})
  const repos = j?.repositories ?? []
  const one = repos.length === 1 ? repos[0]! : null
  const name = typeof one?.name === 'string' && REPO_NAME.test(one.name) ? one.name : null
  const ok = expiresAt.getTime() > Date.now() && expiresAt.getTime() <= Date.now() + 3_660_000
    && perms.some(([p, v]) => p === 'contents' && v === access)
    && perms.every(([p, v]) => (p === 'contents' && v === access) || (p === 'metadata' && v === 'read'))
    && j?.repository_selection === 'selected'
    && one !== null && one.id === repositoryId && one.owner?.login === SITES_OWNER && name !== null
  if (!ok || !name) {
    await revokeValue(value)
    throw new GitHubError('bad_answer', r.status)
  }
  return new RepoToken(value, access, { id: repositoryId, owner: SITES_OWNER, name }, expiresAt)
}

async function revokeValue(value: string): Promise<void> {
  // 204 revoked; 401 already expired or revoked. Anything else: GitHub ends it within the hour; never thrown, so a
  // failed revoke never hides the work's own result.
  await call('DELETE', '/installation/token', value).catch(() => null)
}

/** The read token for a session's mount (1·6): handed to Managed Agents, a new one each turn; the one it replaces is not
 *  kept, so it is not revoked (mount.ts): it ends within its hour. */
export const mintReadToken = (repositoryId: number) => mint(repositoryId, 'read')
/** Ends a token now: one minted for a mount that was then not handed on (mount.ts). Already gone is fine; never throws. */
export const revokeToken = (t: RepoToken) => revokeValue(t.reveal())
/** Ends a token known only by its value. No caller today: Frrata keeps no mount token's value (mount.ts), so nothing is
 *  revoked at a session's end. Anything not shaped like an installation token is never sent. */
export const revokeTokenValue = async (value: string) => { if (TOKEN.test(value)) await revokeValue(value) }

const seg = (s: string) => s.split('/').map(encodeURIComponent).join('/')
function shaOut(j: unknown, status: number): string {
  const s = (j as { sha?: unknown } | null)?.sha
  if (typeof s !== 'string' || !SHA.test(s)) throw new GitHubError('bad_answer', status)
  return s
}
const needSha = (s: unknown) => { if (typeof s !== 'string' || !SHA.test(s)) throw new GitHubError('refused_input') }

/** A path set to a blob, or deleted (null). Its mode is always 100644. */
export type TreeEntry = { path: string; sha: string | null }
export type MoveResult = 'moved' | 'moved_since'

/** A file of a tree as GitHub lists it: a blob (any mode) or a submodule (`commit`, mode 160000); trees themselves are
 *  left out of the list. */
export type TreeFile = { path: string; mode: string; type: 'blob' | 'commit'; sha: string }
/** The most files a site tree may list (GitHub truncates a recursive list at 100,000 entries or 7 MB). */
export const TREE_MAX_FILES = 5000

/** Reads, with a read token or a write one. */
export interface GitReader {
  /** The commit a branch (`main` or `studio/*`) points at, or null when it does not exist. */
  head(branch: string): Promise<string | null>
  /** A commit's tree and parents. */
  commit(sha: string): Promise<{ sha: string; tree: string; parents: string[] }>
  /** Every file of a tree, recursively (1·6's instruction check, 1·7's diff). A truncated or oversized list is refused
   *  (`bad_answer`): never a partial picture of the repository. */
  files(tree: string): Promise<TreeFile[]>
}
/** The writes a push makes (1·7). */
export interface GitWriter extends GitReader {
  /** Stores bytes as a blob (base64); returns its SHA. */
  blob(bytes: Uint8Array): Promise<string>
  /** A tree from `base` with these entries changed (a null sha deletes the path; deleting a missing path is refused). */
  tree(base: string, entries: TreeEntry[]): Promise<string>
  /** A commit of `tree` with exactly one parent, COMMIT_IDENTITY as author and committer, both dated `at` (the same
   *  inputs make the same SHA, so a retry is the same commit). Moves no branch. */
  createCommit(c: { message: string; tree: string; parent: string; at: Date }): Promise<string>
  /** Moves a `studio/*` branch from `expected` (null: it does not exist yet) to `sha`, never forced. `moved_since`: the
   *  branch is not where the caller read it (it moved, appeared or went); read again, never force. */
  moveRef(branch: string, sha: string, expected: string | null): Promise<MoveResult>
}

function repoPath(t: RepoToken) { return `/repos/${SITES_OWNER}/${encodeURIComponent(t.repository.name)}/git` }

function reader(t: RepoToken): GitReader {
  const base = repoPath(t)
  return {
    async head(branch) {
      if (!isReadableBranch(branch)) throw new GitHubError('refused_input')
      const r = await call('GET', `${base}/ref/heads/${seg(branch)}`, t.reveal())
      if (r.status === 404) return null
      if (r.status !== 200) throw fail(r.status)
      const o = (r.json as { ref?: unknown; object?: { type?: unknown; sha?: unknown } } | null)
      if (o?.ref !== `refs/heads/${branch}` || o.object?.type !== 'commit') throw new GitHubError('bad_answer', r.status)
      return shaOut(o.object, r.status)
    },
    async commit(sha) {
      needSha(sha)
      const r = await call('GET', `${base}/commits/${sha}`, t.reveal())
      if (r.status !== 200) throw fail(r.status)
      const j = r.json as { sha?: unknown; tree?: { sha?: unknown }; parents?: { sha?: unknown }[] } | null
      if (j?.sha !== sha) throw new GitHubError('bad_answer', r.status)
      return { sha, tree: shaOut(j.tree, r.status), parents: (j.parents ?? []).map((p) => shaOut(p, r.status)) }
    },
    async files(tree) {
      needSha(tree)
      const r = await call('GET', `${base}/trees/${tree}?recursive=1`, t.reveal())
      if (r.status !== 200) throw fail(r.status)
      const j = r.json as { sha?: unknown; truncated?: unknown; tree?: { path?: unknown; mode?: unknown; type?: unknown; sha?: unknown }[] } | null
      if (j?.sha !== tree || j.truncated !== false || !Array.isArray(j.tree)) throw new GitHubError('bad_answer', r.status)
      const out: TreeFile[] = []
      for (const e of j.tree) {
        if (e.type === 'tree') continue
        if ((e.type !== 'blob' && e.type !== 'commit') || typeof e.path !== 'string' || typeof e.mode !== 'string' || !/^[0-7]{6}$/.test(e.mode)) throw new GitHubError('bad_answer', r.status)
        out.push({ path: e.path, mode: e.mode, type: e.type, sha: shaOut(e, r.status) })
      }
      if (out.length > TREE_MAX_FILES) throw new GitHubError('bad_answer', r.status)
      return out
    },
  }
}

/** The reads a token allows (1·6: the mount's own read token reads the head it will check out, before it is handed on). */
export const readerOf = (t: RepoToken): GitReader => reader(t)

function writer(t: RepoToken): GitWriter {
  const base = repoPath(t)
  const post = async (path: string, body: unknown, ms = MS) => {
    const r = await call('POST', `${base}${path}`, t.reveal(), body, ms)
    if (r.status !== 201) throw fail(r.status)
    return shaOut(r.json, r.status)
  }
  return {
    ...reader(t),
    async blob(bytes) {
      if (bytes.byteLength > BLOB_MAX_BYTES) throw new GitHubError('too_large')
      return post('/blobs', { content: Buffer.from(bytes).toString('base64'), encoding: 'base64' }, BLOB_MS)
    },
    async tree(baseTree, entries) {
      needSha(baseTree)
      if (entries.length === 0) throw new GitHubError('refused_input')
      for (const e of entries) {
        if (!treePathOk(e.path)) throw new GitHubError('refused_input')
        if (e.sha !== null) needSha(e.sha)
      }
      return post('/trees', { base_tree: baseTree, tree: entries.map((e) => ({ path: e.path, mode: FILE_MODE, type: 'blob', sha: e.sha })) })
    },
    async createCommit(c) {
      needSha(c.tree)
      needSha(c.parent)
      if (typeof c.message !== 'string' || !c.message || c.message.length > 4096) throw new GitHubError('refused_input')
      if (!(c.at instanceof Date) || Number.isNaN(c.at.getTime())) throw new GitHubError('refused_input')
      // Whole seconds: git keeps no more, so a retry from the same row makes the same SHA.
      const date = new Date(Math.floor(c.at.getTime() / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z')
      const who = { ...COMMIT_IDENTITY, date }
      return post('/commits', { message: c.message, tree: c.tree, parents: [c.parent], author: who, committer: who })
    },
    async moveRef(branch, sha, expected) {
      if (!isStudioBranch(branch)) throw new GitHubError('refused_input')
      needSha(sha)
      if (expected !== null) needSha(expected)
      const r = expected === null
        ? await call('POST', `${base}/refs`, t.reveal(), { ref: `refs/heads/${branch}`, sha })
        : await call('PATCH', `${base}/refs/heads/${seg(branch)}`, t.reveal(), { sha, force: false })
      if (r.status === 200 || r.status === 201) return 'moved'
      if (r.status === 422) return 'moved_since'
      throw fail(r.status)
    },
  }
}

async function withToken<T>(repositoryId: number, access: Access, work: (t: RepoToken) => Promise<T>): Promise<T> {
  const t = await mint(repositoryId, access)
  try { return await work(t) } finally { await revokeValue(t.reveal()) }
}

/** Reads one site repository (`sites.repository_id`) with a read token minted for it, revoked when `work` ends. */
export const withRepoRead = <T>(repositoryId: number, work: (git: GitReader) => Promise<T>) => withToken(repositoryId, 'read', (t) => work(reader(t)))
/** Writes one site repository (`sites.repository_id`) with a write token minted for it, revoked when `work` ends (1·7's
 *  sender only). */
export const withRepoWrite = <T>(repositoryId: number, work: (git: GitWriter) => Promise<T>) => withToken(repositoryId, 'write', (t) => work(writer(t)))
