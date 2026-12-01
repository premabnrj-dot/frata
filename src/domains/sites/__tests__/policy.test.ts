import { describe, expect, it } from 'vitest'
import { isInstructionPath } from '../instructions'
import { ALLOWED_DIRS, ALLOWED_EXT, allowedPath, cleanPath, planPush, type BaseEntry } from '../policy'

// V2a 1·7: the push's path policy is an ALLOW-list (security review of V2a·1–2, 2026-12-01, constraints for 1·7).
const sha = (c: string) => c.repeat(40).slice(0, 40)
const base: BaseEntry[] = [
  { path: 'app/page.tsx', mode: '100644', type: 'blob', sha: sha('a') },
  { path: 'app/old.tsx', mode: '100644', type: 'blob', sha: sha('b') },
  { path: 'package.json', mode: '100644', type: 'blob', sha: sha('c') },
  { path: 'package-lock.json', mode: '100644', type: 'blob', sha: sha('d') },
  { path: 'next.config.mjs', mode: '100644', type: 'blob', sha: sha('e') },
  { path: 'CLAUDE.md', mode: '100644', type: 'blob', sha: sha('f') },
  { path: 'scripts/check.mjs', mode: '100755', type: 'blob', sha: sha('1') },
]
const starter = new Map([['next.config.mjs', sha('e')], ['package.json', sha('c')]])
const same = () => base.filter((b) => b.path !== 'package-lock.json').map((b) => ({ path: b.path, sha: b.sha }))

describe('allowedPath', () => {
  it('allows the site\'s own code and assets only', () => {
    for (const p of ['app/page.tsx', 'app/products/[handle]/page.tsx', 'components/card.tsx', 'lib/frrata.ts', 'public/logo.svg', 'styles/x.css', 'app/robots.ts', 'app/Page.TSX'])
      expect(allowedPath(p), p).toBe(true)
    for (const p of ['package.json', 'package-lock.json', 'next.config.mjs', 'postcss.config.mjs', 'tailwind.config.ts', 'tsconfig.json', 'vercel.json', 'vercel.ts', 'now.json',
      '.npmrc', '.yarnrc.yml', '.pnpmfile.cjs', 'pnpm-workspace.yaml', '.gitmodules', '.vercelignore', '.env', '.env.local', '.github/workflows/x.yml',
      '.claude/settings.json', 'CLAUDE.md', 'AGENTS.md', 'scripts/check.mjs', 'middleware.ts', 'app/x.js', 'app/x.mjs', 'public/x.html', 'app/.env', 'lib/x.sh',
      'App/x.tsx', 'COMPONENTS/x.tsx', 'Public/logo.svg'])
      expect(allowedPath(p), p).toBe(false)
  })
})

describe('no allowed path is an instruction path (security LOW-2)', () => {
  it('refuses CLAUDE.md, AGENTS.md and .claude/ under every allowed folder, in any case', () => {
    for (const d of ALLOWED_DIRS) for (const f of ['CLAUDE.md', 'claude.md', 'CLAUDE.local.md', 'AGENTS.md', 'x/AGENTS.md', '.claude/skills/x/SKILL.md', '.claude/settings.json', '.Claude/x.md']) {
      const p = d + f
      expect(isInstructionPath(p), p).toBe(true)
      expect(allowedPath(p), p).toBe(false)
    }
  })
  it('every path allowedPath lets through is not an instruction path (each folder × kind)', () => {
    for (const d of ALLOWED_DIRS) for (const e of ALLOWED_EXT) for (const n of ['x', 'claude', 'agents', '.claude/x', 'a/.claude/b', 'CLAUDE', 'AGENTS', 'claude.local']) {
      const p = `${d}${n}${e}`
      if (allowedPath(p)) expect(isInstructionPath(p), p).toBe(false)
    }
  })
  it('planPush refuses a new or changed instruction file as path_policy', () => {
    for (const path of ['app/CLAUDE.md', 'app/.claude/skills/x/SKILL.md', 'components/AGENTS.md', 'lib/claude.local.md'])
      expect(planPush([...same(), { path, sha: sha('9') }], base, starter), path).toMatchObject({ ok: false, code: 'path_policy', path })
  })
})

describe('cleanPath', () => {
  it('drops ./ and refuses what can never be a repository path', () => {
    expect(cleanPath('./app/page.tsx')).toBe('app/page.tsx')
    for (const p of ['/etc/passwd', 'app/../package.json', 'app//x.ts', 'app\\x.ts', 'app/x\u0000.ts', 'app/.git/config', '.GIT/hooks/x', 'app/', ''])
      expect(cleanPath(p), JSON.stringify(p)).toBeNull()
  })
})

describe('planPush', () => {
  it('commits the changed and new allowed files and removes allowed files no longer there; a missing lock file stays', () => {
    const files = same().filter((f) => f.path !== 'app/old.tsx').map((f) => (f.path === 'app/page.tsx' ? { ...f, sha: sha('9') } : f))
    files.push({ path: './components/hero.tsx', sha: sha('8') }, { path: 'node_modules/next/index.js', sha: sha('7') }, { path: '.next/x', sha: sha('7') }, { path: '.git/HEAD', sha: sha('7') })
    expect(planPush(files, base, starter)).toEqual({ ok: true, upsert: ['app/page.tsx', 'components/hero.tsx'], remove: ['app/old.tsx'] })
  })
  it('refuses the whole push for any other change: a workflow, package.json scripts, CLAUDE.md, a lock file, vercel.json', () => {
    for (const [path, s] of [['.github/workflows/x.yml', sha('9')], ['package.json', sha('9')], ['CLAUDE.md', sha('9')], ['package-lock.json', sha('9')], ['vercel.json', sha('9')], ['.npmrc', sha('9')], ['scripts/check.mjs', sha('9')]] as const) {
      const files = [...same().filter((f) => f.path !== path), { path, sha: s }, { path: 'app/page.tsx', sha: sha('9') }]
      expect(planPush(files.filter((f, i, a) => a.findIndex((x) => x.path === f.path) === i), base, starter), path).toMatchObject({ ok: false, code: 'path_policy', path })
    }
  })
  it('build config must be the starter\'s own, whatever the base holds', () => {
    const files = [...same().filter((f) => f.path !== 'next.config.mjs'), { path: 'next.config.mjs', sha: sha('9') }]
    expect(planPush(files, [...base.filter((b) => b.path !== 'next.config.mjs'), { path: 'next.config.mjs', mode: '100644', type: 'blob', sha: sha('9') }], starter))
      .toMatchObject({ ok: false, code: 'build_config', path: 'next.config.mjs' })
    expect(planPush([...same(), { path: 'postcss.config.mjs', sha: sha('9') }], base, starter)).toMatchObject({ ok: false, code: 'build_config' })
  })
  it('refuses case twins, bad paths, nothing changed and an empty archive', () => {
    expect(planPush([...same(), { path: 'App/page.tsx', sha: sha('9') }], base, starter)).toMatchObject({ ok: false, code: 'archive_path' })
    expect(planPush([{ path: 'app/x.ts', sha: sha('9') }, { path: 'APP/X.ts', sha: sha('8') }], base, starter)).toMatchObject({ ok: false, code: 'archive_path' })
    expect(planPush([...same(), { path: '../evil.ts', sha: sha('9') }], base, starter)).toMatchObject({ ok: false, code: 'archive_path' })
    expect(planPush(same(), base, starter)).toEqual({ ok: false, code: 'no_changes' })
    expect(planPush([{ path: 'node_modules/x.js', sha: sha('1') }], base, starter)).toEqual({ ok: false, code: 'archive_empty' })
  })
  it('a base file of another mode with the same bytes is unchanged (the archive\'s modes are never read)', () => {
    expect(planPush([...same(), { path: 'app/new.tsx', sha: sha('2') }], base, starter)).toEqual({ ok: true, upsert: ['app/new.tsx'], remove: [] })
  })
})
