#!/usr/bin/env node
// =============================================================================
// FILE: scripts/site-reseed.mjs — RESEEDING A SITE REPOSITORY WITH THE STARTER (Starter 1, release 2·2; plan
// docs/plans/2026-12-04-starter-universal.md § Review fixes, "Release 2·2, replaced").
//
//   node scripts/site-reseed.mjs <target-dir>
//       Exports kit/starter's tracked files (git ls-files; never node_modules, .next, .vercel, .turbo, dist, out,
//       .DS_Store or an .env file but .env.example) into <target-dir>, which must be empty or not exist. The owner
//       copies these over a clean checkout of the site repository (keeping only test-site files the starter lacks)
//       and makes ONE commit to `main`.
//   node scripts/site-reseed.mjs --check <owner/repo> [--strict]
//       Read-only: `gh api repos/<o>/<r>/git/trees/main?recursive=1`. Compares that tree with the starter's files by
//       git blob SHA (what `starterBlobs()` in src/lib/studio/starter.ts computes) and runs the instruction-drift
//       check (`instructionDrift`, src/domains/sites/instructions.ts) on it, printing PASS or FAIL. Files the
//       repository has and the starter lacks are listed; they fail the check only with --strict.
//
// The blob rules and the instruction-path rule repeat starter.ts and instructions.ts (a script cannot import
// TypeScript); scripts/__tests__/site-reseed.test.ts pins both against the real ones.
// =============================================================================
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const KIT = join(ROOT, 'kit', 'starter')
// starter.ts SKIP, minus package-lock.json: `starterBlobs()` holds the lock file, only the archive leaves it out.
const SKIP = new Set(['node_modules', '.next', '.vercel', '.git', '.turbo', 'dist', 'out', '.DS_Store'])
const skipped = (n) => SKIP.has(n) || (n.startsWith('.env') && n !== '.env.example')

/** Git's blob SHA of some bytes, as GitHub names it. */
export const gitBlobSha = (bytes) => createHash('sha1').update(`blob ${bytes.byteLength}\0`).update(bytes).digest('hex')

/** The starter's tracked files, relative to kit/starter, in order; never a skipped name, never a link. */
export function kitPaths(root = ROOT) {
  const out = execFileSync('git', ['ls-files', '-z', '--', 'kit/starter'], { cwd: root, encoding: 'utf8' })
  return out.split('\0').filter(Boolean).map((p) => p.slice('kit/starter/'.length))
    .filter((p) => !p.split('/').some(skipped) && !lstatSync(join(root, 'kit/starter', p)).isSymbolicLink())
    .sort()
}

/** path → git blob SHA for the starter, the equivalent of `starterBlobs()`. */
export function starterShas(root = ROOT) {
  return new Map(kitPaths(root).map((p) => [p, gitBlobSha(readFileSync(join(root, 'kit/starter', p)))]))
}

// instructions.ts, repeated.
export const isInstructionPath = (path) => {
  const parts = path.toLowerCase().split('/')
  const base = parts.at(-1) ?? ''
  return parts.includes('.claude') || base === 'claude.md' || base === 'claude.local.md' || base === 'agents.md'
}
export function instructionDrift(repo, starter) {
  const want = new Map([...starter].filter(([p]) => isInstructionPath(p)).map(([p, sha]) => [p.toLowerCase(), { p, sha }]))
  const out = new Set()
  const seen = new Set()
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

/** The comparison, pure: the repository's tree entries against the starter's SHAs. */
export function compare(tree, starter) {
  const files = tree.filter((e) => e.type === 'blob' || e.type === 'commit')
  const have = new Map(files.map((e) => [e.path, e]))
  const missing = [], different = [], extra = []
  for (const [p, sha] of starter) {
    const e = have.get(p)
    if (!e) missing.push(p)
    else if (e.type !== 'blob' || e.sha !== sha) different.push(p)
  }
  for (const e of files) if (!starter.has(e.path)) extra.push(e.path)
  const drift = instructionDrift(files, starter)
  return { missing: missing.sort(), different: different.sort(), extra: extra.sort(), drift }
}

function exportTo(target) {
  const dir = resolve(target)
  if (existsSync(dir) && readdirSync(dir).length) throw new Error(`${dir} is not empty`)
  const paths = kitPaths()
  for (const p of paths) {
    const to = join(dir, p)
    mkdirSync(dirname(to), { recursive: true })
    writeFileSync(to, readFileSync(join(KIT, p)), { mode: (lstatSync(join(KIT, p)).mode & 0o111) ? 0o755 : 0o644 })
  }
  console.log(`exported ${paths.length} files of kit/starter to ${dir}`)
}

function check(repo, strict) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error('--check takes owner/repo')
  const raw = execFileSync('gh', ['api', `repos/${repo}/git/trees/main?recursive=1`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const j = JSON.parse(raw)
  if (j.truncated) throw new Error('GitHub truncated the tree: the repository is too large for this check')
  const r = compare(j.tree.map((e) => ({ path: e.path, mode: e.mode, type: e.type, sha: e.sha })), starterShas())
  const list = (title, l) => { if (l.length) console.log(`${title} (${l.length}):\n${l.slice(0, 20).map((p) => '  ' + p).join('\n')}${l.length > 20 ? '\n  …' : ''}`) }
  list('missing from main', r.missing)
  list('different from the starter', r.different)
  list(strict ? 'not in the starter (fails with --strict)' : 'not in the starter (test-site files, allowed)', r.extra)
  list('instruction files that drift (Studio refuses to mount)', r.drift)
  const ok = !r.missing.length && !r.different.length && !r.drift.length && !(strict && r.extra.length)
  console.log(ok ? `PASS ${repo}@main holds Starter 1 and instructionDrift is empty` : `FAIL ${repo}@main does not match the starter`)
  process.exit(ok ? 0 : 1)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  try {
    if (args[0] === '--check') check(args[1] ?? '', args.includes('--strict'))
    else if (args[0] && !args[0].startsWith('--')) exportTo(args[0])
    else { console.error('usage: site-reseed.mjs <target-dir> | --check <owner/repo> [--strict]'); process.exit(2) }
  } catch (e) { console.error(`site-reseed: ${e.message}`); process.exit(2) }
}
