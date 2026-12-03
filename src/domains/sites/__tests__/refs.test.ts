import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FILE_MODE, STUDIO_BRANCH_SQL, isReadableBranch, isStudioBranch, treePathOk } from '../refs'
import { sessionBranch } from '../state'

// What Frrata's server may name in a site repository (plan 2026-11-24 V2a 1·5; security rules 4 and 7): it moves only
// `studio/<session>` branches, never `main`; it reads `main` (the starter the first push grows from) and `studio/*`; a
// tree path is a plain relative path inside the repository; every file is a plain blob (100644).

describe('the branches Frrata moves', () => {
  it('a session\'s branch is one', () => {
    expect(isStudioBranch(sessionBranch('0b6b5c8e-1d2f-4a3b-9c8d-7e6f5a4b3c2d'))).toBe(true)
  })

  it.each(['studio/abc', 'studio/0b6b5c8e-1d2f-4a3b-9c8d-7e6f5a4b3c2d', 'studio/' + 'a'.repeat(64)])('moves %s', (b) => {
    expect(isStudioBranch(b)).toBe(true)
  })

  it.each([
    'main', 'master', 'refs/heads/main', 'heads/studio/abc', 'studio', 'studio/', 'studio/a/b', 'studio/../main', 'studio/A',
    'studio/a b', 'studio/a.lock', 'studio/' + 'a'.repeat(65), 'Studio/abc', ' studio/abc', 'studio/abc\n', 'studio/abc/',
    'release/studio/abc', 'studio/é',
  ])('refuses to move %j', (b) => {
    expect(isStudioBranch(b)).toBe(false)
  })

  it('reads main and studio branches only', () => {
    expect(isReadableBranch('main')).toBe(true)
    expect(isReadableBranch('studio/abc')).toBe(true)
    for (const b of ['master', 'gh-pages', 'studio/../x', 'refs/heads/main', 'main/x']) expect(isReadableBranch(b)).toBe(false)
  })

  it('the pattern is the same one site_deployments.branch checks (drizzle/0208_sites.sql)', () => {
    const tables = readFileSync(join(process.cwd(), 'drizzle/0208_sites.sql'), 'utf8')
    expect(tables).toContain(`CHECK ("site_deployments"."branch" ~ '${STUDIO_BRANCH_SQL}')`)
  })
})

describe('a tree entry', () => {
  it.each(['app/page.tsx', 'README.md', 'public/logo.svg', 'app/(shop)/[slug]/page.tsx', 'a/.well-known/x', '.gitignore', 'a/.github-x'])('accepts %j', (p) => {
    expect(treePathOk(p)).toBe(true)
  })

  it.each([
    '', '/etc/passwd', 'app/', 'a//b', './a', 'a/./b', '../a', 'a/../../b', '.git/config', 'a/.git/hooks/pre-commit', '.GIT/config',
    'a\\b', 'a\u0000b', 'a\nb', 'a\u007fb', 'x'.repeat(1025), Array.from({ length: 33 }, () => 'a').join('/'),
  ])('refuses %j', (p) => {
    expect(treePathOk(p)).toBe(false)
  })

  it('is a plain file, always (never a symlink, executable, submodule or tree)', () => {
    expect(FILE_MODE).toBe('100644')
  })
})
