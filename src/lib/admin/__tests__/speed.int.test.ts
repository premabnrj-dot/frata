// Admin › Speed's loaders and the infra cron's three pulls on REAL databases (speed plan 2026-11-29 SP·0 0·5, 0·7, 0·8,
// 0·10, 0·11): staff's read of the visits database through admin_perf as frata_admin; a planted breach becomes a Today
// item; the database snapshot's hour of statements; the probe; Vercel through a local stand-in, and its refusal of a
// token that can read env. Skipped unless INT_DB_HOST is set; needs verify:tenancy's two databases
// (<INT_DB_NAME> and <INT_DB_NAME>_analytics) on the server:
//   INT_DB_HOST=localhost:54357 INT_DB_NAME=frata_proof npx vitest run src/lib/admin/__tests__/speed.int.test.ts
import { createServer, type Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'

describe.skipIf(!host)('Admin › Speed on real databases', () => {
  let lib: typeof import('../speed')
  let owner: import('postgres').Sql, aOwner: import('postgres').Sql
  let fake: Server, envStatus = 403, queryStatus = 200
  const queries: { metric: string; aggregation: string; scope: unknown }[] = []
  const staff = { ok: true as const, userId: 'aaaaaaaa-0000-0000-0000-0000000000fa', email: 'speed@frata.test', role: 'support' as const, sessionId: '00000000-0000-4000-8000-000000000000', confirmedAt: new Date() }

  beforeAll(async () => {
    const postgres = (await import('postgres')).default
    owner = postgres(`postgres://postgres@${host}/${dbName}`, { max: 1, onnotice: () => {} })
    aOwner = postgres(`postgres://postgres@${host}/${dbName}_analytics`, { max: 1, onnotice: () => {} })
    await owner.unsafe(`alter role frata_admin password '${pass}'; alter role frata_app password '${pass}'`)
    await owner`delete from speed_snapshots`
    await aOwner`delete from perf_hourly`
    // A stand-in Vercel: the env read is refused (or allowed, to prove the refusal); each query answers a summary.
    fake = createServer((req, res) => {
      let body = ''
      req.on('data', (c) => { body += c })
      req.on('end', () => {
        if (req.url?.startsWith('/v9/projects/')) { res.writeHead(envStatus); res.end('{}'); return }
        if (req.method === 'GET') { res.writeHead(200, { 'x-vercel-cache': 'HIT' }); res.end('a shop page'); return }
        if (queryStatus !== 200) { res.writeHead(queryStatus); res.end('{}'); return }
        const q = JSON.parse(body)
        queries.push(q)
        const key = `${q.metric.replaceAll('.', '_')}_${q.aggregation}`
        const summary = q.metric === 'vercel.request.count'
          ? [{ route: '/console/orders', http_status: '200', cache_result: 'BYPASS', [key]: 40 }, { route: '/console/orders', http_status: '504', cache_result: '', [key]: 2 },
             { route: '/s/[host]', http_status: '200', cache_result: 'HIT', [key]: 30 }, { route: '/s/[host]', http_status: '200', cache_result: 'MISS', [key]: 10 }]
          : [{ route: '/console/orders', [key]: q.aggregation === 'p75' ? 40 : q.aggregation === 'p95' ? 921 : 279 }]
        res.writeHead(200, { 'content-type': 'application/json', 'x-vercel-cache': 'HIT' }); res.end(JSON.stringify({ data: [], summary }))
      })
    })
    await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r))
    const port = (fake.address() as { port: number }).port
    Object.assign(process.env, {
      DATABASE_URL: `postgresql://frata_app:${pass}@${host}/${dbName}`, ADMIN_DATABASE_URL: `postgresql://frata_admin:${pass}@${host}/${dbName}`,
      ANALYTICS_ADMIN_DATABASE_URL: `postgresql://frata_admin:${pass}@${host}/${dbName}_analytics`,
      VERCEL_OBSERVABILITY_TOKEN: 'obs-token', VERCEL_TEAM_ID: 'team_e2e', VERCEL_PROJECT_ID: 'prj_e2e', VERCEL_API_BASE: `http://127.0.0.1:${port}`,
    })
    lib = await import('../speed')
  })
  afterAll(async () => { await owner?.end(); await aOwner?.end(); fake?.close() })

  it('reads the rollups through admin_perf and turns a planted breach into a Today item', async () => {
    const at = new Date()
    const hist = (v: number, n: number) => { const b = Array(64).fill(0); b[Math.floor(Math.log(v + 1) / Math.log(1.2))] = n; return `{${b.join(',')}}` }
    await aOwner.unsafe(`insert into perf_hourly (hour, surface, route, metric, deployment, n, buckets) values
      (date_trunc('hour', now()), 'console', '/console/orders', 'nav', 'abc', 50, '${hist(1400, 50)}'),
      (date_trunc('hour', now()), 'admin', '/admin', 'nav', 'abc', 50, '${hist(200, 50)}'),
      (date_trunc('hour', now()), 'shop', '/products/[handle]', 'lcp', 'abc', 50, '${hist(1500, 50)}')`)
    // Console is judged on the median of stores (security review M1): two slow stores, one quick store with a flood.
    await aOwner`delete from perf_tenant_daily`
    await aOwner.unsafe(`insert into perf_tenant_daily (tenant_id, day, surface, metric, n, buckets) values
      ('a1a1a1a1-0000-4000-8000-000000000001', (now() at time zone 'Asia/Kolkata')::date, 'console', 'nav', 30, '${hist(1400, 30)}'),
      ('a1a1a1a1-0000-4000-8000-000000000002', (now() at time zone 'Asia/Kolkata')::date, 'console', 'nav', 20, '${hist(1400, 20)}'),
      ('a1a1a1a1-0000-4000-8000-000000000003', (now() at time zone 'Asia/Kolkata')::date, 'console', 'nav', 950, '${hist(100, 950)}'),
      ('a1a1a1a1-0000-4000-8000-000000000003', (now() at time zone 'Asia/Kolkata')::date, 'shop', 'lcp', 50, '${hist(1500, 50)}')`)
    const w = lib.speedWindow(at)
    const r = await lib.realUsers(staff, w.from, w.to)
    expect(r.ok && r.routes.map((x) => `${x.surface}:${x.route}:${x.metric}:${x.n}`).sort()).toEqual(['admin:/admin:nav:50', 'console:/console/orders:nav:50', 'shop:/products/[handle]:lcp:50'])
    const b = await lib.speedBreaches(staff, at)
    expect(b.map((x) => `${x.surface}:${x.targetId}`)).toEqual(['console:nav'])
    const { breachWords } = await import('@/domains/admin/speed-words')
    expect(breachWords(b[0]!).title).toBe('Console: click to the new page’s content is 1.3 s (target 500 ms)')
    expect(breachWords(b[0]!).line).toBe('0% inside 1.0 s · 1,000 events from 3 stores, the busiest 95% · last 28 days')
    const v = await lib.speedVerdicts(staff, at)
    expect(v.ok && v.verdicts.map((x) => `${x.surface}:${x.targetId}:${x.basis}:${x.verdict.state}:${x.n}`).sort()).toEqual([
      'admin:nav:pooled:met:50', 'console:nav:median_of_shops:missed:1000', 'shop:lcp:median_of_shops:met:50'])
  })

  it('snapshots the statements hourly and reads the hour between two snapshots', async () => {
    expect((await lib.snapshotDatabase(new Date())).ok).toBe(true)
    const app = (await import('postgres')).default(`postgres://frata_app:${pass}@${host}/${dbName}`, { max: 1 })
    for (let i = 0; i < 3; i++) await app`select count(*) from tenants`
    await app.end()
    expect((await lib.snapshotDatabase(new Date())).ok).toBe(true)
    const d = await lib.databaseSpeed(staff)
    expect(d).not.toBeNull()
    expect(d!.connections.every((c) => ['frata_app', 'frata_admin', 'frata_builder', 'frata_studio_cron', 'other'].includes(c.role))).toBe(true)
    expect(d!.lastHour).not.toBeNull()
    // pg_stat_statements is there on this server only when preloaded; with it, the hour holds the app's three reads.
    if (d!.sinceReset.statements.length) expect(d!.lastHour!.statements.some((s) => s.role === 'frata_app' && /tenants/.test(s.text))).toBe(true)
  })

  it('probes the given pages: time to headers, status, cache verdict', async () => {
    const port = (fake.address() as { port: number }).port
    const p = await lib.probeShops(new Date(), Date.now() + 5_000, [{ what: 'api', target: '/x', url: `http://127.0.0.1:${port}/` }])
    expect(p.ok).toBe(true)
    const [run] = (await lib.probeHistory(staff, 1))!
    expect(run!.results).toEqual([{ what: 'api', target: '/x', status: 200, ttfbMs: expect.any(Number), cache: 'HIT' }])
    expect((await lib.probeShops(new Date(), Date.now() + 5_000)).why).toBe('off') // off Vercel production, without targets
  })

  it('pulls Vercel\'s per-route numbers with its own token, and refuses a token that can read env', async () => {
    const ok = await lib.pullVercelSpeed(new Date(), Date.now() + 10_000)
    expect(ok).toEqual({ at: expect.any(Date), ok: true, why: null })
    expect(queries.map((q) => `${q.metric}:${q.aggregation}`).sort()).toEqual(['vercel.function_invocation.count:sum', 'vercel.function_invocation.ttfb_ms:p75', 'vercel.function_invocation.ttfb_ms:p95', 'vercel.request.count:sum'])
    expect(queries[0]!.scope).toEqual({ type: 'project', ownerId: 'team_e2e', projectIds: ['prj_e2e'] })
    const v = await lib.vercelSpeed(staff)
    expect(v.state).toBe('ok')
    if (v.state === 'ok') {
      expect(v.data.routes.find((r) => r.route === '/console/orders')).toEqual({ route: '/console/orders', ttfbP75: 40, ttfbP95: 921, invocations: 279, errors: 2, timeouts: 2 })
      expect(v.data.cacheHitShare).toBe(0.75)
    }
    queryStatus = 402 // the query refused for another reason: Vercel's status is kept in the snapshot
    expect((await lib.pullVercelSpeed(new Date(), Date.now() + 10_000)).why).toBe('query_402')
    queryStatus = 200
    envStatus = 429 // a Vercel hiccup says nothing about the token: stop, never go ahead (security review L2)
    expect((await lib.pullVercelSpeed(new Date(), Date.now() + 10_000)).why).toBe('env_check_429')
    envStatus = 200
    expect((await lib.pullVercelSpeed(new Date(), Date.now() + 10_000)).why).toBe('token_too_wide')
    const after = await lib.vercelSpeed(staff)
    expect(after.state === 'failing' && after.why === 'token_too_wide' && after.lastOk?.data.routes.length).toBe(1)
  })
})
