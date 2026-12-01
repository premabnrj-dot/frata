// /api/perf's ingest on a real visits database (speed plan 2026-11-29 SP·0 0·2; tenancy review H2): the tenant on a row
// is the server's own check, never the body's. A report naming another shop is refused whole (400, nothing written); a
// good one lands under the shop `identify` returned, with templates only; Admin's row carries no shop; a report from
// someone signed in nowhere it touches is 401. Needs a throwaway Postgres with drizzle-analytics/*.sql applied and
// frata_app's password set:
//   INT_DB_HOST=localhost:54357 INT_ANALYTICS_DB=frata_proof_analytics INT_APP_PASSWORD=app npx vitest run src/lib/perf
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_ANALYTICS_DB ?? `${process.env.INT_DB_NAME ?? 'frata_proof'}_analytics`
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222'

// after() needs a request scope; here the insert runs at once and the test awaits it.
const pending: Promise<unknown>[] = []
vi.mock('next/server', () => ({ after: (f: () => Promise<unknown>) => { pending.push(f()) } }))

describe.skipIf(!host)('/api/perf ingest (real visits database)', () => {
  let owner: import('postgres').Sql
  let ingestReport: typeof import('../ingest').ingestReport
  beforeAll(async () => {
    process.env.ANALYTICS_DATABASE_URL = `postgres://frata_app:${process.env.INT_APP_PASSWORD ?? 'app'}@${host}/${dbName}`
    process.env.VERCEL_GIT_COMMIT_SHA = 'abcdef1234567890'
    process.env.ANALYTICS_INGEST_ON = '1'
    const postgres = (await import('postgres')).default
    owner = postgres(`postgres://postgres@${host}/${dbName}`, { max: 1, onnotice: () => {} })
    await owner.unsafe(`alter role frata_app password '${process.env.INT_APP_PASSWORD ?? 'app'}'`)
    await owner`delete from perf_events`
    ;({ ingestReport } = await import('../ingest'))
  })
  afterAll(async () => { await owner?.end() })

  const post = (body: unknown, origin = 'http://localhost:3000') => new Request('http://localhost:3000/api/perf', {
    method: 'POST', body: JSON.stringify(body),
    headers: { host: 'localhost:3000', origin, 'content-type': 'text/plain;charset=UTF-8', 'x-forwarded-for': '10.1.2.3' },
  })
  const asShopA = async () => ({ tenantId: A, userId: 'u-a' })
  const rows = () => owner<{ tenant_id: string; surface: string; route: string; metric: string; value: number; deployment: string }[]>`select tenant_id, surface, route, metric, value, deployment from perf_events order by route`
  const settle = async () => { await Promise.all(pending.splice(0)) }

  it('refuses a body that names another shop, and writes nothing', async () => {
    const r = await ingestReport(post({ tenantId: B, e: [{ p: '/console/orders', m: 'nav', v: 300 }] }), asShopA)
    expect(r.status).toBe(400)
    const r2 = await ingestReport(post({ e: [{ p: '/console/orders', m: 'nav', v: 300, tenant_id: B }] }), asShopA)
    expect(r2.status).toBe(400)
    await settle()
    expect(await rows()).toEqual([])
  })

  it('refuses another origin before reading anything', async () => {
    let asked = false
    const r = await ingestReport(post({ e: [{ p: '/console', m: 'nav', v: 1 }] }, 'https://evil.example'), async () => { asked = true; return null })
    expect(r.status).toBe(403)
    expect(asked).toBe(false)
  })

  it('stores templates under the shop the server checked, Admin under no shop, drops what is no page of ours', async () => {
    const r = await ingestReport(post({ e: [
      { p: '/console/orders/1042', m: 'nav', v: 412.4 }, { p: '/console/orders', m: 'lcp', v: 500_000 },
      { p: '/console/9876543210', m: 'nav', v: 5 }, { p: '/admin/merchants/7c9f/plan', m: 'inp', v: 64 },
    ] }), async (s) => (s === 'console' ? { tenantId: A, userId: 'u-a' } : s === 'admin' ? { tenantId: '00000000-0000-0000-0000-000000000000', userId: 'u-a' } : null))
    expect(r.status).toBe(204)
    await settle()
    expect(await rows()).toEqual([
      { tenant_id: '00000000-0000-0000-0000-000000000000', surface: 'admin', route: '/admin/merchants/[id]/plan', metric: 'inp', value: 64, deployment: 'abcdef123456' },
      { tenant_id: A, surface: 'console', route: '/console/orders', metric: 'lcp', value: 60_000, deployment: 'abcdef123456' },
      { tenant_id: A, surface: 'console', route: '/console/orders/[number]', metric: 'nav', value: 412, deployment: 'abcdef123456' },
    ])
  })

  it('answers 401 to someone signed in nowhere the report touches', async () => {
    expect((await ingestReport(post({ e: [{ p: '/partner', m: 'nav', v: 1 }] }), async () => null)).status).toBe(401)
  })

  it('counts a person\'s ENTRIES a minute, not their requests (security review of lane M, M1)', async () => {
    const one = async () => ({ tenantId: A, userId: 'u-cap' })
    const report = { e: Array.from({ length: 25 }, (_, i) => ({ p: '/console/orders', m: 'nav', v: 100 + i })) }
    expect((await ingestReport(post(report), one)).status).toBe(204)
    expect((await ingestReport(post(report), one)).status).toBe(204)
    expect((await ingestReport(post(report), one)).status).toBe(429) // 75 > 60
    expect((await ingestReport(post({ e: [{ p: '/console', m: 'nav', v: 1 }] }), one)).status).toBe(204) // 51 ≤ 60
    await settle()
  })
})
