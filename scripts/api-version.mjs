#!/usr/bin/env node
// =============================================================================
// FILE: scripts/api-version.mjs — A NEW STOREFRONT API VERSION'S ROUTES, MADE FROM ITS PREDECESSOR AND KEPT EQUAL
// (S5a·5; frata-storefront-api rule 6).
//
// Fails (--check, in `npm run gates`): a version's route tree that differs from its predecessor's (the version before
// it in API_VERSIONS, src/domains/storefront-api/versions.ts) by anything but the version literal (2026-12, and its
// map's name, RESOURCES_2026_12: each version's routes read their own dated map in src/lib/storefront-api/resources.ts),
// a predecessor tree with no route files, or a route file only the new version has that is not one of the files it
// adds (OWN below: the exact paths, so a stray preview/<resource> is never let through).
//
// ⚠️ WHY: a dated version answers everything its predecessor answers (released-api.test.ts holds the shapes); its ~41
// route files are the same house shape with one literal changed, and a hand edit in one tree would make the two
// versions serve differently without any schema changing. Copy, never hand-write:
//   node scripts/api-version.mjs 2027-01 --from 2026-12    writes the new tree (refuses when it exists)
//   node scripts/api-version.mjs --check                   every version against its predecessor
// =============================================================================
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { apiVersions } from './lib/api-versions.mjs'

export const ROUTES = 'src/app/api/storefront'
/** The route files a version adds over its predecessor, exactly (relative to its tree): only these exist in it alone. */
export const OWN = { '2027-01': ['h/policies/route.ts', 'k/[key]/policies/route.ts', 't/[key]/policies/route.ts'] }

const VERSION = /^\d{4}-\d{2}$/

/** Every file under `dir`, as paths relative to it ('/' separated). */
export const filesIn = (dir) => (existsSync(dir) ? readdirSync(dir).flatMap((n) => {
  const p = join(dir, n)
  return statSync(p).isDirectory() ? filesIn(p).map((f) => `${n}/${f}`) : [n]
}) : [])

/** `text` from `from`'s tree as `to`'s: the version literal, and the dated map's name (RESOURCES_2026_12), changed. */
export const asVersion = (text, from, to) => text.replaceAll(from, to).replaceAll(`RESOURCES_${from.replace('-', '_')}`, `RESOURCES_${to.replace('-', '_')}`)

/** The versions in versions.ts, newest last (scripts/lib/api-versions.mjs: throws when it finds none). */
export const versionsIn = (root = '.') => apiVersions(root)

/** Writes `to`'s tree from `from`'s, every literal `from` replaced by `to`. Returns the files written. */
export function copyVersion(root, from, to) {
  if (!VERSION.test(from) || !VERSION.test(to)) throw new Error('api-version: versions look like 2027-01')
  const src = join(root, ROUTES, from), dst = join(root, ROUTES, to)
  if (!existsSync(src)) throw new Error(`api-version: ${relative(root, src)} does not exist`)
  if (existsSync(dst)) throw new Error(`api-version: ${relative(root, dst)} exists already; --check keeps it equal`)
  const files = filesIn(src)
  if (!files.length) throw new Error(`api-version: ${relative(root, src)} has no route files`)
  for (const f of files) {
    mkdirSync(dirname(join(dst, f)), { recursive: true })
    writeFileSync(join(dst, f), asVersion(readFileSync(join(src, f), 'utf8'), from, to))
  }
  return files
}

/** Problems between each version and its predecessor, or [] when every tree is its predecessor's with the literal changed. */
export function checkVersions(root, versions, own = OWN) {
  const out = []
  for (let i = 1; i < versions.length; i++) {
    const from = versions[i - 1], to = versions[i]
    const src = join(root, ROUTES, from), dst = join(root, ROUTES, to)
    const before = filesIn(src), after = new Set(filesIn(dst))
    if (!before.length) { out.push(`${ROUTES}/${from}/  has no route files: ${to} must be made from (and kept equal to) a tree that exists`); continue }
    for (const f of before) {
      if (!after.has(f)) { out.push(`${ROUTES}/${to}/${f}  missing: ${from} serves it (node scripts/api-version.mjs made the tree; copy it again)`); continue }
      if (readFileSync(join(dst, f), 'utf8') !== asVersion(readFileSync(join(src, f), 'utf8'), from, to)) out.push(`${ROUTES}/${to}/${f}  differs from ${from}'s by more than the version literal`)
    }
    const mine = own[to] ?? []
    for (const f of after) if (!before.includes(f) && !mine.includes(f)) out.push(`${ROUTES}/${to}/${f}  only ${to} has it, and it is not a file ${to} adds (OWN in scripts/api-version.mjs)`)
  }
  return out
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  if (args[0] === '--check') {
    const versions = versionsIn('.')
    const problems = checkVersions('.', versions)
    if (problems.length) { console.error(`check:api-version — ${problems.length} problem(s):\n  ${problems.join('\n  ')}`); process.exit(1) }
    console.log(`check:api-version — clean (${versions.join(', ')}: each tree its predecessor's with the version changed)`)
  } else if (args.length === 3 && args[1] === '--from') {
    const files = copyVersion('.', args[2], args[0])
    console.log(`api-version — wrote ${files.length} files under ${ROUTES}/${args[0]}/ from ${args[2]}`)
  } else {
    console.error('usage: node scripts/api-version.mjs <new> --from <old> | --check')
    process.exit(2)
  }
}
