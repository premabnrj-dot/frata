// Speed plan 1·7 and 3·5 (impact review 2026-11-30, MEDIUM: these reads had no test). On a real Postgres (the proof's
// shop A; skipped unless INT_DB_HOST is set): the console shell's one read equals each part read on its own; a failed
// shell read leaves the trial line, the banner and the pause to read their own; Home's one snapshot equals its setup
// and Today read apart, and a failing Today leaves the setup card; the product editor's one read finds the product by
// handle and its old handle; risk facts with the cached median passed in equal those that read the median themselves.
import { describe, expect, it, vi } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'
const A = '11111111-1111-1111-1111-111111111111'

// Next's data cache does not exist here: shopCached reads straight through (as customers-list.int.test does).
vi.mock('@/lib/queries/storefront', () => ({ shopCached: (_n: string, _s: string, fn: (...a: unknown[]) => unknown) => fn }))
// Home's savepoint: a Today that fails (queueCountsWith throws on demand) must leave the setup card.
const failToday = { on: false }
vi.mock('@/lib/queries/orders', async (orig) => {
  const real = await orig<typeof import('@/lib/queries/orders')>()
  return { ...real, queueCountsWith: (...a: Parameters<typeof real.queueCountsWith>) => failToday.on ? Promise.reject(new Error('today failed')) : real.queueCountsWith(...a) }
})

describe.skipIf(!host)('console reads on a real database', () => {
  const env = () => { process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}` }

  it('the shell equals its parts; the billing reads stand without it', async () => {
    env()
    const { withTenant } = await import('@/lib/db/tenant')
    const { readFactsIn } = await import('@/lib/modules/facts')
    const { trialFactsIn, shopPauseIn } = await import('@/lib/billing/trial-facts')
    const { consoleShell } = await import('../shell')
    const now = new Date()
    const s = await consoleShell(A, true)
    const [facts, trial, pause] = await withTenant(A, async (tx) => Promise.all([readFactsIn(tx, A, now), trialFactsIn(tx, A), shopPauseIn(tx, A)]))
    expect((await s.modules).facts).toEqual(facts)
    expect(s.trial).toEqual(trial)
    expect(s.pause).toEqual(pause)
    expect(s.failing(now)).toBeNull()
    // A member who does not manage the shop: the apps, nothing of the trial.
    const staff = await consoleShell(A, false)
    expect((await staff.modules).facts).toEqual(facts)
    expect([staff.trial, staff.pause]).toEqual([null, null])
  })

  it('a failed shell read: the trial line, the plan row and the pause read their own', async () => {
    env()
    vi.resetModules()
    vi.doMock('../shell', async (orig) => ({ ...(await orig<typeof import('../shell')>()), consoleShell: () => Promise.reject(new Error('shell failed')) }))
    const { shopTrial, planLine, billingBanner } = await import('../billing')
    const { shopPauseFor } = await import('../trial-pause')
    const { withTenant } = await import('@/lib/db/tenant')
    const { trialFactsIn, shopPauseIn } = await import('@/lib/billing/trial-facts')
    const m = { tenantId: A, role: 'owner' as const, supportSessionId: null }
    const [trial, pause] = await withTenant(A, async (tx) => Promise.all([trialFactsIn(tx, A), shopPauseIn(tx, A)]))
    const t = await shopTrial(m)
    expect(t === null).toBe(trial === null)
    if (t) expect(t.extended).toBe(!!trial!.facts.extendedAt)
    await expect(planLine(m)).resolves.not.toBe('not_allowed')
    await billingBanner(m) // answers (null or a notice), never the shell's error
    expect(await shopPauseFor(m)).toEqual(pause)
    expect(await shopTrial({ tenantId: A, role: 'staff' })).toBeNull()
    vi.doUnmock('../shell')
    vi.resetModules()
  })

  it('Home: one snapshot equals setup and Today read apart; a failing Today leaves the setup card', async () => {
    env()
    const { homeFor, todaySummary } = await import('../today')
    const { setupFor } = await import('../settings')
    const now = new Date()
    const [home, setup, today] = [await homeFor(A, now), await setupFor(A), await todaySummary(A, now)]
    expect(home.setup).toEqual(setup)
    expect(home.today).toEqual(setup?.open ? today : null)
    if (setup?.open) {
      failToday.on = true
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        const h = await homeFor(A, now)
        expect(h.setup).toEqual(setup)
        expect(h.today).toBeNull()
      } finally { failToday.on = false; spy.mockRestore() }
    }
  })

  it('the product editor: one read by handle; an old handle comes back as found with no data (the page redirects)', async () => {
    env()
    const { withTenant } = await import('@/lib/db/tenant')
    const { products, productHandleHistory } = await import('@/lib/db/schema-catalogue')
    const { eq } = await import('drizzle-orm')
    const { productEditorFor } = await import('../catalogue')
    const [p] = await withTenant(A, (tx) => tx.select({ id: products.id, handle: products.handle, title: products.title }).from(products).where(eq(products.tenantId, A)).limit(1))
    expect(p).toBeDefined()
    const r = await productEditorFor(A, p!.handle, 'owner')
    expect(r.found).toEqual(p)
    expect(r.data?.product.id).toBe(p!.id)
    expect(r.data?.shop).not.toBeNull()
    const old = `old-${p!.handle}-${Date.now() % 100000}`
    // History is kept (the app may not delete it): a fresh name each run.
    await withTenant(A, (tx) => tx.insert(productHandleHistory).values({ tenantId: A, productId: p!.id, handle: old }))
    const o = await productEditorFor(A, old, 'owner')
    expect(o.found?.handle).toBe(p!.handle)
    expect(o.data).toBeNull()
    expect((await productEditorFor(A, 'no-such-product-handle', 'owner')).found).toBeNull()
  })

  it('risk facts with the cached median passed in equal those that read it themselves', async () => {
    env()
    const { withTenant } = await import('@/lib/db/tenant')
    const { orders } = await import('@/lib/db/schema-orders')
    const { eq } = await import('drizzle-orm')
    const { riskFactsWith, riskMedianFor } = await import('../order-risk')
    const now = new Date()
    const ids = (await withTenant(A, (tx) => tx.select({ id: orders.id }).from(orders).where(eq(orders.tenantId, A)).limit(20))).map((o) => o.id)
    const median = await riskMedianFor(A, now)
    expect(median).not.toBeUndefined() // the cached loader answered (through shopCached), not the fallback
    const [read, passed] = await withTenant(A, async (tx) => [await riskFactsWith(tx, A, { ids }, now), await riskFactsWith(tx, A, { ids }, now, median)])
    expect(passed).toEqual(read)
  })
})
