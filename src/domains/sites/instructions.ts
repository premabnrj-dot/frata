// =============================================================================
// FILE: src/domains/sites/instructions.ts — THE FILES AN AGENT READS AS INSTRUCTIONS, CHECKED BEFORE A MOUNT (V2a 1·6;
// plan docs/plans/2026-11-24-v2a-builds-and-previews.md § Pilot re-cut, 1·6: "the instruction check at that SHA, `.claude/`
// compared with the starter's hash"). A mounted site repository is checked out in Studio's sandbox and Managed Agents
// loads its root `.claude/skills` at the session's start (claude-api skill, managed-agents-tools § Skills from a GitHub
// repository); CLAUDE.md and AGENTS.md are what a coding agent reads first. Frrata's server is the only pusher and its
// path policy never lets them change (./policy.ts), so at the commit a session will check out they must be exactly the
// starter's (kit/starter): the same paths, the same git blob SHAs, plain files. Anything else (a file added, changed,
// gone, a link or a submodule there) and the mount is refused. Compared without case. Pure: SHAs are computed by the
// caller (src/lib/studio/starter.ts).
// =============================================================================

/** A path an agent treats as instructions: anything under a `.claude` directory, and CLAUDE.md, CLAUDE.local.md or
 *  AGENTS.md at any depth. */
export function isInstructionPath(path: string): boolean {
  const parts = path.toLowerCase().split('/')
  const base = parts.at(-1) ?? ''
  return parts.includes('.claude') || base === 'claude.md' || base === 'claude.local.md' || base === 'agents.md'
}

export type RepoFile = { path: string; mode: string; type: 'blob' | 'commit'; sha: string }

/** The instruction paths that differ from the starter's (sorted, at most 10), or [] when they match. */
export function instructionDrift(repo: readonly RepoFile[], starter: ReadonlyMap<string, string>): string[] {
  const want = new Map([...starter].filter(([p]) => isInstructionPath(p)).map(([p, sha]) => [p.toLowerCase(), { p, sha }]))
  const out = new Set<string>()
  const seen = new Set<string>()
  for (const f of repo) {
    if (!isInstructionPath(f.path)) continue
    const k = f.path.toLowerCase()
    const w = want.get(k)
    if (!w || w.p !== f.path || f.type !== 'blob' || f.mode !== '100644' || f.sha !== w.sha || seen.has(k)) out.add(f.path)
    seen.add(k)
  }
  for (const [k, w] of want) if (!seen.has(k)) out.add(w.p)
  return [...out].sort().slice(0, 10)
}
