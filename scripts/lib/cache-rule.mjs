// check:tenant 6d, as pure functions (scripts/check-tenant.mjs reports them, scripts/__tests__/check-tenant-6d.test.ts
// imports them). They live here so check-tenant itself reports unconditionally: no "am I main" guard to fail open
// when it is run through a symlinked path (tenancy review of S7a·13).

const LOOK_FILE = 'src/lib/queries/shop-look.ts'
const REVISION_FN = 'async () => { const body = await withTenant(tenantId, (tx) => revisionBody(tx, tenantId, revisionId)) if (!body) throw new Miss() return body }'
const REVISION_KEY = "['sf', 'revision', tenantId, revisionId]"
const REVISION_TAGS = /^\{ tags: \[`shop:\$\{tenantId\}`, `shop:\$\{tenantId\}:revision:\$\{revisionId\}`\], revalidate: [\d_]+ \}$/

/**
 * 6d. One cache helper: shopCached in src/lib/queries/storefront.ts puts the tenant in every key and tag (the key lookup,
 * storefront-keys.ts, keeps its own). One named exception, theme code that S7b deletes with this entry (S7a·13, tenancy
 * review of S7a): the shop's look in src/lib/queries/shop-look.ts keeps exactly its two caches, each pinned whole. The
 * withdrawn versions: one platform list, no tenant (key ['sf-theme-withdrawn'], tag 'themes', a body that reads only
 * themeVersionRows()). A published revision's body: key ['sf', 'revision', tenantId, revisionId], both tags
 * shop:<tenantId> and shop:<tenantId>:revision:<revisionId>, and a body that is this tenant's revisionBody and nothing
 * else. A third call there, or one of these keyed, tagged or bodied otherwise, fails; so does revalidateTag( in that
 * file (the preview pin admits the module). `text` is the file's code; comment lines skipped.
 */
export function cacheRuleFailures(file, text) {
  const body = text.split(/\r?\n/).filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  const out = []
  const say = (what) => out.push(`${file}  ${what} — shop-look.ts holds only the withdrawn list and the revision cache, pinned by key, tag and body (check:tenant 6d)`)
  if (file === LOOK_FILE && /\brevalidateTag\(/.test(body)) {
    say('revalidateTag( — a purge belongs in storefront.ts or an action, never in the module a Builder-reachable preview imports')
  }
  if (!/\bunstable_cache\b/.test(body) || /^src\/lib\/queries\/storefront(-keys)?\.ts$/.test(file)) return out
  if (file !== LOOK_FILE) {
    return [...out, `${file}  unstable_cache outside src/lib/queries/storefront.ts (or the key lookup, storefront-keys.ts) — use shopCached (tenant in key and tags)`]
  }
  // Every other mention of the name (an alias, a value passed along) is refused: only its import and direct calls.
  const rest = body.replace(/import\s*\{\s*unstable_cache\s*\}\s*from\s*['"]next\/cache['"]/, '')
  const named = [...rest.matchAll(/\bunstable_cache\b/g)].length
  const calls = [...rest.matchAll(/\bunstable_cache\(/g)].map(m => callArgs(rest, m.index + m[0].length))
  if (named !== calls.length) say('unstable_cache named other than in its import and direct calls')
  const flat = (s) => s.replace(/\s*;\s*/g, ' ').replace(/\s+/g, ' ').trim()
  const seen = { withdrawn: 0, revision: 0 }
  for (const args of calls) {
    const [fn = '', key = '', opts = '', ...more] = args.map(flat)
    if (more.length) say('an unstable_cache call with more than three arguments')
    else if (key === "['sf-theme-withdrawn']" && fn === 'async () => [...withdrawnKeys(await themeVersionRows())]' &&
      /^\{ tags: \['themes'\], revalidate: [\d_]+ \}$/.test(opts)) seen.withdrawn++
    else if (key === REVISION_KEY && fn === REVISION_FN && REVISION_TAGS.test(opts)) seen.revision++
    else say(`an unstable_cache keyed ${key || '(none)'} that is neither the withdrawn list nor the revision cache exactly as pinned`)
  }
  if (seen.withdrawn > 1 || seen.revision > 1) say('a second withdrawn list or revision cache')
  return out
}

/** The top-level arguments of a call whose '(' ends just before `at`, as source text ('…' and "…" skipped whole). */
export function callArgs(text, at) {
  const args = []
  let depth = 0, start = at
  for (let i = at; i < text.length; i++) {
    const c = text[i]
    if (c === "'" || c === '"') { const end = text.indexOf(c, i + 1); if (end < 0) break; i = end; continue }
    if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) {
      if (depth === 0) { args.push(text.slice(start, i)); return args.filter(a => a.trim()) }
      depth--
    } else if (c === ',' && depth === 0) { args.push(text.slice(start, i)); start = i + 1 }
  }
  return args
}
