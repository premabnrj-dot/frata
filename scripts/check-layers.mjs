#!/usr/bin/env node
// Fails: a `src/domains/**` file importing React, Next, Drizzle, postgres or the db; a page, layout or browser file importing the db; a bare `getSession(`; a call of the old `app_access_for(` (no session check); CATALOGUE read outside its allowed files.
//
// Two rules that were paragraphs in a skill until they became checks here.
//
//  1. THE LAYER RULE. Nothing in src/domains/** may import React,
//     Next, Drizzle, postgres or the database. The engines are pure so they can be
//     unit-tested without a renderer or a connection — and because importing
//     the db throws on a missing DATABASE_URL, one stray import takes the
//     whole suite down. 
//
//  3. A PAGE COMPOSES; IT DOES NOT QUERY (frata-architecture). No page.tsx,
//     layout.tsx or browser file (`'use client'`, `_components/`, `_hooks/`)
//     imports `@/lib/db` or the schema: reads live in src/lib/queries/, where
//     each is named, server-only and reusable. Ekatan had three pages break this.
//
//  5. A BROWSER'S HALF STAYS ZOD-FREE (page weight 2026-11-23). A domain file a form reads for a cap or a list has a
//     `*-facts.ts` half (and print-cap.ts, says-online.ts, discount-styles.ts, catalogue/readiness.ts): neither it nor anything it imports at
//     run time (type-only imports are erased) may import zod, or zod's 26 kB rides into the page again. The build's own
//     check (check:storefront-build) sees it only after a full build; this one sees it at commit.
//
//  2. getClaims() or getUser(), NEVER getSession(). getSession() reads the
//     auth cookie WITHOUT verifying it, so a forged cookie passes. That is a
//     security difference, not a style one. getClaims() verifies the token's
//     signature; src/lib/auth/session.ts then checks the session is live in
//     the database (app_access_for_v2, speed plan 1·3).
//
// Same two lessons as check-hex.mjs, because this script is the fifth in this
// repo that would otherwise have flagged its own documentation:
//   - paths normalised to forward slashes (a [\/] regex matches nothing on
//     Windows, silently killing every exemption)
//   - comment lines skipped
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/** Bare specifiers a pure engine must never reach for. */
const FORBIDDEN_IN_DOMAINS = [
  { re: /from\s+['"]react['"]/, what: 'react' },
  { re: /from\s+['"]react-dom(?:\/[^'"]*)?['"]/, what: 'react-dom' },
  { re: /from\s+['"]postgres['"]/, what: 'postgres' },
  { re: /from\s+['"]next(?:\/[^'"]*)?['"]/, what: 'next' },
  { re: /from\s+['"]drizzle-orm(?:\/[^'"]*)?['"]/, what: 'drizzle-orm' },
  { re: /from\s+['"]@supabase\/[^'"]+['"]/, what: '@supabase/*' },
  { re: /from\s+['"]sonner['"]/, what: 'sonner' },
  { re: /from\s+['"]@\/lib\/db(?:\/[^'"]*)?['"]/, what: '@/lib/db' },
  { re: /from\s+['"]@\/lib\/supabase(?:\/[^'"]*)?['"]/, what: '@/lib/supabase' },
  { re: /from\s+['"]@\/components(?:\/[^'"]*)?['"]/, what: '@/components' },
  { re: /from\s+['"]@\/app(?:\/[^'"]*)?['"]/, what: '@/app' },
]

/** No domain is exempt. */
const DOMAIN_EXEMPT = []

const SESSION = /\.?\bgetSession\s*\(/
// 3b. THE ACCESS READ CHECKS THE SESSION (speed plan 1·3, security review LOW1): the old definer answered for a user id
//     with no live-session check and is dropped after live (drizzle/0201). Only app_access_for_v2, through accessFor.
const OLD_ACCESS = /\bapp_access_for\s*\(/
// 4. THEME MANIFESTS COME THROUGH A SOURCE (Theme Studio TS0a, ADR-0011). Reading CATALOGUE directly would ignore every
//    theme that isn't code (studio themes, TS2). Allowed: the source itself, the catalogue, Admin (code versions only),
//    tests.
const CATALOGUE_READ = /\bCATALOGUE\b/
const CATALOGUE_OK = ['src/domains/themes/source.ts', 'src/domains/themes/catalogue/', 'src/lib/admin/themes.ts', 'src/app/(admin)/admin/themes/', '__tests__/']

function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

function walk(dir, acc = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) walk(p, acc)
    else if (/\.tsx?$/.test(p)) acc.push(p)
  }
  return acc
}

let failures = 0
const fail = (rel, i, msg) => { console.error(`${rel}:${i + 1}  ${msg}`); failures++ }

const DB_IMPORT = /from\s+['"]@\/lib\/db(?:\/schema)?['"]/
const NOT_A_QUERY_PLACE = /(^|\/)(page|layout)\.tsx$|\/(_components|_hooks|components)\//

for (const file of walk('src')) {
  const rel = relative('.', file).replaceAll('\\', '/')
  const inDomains = rel.startsWith('src/domains/')
                    && !DOMAIN_EXEMPT.some(r => r.test(rel))
  const text = readFileSync(file, 'utf8')
  const composes = !rel.includes('/__tests__/')
                   && (NOT_A_QUERY_PLACE.test(rel) || /^\s*['"]use client['"]/.test(text))

  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (isComment(line)) continue

    if (composes && DB_IMPORT.test(line)) fail(rel, i, 'imports the db — a page or browser file composes; put the read in src/lib/queries/')

    if (inDomains) {
      for (const { re, what } of FORBIDDEN_IN_DOMAINS) {
        if (re.test(line)) fail(rel, i, `domain imports ${what} — engines are pure`)
      }
    }
    if (SESSION.test(line)) fail(rel, i, 'getSession() — use signedInUser() (src/lib/auth/session.ts: getClaims, then the session live in the database)')
    if (OLD_ACCESS.test(line)) fail(rel, i, 'app_access_for( — the old definer skips the live-session check and is dropped (drizzle/0201); accessFor calls app_access_for_v2')
    if (CATALOGUE_READ.test(line) && !CATALOGUE_OK.some((p) => rel.includes(p))) fail(rel, i, 'reads CATALOGUE — read manifests through a ManifestSource (manifestsFor)')
  }
}

// 5. The browser's halves: zod-free all the way down their run-time imports.
const BROWSER_HALF = /^src\/domains\/.+-facts\.ts$|^src\/domains\/(orders\/print-cap|checkout\/says-online|checkout\/discount-styles|catalogue\/readiness|designs\/design-tree)\.ts$/
const RUNTIME_IMPORT = /^\s*(?:import|export)\s+(?!type\b)[^'"]*?from\s+['"]([^'"]+)['"]/gm
const resolveFrom = (from, spec) => {
  const base = spec.startsWith('@/') ? 'src/' + spec.slice(2) : spec.startsWith('.') ? join(from, '..', spec).replaceAll('\\', '/') : null
  if (!base) return spec
  for (const c of [base + '.ts', base + '.tsx', base + '/index.ts', base]) { try { if (statSync(c).isFile()) return c } catch { /* next */ } }
  return null
}
const zodVia = (file, seen = new Set()) => {
  if (seen.has(file)) return null
  seen.add(file)
  const text = readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => !isComment(l)).join('\n')
  for (const m of text.matchAll(RUNTIME_IMPORT)) {
    const to = resolveFrom(file, m[1])
    if (to === 'zod' || to?.startsWith('zod/')) return [file]
    if (to && to.startsWith('src/')) { const via = zodVia(to, seen); if (via) return [file, ...via] }
  }
  return null
}
for (const file of walk('src')) {
  const rel = relative('.', file).replaceAll('\\', '/')
  if (!BROWSER_HALF.test(rel)) continue
  const via = zodVia(rel)
  if (via) fail(rel, 0, `reaches zod at run time (${via.join(' → ')} → zod): a browser's half stays zod-free; import a type with \`import type\`, a value from another *-facts.ts`)
}

if (failures) {
  console.error(
    `\n${failures} layer violation(s).\n` +
    `  src/domains/** is pure: no React, three.js, Next, Drizzle or db. If a\n` +
    `  domain module needs I/O, the design is wrong — move the I/O to a caller.\n` +
    `  getSession() trusts an unverified cookie; the doors use signedInUser() (getClaims + the live session).\n` +
    `  Pages, layouts and browser files read through src/lib/queries/.`,
  )
  process.exit(1)
}
console.log('check:layers — clean')
