import 'server-only'
import { instructionDrift } from '@/domains/sites/instructions'
import { sessionBranch } from '@/domains/sites/state'
import { errName } from '@/lib/log'
import { GitHubError, mintReadToken, readerOf, revokeToken, type RepoToken } from './github'
import { RuntimeError, type RepoMount, type StudioRuntime } from './runtime'
import { starterBlobs } from './starter'

// =============================================================================
// FILE: src/lib/studio/mount.ts — THE SITE REPOSITORY IN STUDIO'S SANDBOX (V2a 1·6; plan
// docs/plans/2026-11-24-v2a-builds-and-previews.md § Pilot re-cut, § The 1·7 design fix point 3; § Security rules 4 and 7;
// the 1·5 constraints of the security review of V2a·1–2).
//
// - A session of a store whose open site is registered (`sites.repository_id`, src/lib/queries/sites.ts) starts with
//   the repository mounted as a Managed Agents `github_repository` resource, in place of Starter 0's file. The token is a
//   READ token (contents read, that one repository, ≤ 1 hour; src/lib/studio/github.ts): Anthropic's git proxy injects
//   it, the sandbox never holds it, and with it a `git push` from the sandbox is refused by GitHub (pen test step, e2e
//   99-studio-pentest). Frrata's server is the only pusher (1·7).
// - The checkout is a COMMIT, the head Frrata read just now: `studio/<session>` when an earlier push of this session
//   made it, else the site's newest good commit (any session's: a new chat continues the website, owner 2026-12-04),
//   else `main` (the starter, seeded at a pinned SHA, Q7). Never a branch name the sandbox could move. A commit that
//   is not the session's own, whose instruction files differ while `main`'s match, is replaced by `main` (K·1, "reseeded").
// - Before the token is handed on, the instruction files at that commit are compared with the starter's
//   (src/domains/sites/instructions.ts): any difference refuses the mount, and the token is revoked.
// - Each later turn rotates the token (`sessions.resources.update`): GitHub ends a token after an hour and a session lives
//   up to 23. DECIDED (V2a·6, 2026-12-01): the token's value is NOT kept by Frrata, so the one it replaces is not revoked;
//   it ends by itself within the hour it was minted for. Why: keeping it means a live repository credential at rest in
//   the database (sealed, but under the same secret as the stores' payment keys) plus a migration on the live
//   `studio_sessions` and two new definers, for a token that is read-only, for one repository, never in the sandbox, and
//   useless once the session is archived (the cron's clean-up). The security review's 1·5 lines "a rotated mount token
//   revokes the old one; the last is revoked in app_studio_end" are therefore open for the owner (the report says so).
// - No transaction is held across any call here (check:studio); the callers read the repository id first.
// =============================================================================

/** Where the repository is checked out in the sandbox (the agent is told it: studio/agents/frrata-agent/agent.md). */
export const MOUNT_PATH = '/workspace/site'

export type MountRefusal = 'not_configured' | 'instructions' | 'no_head' | 'unavailable'

/** A read token and the commit to check out for a new session, or why not (nothing handed out: the token revoked). */
export async function openMount(repositoryId: number, sessionId: string, baseSha: string | null = null): Promise<{ ok: true; mount: RepoMount } | { ok: false; why: MountRefusal }> {
  let token: RepoToken
  try { token = await mintReadToken(repositoryId) } catch (e) { return { ok: false, why: refusalOf('mint', e) } }
  try {
    const git = readerOf(token)
    const own = await git.head(sessionBranch(sessionId))
    let sha = own ?? (await baseOf(git, baseSha)) ?? (await git.head('main'))
    if (!sha) { await revokeToken(token); return { ok: false, why: 'no_head' } }
    let drift = instructionDrift(await git.files((await git.commit(sha)).tree), starterBlobs())
    if (drift.length && !own) {
      // Reseed without SQL (Starter 1, K·1): a new chat continues from the site's newest commit, but when that commit's
      // instruction files differ from the starter's and `main`'s match, `main` is mounted instead. Never for the
      // session's own branch: its work is not dropped for a drift (it is refused below, as before).
      const main = await git.head('main')
      if (main && main !== sha && instructionDrift(await git.files((await git.commit(main)).tree), starterBlobs()).length === 0) {
        console.error('[studio] reseeded: mount from main; instruction files at the recorded commit differ from the starter', JSON.stringify(drift))
        sha = main
        drift = []
      }
    }
    if (drift.length) {
      // Paths only (repository paths, not content): staff compare the repository with kit/starter.
      console.error('[studio] mount: instruction files differ from the starter', JSON.stringify(drift))
      await revokeToken(token)
      return { ok: false, why: 'instructions' }
    }
    return { ok: true, mount: { url: `https://github.com/${token.repository.owner}/${token.repository.name}`, token: token.reveal(), sha, path: MOUNT_PATH } }
  } catch (e) {
    await revokeToken(token)
    return { ok: false, why: refusalOf('read', e) }
  }
}

/** A fresh read token on a running session's mount (each turn). False when nothing was rotated (no mount on this
 *  session, GitHub or Anthropic unavailable): the turn goes on, the old token lasting out its hour. */
export async function rotateMount(rt: StudioRuntime, runtimeId: string, repositoryId: number): Promise<boolean> {
  let token: RepoToken
  try { token = await mintReadToken(repositoryId) } catch (e) { refusalOf('rotate.mint', e); return false }
  try {
    if (await rt.rotateMount(runtimeId, token.reveal())) return true
  } catch (e) {
    console.error('[studio] mount rotate', e instanceof RuntimeError ? e.code : errName(e))
  }
  await revokeToken(token) // not handed on (no mount, or the update failed): ended now
  return false
}

/** The recorded base commit if the repository has it (a row's SHA, read back from GitHub); else null (main). */
async function baseOf(git: { commit(sha: string): Promise<unknown> }, baseSha: string | null): Promise<string | null> {
  if (!baseSha || !/^[0-9a-f]{40}$/.test(baseSha)) return null
  try { await git.commit(baseSha); return baseSha } catch (e) {
    if (e instanceof GitHubError && e.code === 'not_found') return null
    throw e
  }
}

function refusalOf(where: string, e: unknown): MountRefusal {
  console.error(`[studio] mount ${where}`, e instanceof GitHubError ? e.code : errName(e))
  return e instanceof GitHubError && e.code === 'not_configured' ? 'not_configured' : 'unavailable'
}
