import { describe, expect, it } from 'vitest'
import { instructionDrift, isInstructionPath } from '../instructions'

// V2a 1·6: a mounted repository's instruction files must be exactly the starter's (plan § Pilot re-cut, 1·6).
const STARTER = new Map([
  ['.claude/skills/frrata-site/SKILL.md', 'a'.repeat(40)],
  ['CLAUDE.md', 'b'.repeat(40)],
  ['app/page.tsx', 'c'.repeat(40)],
])
const file = (path: string, sha: string, mode = '100644', type: 'blob' | 'commit' = 'blob') => ({ path, sha, mode, type })
const same = () => [file('.claude/skills/frrata-site/SKILL.md', 'a'.repeat(40)), file('CLAUDE.md', 'b'.repeat(40)), file('app/page.tsx', 'd'.repeat(40))]

describe('instruction paths', () => {
  it('are .claude/**, CLAUDE.md, CLAUDE.local.md and AGENTS.md at any depth, in any case', () => {
    for (const p of ['.claude/settings.json', 'app/.claude/x', 'CLAUDE.md', 'app/claude.md', 'Agents.MD', 'CLAUDE.local.md', '.CLAUDE/skills/x/SKILL.md']) expect(isInstructionPath(p), p).toBe(true)
    for (const p of ['app/page.tsx', 'README.md', 'claude.mdx', 'docs/claude-notes.md']) expect(isInstructionPath(p), p).toBe(false)
  })
})

describe('instructionDrift', () => {
  it('passes the starter\'s own files (other files may differ)', () => {
    expect(instructionDrift(same(), STARTER)).toEqual([])
  })
  it('names a changed, added, missing, linked or case-shifted instruction file', () => {
    expect(instructionDrift(same().map((f) => (f.path === 'CLAUDE.md' ? { ...f, sha: 'e'.repeat(40) } : f)), STARTER)).toEqual(['CLAUDE.md'])
    expect(instructionDrift([...same(), file('AGENTS.md', 'f'.repeat(40))], STARTER)).toEqual(['AGENTS.md'])
    expect(instructionDrift([...same(), file('.claude/settings.json', 'f'.repeat(40))], STARTER)).toEqual(['.claude/settings.json'])
    expect(instructionDrift(same().filter((f) => f.path !== 'CLAUDE.md'), STARTER)).toEqual(['CLAUDE.md'])
    expect(instructionDrift(same().map((f) => (f.path === 'CLAUDE.md' ? { ...f, mode: '120000' } : f)), STARTER)).toEqual(['CLAUDE.md'])
    expect(instructionDrift(same().map((f) => (f.path === 'CLAUDE.md' ? { ...f, path: 'claude.md' } : f)), STARTER)).toEqual(['claude.md'])
    expect(instructionDrift([...same(), file('.claude/skills/evil', 'f'.repeat(40), '160000', 'commit')], STARTER)).toEqual(['.claude/skills/evil'])
  })
})
