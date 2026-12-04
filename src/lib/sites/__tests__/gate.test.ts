// The gate's fetching and its writes (V2a 1·9) on a fake preview host; the database is a stand-in that records the SQL
// (the real definers run in gate.int.test.ts).
import { randomBytes } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { judge } from '@/domains/sites/gate'
import { SITES_TEAM_SLUG } from '@/domains/sites/team'
import { FAKE_SECRET, fakePreview, starterPages } from './preview-fake'

const executed: { tenant: string | null; text: string; params: unknown[] }[] = []
let listRows: unknown[] = []
let wrote = true
const fakeTx = (tenant: string | null) => ({
  execute: async (q: { queryChunks: unknown[] }) => {
    const text = q.queryChunks.map((c) => (typeof c === 'object' && c && 'value' in c ? (c as { value: string[] }).value.join('') : '?')).join('')
    const params = q.queryChunks.filter((c) => !(typeof c === 'object' && c && 'value' in c))
    executed.push({ tenant, text, params })
    return text.includes('app_site_to_check') ? listRows : [{ ok: wrote }]
  },
})
vi.mock('@/lib/db/studio-cron', () => ({
  StudioCronDbMissing: class extends Error {},
  cronDb: () => fakeTx(null),
  withCronTenant: (t: string, work: (tx: unknown) => unknown) => work(fakeTx(t)),
}))

const SITE = 'abc12345-0000-4000-8000-000000000001'
const TENANT = 'c0000000-0000-4000-8000-0000000000a1'
const DEP = 'd0000000-0000-4000-8000-0000000000d1'
const ORIGIN = `https://site-abc12345-k3j9x2m1q-${SITES_TEAM_SLUG}.vercel.app`
const NOW = Date.parse('2026-12-01T10:00:00Z')
const PRJ = 'prj_gate1'
const SECRETS = new Map([[PRJ, FAKE_SECRET], ['prj_gate2', 'another-project-secret-2']])
const row = (o: Record<string, unknown> = {}) => ({ tenant_id: TENANT, site_id: SITE, project_id: PRJ, deployment_id: DEP, url: ORIGIN, ready_at: new Date(NOW - 60_000), ...o })
const writes = () => executed.filter((e) => e.text.includes('app_site_checks'))

let gate: typeof import('../gate')
beforeEach(async () => {
  executed.length = 0; listRows = [row()]; wrote = true
  gate = await import('../gate')
})

describe('reading a preview', () => {
  it('home, its first product and collection, robots and the product page\'s own scripts; the bypass to the origin only, never followed', async () => {
    const pages = starterPages({ '/': { body: `<meta name="robots" content="noindex"><a href="/products/kurta-blue">k</a><a href="/collections/new">c</a>
      <script src="/_next/static/chunks/main.js"></script><script src="https://cdn.evil.example/x.js"></script>` } })
    const f = fakePreview(ORIGIN, pages)
    const input = await gate.readPreview(ORIGIN, FAKE_SECRET, f.fetcher)
    expect(f.calls.map((c) => new URL(c.url).pathname).sort()).toEqual(['/', '/_next/static/chunks/main.js', '/_next/static/chunks/product.js',
      '/collections/new', '/products/kurta-blue', '/robots.txt'])
    for (const c of f.calls) {
      expect(new URL(c.url).origin).toBe(ORIGIN)
      expect(c).toMatchObject({ redirect: 'manual', bypass: true, ms: 5_000 })
    }
    expect(input.foreignScripts).toBe(1) // never fetched, only counted
    expect(input.scripts).toMatchObject({ page: 'product', found: 2, unread: 0 })
    expect(judge(input).checks.items.filter((x) => !x.ok).map((x) => x.id)).toEqual(['own_scripts'])
  })
  it('with no secret, no request carries the bypass header; a foreign script is still never fetched', async () => {
    const pages = starterPages({ '/': { body: `<meta name="robots" content="noindex"><a href="/products/kurta-blue">k</a>
      <script src="https://cdn.evil.example/x.js"></script>` } })
    const f = fakePreview(ORIGIN, pages, null)
    const input = await gate.readPreview(ORIGIN, null, f.fetcher)
    expect(f.calls.length).toBeGreaterThan(0)
    for (const c of f.calls) expect(c).toMatchObject({ redirect: 'manual', bypass: false })
    expect(f.calls.every((c) => new URL(c.url).origin === ORIGIN)).toBe(true)
    expect(input.foreignScripts).toBe(1)
  })
  it('the starter passes', async () => {
    const f = fakePreview(ORIGIN, starterPages())
    expect(judge(await gate.readPreview(ORIGIN, FAKE_SECRET, f.fetcher)).passed).toBe(true)
  })
  it('a wrong secret reads as 401 everywhere and fails; a redirect is an answer, not followed', async () => {
    const f = fakePreview(ORIGIN, starterPages(), 'another')
    const v = judge(await gate.readPreview(ORIGIN, FAKE_SECRET, f.fetcher))
    expect(v.passed).toBe(false)
    expect(v.checks.items[0]).toMatchObject({ id: 'answers', page: 'home', ok: false, status: 401 })
    const r = fakePreview(ORIGIN, starterPages({ '/': { status: 307, body: '', headers: { location: 'https://evil.example/' } } }))
    const input = await gate.readPreview(ORIGIN, FAKE_SECRET, r.fetcher)
    expect(input.home).toMatchObject({ kind: 'answer', status: 307, body: null })
    expect(r.calls.every((c) => new URL(c.url).origin === ORIGIN)).toBe(true)
  })
  it('a body over 1 MB is not read', async () => {
    const f = fakePreview(ORIGIN, starterPages({ '/collections/new': { body: 'x'.repeat(1_048_577) } }))
    const input = await gate.readPreview(ORIGIN, FAKE_SECRET, f.fetcher)
    expect(input.collection?.got).toMatchObject({ kind: 'answer', status: 200, body: null })
  })
  it('first load is the product page\'s scripts, gzipped; a script that does not answer is unread', async () => {
    const big = `x='${randomBytes(200_000).toString('base64')}'` // ~150 kB gzipped: over the 120
    const f = fakePreview(ORIGIN, starterPages({ '/_next/static/chunks/product.js': { type: 'application/javascript', body: big } }))
    const input = await gate.readPreview(ORIGIN, FAKE_SECRET, f.fetcher)
    expect(judge(input).checks.items.find((x) => x.id === 'first_load')).toMatchObject({ ok: false })
    const g = fakePreview(ORIGIN, starterPages({ '/_next/static/chunks/product.js': 'refuse' }))
    expect((await gate.readPreview(ORIGIN, FAKE_SECRET, g.fetcher)).scripts).toMatchObject({ found: 2, unread: 1 })
  })
  it('a page that hangs is unreachable after its own 5 s (the deadline handed to the fetch)', async () => {
    const f = fakePreview(ORIGIN, starterPages({ '/robots.txt': 'refuse' }))
    const input = await gate.readPreview(ORIGIN, FAKE_SECRET, f.fetcher)
    expect(input.robots).toEqual({ kind: 'unreachable' })
  })
})

describe('checking the ready rows', () => {
  it('no secret (owner 2026-12-04, protection off): read without the bypass header, on the row\'s origin only, and judged', async () => {
    const f = fakePreview(ORIGIN, starterPages(), null)
    expect(await gate.checkReadyPreviews({ limit: 2, deadline: NOW + 60_000 }, { fetcher: f.fetcher, secrets: new Map(), now: () => NOW })).toBe(1)
    expect(f.calls.length).toBeGreaterThan(0)
    for (const c of f.calls) expect(c).toMatchObject({ bypass: false, redirect: 'manual', ms: 5_000 })
    expect(f.calls.every((c) => new URL(c.url).origin === ORIGIN)).toBe(true)
    expect(writes()[0]!.params.slice(0, 2)).toEqual([DEP, true])
  })
  it('no secret and protection still on: every page answers 401, judged at once as failed', async () => {
    const f = fakePreview(ORIGIN, starterPages())
    expect(await gate.checkReadyPreviews({ limit: 2, deadline: NOW + 60_000 }, { fetcher: f.fetcher, secrets: new Map(), now: () => NOW })).toBe(1)
    expect(f.calls.every((c) => !c.bypass)).toBe(true)
    const [w] = writes()
    expect(w!.params.slice(0, 2)).toEqual([DEP, false])
    expect(JSON.parse(String(w!.params[2])).items[0]).toMatchObject({ id: 'answers', page: 'home', ok: false, status: 401 })
  })
  it('a passing preview: listed as the runner, fetched outside it, the verdict written once with our codes', async () => {
    const f = fakePreview(ORIGIN, starterPages())
    expect(await gate.checkReadyPreviews({ tenantId: TENANT, limit: 2, deadline: NOW + 60_000 }, { fetcher: f.fetcher, secrets: SECRETS, now: () => NOW })).toBe(1)
    expect(executed[0]).toMatchObject({ tenant: TENANT, params: [2] })
    const [w] = writes()
    expect(w).toMatchObject({ tenant: TENANT })
    expect(w!.params.slice(0, 2)).toEqual([DEP, true])
    expect(w!.params[3]).toBe(1)
    const checks = JSON.parse(String(w!.params[2]))
    expect(checks.v).toBe(1)
    expect(JSON.stringify(checks)).not.toContain(FAKE_SECRET)
    expect(JSON.stringify(checks)).not.toContain('₹') // nothing of the site's text
  })
  it('a URL off this site\'s host: a failed verdict, nothing fetched (the bypass never sent), with or without a secret', async () => {
    for (const [url, secrets] of [null, `https://site-ffff0000-k3j9x2m1q-${SITES_TEAM_SLUG}.vercel.app`, 'https://evil.example']
      .flatMap((u) => [[u, SECRETS], [u, new Map<string, string>()]] as const)) {
      executed.length = 0; listRows = [row({ url })]
      const f = fakePreview(ORIGIN, starterPages())
      expect(await gate.checkReadyPreviews({ limit: 1, deadline: NOW + 60_000 }, { fetcher: f.fetcher, secrets, now: () => NOW })).toBe(1)
      expect(f.calls).toEqual([])
      expect(executed[0]!.tenant).toBeNull() // the drain's list: every store's
      expect(writes()[0]!.params.slice(0, 2)).toEqual([DEP, false])
      expect(JSON.parse(String(writes()[0]!.params[2])).items).toEqual([{ id: 'host', page: 'home', ok: false }])
    }
  })
  it('each row gets its own project\'s secret only: another project\'s is never sent, none for it reads without a header', async () => {
    const f = fakePreview(ORIGIN, starterPages())
    listRows = [row({ project_id: 'prj_gate2' })]
    expect(await gate.checkReadyPreviews({ limit: 1, deadline: NOW + 60_000 }, { fetcher: f.fetcher, secrets: SECRETS, now: () => NOW })).toBe(1)
    expect(writes()[0]!.params[1]).toBe(false) // the fake preview wants prj_gate1's secret: prj_gate2's reads as 401
    for (const project_id of ['prj_none', null]) {
      executed.length = 0; f.calls.length = 0
      listRows = [row({ project_id })]
      expect(await gate.checkReadyPreviews({ limit: 1, deadline: NOW + 60_000 }, { fetcher: f.fetcher, secrets: SECRETS, now: () => NOW })).toBe(1)
      expect(f.calls.length).toBeGreaterThan(0)
      expect(f.calls.every((c) => !c.bypass && new URL(c.url).origin === ORIGIN)).toBe(true)
      expect(writes()[0]!.params[1]).toBe(false) // this fake still has protection on: 401, failed
    }
  })
  it('a preview that does not answer waits 30 minutes, then is judged', async () => {
    const f = fakePreview(ORIGIN, starterPages({ '/': 'refuse' }))
    expect(await gate.checkReadyPreviews({ limit: 1, deadline: NOW + 60_000 }, { fetcher: f.fetcher, secrets: SECRETS, now: () => NOW })).toBe(0)
    expect(writes()).toEqual([])
    listRows = [row({ ready_at: new Date(NOW - 31 * 60_000).toISOString() })]
    expect(await gate.checkReadyPreviews({ limit: 1, deadline: NOW + 60_000 }, { fetcher: f.fetcher, secrets: SECRETS, now: () => NOW })).toBe(1)
    expect(writes()[0]!.params[1]).toBe(false)
  })
  it('the verdict already written by another runner counts as none; no row starts past the deadline', async () => {
    wrote = false
    const f = fakePreview(ORIGIN, starterPages())
    expect(await gate.checkReadyPreviews({ limit: 1, deadline: NOW + 60_000 }, { fetcher: f.fetcher, secrets: SECRETS, now: () => NOW })).toBe(0)
    executed.length = 0; f.calls.length = 0
    expect(await gate.checkReadyPreviews({ limit: 1, deadline: NOW + 19_000 }, { fetcher: f.fetcher, secrets: SECRETS, now: () => NOW })).toBe(0)
    expect(f.calls).toEqual([])
    expect(writes()).toEqual([])
  })
})
