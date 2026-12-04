import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SENTINELS } from '../../../../scripts/cost-sentinels.mjs'
import {
  COST_FIELDS, GATE_LIMITS, anyUnreachable, costFieldsIn, firstLink, hasKeyShape, hasNoindexMeta, judge, onOrigin,
  hostRefused, parseBypassSecrets, robotsBlocksAll, scriptSources, type GateInput, type Got,
} from '../gate'
import { SITES_TEAM_SLUG, previewOrigin } from '../team'

const SITE = 'abc12345-0000-4000-8000-000000000001'
const ORIGIN = `https://site-abc12345-k3j9x2m1q-${SITES_TEAM_SLUG}.vercel.app`

describe('the bypass secrets: one per project, never one shared value (security MED-1)', () => {
  const A = 'a'.repeat(32), B = 'b'.repeat(32)
  it('reads a map of project ids to secrets', () => {
    expect([...parseBypassSecrets(JSON.stringify({ prj_one: A, prj_two: B }))]).toEqual([['prj_one', A], ['prj_two', B]])
  })
  it.each([
    ['unset', ''], ['one bare value (the old shape)', A], ['not an object', JSON.stringify([A])], ['a shared value', JSON.stringify({ prj_one: A, prj_two: A })],
    ['a key that is not a project id', JSON.stringify({ 'site-abc': A })], ['a short secret', JSON.stringify({ prj_one: 'short' })],
    ['a value that is not text', JSON.stringify({ prj_one: 42 })], ['a space in a secret', JSON.stringify({ prj_one: 'a '.repeat(10) })],
  ])('%s: no secrets at all (the gate then reads with no bypass header, owner 2026-12-04)', (_, raw) => expect(parseBypassSecrets(raw).size).toBe(0))
})

describe('the preview host the gate may read', () => {
  it('only this site\'s project on this team\'s vercel.app, https, host only', () => {
    expect(previewOrigin(ORIGIN, SITE)).toBe(ORIGIN)
    expect(previewOrigin(`https://site-abc12345-git-studio-x-${SITES_TEAM_SLUG}.vercel.app`, SITE)).not.toBeNull()
    for (const bad of [
      null, '',
      `https://site-ffff0000-k3j9x2m1q-${SITES_TEAM_SLUG}.vercel.app`, // another site's project
      `https://site-abc12345-k3j9x2m1q-otherteam.vercel.app`, // another team
      `https://site-abc12345-${SITES_TEAM_SLUG}.vercel.app`, // no deployment part
      `http://site-abc12345-k3j9x2m1q-${SITES_TEAM_SLUG}.vercel.app`,
      `${ORIGIN}/`, `${ORIGIN}/x`, `${ORIGIN}:8443`, `${ORIGIN}.evil.example`,
      `https://evil.example/site-abc12345-k3j9x2m1q-${SITES_TEAM_SLUG}.vercel.app`,
      `https://user@site-abc12345-k3j9x2m1q-${SITES_TEAM_SLUG}.vercel.app`,
      `https://site-abc12345-${'a'.repeat(60)}-${SITES_TEAM_SLUG}.vercel.app`, // over one DNS label
      `https://x.frratapreview.online`, // 1b's domain: not the pilot's, and never the bypass's
    ]) expect(previewOrigin(bad, SITE), String(bad)).toBeNull()
    expect(previewOrigin(ORIGIN, 'not-a-site')).toBeNull()
  })
  it('the slug is app_sites_team_slug()\'s, and the URL rule the CHECK\'s', () => {
    const slug = readFileSync(join(process.cwd(), 'drizzle/0211_sites_team.sql'), 'utf8')
    expect(slug).toContain(`as $$ select '${SITES_TEAM_SLUG}'::text $$`)
    const sql = readFileSync(join(process.cwd(), 'drizzle/0209_sites_access.sql'), 'utf8')
    expect(sql).toContain(`'^https://[a-z0-9][a-z0-9-]{0,62}-' || public.app_sites_team_slug() || '\\.vercel\\.app$'`)
  })
  it('onOrigin is exact', () => {
    expect(onOrigin(`${ORIGIN}/products/a`, ORIGIN)).toBe(true)
    expect(onOrigin(`${ORIGIN}.evil.example/x`, ORIGIN)).toBe(false)
    expect(onOrigin('https://evil.example/', ORIGIN)).toBe(false)
    expect(onOrigin('not a url', ORIGIN)).toBe(false)
  })
})

describe('reading a page as text', () => {
  it('the first product and collection links, as our own paths', () => {
    const html = '<a href="https://x.test/products/b">x</a><a href="/products/kurta-blue">K</a><a href="/collections/new?x=1">N</a>'
    expect(firstLink(html, 'products')).toBe('/products/kurta-blue')
    expect(firstLink(html, 'collections')).toBe('/collections/new')
    expect(firstLink('<a href="/products/../admin">', 'products')).toBeNull()
    expect(firstLink('<a href="/products/Kurta<script>">', 'products')).toBeNull()
    expect(firstLink('<p>none</p>', 'collections')).toBeNull()
  })
  it('scripts: own ones resolved and unique; any other origin counted', () => {
    const html = `<script src="/_next/static/a.js"></script><script async src='/_next/static/a.js'></script>
      <script src=${ORIGIN}/_next/static/b.js></script><script src="https://cdn.evil.example/x.js"></script>
      <script src="//evil.example/y.js"></script><script src="data:text/javascript,alert(1)"></script><script>inline()</script>`
    const s = scriptSources(html, ORIGIN)
    expect(s.own).toEqual([`${ORIGIN}/_next/static/a.js`, `${ORIGIN}/_next/static/b.js`])
    expect(s.foreign).toBe(3)
  })
  it('scripts: nomodule ones (any case, bare or valued, either side of src) are skipped; a foreign one is still refused', () => {
    const html = `<script src="/p/poly.js" nomodule=""></script><script nomodule src="/p/a.js"></script>
      <script NoModule="noModule" src='/p/b.js'></script><script src=/p/c.js NOMODULE></script><script src="/p/d.js" nomodule/>
      <script src="/p/nomodule.js"></script><script src="/p/keep.js" data-x="nomodule"></script>
      <script src="https://cdn.evil.example/z.js" nomodule></script>`
    const s = scriptSources(html, ORIGIN)
    expect(s.own).toEqual([`${ORIGIN}/p/nomodule.js`, `${ORIGIN}/p/keep.js`])
    expect(s.foreign).toBe(1)
  })
  it('noindex from a robots meta, either attribute order', () => {
    expect(hasNoindexMeta('<meta name="robots" content="noindex, nofollow">')).toBe(true)
    expect(hasNoindexMeta('<meta content="noindex" name="robots"/>')).toBe(true)
    expect(hasNoindexMeta('<meta name="description" content="noindex">')).toBe(false)
    expect(hasNoindexMeta('<meta name="robots" content="index, follow">')).toBe(false)
  })
  it('robots.txt blocks everything only with Disallow: / for every agent', () => {
    expect(robotsBlocksAll('User-Agent: *\nDisallow: /\n')).toBe(true)
    expect(robotsBlocksAll('user-agent: Googlebot\nuser-agent: *\ndisallow: / # all\n')).toBe(true)
    expect(robotsBlocksAll('User-agent: *\nDisallow:\n')).toBe(false)
    expect(robotsBlocksAll('User-agent: Googlebot\nDisallow: /\n')).toBe(false)
    expect(robotsBlocksAll('User-agent: *\nDisallow: /admin\n')).toBe(false)
  })
  it('cost fields are the bundle gate\'s list, matched as names', () => {
    expect([...COST_FIELDS]).toEqual(SENTINELS)
    expect(costFieldsIn('{"price":100,"cogs":40,"cogs":41,"unitCost":2}')).toEqual(['cogs', 'unitCost'])
    expect(costFieldsIn('recogs margin: 0; codFees')).toEqual([])
  })
  it('a storefront key\'s shape', () => {
    expect(hasKeyShape(`k="frs_test_${'A'.repeat(38)}"`)).toBe(true)
    expect(hasKeyShape(`frs_build_${'a1'.repeat(19)}`)).toBe(true)
    expect(hasKeyShape('frs_test_short')).toBe(false)
  })
})

const page = (body: string, status = 200, html = true): Got => ({ kind: 'answer', status, html, body })
const GOOD_HEAD = '<meta name="robots" content="noindex"><script src="/_next/static/a.js"></script>'
const good = (): GateInput => ({
  home: page(`<html>${GOOD_HEAD}<a href="/products/k">k</a><a href="/collections/c">c</a></html>`),
  product: { path: '/products/k', got: page(`<html>${GOOD_HEAD}</html>`) },
  collection: { path: '/collections/c', got: page(`<html>${GOOD_HEAD}</html>`) },
  robots: page('User-agent: *\nDisallow: /\n', 200, false),
  foreignScripts: 0,
  scripts: { page: 'product', found: 1, read: [{ gzBytes: 100 * 1024, body: 'console.log(1)' }], unread: 0 },
})
const failing = (i: GateInput) => judge(i).checks.items.filter((x) => !x.ok).map((x) => `${x.id}:${x.page}`)

describe('the verdict', () => {
  it('a good preview passes, every check listed, numbers and our paths only', () => {
    const v = judge(good())
    expect(v.passed).toBe(true)
    expect(v.checks.v).toBe(1)
    expect(v.checks.items.map((x) => `${x.id}:${x.page}`)).toEqual(['answers:home', 'answers:product', 'answers:collection',
      'no_cost:home', 'no_key:home', 'noindex:home', 'no_cost:product', 'no_key:product', 'noindex:product', 'no_cost:collection',
      'no_key:collection', 'noindex:collection', 'own_scripts:scripts', 'first_load:product', 'no_cost:scripts', 'no_key:scripts',
      'answers:robots', 'robots_blocks:robots'])
    expect(v.checks.items.find((x) => x.id === 'first_load')).toMatchObject({ kb: 100 })
    // nothing of the site's text is kept: every string value is one of our codes or a path we validated
    const strings = JSON.stringify(v.checks).match(/"[^"]*"/g)!.map((s) => s.slice(1, -1))
    for (const s of strings) expect(s).toMatch(/^([a-z_]+|\/products\/k|\/collections\/c)$/)
  })
  it('each failure on its own', () => {
    expect(failing({ ...good(), home: page('Not found', 404) })).toEqual(['answers:home'])
    expect(failing({ ...good(), product: { path: '/products/k', got: page('', 308) } })).toEqual(['answers:product'])
    expect(failing({ ...good(), product: { path: '/products/k', got: page('{}', 200, false) } })).toEqual(['answers:product'])
    expect(failing({ ...good(), product: { path: '/products/k', got: { kind: 'answer', status: 200, html: true, body: null } } })).toEqual(['answers:product'])
    expect(failing({ ...good(), product: null })).toEqual(['linked:product'])
    expect(failing({ ...good(), foreignScripts: 2 })).toEqual(['own_scripts:scripts'])
    expect(failing({ ...good(), scripts: { ...good().scripts!, read: [{ gzBytes: 121 * 1024, body: '' }] } })).toEqual(['first_load:product'])
    expect(failing({ ...good(), scripts: { ...good().scripts!, unread: 1 } })).toEqual(['first_load:product'])
    expect(failing({ ...good(), scripts: { ...good().scripts!, found: GATE_LIMITS.scripts + 1 } })).toEqual(['first_load:product'])
    expect(failing({ ...good(), scripts: { ...good().scripts!, read: [{ gzBytes: 1, body: 'x.cogs=1' }] } })).toEqual(['no_cost:scripts'])
    expect(failing({ ...good(), product: { path: '/products/k', got: page(`${GOOD_HEAD}<p>frs_test_${'Z'.repeat(38)}</p>`) } })).toEqual(['no_key:product'])
    expect(failing({ ...good(), collection: { path: '/collections/c', got: page('<p>no meta</p>') } })).toEqual(['noindex:collection'])
    expect(failing({ ...good(), robots: page('User-agent: *\nAllow: /\n', 200, false) })).toEqual(['robots_blocks:robots'])
    expect(failing({ ...good(), robots: page('', 404, false) })).toEqual(['answers:robots', 'robots_blocks:robots'])
  })
  it('no collection linked is noted, not failed; no scripts measured fails first load', () => {
    const v = judge({ ...good(), collection: null })
    expect(v.passed).toBe(true)
    expect(v.checks.items).toContainEqual({ id: 'linked', page: 'collection', ok: true, skipped: true })
    expect(failing({ ...good(), scripts: null })).toEqual(['first_load:product'])
  })
  it('a URL off this site\'s host: one failed check, nothing fetched', () => {
    expect(hostRefused()).toEqual({ passed: false, checks: { v: 1, items: [{ id: 'host', page: 'home', ok: false }] } })
  })
  it('a page that never answered is told apart, for a retry', () => {
    expect(anyUnreachable(good())).toBe(false)
    expect(anyUnreachable({ ...good(), robots: { kind: 'unreachable' } })).toBe(true)
    expect(judge({ ...good(), home: { kind: 'unreachable' } }).checks.items[0]).toEqual({ id: 'answers', page: 'home', ok: false })
  })
})
