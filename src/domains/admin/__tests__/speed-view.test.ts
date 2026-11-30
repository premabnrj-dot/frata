import { describe, expect, it } from 'vitest'
import { histogramOf } from '@/domains/speed/histogram'
import type { RouteRollup } from '@/domains/speed/rollups'
import type { VercelSpeedData } from '@/domains/speed/vercel'
import { verdictOf } from '@/domains/speed/verdict'
import { targetOf } from '@/domains/speed/targets'
import {
  bandWords, clicksFigures, cronEvery, filterPages, jobRows, newConnections, outsideSurfaces, pageName, pageRows, pageSlice, periodOf, periodWindow,
  statementName, surfaceCards, timingsCsv, toneOf, vercelPage, worst,
} from '../speed-view'

const rollup = (surface: RouteRollup['surface'], route: string, metric: RouteRollup['metric'], values: number[], at = '2026-11-29'): RouteRollup =>
  ({ at, surface, route, metric, deployment: 'd1', n: values.length, buckets: histogramOf(values) })
const many = (v: number, n = 40) => Array.from({ length: n }, () => v)

describe('periods', () => {
  const now = new Date('2026-11-29T10:00:00Z') // 15:30 IST
  it('defaults to 28 days and refuses anything else', () => {
    expect(periodOf(undefined)).toBe('28d'); expect(periodOf('90d')).toBe('28d'); expect(periodOf('7d')).toBe('7d')
  })
  it('28 days is the 28 IST days ending today; 7 days the last 7', () => {
    expect(periodWindow('28d', now)).toMatchObject({ from: '2026-11-02', to: '2026-11-29', hourly: false })
    expect(periodWindow('7d', now)).toMatchObject({ from: '2026-11-23', to: '2026-11-29', hourly: false })
  })
  it('24 hours reads two days by the hour and keeps rows from this hour yesterday', () => {
    expect(periodWindow('24h', now)).toEqual({ from: '2026-11-28', to: '2026-11-29', hourly: true, since: '2026-11-28T15:00' })
  })
})

describe('tone', () => {
  const t = targetOf('nav')!
  it('met is inside; within the limit and 90 % inside is near; the rest is outside', () => {
    expect(toneOf(verdictOf(histogramOf(many(300)), t), t)).toBe('inside')
    expect(toneOf(verdictOf(histogramOf([...many(300, 92), ...many(1500, 8)]), t), t)).toBe('near')
    expect(toneOf(verdictOf(histogramOf(many(1800)), t), t)).toBe('outside')
    expect(toneOf(verdictOf(histogramOf(many(300, 3)), t), t)).toBe('few')
  })
  it('the worst of a list', () => { expect(worst(['inside', 'near'])).toBe('near'); expect(worst(['few', 'inside'])).toBe('inside'); expect(worst([])).toBe('few') })
  it('words for the band', () => { expect(bandWords(1)).toBe('1 surface is outside target'); expect(bandWords(2)).toBe('2 surfaces are outside target') })
  it('surfaces outside from missed targets: a near one does not count, a surface once', () => {
    const far = verdictOf(histogramOf(many(1800)), t), nearV = verdictOf(histogramOf([...many(300, 92), ...many(1500, 8)]), t)
    expect(outsideSurfaces([{ surface: 'admin', verdict: far, target: t }, { surface: 'admin', verdict: far, target: t }, { surface: 'console', verdict: nearV, target: t }])).toEqual(['admin'])
  })
})

describe('page names', () => {
  it('reads a route as a person says it', () => {
    expect(pageName('console', '/console/products/[handle]')).toBe('Console › a product')
    expect(pageName('console', '/console/orders/[number]')).toBe('Console › an order')
    expect(pageName('console', '/console')).toBe('Console › Home')
    expect(pageName('admin', '/admin')).toBe('Frrata Admin › Today')
    expect(pageName('partner', '/partner/team')).toBe('Partner › Team')
    expect(pageName('shop', '/collections/[handle]')).toBe('Store › a collection')
    expect(pageName('console', '/console/settings/online-payments')).toBe('Console › Settings › Online payments')
    expect(pageName('shop', '/')).toBe('Store › Home')
  })
  it('a Vercel route is a page of a surface, or nothing', () => {
    expect(vercelPage('/s/[host]/products/[handle]')).toEqual({ surface: 'shop', route: '/products/[handle]' })
    expect(vercelPage('/s/[host]')).toEqual({ surface: 'shop', route: '/' })
    expect(vercelPage('/console/orders')).toEqual({ surface: 'console', route: '/console/orders' })
    expect(vercelPage('/api/cron/studio')).toBeNull()
    expect(vercelPage('/login')).toBeNull()
  })
})

const vercel: VercelSpeedData = {
  from: 'a', to: 'b', cacheHitShare: null, cacheable: 0,
  routes: [
    { route: '/console/products/[handle]', ttfbP75: 293, ttfbP95: 1329, invocations: 125, errors: 1, timeouts: 0 },
    { route: '/s/[host]/collections/[handle]', ttfbP75: 996, ttfbP95: 1313, invocations: 84, errors: 0, timeouts: 0 },
    { route: '/api/cron/studio', ttfbP75: 47, ttfbP95: 104, invocations: 1440, errors: 0, timeouts: 0 },
    { route: '/api/cron/outbox', ttfbP75: null, ttfbP95: null, invocations: 0, errors: 0, timeouts: 0 },
  ],
}
const routes = [
  rollup('console', '/console/products/[handle]', 'nav', many(1180)),
  rollup('console', '/console/orders', 'nav', many(300)),
  rollup('shop', '/collections/[handle]', 'lcp', many(2900)),
  rollup('shop', '/collections/[handle]', 'inp', many(150)),
  rollup('admin', '/admin', 'nav', many(1120)),
]

describe('pages', () => {
  const rows = pageRows(routes, vercel)
  it('joins Vercel and the browser by surface and template, worst first', () => {
    const product = rows.find((r) => r.key === 'console:/console/products/[handle]')!
    expect(product).toMatchObject({ name: 'Console › a product', calls: 125, serverP95: 1329, tone: 'outside', metric: 'nav' })
    expect(rows.find((r) => r.key === 'shop:/collections/[handle]')).toMatchObject({ calls: 84, metric: 'lcp', tone: 'outside' })
    expect(rows.find((r) => r.key === 'console:/console/orders')).toMatchObject({ calls: null, tone: 'inside' })
    expect(rows.at(-1)!.tone).toBe('inside')
    expect(rows.some((r) => r.route.includes('cron'))).toBe(false)
  })
  it('a page Vercel saw and no browser reported has too few clicks', () => {
    expect(pageRows([], vercel).find((r) => r.surface === 'console')!.tone).toBe('few')
  })
  it('filters by surface and by a missed target, and pages', () => {
    expect(filterPages(rows, { surface: 'console', outside: false }).every((r) => r.surface === 'console')).toBe(true)
    expect(filterPages(rows, { surface: null, outside: true }).every((r) => r.tone === 'outside' || r.tone === 'near')).toBe(true)
    const s = pageSlice(Array.from({ length: 45 }, (_, i) => i), 3, 20)
    expect(s).toMatchObject({ page: 3, pages: 3, first: 41 }); expect(s.shown).toHaveLength(5)
    expect(pageSlice([1], 9).page).toBe(1)
  })
})

describe('cards and figures', () => {
  it('four cards in the drawn order, each judged on its own headline', () => {
    const cards = surfaceCards(routes, pageRows(routes, vercel))
    expect(cards.map((c) => c.name)).toEqual(['Shoppers', 'Merchants', 'Partners', 'Staff'])
    expect(cards[0]).toMatchObject({ tone: 'outside', caption: 'LCP p75', good: '2.0 s', limit: '2.5 s' })
    expect(cards[3]).toMatchObject({ tone: 'outside', serverP95: '—' })
    expect(cards[2]).toMatchObject({ tone: 'few', value: null, inp: '—', inside: '—' })
    expect(cards[1]?.serverP95).toBe('1,329 ms')
  })
  it('clicks measured and the share inside the limit, signed-in surfaces only', () => {
    const f = clicksFigures(routes)
    expect(f.clicks).toBe(120)
    expect(f.inside).toBeGreaterThan(0.3); expect(f.inside).toBeLessThan(0.4)
  })
})

describe('database and jobs', () => {
  it('names a statement a person knows, else its text', () => {
    expect(statementName({ text: 'select b.oid, b.typarray from pg_catalog.pg_type a', role: 'frata_app' })).toBe('Type list on a new connection')
    expect(statementName({ text: 'select 1', role: 'authenticator' })).toBe('PostgREST role settings')
    expect(statementName({ text: 'select * from orders', role: 'frata_app' })).toBe('select * from orders')
  })
  it('new connections are the type list\'s calls', () => {
    expect(newConnections([{ id: 'a', role: 'r', text: 'x typarray', calls: 5, totalMs: 1, meanMs: 1, maxMs: 1 }, { id: 'b', role: 'r', text: 'y', calls: 9, totalMs: 1, meanMs: 1, maxMs: 1 }])).toBe(5)
    expect(newConnections([])).toBeNull()
  })
  it('schedules in words and runs a day', () => {
    expect(cronEvery('* * * * *')).toEqual({ words: 'Every minute', perDay: 1440 })
    expect(cronEvery('*/10 * * * *')).toEqual({ words: 'Every 10 min', perDay: 144 })
    expect(cronEvery('23 * * * *')).toEqual({ words: 'Every hour', perDay: 24 })
    expect(cronEvery('17 3 * * *')).toEqual({ words: 'Every day', perDay: 1 })
  })
  it('a job that ran less than half as often as scheduled is late; without Vercel it is unknown', () => {
    const crons = [{ path: '/api/cron/studio', schedule: '* * * * *' }, { path: '/api/cron/outbox', schedule: '17 3 * * *' }, { path: '/api/cron/drain', schedule: '*/5 * * * *' }]
    const rows = jobRows(crons, vercel)
    expect(rows.map((r) => [r.name, r.late])).toEqual([['Studio', false], ['Outbox safety net', true], ['Drain', true]])
    expect(jobRows(crons, null).every((r) => r.late === null && r.runs === null)).toBe(true)
  })
})

describe('timings export', () => {
  it('one line per period and measure, quoted', () => {
    const csv = timingsCsv([...routes, rollup('console', '/console/products/[handle]', 'nav', many(600), '2026-11-28')], { surface: 'console', route: '/console/products/[handle]', name: 'x' })
    const lines = csv.trim().split('\r\n')
    expect(lines[0]).toBe('"Period","Measure","Events","p75 (ms)","p95 (ms)"')
    expect(lines).toHaveLength(3)
    expect(lines[1]).toMatch(/^"2026-11-28","nav","40",/)
    expect(csv).not.toContain('orders')
  })
})
