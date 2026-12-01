// Settings › Store details' "What you sell" saves on a real Postgres, as frata_app (plan docs/plans/2026-11-23-c1-category-
// packs.md, C1b·3; security review 2026-11-29 MED-2 and LOW-4, tenancy review MEDs): "Save what you sell" writes the list
// alone (the name, tagline, pickup PIN code and store words stay as stored), adds the new packs' starting charts to a store
// that has types, moves the untouched starting HSN, and says so in the Activity row; the page's own save leaves the list
// and the types alone; after handover the partner saves the page with a list stored out of order or twice over, and is
// refused a change to it. Sign-in is mocked; everything else is real. Skipped unless INT_DB_HOST is set. Its own store.
import { randomUUID } from 'node:crypto'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'
const T = randomUUID()
const OWNER = randomUUID(), PARTNER = randomUUID()
let who: { userId: string; role: string } = { userId: OWNER, role: 'owner' }

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: () => unknown) => f }))
vi.mock('next/server', () => ({ after: (f: () => void) => f() }))
vi.mock('@/lib/queries/storefront', () => ({ refreshShop: () => {}, shopCached: (_n: string, _s: string, f: unknown) => f, refreshHosts: () => {}, hostFor: (s: string) => `${s}.test` }))
vi.mock('@/lib/auth/require-member', async (orig) => ({
  ...(await orig<typeof import('@/lib/auth/require-member')>()),
  requireMember: async (allowed: readonly string[]) => {
    if (!allowed.includes(who.role)) return { ok: false, reason: 'no_access', message: 'You do not have access to this store' }
    const m = { tenantId: T, tenantName: 'Sells test', role: who.role, supportSessionId: null }
    return { ok: true, userId: who.userId, email: 'x@example.in', membership: m, all: [m], staffRole: null }
  },
}))

describe.skipIf(!host)('Settings › Store details: What you sell (C1b·3)', () => {
  let su: ReturnType<typeof postgres>
  let A: typeof import('../actions')
  let S: typeof import('@/domains/settings/sections')
  let read: () => Promise<Record<string, unknown>>
  const types = async () => (await su`select name from product_types where tenant_id = ${T} order by name`).map((r) => r.name as string)
  beforeAll(async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    su = postgres(process.env.INT_DB_SUPER_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 1, onnotice: () => {} })
    await su`insert into tenants (id, slug, name) values (${T}, ${'sells-' + T.slice(0, 8)}, 'Sells test')`
    await su`insert into shop_settings (tenant_id, support_email, home_state, sells, default_hsn, tagline, pickup_pincode, shop_language)
      values (${T}, 'care@example.in', '29', ${['women']}, '6204', 'Hand block prints', '302001', 'hi')`
    await su`insert into members (tenant_id, user_id, role) values (${T}, ${OWNER}, 'owner')`
    await su`insert into product_types (tenant_id, name, size_chart) values (${T}, 'Kurta set · Women', '{"columns":[],"rows":[],"howToMeasure":""}'), (${T}, 'One size', '{"columns":[],"rows":[],"howToMeasure":""}')`
    A = await import('../actions')
    S = await import('@/domains/settings/sections')
    const { withTenant } = await import('@/lib/db/tenant')
    const { shopSettings } = await import('@/lib/db/schema')
    const { eq } = await import('drizzle-orm')
    read = async () => (await withTenant(T, (tx) => tx.select().from(shopSettings).where(eq(shopSettings.tenantId, T))))[0] as Record<string, unknown>
  })
  afterAll(async () => {
    if (!su) return
    for (const t of ['audit_events', 'notices', 'product_types', 'members', 'partner_links', 'shop_settings']) await su`delete from ${su(t)} where tenant_id = ${T}`
    await su`delete from tenants where id = ${T}`
    await su.end()
  })
  const as = (userId: string, role: string) => { who = { userId, role } }
  const page = async (change: Record<string, unknown> = {}) => {
    const row = await read()
    return A.saveSection(T, 'store', { ...S.formValues(S.sectionFor('store')!, { ...row, name: 'Sells test' }), ...change } as never, row.version as number)
  }
  const sells = async (list: unknown, version?: number) => A.saveSection(T, 'store', { sells: list } as never, version ?? ((await read()).version as number), undefined, 'sells')

  it('"Save what you sell" writes the list alone: the rest of Store details stays as stored', async () => {
    as(OWNER, 'owner')
    expect(await sells(['ethnic', 'kids', 'women'])).toMatchObject({ ok: true })
    expect(await read()).toMatchObject({ sells: ['women', 'kids', 'ethnic'], tagline: 'Hand block prints', pickupPincode: '302001', shopLanguage: 'hi', defaultHsn: '6211' })
    expect((await su`select name from tenants where id = ${T}`)[0]!.name).toBe('Sells test')
    // Kids' chart is new; ethnic's is women's, already there.
    expect(await types()).toEqual(['Kids', 'Kurta set · Women', 'One size'])
    const [a] = await su`select detail from audit_events where tenant_id = ${T} and action = 'settings.store' order by at desc limit 1`
    expect(a!.detail).toEqual({ fields: ['sells'], sells: { added: ['kids', 'ethnic'], removed: [] }, hsn: { from: '6204', to: '6211' } })
  })

  it('refuses what is not the part, a key not in the list and an old version, changing nothing', async () => {
    as(OWNER, 'owner')
    const before = await read()
    expect(await A.saveSection(T, 'store', { sells: ['women'], tagline: '' } as never, before.version as number, undefined, 'sells')).toEqual({ ok: false, error: 'This page is out of date. Reload it.' })
    expect(await A.saveSection(T, 'contact', { sells: ['women'] } as never, before.version as number, undefined, 'sells')).toEqual({ ok: false, error: 'This page is out of date. Reload it.' })
    expect(await sells(['women', 'toys'])).toEqual({ ok: false, error: 'Fix the marked fields, then save.', errors: { sells: 'Choose from the list.' } })
    expect(await sells('women')).toMatchObject({ ok: false, errors: { sells: 'Choose from the list.' } })
    expect(await sells(['women'], (before.version as number) - 1)).toMatchObject({ ok: false, conflict: true })
    expect(await read()).toEqual(before)
  })

  it('the page’s own save leaves the list, the types and the HSN alone; removing a pack deletes nothing', async () => {
    as(OWNER, 'owner')
    expect(await page({ tagline: 'Block prints from Jaipur' })).toMatchObject({ ok: true })
    expect(await read()).toMatchObject({ sells: ['women', 'kids', 'ethnic'], tagline: 'Block prints from Jaipur', defaultHsn: '6211' })
    expect(await sells(['kids'])).toMatchObject({ ok: true })
    expect(await types()).toEqual(['Kids', 'Kurta set · Women', 'One size'])
    // The HSN was still the old list's starting code (6211), so it follows kids' own.
    const { startingHsn } = await import('@/domains/catalogue/packs')
    expect((await read()).defaultHsn).toBe(startingHsn(['kids']))
  })

  it('a merchant’s own HSN is never replaced', async () => {
    as(OWNER, 'owner')
    await su`update shop_settings set default_hsn = '6109' where tenant_id = ${T}`
    expect(await sells(['kids', 'beauty'])).toMatchObject({ ok: true })
    expect(await read()).toMatchObject({ sells: ['kids', 'beauty'], defaultHsn: '6109' })
  })

  it('after handover the partner saves the page with the list stored out of order and twice over, and can’t change it', async () => {
    const email = `p-${T.slice(0, 8)}@example.in`
    const [p] = await su`insert into partners (user_id, email, name, business_name, phone, city, services, work_url, brands_now, terms_version, agreed_at, approved_at)
      values (${PARTNER}, ${email}, 'Pia', 'Pia Studio', '919845012346', 'Jaipur', '{}', '', '1-4', 1, now(), now()) returning id`
    const [pm] = await su`insert into partner_members (partner_id, user_id, email, role, accepted_at) values (${p!.id}, ${PARTNER}, ${email}, 'owner', now()) returning id`
    await su`insert into partner_links (tenant_id, partner_id, share_bps, share_months, notice_days) values (${T}, ${p!.id}, 2000, 24, 90)`
    await su`insert into members (tenant_id, user_id, role, partner_member_id) values (${T}, ${PARTNER}, 'partner', ${pm!.id})`
    await su`update shop_settings set sells = ${['beauty', 'kids', 'kids']} where tenant_id = ${T}`
    as(PARTNER, 'partner')
    expect(S.formValues(S.sectionFor('store')!, await read()).sells).toEqual(['beauty', 'kids', 'kids'])
    expect(await page({ tagline: 'A partner’s line' })).toMatchObject({ ok: true })
    expect(await read()).toMatchObject({ tagline: 'A partner’s line', sells: ['beauty', 'kids', 'kids'] })
    expect(await sells(['kids', 'beauty'])).toMatchObject({ ok: true })
    const v = (await read()).version
    expect(await sells(['kids'])).toEqual({ ok: false, locked: true, error: 'Only the owner or a Manager can change this now.' })
    expect(await page({ sells: ['women'] })).toMatchObject({ ok: false, locked: true })
    expect(await read()).toMatchObject({ version: v, sells: ['beauty', 'kids', 'kids'] })
    // Ask the owner on Store details (C1b·3b, drizzle/0191): one line, for owners and Managers, at the page's own address.
    expect(await A.askOwnerAction('store')).toEqual({ ok: true })
    expect(await A.askOwnerAction('store')).toEqual({ ok: true })
    expect((await su`select count(*)::int n from notices where tenant_id = ${T} and source_kind = 'ask_owner' and href = '/console/settings/store'`)[0]!.n).toBe(1)
  })
})
