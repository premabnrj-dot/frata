// =============================================================================
// FILE: src/domains/sites/policy.ts — WHAT A STUDIO PUSH MAY CHANGE IN A SITE REPOSITORY (V2a 1·7; plan
// docs/plans/2026-11-24-v2a-builds-and-previews.md § Phase 1 "the path policy", § The 1·7 design fix; security review of
// V2a·1–2, 2026-12-01, constraints for 1·7: "an ALLOW-list of paths, not a deny-list").
//
// The `site.build` sender (src/lib/sites/build-sender.ts) reads the agent's archive (./tar.ts), lists the branch head's
// tree, and asks `planPush` what to commit:
//   - Only files under ALLOWED_DIRS with an ALLOWED_EXT may be added, changed or removed: the site's own pages,
//     components, code and public assets. Every other path (package.json and its lock file, next/postcss/tailwind config,
//     tsconfig, scripts/, .github/, .claude/, CLAUDE.md, AGENTS.md, vercel.json, .npmrc, .env*, .gitmodules, .vercelignore,
//     pnpm and yarn files, anything new at the root) must be byte-for-byte what the base already has, or absent from the
//     archive (an absent one is left as it is, never deleted). A difference refuses the WHOLE push (`path_policy`, with
//     the first such path): nothing partial is committed. So the lock file and package.json can never change in the
//     pilot (the lock-file allow-list is "no change").
//   - Build config (`next.config.*`, `postcss.config.*`, `tailwind.config.*` at the root) present in the archive must
//     also equal kit/starter's own file (`build_config`): a base seeded or pushed some other way is not trusted for these.
//   - Paths are compared without case (a case-only twin of another path, or of a base path, is `archive_path`); a path
//     with `..`, a leading `/`, a backslash, NUL or a control character, an empty segment or `.git` anywhere is
//     `archive_path`. Directories the agent's tools make (node_modules, .next, .git, .vercel, .turbo) are dropped unread.
//   - Every pushed entry is a plain file, mode 100644 (the GitHub client writes no other mode).
//   - An instruction file (./instructions.ts: CLAUDE.md, AGENTS.md, anything under `.claude/`, at any depth) is never
//     allowed, even under an allowed folder: changing or adding one is `path_policy` (security LOW-2, 2026-12-01), so a
//     steered agent cannot plant instructions for later sessions. The allowed folders match case-sensitively (`App/` is
//     not `app/`); the kinds of file without case.
// Pure: SHAs are git blob SHAs computed by the caller; no I/O, no clock.
// =============================================================================

import { isInstructionPath } from './instructions'

/** The site's own code and assets: the only places a push may change. */
export const ALLOWED_DIRS = ['app/', 'components/', 'lib/', 'public/', 'styles/'] as const
/** The file kinds a push may change there. */
export const ALLOWED_EXT = ['.ts', '.tsx', '.css', '.json', '.md', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.ico', '.woff', '.woff2', '.txt'] as const
/** Top-level directories an archive may carry that are never read or pushed (installs, builds, git's own). */
export const DROPPED_DIRS = ['node_modules', '.next', '.git', '.vercel', '.turbo'] as const
/** Most files one push may add, change or remove. */
export const PUSH_MAX_FILES = 1000

const BUILD_CONFIG = /^(next|postcss|tailwind)\.config\.[a-z]+$/
// eslint-disable-next-line no-control-regex
const BAD_CHAR = /[\u0000-\u001f\u007f\\]/

export type PolicyCode = 'archive_path' | 'archive_empty' | 'path_policy' | 'build_config' | 'no_changes' | 'too_many_files'
export type ArchiveEntry = { path: string; sha: string }
export type BaseEntry = { path: string; mode: string; type: 'blob' | 'commit'; sha: string }
export type PushPlan =
  | { ok: true; upsert: string[]; remove: string[] }
  | { ok: false; code: PolicyCode; path?: string }

/** The path as the archive names it, made relative (`./` dropped), or null when it can never be a repository path. */
export function cleanPath(raw: string): string | null {
  let p = raw
  while (p.startsWith('./')) p = p.slice(2)
  if (p.endsWith('/')) return null
  if (!p || p.length > 1024 || p.startsWith('/') || BAD_CHAR.test(p)) return null
  const parts = p.split('/')
  if (parts.length > 32 || parts.some((s) => s === '' || s === '.' || s === '..' || s.toLowerCase() === '.git')) return null
  return p
}

/** A path a push may change: under an allowed folder (exact case), an allowed kind (without case), never an instruction file. */
export function allowedPath(path: string): boolean {
  const lower = path.toLowerCase()
  return ALLOWED_DIRS.some((d) => path.startsWith(d)) && ALLOWED_EXT.some((e) => lower.endsWith(e)) && !isInstructionPath(path) && cleanPath(path) !== null
}

const dropped = (raw: string) => {
  const top = raw.replace(/^(\.\/)+/, '').split('/')[0]!.toLowerCase()
  return (DROPPED_DIRS as readonly string[]).includes(top)
}

/** What to commit on top of `base` for this archive, or why nothing is. */
export function planPush(archive: readonly ArchiveEntry[], base: readonly BaseEntry[], starter: ReadonlyMap<string, string>): PushPlan {
  const files = new Map<string, ArchiveEntry>()
  const lower = new Set<string>()
  for (const f of archive) {
    if (dropped(f.path)) continue
    const p = cleanPath(f.path)
    if (!p) return { ok: false, code: 'archive_path', path: f.path.slice(0, 200) }
    if (lower.has(p.toLowerCase())) return { ok: false, code: 'archive_path', path: p }
    lower.add(p.toLowerCase())
    files.set(p, { path: p, sha: f.sha })
  }
  if (!files.size) return { ok: false, code: 'archive_empty' }
  const baseBy = new Map(base.map((b) => [b.path, b]))
  const baseLower = new Map(base.map((b) => [b.path.toLowerCase(), b.path]))
  const upsert: string[] = []
  for (const [p, f] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const other = baseLower.get(p.toLowerCase())
    if (other !== undefined && other !== p) return { ok: false, code: 'archive_path', path: p }
    if (!p.includes('/') && BUILD_CONFIG.test(p.toLowerCase()) && starter.get(p) !== f.sha) return { ok: false, code: 'build_config', path: p }
    const b = baseBy.get(p)
    if (b && b.type === 'blob' && b.sha === f.sha) continue // unchanged (the archive's own file modes are never read)
    if (!allowedPath(p)) return { ok: false, code: 'path_policy', path: p }
    upsert.push(p)
  }
  // Removed: only allowed files the base has and the archive no longer does (nothing else is ever deleted).
  const remove = base.filter((b) => b.type === 'blob' && allowedPath(b.path) && !files.has(b.path)).map((b) => b.path).sort()
  if (upsert.length + remove.length === 0) return { ok: false, code: 'no_changes' }
  if (upsert.length + remove.length > PUSH_MAX_FILES) return { ok: false, code: 'too_many_files' }
  return { ok: true, upsert, remove }
}
