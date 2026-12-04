#!/usr/bin/env node
// Fails: a server action file or route handler that reaches no auth check (per exported action, comments ignored), and is not an entry point named below with the credential it checks; a public entry point that exports more than its EXACT_EXPORTS; a route that calls shopBody( (no limit of its own) without withinLimits(; a console, look-editor or look-preview page that does not call requireMember itself.
//
// ⚠️ WHY. A server action is a public POST endpoint whether or not any page
// imports it, and a page's sign-in check does not cover the actions on it
// (Next.js, "Data Security"). Every 'use server' file and every route.ts must
// either call one of the chokepoints below — which check who is calling — or
// be listed in ENTRY_POINTS with the credential it checks itself (a cron
// bearer, a webhook signature, a one-time token), which must appear in it.
// From Ekatan's performance and security baseline.
//
// Ownership (may THIS caller touch THIS row) is not something a grep can
// see; the design review asks it (ekatan3d-planning, "Security").

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openApiRoutes } from './lib/api-versions.mjs'

/** Functions that establish who is calling, and refuse who may not. */
// shopRequest (src/lib/http/shop-api.ts) is requireShop plus a Zod body and a per-shop limit, for /api/shop/*; shopBody
// is requireShop and the body, its route counting its limits in one statement (placing an order, speed 2·5).
// moduleGate (src/lib/auth/as-module.ts) is requireMember plus the module's on/off check, for reads and non-writing actions.
// requireEk (src/lib/ekcode/require-ek.ts) is EkCode's host check: Host = EKCODE_HOST, same-origin JSON POSTs, a per-network limit.
// requireCapability (T1c): requireMember's store choice answered by capability; a Builder's only way in. currentStore: that
// store choice itself (the switch and the tenant check; check:capabilities pins its callers
// holds which files may call it).
// apiRequest (src/lib/storefront-api/request.ts) is the Storefront API's door: the shop from a key's definer row (ADR-0018).
// requireStudio (src/lib/studio/with-studio.ts) is Studio's door: requireStaff and requirePartner for one person on one
// browser session, requireMember(['partner']) on the switcher's store, never a support visit (ADR-0020).
// saveBrand, decideBrand, undoBrand (src/lib/content/save.ts, one-address P1·3): the brand record's one writer, and
// saveCheckout, undoCheckout beside them (the checkout design's, one-address P2·6); each asks
// requireMember and writes through asMember itself, so an action that calls one is behind both.
const CHOKEPOINTS = ['saveBrand', 'decideBrand', 'undoBrand', 'saveCheckout', 'undoCheckout', 'requireMember', 'requireCapability', 'currentStore', 'requireStaff', 'asMember', 'requireUser', 'requirePartner', 'asModule', 'moduleGate', 'requireShop', 'shopRequest', 'shopBody', 'requireEk', 'apiRequest', 'requireStudio']

/** Entry points that check their own credential: file → [what it is, a token that must appear in it]. */
const ENTRY_POINTS = {
  'src/app/login/actions.ts': ['sign-in: emails a link and code to the address given (rate limited); the code proves the inbox', 'verifyOtp('],
  'src/app/auth/callback/route.ts': ['sign-in: trades the one-time code for a session', 'exchangeCodeForSession('],
  'src/app/auth/confirm/actions.ts': ['sign-in: the email\'s one-time token hash, exchanged only when the person presses Sign in', 'verifyOtp('],
  'src/app/api/cron/outbox/route.ts': ['Vercel Cron', 'isCronRequest('],
  'src/app/api/cron/domains/route.ts': ['Vercel Cron', 'isCronRequest('],
  'src/app/api/webhooks/ses/route.ts': ['Amazon SES events through SNS, signed by AWS, our topic only (ADR-0011)', 'verifySns('],
  'src/app/api/auth/send-email/route.ts': ['Supabase Send Email Hook, Standard Webhooks signature (ADR-0011)', 'hookSigned('],
  'src/app/api/cron/drain/route.ts': ['Vercel Cron, every 5 minutes (email plan)', 'isCronRequest('],
  'src/app/api/cron/infra/route.ts': ['Vercel Cron', 'isCronRequest('],
  'src/app/api/cron/studio/route.ts': ['Vercel Cron, every minute (Studio V3a: ids only from app_studio_due)', 'isCronRequest('],
  'src/app/api/cron/credits/route.ts': ['Vercel Cron, hourly (Studio credits, C1)', 'isCronRequest('],
  'src/app/api/webhooks/whatsapp/route.ts': ['Meta webhook: HMAC of the raw body with Frrata\'s app secret; each item routed by its own id through a definer', 'verifyMetaSignature('],
  'src/app/api/webhooks/ekcode/route.ts': ['Meta webhook for EkCode\'s number: HMAC of the raw body with EkCode\'s app secret; only its own number\'s statuses, through a definer', 'verifyMetaSignature('],
  'src/app/api/webhooks/razorpay/[key]/route.ts': ['Razorpay webhook: HMAC of the raw body with the shop\'s own secret, found by our key', 'verifyRazorpaySignature('],
  'src/app/api/webhooks/mux/route.ts': ['Mux webhook: HMAC of `t.body` with Frrata\'s webhook secret (current or previous), 5-minute window; each event routed by our video id and its upload id through a definer', 'verifyMuxSignature('],
  'src/app/api/webhooks/github/route.ts': ['GitHub webhook (the Frrata fleet App, V2a 1·8): HMAC of the raw body with the App\'s webhook secret; deployment_status and Vercel\'s repository_dispatch only, FrrataGit only; stored through the definer that pins it and finds the store by its open site', 'verifyGitHubSignature('],
  'src/app/api/webhooks/billing/route.ts': ['Frrata\'s own billing webhook: HMAC of the raw body with Frrata\'s billing secret (current or previous)', 'webhookSigned('],
  // A2·2: the visit beacon's ingest, public by design; the shop from the host (requireShop inside ingest), headers and
  // caps before the lookup, off until ANALYTICS_INGEST_ON (src/lib/analytics/ingest.ts).
  'src/app/api/shop/e/route.ts': ['the visit beacon: public, the shop from the host via requireShop', 'ingest('],
  // Public, read-only, cached per shop: the shop comes from the host the middleware wrote (shopFor checks its shape).
  'src/app/s/[host]/sitemap.xml/route.ts': ['a shop\'s sitemap: public, read-only', 'shopForRoute('],
  'src/app/s/[host]/robots.txt/route.ts': ['a shop\'s robots.txt: public, read-only', 'shopForRoute('],
  // The Storefront API's published description (V1 SA1), one a version (S5a·5: the versions from versions.ts, never a
  // literal; a parse that finds none fails): no key, no shop data, generated from the closed schemas.
  ...Object.fromEntries(openApiRoutes().map((f) => [f, ['the Storefront API description: public, read-only, no shop', 'openApi(']])),
  'src/app/api-docs/llms.txt/route.ts': ['the Storefront API docs for agents (SA1b D·9): public, static, no shop', 'llmsTxt('],
  'src/app/s/[host]/og/[...card]/route.ts': ['a shop\'s share card: public, read-only, canonical ids looked up inside the host\'s shop', 'shopForRoute('],
  // G·3 (Studio plan; ADR-0018's build-key amendment): the CLI's device sign-in. Start reads no shop and answers the same
  // for any store name; poll's credential is the device secret, whose sign-in a signed-in person confirmed with a passkey.
  'src/app/api/dev/device/start/route.ts': ['a developer CLI starts a device sign-in: no shop read, limited per network', 'startDeviceSignIn('],
  'src/app/api/dev/device/poll/route.ts': ['a developer CLI polls with its device secret: a build key once its person confirmed', 'pollDeviceSignIn('],
  // O1·7: sign-up's address check before sign-in. Reads no tenant; limited per network, per IPv6 /48 and globally.
  'src/app/start/check-address-open.ts': ['sign-up: is an address free, before sign-in; public by nature, limited per network and globally, failing closed', 'LIMITS.addressOpenAll'],
}

/** An entry point that is public by nature holds exactly these exports: a second one would be a second public door
 *  behind the same listing (security review of O1, 2026-11-23). */
export const EXACT_EXPORTS = {
  'src/app/start/check-address-open.ts': ['checkAddressOpen'],
}

/** Every name a module exports (functions, consts, re-exports), comments out. */
export function exportedNames(text) {
  const src = code(text)
  const names = new Set()
  for (const m of src.matchAll(/^\s*export\s+(?:async\s+)?(?:function\*?|const|let|var|class|type|interface|enum)\s+(\w+)/gm)) names.add(m[1])
  if (/^\s*export\s+default\b/m.test(src)) names.add('default')
  for (const m of src.matchAll(/^\s*export\s*(?:type\s*)?\{([^}]*)\}/gm)) for (const n of m[1].split(',')) { const x = n.trim().split(/\s+as\s+/).pop(); if (x) names.add(x) }
  for (const m of src.matchAll(/^\s*export\s*\*/gm)) names.add(`* (${m.index})`)
  return [...names]
}

/** A file in EXACT_EXPORTS that exports anything else, or lacks one it must export. */
export function exactExportProblems(file, text, exact = EXACT_EXPORTS) {
  const want = exact[file]
  if (!want) return []
  const got = exportedNames(text)
  const extra = got.filter((n) => !want.includes(n)), missing = want.filter((n) => !got.includes(n))
  return [...extra.map((n) => `${file}  exports ${n}, but a public entry point holds exactly ${want.join(', ')} — move it to another file`),
    ...missing.map((n) => `${file}  no longer exports ${n} — update EXACT_EXPORTS`)]
}

/** Whole-form saves: each names the store its page was drawn for (security review 2026-11-29 M3, 2026-11-30 MED-1: a
 *  page the browser kept can be another store's, or an ended support visit's, while the cookie picks another). Each takes
 *  `store: string` FIRST, so TypeScript makes every caller send it, and hands it on (asMember's `what.store`, the content
 *  write's, saveBrand's or saveCheckout's), which refuses a mismatch. A new whole-form save joins this list. */
export const WHOLE_FORMS = {
  'src/app/(console)/console/settings/actions.ts': ['saveSection', 'savePolicyText', 'savePolicyPages', 'saveShipCosts', 'setDocLogo', 'setShopLogo'],
  'src/app/(console)/console/settings/online-payments/actions.ts': ['connectRazorpay', 'disconnectRazorpay'],
  'src/app/(console)/console/products/actions.ts': ['saveProduct'],
  'src/app/(console)/console/brand/actions.ts': ['saveBrandAction', 'saveCheckoutAction'],
  'src/app/(console)/console/content/actions.ts': ['saveBarAction', 'saveMenuAction', 'saveContactAction', 'addPageAction', 'savePageAction', 'saveFaqAction'],
}

/** A listed whole-form save that does not take `store: string` first, or never hands it on. */
export function wholeFormProblems(file, text, names = WHOLE_FORMS[file] ?? []) {
  const src = code(text)
  const out = []
  for (const name of names) {
    const at = src.search(new RegExp(`export async function ${name}\\(`))
    if (at < 0) { out.push(`${file}  ${name} is gone: take it out of WHOLE_FORMS (scripts/check-actions.mjs), or put it back`); continue }
    const next = src.indexOf('\nexport ', at + 1)
    const fn = src.slice(at, next < 0 ? src.length : next)
    const params = fn.slice(fn.indexOf('(') + 1)
    if (!/^\s*store: string\s*[,)]/.test(params)) out.push(`${file}  ${name} must take \`store: string\` first: the store its page was drawn for (asMember refuses a mismatch)`)
    // Handed on as an argument or a field: `(store,` `, store)` `{ …, store }` (the parameter itself is `store:`; a word in a
    // string, "the store’s owner", is neither).
    else if (!/[(,{]\s*store\s*[,)}]/.test(fn)) out.push(`${file}  ${name} takes \`store\` but never hands it on (asMember's what.store, write({ … store }), saveBrand/saveCheckout)`)
  }
  return out
}

const walk = dir => readdirSync(dir).flatMap(n => {
  const p = join(dir, n).replaceAll('\\', '/')
  return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(p) && !p.includes('/__tests__/') ? [p] : []
})

/** The file without its comments, so a chokepoint named only in a comment guards nothing (security review S7). */
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => (/^\s*\/\//.test(l) ? '' : l.replace(/\s\/\/.*$/, ''))).join('\n')
const guards = (body) => CHOKEPOINTS.some(c => new RegExp(`\\b${c}\\(`).test(body))
/** Each top-level function in a file: name → body (to the next top-level declaration). */
function functionsOf(src) {
  const out = new Map()
  const re = /^(export\s+)?(?:async\s+)?function\s+(\w+)|^(export\s+)?const\s+(\w+)\s*=\s*(?:cache\()?async/gm
  const hits = [...src.matchAll(re)]
  hits.forEach((m, i) => out.set(m[2] ?? m[4], { exported: !!(m[1] ?? m[3]), body: src.slice(m.index, hits[i + 1]?.index ?? src.length) }))
  return out
}
/**
 * An exported action is guarded when its body calls a chokepoint, or calls a function in the same file that is
 * guarded (followed through the file: a bulk action calls the single one, which calls the shared runner).
 */
function unguardedExports(src) {
  const fns = functionsOf(src)
  const ok = new Set([...fns].filter(([, f]) => guards(f.body)).map(([n]) => n))
  for (let grew = true; grew;) {
    grew = false
    for (const [n, f] of fns) if (!ok.has(n) && [...ok].some((h) => new RegExp(`\\b${h}\\(`).test(f.body))) { ok.add(n); grew = true }
  }
  return [...fns].filter(([n, f]) => f.exported && !ok.has(n)).map(([n]) => n)
}

function main() {
const failures = []
const seen = new Set()
for (const file of walk('src')) {
  const raw = readFileSync(file, 'utf8')
  const isAction = /^\s*['"]use server['"]/.test(raw)
  const text = code(raw)
  const isRoute = /\/route\.ts$/.test(file) && file.startsWith('src/app/')
  if (!isAction && !isRoute) continue
  const entry = ENTRY_POINTS[file]
  if (entry) {
    seen.add(file)
    if (!text.includes(entry[1])) failures.push(`${file}  listed as "${entry[0]}" but no longer contains \`${entry[1]}\` — re-check how it is protected`)
    failures.push(...exactExportProblems(file, raw))
    continue
  }
  // shopBody counts no limit itself: its route counts them, in one statement (security review of speed 2·5, L2).
  if (/\bshopBody\(/.test(text) && !/\bwithinLimits\(/.test(text)) failures.push(`${file}  calls shopBody( but counts no limit — call withinLimits( with its network's buckets (shop-api networkCounts), or use shopRequest(`)
  if (!guards(text)) {
    failures.push(`${file}  ${isAction ? 'server actions' : 'route handler'} with no auth check — call ${CHOKEPOINTS.join(' / ')}, or list it in scripts/check-actions.mjs with the credential it checks`)
  } else if (isAction) {
    // Per export: one guarded action does not cover its unguarded siblings (security review S7).
    for (const name of unguardedExports(text)) failures.push(`${file}  exported action ${name}() reaches no auth check of its own`)
  }
}
// An Admin page is guarded by its own requireStaff (layouts guard nothing below).
for (const file of existsSync('src/app/(admin)') ? walk('src/app/(admin)') : []) {
  if (!file.endsWith('/page.tsx')) continue
  if (!/\brequireStaff\(/.test(readFileSync(file, 'utf8'))) {
    failures.push(`${file}  Admin page that does not call requireStaff( itself`)
  }
}
// A partner workspace page is guarded by its own requirePartner (the layout guards nothing below). The partner sign-in
// page is the one page before it: it signs nobody in by itself (src/app/login/actions.ts is its entry point).
const PARTNER_PUBLIC = ['src/app/(partner)/partner/sign-in/page.tsx']
for (const file of existsSync('src/app/(partner)') ? walk('src/app/(partner)') : []) {
  if (!file.endsWith('/page.tsx') || PARTNER_PUBLIC.includes(file)) continue
  if (!/\brequirePartner\(/.test(readFileSync(file, 'utf8'))) {
    failures.push(`${file}  partner page that does not call requirePartner( itself`)
  }
}
// The brand record's writer is trusted as a chokepoint above only while it asks who is calling and writes through
// asMember itself (one-address P1·3).
{
  // Code only (comments out), and each exported function: through write(), which asks requireMember and asMember.
  const save = readFileSync('src/lib/content/save.ts', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const write = /async function write\([\s\S]*?\n\}/.exec(save)?.[0] ?? ''
  if (!/\brequireMember\(/.test(write) || !/\basMember\(/.test(write)) failures.push('src/lib/content/save.ts  write() must call requireMember( and asMember( (saveBrand, decideBrand and undoBrand are trusted as chokepoints through it)')
  for (const m of save.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g)) {
    if (!/\breturn write\(/.test(m[2])) failures.push(`src/lib/content/save.ts  ${m[1]} must return write(…): only then is it a chokepoint`)
  }
}
// Every console write goes through asMember, which audits support visits in the same transaction.
for (const file of walk('src/app/(console)')) {
  const text = readFileSync(file, 'utf8')
  // saveBrand, decideBrand and undoBrand write through asMember inside src/lib/content/save.ts (one-address P1·3).
  if (/^\s*['"]use server['"]/m.test(text) && !/\b(asMember|asModule|saveBrand|decideBrand|undoBrand|saveCheckout|undoCheckout)\(/.test(text)) {
    failures.push(`${file}  console server actions must use asMember( or asModule( (support visits are audited there)`)
  }
}

// Every whole-form save names its page's store (WHOLE_FORMS above).
for (const file of Object.keys(WHOLE_FORMS)) {
  if (!existsSync(file)) { failures.push(`scripts/check-actions.mjs  WHOLE_FORMS lists ${file}, which is gone`); continue }
  failures.push(...wholeFormProblems(file, readFileSync(file, 'utf8')))
}

// A console page is guarded by its OWN check: Next renders the layout and the
// page in parallel, so the layout's requireMember protects nothing below it.
// requireStudio counts: it calls requireMember(['partner']) itself (Studio's store-only preview, 2026-11-23).
for (const file of ['src/app/(console)', 'src/app/(lookeditor)', 'src/app/(lookpreview)'].flatMap((d) => (existsSync(d) ? walk(d) : []))) {
  if (!file.endsWith('/page.tsx')) continue
  if (!/\brequire(Member|Capability|Studio)\(/.test(code(readFileSync(file, 'utf8')))) {
    failures.push(`${file}  console page that does not call requireMember(, requireCapability( or requireStudio( itself — the layout's check does not cover it`)
  }
}

for (const file of Object.keys(ENTRY_POINTS)) {
  if (!seen.has(file)) failures.push(`scripts/check-actions.mjs  lists ${file}, which is gone or is no longer an entry point`)
}

if (failures.length) {
  for (const f of failures) console.error(f)
  console.error(`check:actions — ${failures.length} problem(s)`)
  process.exit(1)
}
console.log('check:actions — clean')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
