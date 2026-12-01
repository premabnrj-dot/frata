// Settings › Policies on a real Postgres, as frata_app, where CI's vitest list runs it (S5a·4c, security review LOW-4):
//  1. policiesPage, the page's one transaction: the store's own settings row, its own words only (never another store's),
//     no brand look for a theme store, PP1's two facts (an owner; asked today, this page and this store only), and a store
//     whose only member is staff reads as having no owner;
//  2. the PP1 lock on the policy pages' words (owner-only.int.test.ts holds the whole of PP1; this is its savePolicyText
//     part, duplicated where CI runs): before handover the partner saves, after it the partner is refused in words for one
//     page and for every page in one save, and never spends the store's count; the owner then saves.
// Sign-in is mocked; everything else is real. Skipped unless INT_DB_HOST is set. Two stores of its own (fresh ids), left.
import { randomUUID } from 'node:crypto'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'
const T = randomUUID(), U = randomUUID()
const OWNER = randomUUID(), PARTNER = randomUUID(), STAFF = randomUUID()
let who: { userId: string; role: string } = { userId: PARTNER, role: 'partner' }

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: () => unknown) => f }))
vi.mock('next/server', () => ({ after: (f: () => void) => f() }))
vi.mock('@/lib/queries/storefront', () => ({ refreshShop: () => {}, shopCached: (_n: string, _s: string, f: unknown) => f, refreshHosts: () => {}, hostFor: (s: string) => `${s}.test` }))
vi.mock('@/lib/auth/require-member', async (orig) => ({
  ...(await orig<typeof import('@/lib/auth/require-member')>()),
  requireMember: async (allowed: readonly string[]) => {
    if (!allowed.includes(who.role)) return { ok: false, reason: 'no_access', message: 'You do not have access to this store' }
    const m = { tenantId: T, tenantName: 'Policies page test', role: who.role, supportSessionId: null }
    return { ok: true, userId: who.userId, email: 'x@example.in', membership: m, all: [m], staffRole: null }
  },
}))

describe.skipIf(!host)('Settings › Policies (S5a·4)', () => {
  let su: ReturnType<typeof postgres>
  beforeAll(async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    su = postgres(process.env.INT_DB_SUPER_URL ?? process.env.ADMIN_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 1, onnotice: () => {} })
    await su`insert into tenants (id, slug, name) values (${T}, ${'pol-t-' + T.slice(0, 8)}, 'Policies page test'), (${U}, ${'pol-u-' + U.slice(0, 8)}, 'Another store')`
    await su`insert into shop_settings (tenant_id, support_email, home_state, return_days, refund_days_min, refund_days_max) values (${T}, 'care@t.example.in', '29', 10, 7, 10), (${U}, 'care@u.example.in', '27', 30, 21, 30)`
    await su`insert into shop_policies (tenant_id, kind, body, updated_by) values (${T}, 'terms', 'T''s terms.', ${OWNER}), (${U}, 'terms', 'U''s terms.', ${STAFF}), (${U}, 'privacy', 'U''s privacy.', ${STAFF})`
    const email = `p-${T.slice(0, 8)}@example.in`
    const [p] = await su`insert into partners (user_id, email, name, business_name, phone, city, services, work_url, brands_now, terms_version, agreed_at, approved_at)
      values (${PARTNER}, ${email}, 'Pia', 'Pia Studio', '919845012345', 'Jaipur', '{}', '', '1-4', 1, now(), now()) returning id`
    const [pm] = await su`insert into partner_members (partner_id, user_id, email, role, accepted_at) values (${p!.id}, ${PARTNER}, ${email}, 'owner', now()) returning id`
    await su`insert into partner_links (tenant_id, partner_id, share_bps, share_months, notice_days) values (${T}, ${p!.id}, 2000, 24, 90)`
    await su`insert into members (tenant_id, user_id, role, partner_member_id) values (${T}, ${PARTNER}, 'partner', ${pm!.id})`
    await su`insert into members (tenant_id, user_id, role) values (${U}, ${STAFF}, 'staff')`
  })
  afterAll(async () => { await su?.end() })

  it('policiesPage reads this store only, in one transaction, with PP1’s two facts', async () => {
    const { policiesPage } = await import('@/lib/queries/settings')
    const now = new Date()
    const t = await policiesPage(T, 'policies', now)
    expect(t.shop?.settings).toMatchObject({ tenantId: T, supportEmail: 'care@t.example.in', returnDays: 10, refundDaysMin: 7, refundDaysMax: 10 })
    expect(t.shop?.settings).not.toHaveProperty('shipCostDelivery') // a merchant's cost never rides this row (ADR-0003)
    expect(t.overrides).toEqual({ terms: 'T\'s terms.' })
    expect(t.look).toBeNull() // a theme store: no brand record
    expect(t.owner).toEqual({ hasOwner: false, askedToday: false }) // the partner is still building it
    // Asked today: this page, this store, since the India day began.
    await su`insert into notices (tenant_id, type, source_kind, href, by) values (${U}, 'needs_you', 'ask_owner', '/console/settings/policies', ${STAFF})`
    await su`insert into notices (tenant_id, type, source_kind, href, by, created_at) values (${T}, 'needs_you', 'ask_owner', '/console/settings/policies', ${PARTNER}, now() - interval '2 days')`
    await su`insert into notices (tenant_id, type, source_kind, href, by) values (${T}, 'needs_you', 'ask_owner', '/console/settings/contact', ${PARTNER})`
    expect((await policiesPage(T, 'policies', now)).owner.askedToday).toBe(false)
    await su`insert into notices (tenant_id, type, source_kind, href, by) values (${T}, 'needs_you', 'ask_owner', '/console/settings/policies', ${PARTNER})`
    expect((await policiesPage(T, 'policies', now)).owner.askedToday).toBe(true)
    expect((await policiesPage(T, null, now)).owner.askedToday).toBe(false) // not asked for: not read
    const u = await policiesPage(U, 'policies', now)
    expect(u.overrides).toEqual({ terms: 'U\'s terms.', privacy: 'U\'s privacy.' })
    expect(u.shop?.settings).toMatchObject({ tenantId: U, returnDays: 30 })
    expect(u.owner.hasOwner).toBe(false) // staff only: no owner
  })

  it('the policy pages’ words: the partner saves before handover; after it is refused whole, without spending the count', async () => {
    const A = await import('@/app/(console)/console/settings/actions')
    const policy = async () => (await su`select kind, body from shop_policies where tenant_id = ${T} order by kind`)
    const counted = async () => Number((await su`select coalesce(sum(n), 0)::int n from rate_limits where key = encode(sha256(convert_to(${'policy_save:shop:' + T}, 'UTF8')), 'hex')`)[0]!.n)
    who = { userId: PARTNER, role: 'partner' }
    expect(await A.savePolicyText(T, 'privacy', 'Pia’s privacy.')).toEqual({ ok: true })
    expect(await A.savePolicyPages(T, [{ kind: 'privacy', body: null }, { kind: 'shipping', body: 'Pia’s shipping.' }])).toEqual({ ok: true })
    expect(await policy()).toEqual([{ kind: 'shipping', body: 'Pia’s shipping.' }, { kind: 'terms', body: 'T\'s terms.' }])
    const before = await counted()
    expect(before).toBe(2)
    await su`insert into members (tenant_id, user_id, role) values (${T}, ${OWNER}, 'owner')`
    for (let i = 0; i < 12; i++) expect(await A.savePolicyText(T, 'terms', 'A partner’s terms.')).toEqual({ ok: false, locked: true, error: 'Only the owner or a Manager can change this now.' })
    expect(await A.savePolicyPages(T, [{ kind: 'terms', body: null }, { kind: 'shipping', body: null }])).toMatchObject({ ok: false, locked: true })
    expect(await policy()).toEqual([{ kind: 'shipping', body: 'Pia’s shipping.' }, { kind: 'terms', body: 'T\'s terms.' }])
    expect(await counted()).toBe(before) // the lock first: a refused partner never spends the owner's ten
    who = { userId: OWNER, role: 'owner' }
    expect(await A.savePolicyText(T, 'terms', null)).toEqual({ ok: true })
    expect(await policy()).toEqual([{ kind: 'shipping', body: 'Pia’s shipping.' }])
  })
})
