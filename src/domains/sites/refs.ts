// =============================================================================
// FILE: src/domains/sites/refs.ts — WHAT FRRATA'S SERVER MAY NAME IN A SITE REPOSITORY (plan
// docs/plans/2026-11-24-v2a-builds-and-previews.md 1·5; § Security rules 4 and 7; security review of V2a·1–2,
// 2026-12-01, constraints for 1·5 and 1·7). Pure: the GitHub client (src/lib/studio/github.ts) refuses anything these
// say no to before a request leaves.
//   - It moves only a session branch (`sessionBranch()` in ./state.ts: `studio/<session id>`), never `main` (the ruleset
//     closes `main` too; this is the second lock). It reads `main` (the starter a first push grows from) and `studio/*`.
//   - A tree path is a plain relative path inside the repository (no `..`, no `.git` in any case, no absolute or empty
//     segment, no backslash, NUL or other control character). Every file is a plain blob, mode 100644: never a symlink
//     (it could point outside the checkout), an executable, a submodule or a tree entry. Which files a push may carry is
//     the path policy's (1·7), not this file's.
// =============================================================================

/** The pattern `site_deployments.branch` checks (drizzle/0208_sites.sql), pinned equal by refs.test.ts. */
export const STUDIO_BRANCH_SQL = '^studio/[a-z0-9-]{1,64}$'
const STUDIO_BRANCH = new RegExp(STUDIO_BRANCH_SQL)

/** A branch Frrata's server may move: `studio/<1–64 of a-z, 0-9, ->`, never `main` or anything else. */
export const isStudioBranch = (b: string): boolean => STUDIO_BRANCH.test(b)

/** A branch Frrata's server may read: `main` or a studio branch. */
export const isReadableBranch = (b: string): boolean => b === 'main' || isStudioBranch(b)

/** The one file mode a pushed tree entry carries: a plain file. */
export const FILE_MODE = '100644'

const PATH_MAX = 1024
const DEPTH_MAX = 32
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f\\]/

/** A path a pushed tree may name: relative, inside the repository, never `.git`. */
export function treePathOk(p: string): boolean {
  if (!p || p.length > PATH_MAX || CONTROL.test(p)) return false
  const parts = p.split('/')
  if (parts.length > DEPTH_MAX) return false
  return parts.every((s) => s !== '' && s !== '.' && s !== '..' && s.toLowerCase() !== '.git')
}
