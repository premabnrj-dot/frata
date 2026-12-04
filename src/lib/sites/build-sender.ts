import 'server-only'
import { gunzipSync } from 'node:zlib'
import { sql } from 'drizzle-orm'
import { planPush } from '@/domains/sites/policy'
import { ARCHIVE_CAPS, ARCHIVE_NAME, readTar } from '@/domains/sites/tar'
import { isStudioBranch } from '@/domains/sites/refs'
import { withCronTenant } from '@/lib/db/studio-cron'
import { errName } from '@/lib/log'
import { GiveUp, Later, type OutboxRow } from '@/lib/outbox'
import { deploymentForBuild, type BuildFacts } from '@/lib/queries/sites'
import { GitHubError, withRepoWrite, type GitWriter, type TreeEntry } from '@/lib/studio/github'
import { managedRuntime } from '@/lib/studio/runtime-managed'
import { RuntimeError, type StudioRuntime } from '@/lib/studio/runtime'
import { gitBlobSha, starterBlobs } from '@/lib/studio/starter'

// =============================================================================
// FILE: src/lib/sites/build-sender.ts — THE `site.build` OUTBOX SENDER: THE AGENT'S FILES ONTO ITS SESSION BRANCH (V2a
// 1·7; plan docs/plans/2026-11-24-v2a-builds-and-previews.md § The 1·7 design fix; security review of V2a·1–2,
// 2026-12-01, constraints for 1·7; ADR-0006: the row was enqueued in the preview_build tool's bound write).
//
// Frrata's server is the only writer of a site repository (security H2). For one claimed row (payload
// `{"deployment": "<id>"}`, ids only; the store is the row's):
//   1. The deployment, its branch (`studio/<session>`), the request's time and the repository id are read from the
//      store's own rows (src/lib/queries/sites.ts; the repository from `sites`, never from the payload). A row already
//      finished (replaced by a newer request, failed stale) is done: nothing is sent.
//   2. The session's vendor id from `app_studio_session_facts` as frata_studio_cron (the store from the claimed row);
//      the archive by that id and the fixed name ARCHIVE_NAME from /mnt/session/outputs/ (Managed Agents' Files API):
//      the download capped, un-gzipped under a cap, read as regular files only (src/domains/sites/tar.ts).
//   3. With a write token for that one repository (withRepoWrite: minted after the download, revoked in `finally`):
//      the branch head (else `main`), its tree listed, the path policy applied (src/domains/sites/policy.ts: an
//      allow-list; build config equal to kit/starter's), blobs for the changed files (each checked against the SHA
//      computed here), a tree on the base tree (mode 100644 only), a commit with one parent and the request's time as its
//      fixed date (a retry makes the same SHA).
//   4. `app_site_push_result(outbox row, sha, null)` as frata_studio_cron (withCronTenant): only on `pushed` is the ref
//      moved (`studio/*` only, never forced; the client refuses anything else before a request). `already` (the same SHA,
//      recorded by an earlier attempt that died before the ref moved) moves it to that recorded SHA too: the row's own
//      commit, never a new one. `conflict`, `canceled`, `wrong_team`: nothing moves, the row ends.
//   5. A refusal (the policy, nothing changed) is recorded as the deployment's `failed_code` through the same definer with
//      no SHA, and the row ends sent: the card says why. GitHub or Anthropic unavailable: a plain Error (the outbox
//      retries with back-off, the commit the same each time).
//   6. The archive counts only when it was created after the site's previous build request (BuildFacts.previousAt; any
//      archive for the site's first). Studio pilot 2026-12-04: outputs are listed ~5 s after they are written, so a build
//      read the last build's archive and found nothing changed. Missing or older: a plain Error (NoArchiveYet, retried with
//      the outbox's back-off) until the request is ARCHIVE_WAIT_MS old, then `no_archive` is recorded.
//   7. Nothing changed and the branch doesn't exist yet (a session's first preview of the site as it stands): the branch
//      is made at main's head, recorded as pushed with that SHA, so the host builds it. On an existing branch it is
//      `no_changes`.
// Logs carry our codes only: never a path's content, a token or a vendor's words. Runs in the `github` lane, one at a
// time per store (src/lib/outbox/lanes.ts, speed D8).
// =============================================================================

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const one = <T>(rows: unknown) => (rows as T[])[0]

export type PushResult = 'pushed' | 'already' | 'conflict' | 'canceled' | 'wrong_team' | 'failed' | 'not_found' | 'no_store'
export type BuildDeps = { runtime: StudioRuntime; now?: () => Date }

/** How long after its request a build waits for a newer archive (the outbox retries; about one back-off), then stops. */
export const ARCHIVE_WAIT_MS = 90_000
const SHA40 = /^[0-9a-f]{40}$/

/** The archive isn't there yet (or only the last build's is): a counted, retried failure, never a refusal. */
class NoArchiveYet extends Error { constructor() { super('no_archive_yet') } }

/** The definer's answer for this claimed row: the SHA built, or why nothing was (exactly one of the two). */
async function pushResult(row: OutboxRow, sha: string | null, code: string | null): Promise<PushResult> {
  return withCronTenant(row.tenantId, async (tx) =>
    one<{ r: PushResult }>(await tx.execute(sql`select app_site_push_result(${row.id}::uuid, ${sha}, ${code}) as r`))!.r)
}

/** A session's vendor id, as the runner (the store from the claimed row). */
async function runtimeOf(tenantId: string, sessionId: string): Promise<string | null> {
  return withCronTenant(tenantId, async (tx) =>
    one<{ runtime_id: string | null }>(await tx.execute(sql`select runtime_id from app_studio_session_facts(${sessionId}::uuid)`))?.runtime_id ?? null)
}

type Archive = { ok: true; files: { path: string; bytes: Uint8Array; sha: string }[] } | { ok: false; code: string }

/** The agent's archive from the session's outputs, read and capped (no GitHub call yet). */
async function archiveOf(rt: StudioRuntime, runtimeId: string, after: Date | null): Promise<Archive> {
  const got = await rt.outputFile(runtimeId, ARCHIVE_NAME, ARCHIVE_CAPS.compressed, false, after)
  if (got === null || got === true) return { ok: false, code: 'no_archive' }
  if (got === 'too_large') return { ok: false, code: 'archive_too_large' }
  let tar: Uint8Array
  try { tar = new Uint8Array(gunzipSync(got, { maxOutputLength: ARCHIVE_CAPS.unpacked })) } catch (e) {
    return { ok: false, code: e instanceof RangeError || (e as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE' ? 'archive_too_large' : 'archive_bad' }
  }
  const r = readTar(tar)
  if (!r.ok) return r
  return { ok: true, files: r.files.map((f) => ({ ...f, sha: gitBlobSha(f.bytes) })) }
}

type Built = { sha: string; expected: string | null } | { code: string }

/** The commit for this archive on the branch's head (else the site's newest good commit, else main's), or the policy's
 *  refusal. Moves nothing. */
async function build(git: GitWriter, facts: BuildFacts, deploymentId: string, files: { path: string; bytes: Uint8Array; sha: string }[], starter: ReadonlyMap<string, string>): Promise<Built> {
  const expected = await git.head(facts.branch)
  let parent = expected
  let base = parent ? await git.commit(parent) : null
  if (!parent && facts.baseSha && SHA40.test(facts.baseSha)) {
    // A commit recorded on a row, read back from GitHub; one the repository no longer has (re-registered) means main.
    try { base = await git.commit(facts.baseSha); parent = facts.baseSha } catch (e) { if (!(e instanceof GitHubError && e.code === 'not_found')) throw e }
  }
  if (!parent) parent = await git.head('main')
  if (!parent) return { code: 'no_head' }
  if (!base) base = await git.commit(parent)
  const plan = planPush(files, await git.files(base.tree), starter)
  // A session's first preview with nothing changed: build the site as it stands, the new branch at main's head.
  if (!plan.ok && plan.code === 'no_changes' && expected === null) return { sha: parent, expected: null }
  if (!plan.ok) {
    console.error('[site.build] refused', plan.code)
    return { code: plan.code }
  }
  const byPath = new Map(files.map((f) => [f.path.replace(/^(\.\/)+/, ''), f]))
  const entries: TreeEntry[] = []
  for (const path of plan.upsert) {
    const f = byPath.get(path)!
    const sha = await git.blob(f.bytes)
    if (sha !== f.sha) throw new GitHubError('bad_answer') // GitHub stored other bytes than these
    entries.push({ path, sha })
  }
  for (const path of plan.remove) entries.push({ path, sha: null })
  const tree = await git.tree(base.tree, entries)
  const sha = await git.createCommit({ message: `Studio preview ${deploymentId.slice(0, 8)}`, tree, parent, at: facts.createdAt })
  return { sha, expected }
}

/** Moves the branch to the row's commit; `moved_since` ends the row (nothing is ever forced). */
async function move(git: GitWriter, branch: string, sha: string, expected: string | null): Promise<void> {
  const r = await git.moveRef(branch, sha, expected)
  if (r === 'moved_since') throw new GiveUp('moved_since')
}

export async function sendSiteBuild(row: OutboxRow, deps: BuildDeps = { runtime: managedRuntime }): Promise<void> {
  const dep = (row.payload as { deployment?: unknown } | null)?.deployment
  if (typeof dep !== 'string' || !UUID.test(dep)) throw new GiveUp('bad_payload')
  const facts = await deploymentForBuild(row.tenantId, dep)
  if (!facts) throw new GiveUp('not_found')
  if (facts.finished || facts.siteClosed) return // replaced or ended meanwhile: nothing to build
  if (!isStudioBranch(facts.branch) || facts.repositoryId === null) throw new GiveUp('bad_row')
  const repositoryId = facts.repositoryId
  let starter: ReadonlyMap<string, string>
  // kit/starter ships with the drain's and Studio's functions only (next.config): elsewhere the row waits for them.
  try { starter = starterBlobs() } catch { throw new Later('no_kit', 2) }

  try {
    // An earlier attempt recorded its commit and died before the ref moved: move the branch to THAT commit.
    if (facts.pushedAt && facts.commitSha) {
      const recorded = facts.commitSha
      await withRepoWrite(repositoryId, async (git) => {
        const head = await git.head(facts.branch)
        if (head !== recorded) await move(git, facts.branch, recorded, head)
      })
      return
    }
    if (!facts.sessionId) throw new GiveUp('bad_row')
    const runtimeId = await runtimeOf(row.tenantId, facts.sessionId)
    const archive = runtimeId ? await archiveOf(deps.runtime, runtimeId, facts.previousAt) : { ok: false as const, code: 'no_session' }
    if (!archive.ok && archive.code === 'no_archive') {
      const now = (deps.now ?? (() => new Date()))() // clock-ok: the request's age, against the database's created_at
      if (now.getTime() - facts.createdAt.getTime() < ARCHIVE_WAIT_MS) throw new NoArchiveYet()
    }
    if (!archive.ok) { await pushResult(row, null, archive.code); return }
    await withRepoWrite(repositoryId, async (git) => {
      const b = await build(git, facts, dep, archive.files, starter)
      if ('code' in b) { await pushResult(row, null, b.code); return }
      const r = await pushResult(row, b.sha, null)
      if (r === 'pushed' || r === 'already') await move(git, facts.branch, b.sha, b.expected)
      else console.error('[site.build] not moved', r)
    })
  } catch (e) {
    if (e instanceof GiveUp || e instanceof Later || e instanceof NoArchiveYet) throw e
    if (e instanceof GitHubError && (e.code === 'not_configured' || e.code === 'refused' || e.code === 'refused_input')) {
      // Our set-up, not a retry: the card says the preview could not be built.
      console.error('[site.build] github', e.code)
      await pushResult(row, null, e.code === 'not_configured' ? 'not_configured' : 'github_refused')
      return
    }
    // GitHub or Anthropic unavailable, a database error: counted and retried (the same commit each time).
    throw new Error(e instanceof GitHubError ? `github_${e.code}` : e instanceof RuntimeError ? `runtime_${e.code}` : errName(e))
  }
}
