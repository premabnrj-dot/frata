#!/usr/bin/env node
// =============================================================================
// FILE: scripts/check-capabilities.mjs — `node scripts/check-capabilities.mjs`
//
// Fails: a Builder door, actor, query or role check outside the files ADR-0015 allows (scripts/builder-doors.json).
//
// ADR-0015 guardrails that a grep can hold (T1c, plan docs/plans/2026-11-15-t1c-builders.md § Tasks 5). A partner's
// Builder never sees orders, shoppers or costs; these keep the code shaped so it can't:
//   doors      requireCapability( only in the files of scripts/builder-doors.json (and its own module, tests)
//   actor      the Actor's maker (builderActor) only in require-capability.ts; withActor only in builder queries; navOf
//              only in the Builder's shell; currentStore only in the access modules; the one unwrap (previewTenantOf) only in
//              the console preview page; @/lib/db/actor imported only by the door, builder queries, doors and _builder files
//   builder    a file under a _builder/ folder imports (types aside) from @/lib/queries only builder, from @/lib/db only actor
//   asserts    every export of src/lib/queries/builder.ts opens its transaction through withActor( (which asserts the
//              capability first)
//   role-list  an array naming 'builder' beside a member role, outside roles.ts (and team.ts: the PARTNER's roles)
//   set-role   SET ROLE, RESET ROLE or set_config('role' in src (a Builder connects as its own login, never switches)
//   role-eq    a member-role === / !== outside the files frozen in ROLE_EQ (a ratchet: a new one is a capability)
//   preview    the store preview's data imports are the shopper read modules (it runs as frata_app for a Builder)
// Comment lines are skipped, so this header never trips the gate.
// =============================================================================
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()
const DOORS = new Set(JSON.parse(readFileSync(join(ROOT, 'scripts/builder-doors.json'), 'utf8')).files)
/** Files that compared a member role by hand when T1c arrived (2026-11-15). Admin's compare staff roles. */
const ROLE_EQ = new Set([
  'src/app/(admin)/admin/merchants/[id]/page.tsx', 'src/app/(admin)/admin/merchants/[id]/support/page.tsx', 'src/app/(admin)/admin/partners/page.tsx',
  'src/app/(admin)/admin/plans/page.tsx', 'src/app/(admin)/admin/staff/page.tsx', 'src/app/(console)/console/apps/delivery_zones/page.tsx',
  'src/app/(console)/console/apps/gst/page.tsx', 'src/app/(console)/console/settings/notifications/page.tsx', 'src/app/(console)/console/settings/page.tsx',
  'src/app/(console)/console/settings/people/page.tsx', 'src/app/(partner)/partner/(workspace)/team/page.tsx', 'src/app/choose/page.tsx',
  'src/app/start/page.tsx', 'src/components/passkeys/partner-gate.tsx', 'src/domains/communication/roles.ts', 'src/lib/admin/merchants.ts',
  'src/lib/admin/partner-passkeys.ts', 'src/lib/db/platform.ts', 'src/lib/email/notice-sender.ts', 'src/domains/tenancy/roles.ts',
  'src/app/(console)/console/layout.tsx', 'src/app/(console)/console/apps/true_profit/page.tsx', 'src/lib/queries/settings.ts',
])
/** The store preview runs as frata_app for a Builder (owner 2026-11-15, question 5): its data imports are pinned to the
 *  shopper read modules, so a new import there (lanes A and B change this path) is a decision, not a drift. */
// + V3b K7: Studio's preview admits a Builder through requireStudio and runs the same shopper read path with Studio's store.
const PREVIEW_FILES = ['src/app/(console)/console/preview/[[...path]]/page.tsx', 'src/components/storefront/preview-body.tsx', 'src/app/(lookpreview)/console/studio-preview/[[...path]]/page.tsx']
// '@/lib/queries/content' (lane B, V1): previewContent reads site_content only — the bars, menus and Contact line
// shoppers see; no shopper, order or cost column.
// '@/lib/queries/shop-look' (S7a·13, the plan's security review as sign-off): the shop's look block moved out of
// storefront.ts; previewLook reads the live look's revision body and the platform's withdrawn versions only — no
// shopper, order or cost column. The pinned files import only the named previewLook from it (checked below), and
// check:tenant 6d keeps revalidateTag out of the module. (refreshThemeVersions stays in storefront.ts, which is itself
// admitted above, so a purge is as reachable from a preview as it was before; this pin does not claim otherwise.)
const PREVIEW_DATA = new Set(['@/lib/queries/storefront', '@/lib/queries/shop-look', '@/lib/queries/pages', '@/lib/queries/content', '@/lib/queries/videos', '@/lib/themes/manifests', '@/lib/themes/page-look', '@/lib/themes/sample', '@/lib/auth/require-capability', '@/lib/db/actor', '@/lib/studio/with-studio'])
const ACTOR_IMPORTERS = new Set(['src/lib/auth/require-capability.ts', 'src/lib/queries/builder.ts', 'src/lib/studio/as-turn.ts', 'src/lib/studio/advance.ts', 'src/lib/studio/with-studio.ts', ...DOORS])

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) { if (name !== 'node_modules' && name !== '__tests__') walk(p, out) }
    else if (/\.(ts|tsx|mjs)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
  }
  return out
}
const code = (text) => text.split('\n').map((l) => (/^\s*(\/\/|\*|\/\*)/.test(l) ? '' : l.replace(/\s\/\/.*$/, ''))).join('\n')

const failures = []
for (const abs of walk(join(ROOT, 'src'))) {
  const file = relative(ROOT, abs).split('\\').join('/')
  const text = code(readFileSync(abs, 'utf8'))
  const builderFile = file.includes('/_builder/')
  if (/\brequireCapability\(/.test(text) && !DOORS.has(file) && file !== 'src/lib/auth/require-capability.ts') {
    failures.push(`${file}  doors: requireCapability( outside scripts/builder-doors.json — a new Builder door is a plan change, and the e2e sweep reads that list`)
  }
  // ADR-0020 point 4: Studio's asTurn is the second sanctioned Actor maker (a turn's reads run as frata_builder).
  if (/\bbuilderActor\(/.test(text) && !['src/lib/db/actor.ts', 'src/lib/auth/require-capability.ts', 'src/lib/studio/as-turn.ts'].includes(file)) failures.push(`${file}  actor: builderActor( outside require-capability.ts and Studio's asTurn`)
  if (/\bwithBuilderScope\(/.test(text) && !['src/lib/db/actor.ts', 'src/lib/studio/advance.ts'].includes(file)) failures.push(`${file}  actor: withBuilderScope( outside Studio's advance`)
  if (/\bwithActor\(/.test(text) && !['src/lib/db/actor.ts', 'src/lib/queries/builder.ts'].includes(file)) failures.push(`${file}  actor: withActor( outside src/lib/queries/builder.ts — its callback holds the shop id`)
  if (/\bnavOf\(/.test(text) && !['src/lib/auth/require-capability.ts', 'src/app/(console)/console/_builder/shell.tsx'].includes(file)) failures.push(`${file}  actor: navOf( outside the Builder's shell — it holds the person's shop ids`)
  if (/\bcurrentStore\(/.test(text) && !['src/lib/auth/require-member.ts', 'src/lib/auth/require-capability.ts', 'src/app/choose/actions.ts', 'src/app/api/console/tenant/route.ts'].includes(file)) failures.push(`${file}  actor: currentStore( outside the access modules, the switch and the tenant check`)
  // V3b K7 (tenancy and security reviews 2026-11-29): StudioOk.tenantId is a Builder's shop id too, so it reaches the app's
  // login only where named: Studio's own key, its advance and its door (and the previews pinned above).
  if (/\b(withTenant|brandPage|shopBrand\w*|withTenantSnapshot)\(\s*auth\.tenantId/.test(text) && !['src/lib/studio/sessions.ts', 'src/lib/studio/with-studio.ts'].includes(file))
    failures.push(`${file}  studio: auth.tenantId handed to the app's login outside Studio's sessions and door (a Builder's shop id)`)
  // V3b K7: Studio's Builder transaction and its store, in Studio's door only.
  if (/\b(withStudioActor|studioTenantOf)\(/.test(text) && !['src/lib/db/actor.ts', 'src/lib/studio/with-studio.ts'].includes(file)) failures.push(`${file}  actor: withStudioActor( or studioTenantOf( outside Studio's door`)
  if (/\bpreviewTenantOf\(/.test(text) && !['src/lib/db/actor.ts', 'src/app/(console)/console/preview/[[...path]]/page.tsx'].includes(file)) failures.push(`${file}  actor: previewTenantOf( outside the console preview page`)
  if (/from\s+['"]@\/lib\/db\/actor['"]/.test(text) && !ACTOR_IMPORTERS.has(file) && !builderFile) failures.push(`${file}  actor: imports @/lib/db/actor`)
  if (builderFile) {
    for (const m of text.matchAll(/^import\s+(type\s+)?[\s\S]*?from\s+['"]([^'"]+)['"]/gm)) {
      const from = m[2]
      if (m[1] || !/^@\/lib\/(queries|db)\//.test(from)) continue
      if (from !== '@/lib/queries/builder' && from !== '@/lib/db/actor') failures.push(`${file}  builder: a Builder file imports ${from} (only @/lib/queries/builder and the Actor's type)`)
    }
  }
  if (PREVIEW_FILES.includes(file)) {
    for (const m of text.matchAll(/^import\s+(type\s+)?[\s\S]*?from\s+['"](@\/lib\/[^'"]+)['"]/gm)) {
      if (!m[1] && !PREVIEW_DATA.has(m[2])) failures.push(`${file}  preview: imports ${m[2]} — a Builder sees this page as frata_app; read only through the shopper read modules`)
      // shop-look also exports previewRevision (drafts, for the member's own theme preview): a pinned file takes previewLook only.
      if (!m[1] && m[2] === '@/lib/queries/shop-look' && !/^import\s*\{\s*previewLook\s*\}\s*from/.test(m[0])) failures.push(`${file}  preview: imports more than the named previewLook from @/lib/queries/shop-look (previewRevision reads drafts)`)
    }
  }
  if (file === 'src/lib/queries/builder.ts') {
    for (const m of text.matchAll(/export (?:async )?function (\w+)[^{]*\{([\s\S]*?)\n\}/g)) {
      if (!/\bwithActor\(/.test(m[2])) failures.push(`${file}  asserts: ${m[1]} does not open its transaction through withActor(`)
    }
  }
  if (!['src/domains/tenancy/roles.ts', 'src/domains/partners/team.ts'].includes(file) && /\[[^\]\n]*'(owner|admin|staff|accountant)'[^\]\n]*'builder'[^\]\n]*\]/.test(text)) {
    failures.push(`${file}  role-list: a list naming 'builder' beside a member role — say it once in CAPABILITIES (roles.ts)`)
  }
  if (/\b(set|reset)\s+role\b|set_config\(\s*'role'/i.test(text)) failures.push(`${file}  set-role: a Builder connects as frata_builder; nothing in src switches role`)
  if (/\.role\s*[!=]==\s*'(owner|admin|staff|partner|accountant|builder)'/.test(text) && !ROLE_EQ.has(file)) {
    failures.push(`${file}  role-eq: a member role compared by hand — ask holds(role, capability) (roles.ts)`)
  }
}
if (failures.length) { console.error(failures.join('\n') + `\ncheck:capabilities — ${failures.length} problem(s). See docs/decisions/0015-capabilities-and-the-builder-role.md.`); process.exit(1) }
console.log('check:capabilities — clean')
