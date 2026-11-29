import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { p75 as trafficP75 } from '@/domains/analytics/traffic'
import { BUCKETS, bucketOf, countOf, histogramOf, lowerOf, mergeBuckets, middleOf, percentile, shareWithin, upperOf } from '../histogram'
import { MAX_REPORT_ENTRIES, ReportZ, deploymentOf, toPerfRows } from '../report'
import { APP_ROUTES, routeOf, shopRouteOf } from '../routes'
import { SAMPLE, SHOP_SAMPLE } from '../sampling'
import { statementDeltas } from '../statements'
import { TARGETS, targetOf } from '../targets'
import { breaches, verdictOf } from '../verdict'

/** A deterministic stream of values (a log-normal-ish page time around `mid` ms). */
function values(n: number, mid: number, seed: number): number[] {
  let s = seed
  const rnd = () => { s = (s * 1_103_515_245 + 12_345) % 2_147_483_648; return s / 2_147_483_648 }
  return Array.from({ length: n }, () => Math.round(mid * Math.exp((rnd() + rnd() + rnd() - 1.5) * 1.2)))
}
const exactQuantile = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.ceil(q * v.length) - 1]!

describe('histogram — the beacon\'s 64 log buckets', () => {
  it('uses the SQL index floor(ln(v+1)/ln 1.2), capped at 63', () => {
    expect(bucketOf(0)).toBe(0)
    expect(bucketOf(200)).toBe(Math.floor(Math.log(201) / Math.log(1.2)))
    expect(bucketOf(600_000)).toBe(63)
    expect(bucketOf(-5)).toBe(0)
    for (const v of [1, 9, 50, 400, 2500, 10_000]) {
      const i = bucketOf(v)
      expect(v).toBeGreaterThanOrEqual(lowerOf(i) - 1e-9)
      expect(v).toBeLessThan(upperOf(i))
    }
  })

  it('24 hourly histograms merged are the day\'s, and its p75 is the exact p75 within one bucket', () => {
    const hours = Array.from({ length: 24 }, (_, h) => values(50 + h * 7, 300 + h * 20, h + 1))
    const day = hours.flat()
    const merged = mergeBuckets(hours.map(histogramOf))
    expect(merged).toEqual(histogramOf(day))
    expect(countOf(merged)).toBe(day.length)
    for (const q of [0.5, 0.75, 0.95]) {
      const est = percentile(merged, q)!
      expect(Math.abs(bucketOf(est) - bucketOf(exactQuantile(day, q)))).toBeLessThanOrEqual(1)
    }
  })

  it('28 daily merges of hourly merges equal one 28-day histogram (association)', () => {
    const days = Array.from({ length: 28 }, (_, d) => Array.from({ length: 24 }, (_, h) => histogramOf(values(10, 400, d * 24 + h + 7))))
    const byDay = mergeBuckets(days.map(mergeBuckets))
    const flat = mergeBuckets(days.flat())
    expect(byDay).toEqual(flat)
    expect(byDay).toHaveLength(BUCKETS)
  })

  it('reads a percentile as the bucket\'s geometric middle, the same engine as Console › Analytics', () => {
    const h = histogramOf([100, 100, 100, 100])
    expect(percentile(h, 0.75)).toBeCloseTo(middleOf(bucketOf(100)))
    expect(trafficP75(h)).toBe(percentile(h, 0.75))
    expect(percentile([], 0.75)).toBeNull()
  })

  it('counts the share inside a limit, exact to the bucket the limit falls in', () => {
    expect(shareWithin(histogramOf([10, 20, 30, 5000]), 1000)).toBe(0.75)
    expect(shareWithin([], 100)).toBeNull()
    const v = values(5000, 500, 3)
    const exact = v.filter((x) => x <= 1000).length / v.length
    const est = shareWithin(histogramOf(v), 1000)!
    const k = bucketOf(1000)
    const inBucket = v.filter((x) => bucketOf(x) === k).length / v.length
    expect(Math.abs(est - exact)).toBeLessThanOrEqual(inBucket + 1e-9)
  })
})

describe('verdict — p75 ≤ good and 95 % inside the limit', () => {
  const nav = targetOf('nav')!
  it('is met only when both hold', () => {
    expect(verdictOf(histogramOf(Array(100).fill(300)), nav).state).toBe('met')
    // p75 fine, but 10 % past the limit
    expect(verdictOf(histogramOf([...Array(90).fill(300), ...Array(10).fill(3000)]), nav).state).toBe('missed')
    // p75 over good, all inside the limit
    expect(verdictOf(histogramOf(Array(100).fill(800)), nav).state).toBe('missed')
  })
  it('gives no verdict on too few events', () => {
    expect(verdictOf(histogramOf(Array(5).fill(5000)), nav).state).toBe('too_few')
  })
  it('names each browser target missed on a surface it applies to', () => {
    const slow = histogramOf(Array(50).fill(1400))
    const got = breaches([
      { surface: 'console', metric: 'nav', buckets: slow },
      { surface: 'shop', metric: 'nav', buckets: slow }, // nav is not a shop target
      { surface: 'admin', metric: 'inp', buckets: histogramOf(Array(50).fill(40)) },
    ])
    expect(got.map((b) => `${b.surface}:${b.targetId}`)).toEqual(['console:nav'])
  })
})

describe('targets — the one table', () => {
  it('has unique ids, good under limit, and the skill points here instead of repeating numbers', () => {
    expect(new Set(TARGETS.map((t) => t.id)).size).toBe(TARGETS.length)
    for (const t of TARGETS) expect(t.good).toBeLessThan(t.limit)
    const skill = readFileSync('.claude/skills/frata-architecture/reference/speed.md', 'utf8')
    expect(skill).toContain('src/domains/speed/targets.ts')
    expect(skill).not.toMatch(/\| Click to the new page’s content \| ≤ 500 ms/)
  })
  it('samples every signed-in load and the beacon\'s constant on shops', () => {
    expect(SAMPLE).toEqual({ console: 1, admin: 1, partner: 1, shop: SHOP_SAMPLE })
  })
})

describe('routes — templates only, from the allow-list', () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n).replaceAll('\\', '/')
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('/page.tsx') ? [p] : []
  })
  it('lists every Console, Admin and partner page in src/app', () => {
    const pages = walk('src/app').map((p) => p.replace(/^src\/app/, '').replace(/\/page\.tsx$/, '').replace(/\/\([^)/]*\)/g, '') || '/')
      .filter((p) => /^\/(console|admin|partner)(\/|$)/.test(p)).sort()
    expect([...APP_ROUTES].sort()).toEqual(pages)
  })
  it('strips ids, prefers a static page, refuses what is no page of ours', () => {
    expect(routeOf('/console/orders/1042')).toEqual({ surface: 'console', route: '/console/orders/[number]' })
    expect(routeOf('/console/products/new')).toEqual({ surface: 'console', route: '/console/products/new' })
    expect(routeOf('/console/products/blue-kurta/')).toEqual({ surface: 'console', route: '/console/products/[handle]' })
    expect(routeOf('/admin/merchants/7c9f/plan')).toEqual({ surface: 'admin', route: '/admin/merchants/[id]/plan' })
    expect(routeOf('/console/preview')).toEqual({ surface: 'console', route: '/console/preview/[[...path]]' })
    expect(routeOf('/console/preview/products/x')).toEqual({ surface: 'console', route: '/console/preview/[[...path]]' })
    expect(routeOf('/partner')).toEqual({ surface: 'partner', route: '/partner' })
    expect(routeOf('/console/orders?q=9876543210')).toBeNull()
    expect(routeOf('/console/9876543210')).toBeNull()
    expect(routeOf('/s/shop/products')).toBeNull()
    expect(routeOf('https://evil.example/console')).toBeNull()
  })
  it('maps a shop path shape to its template', () => {
    expect(shopRouteOf('/products/blue-kurta')).toBe('/products/[handle]')
    expect(shopRouteOf('/collections/summer')).toBe('/collections/[handle]')
    expect(shopRouteOf('/products/page')).toBe('/products/page/[n]')
    expect(shopRouteOf('/')).toBe('/')
    expect(shopRouteOf('other')).toBe('other')
    expect(shopRouteOf(undefined)).toBe('other')
  })
})

describe('report — what /api/perf accepts', () => {
  it('refuses a body that names a tenant, or any key it doesn\'t know', () => {
    expect(ReportZ.safeParse({ e: [{ p: '/console', m: 'nav', v: 200 }], tenantId: '11111111-1111-1111-1111-111111111111' }).success).toBe(false)
    expect(ReportZ.safeParse({ e: [{ p: '/console', m: 'nav', v: 200, t: 'x' }] }).success).toBe(false)
    expect(ReportZ.safeParse({ e: [{ p: '/console', m: 'bag', v: 200 }] }).success).toBe(false)
    expect(ReportZ.safeParse({ e: Array(MAX_REPORT_ENTRIES + 1).fill({ p: '/console', m: 'nav', v: 1 }) }).success).toBe(false)
  })
  it('keeps templates on the checked surface only, values clamped', () => {
    const r = ReportZ.parse({ e: [{ p: '/console/orders/1042', m: 'nav', v: 512.6 }, { p: '/admin', m: 'nav', v: 1 }, { p: '/console/nope/x/y', m: 'lcp', v: 1 }, { p: '/console', m: 'lcp', v: 500_000 }, { p: '/console', m: 'cls', v: 50_000 }] })
    expect(toPerfRows(r, 'console')).toEqual([
      { r: '/console/orders/[number]', m: 'nav', v: 513 }, { r: '/console', m: 'lcp', v: 60_000 }, { r: '/console', m: 'cls', v: 10_000 },
    ])
  })
  it('names a deployment by its commit only', () => {
    expect(deploymentOf('4BCF452A1234567890abcdef')).toBe('4bcf452a1234')
    expect(deploymentOf('not a sha')).toBe('')
    expect(deploymentOf(undefined)).toBe('')
  })
})

describe('statements — an hour between two snapshots', () => {
  const s = (id: string, calls: number, totalMs: number) => ({ id, role: 'frata_app', text: `select ${id}`, calls, totalMs, maxMs: 9 })
  it('subtracts the snapshot before, counts a new or reset statement whole, drops an idle one', () => {
    const got = statementDeltas([s('a', 100, 500), s('b', 50, 100), s('c', 10, 10)], [s('a', 130, 650), s('b', 5, 40), s('c', 10, 10), s('d', 3, 3)])
    expect(got.map((d) => [d.id, d.calls, d.totalMs])).toEqual([['a', 30, 150], ['b', 5, 40], ['d', 3, 3]])
    expect(got[0]!.meanMs).toBe(5)
  })
  it('counts everything whole after a reset of the whole view, or with no snapshot before', () => {
    expect(statementDeltas([s('a', 100, 500)], [s('a', 130, 650)], true)[0]!.calls).toBe(130)
    expect(statementDeltas(null, [s('a', 1, 2)])[0]!.calls).toBe(1)
  })
})
