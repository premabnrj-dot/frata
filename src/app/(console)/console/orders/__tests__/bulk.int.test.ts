// The queue's bulk actions (confirmMany, holdMany, deliverMany) on a real Postgres, as frata_app (speed plan 1·4, F23):
// 27 orders are ONE sign-in check, ONE access read and ONE tenant transaction (measured on the code before, 2026-11-30:
// 54 getClaims, 54 access reads, 27 transactions and 25 revalidations, one order after another), each
// order in its own savepoint (one that fails rolls back alone), one redraw; a support visit still gets an audit row per
// order; two overlapping selections in opposite order both finish (id order: no deadlock). Supabase and the cookies are
// stubbed at the lowest level (getClaims, cookies()); requireMember, asMember and the access read's caller are real, so
// the counts are the action's own. Skipped unless INT_DB_HOST is set. It uses a store of its own and leaves it.
import { randomUUID } from 'node:crypto'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'
const T = randomUUID(), USER = randomUUID(), SESSION = randomUUID()
const n = { claims: 0, access: 0, tx: 0, redraw: 0 }
let support: string | null = null

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: () => { n.redraw++ }, revalidateTag: () => { n.redraw++ }, unstable_cache: (f: () => unknown) => f }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (k: string) => (k === 'frata_tenant' ? { value: T } : undefined), getAll: () => [], set: () => {} }) }))
vi.mock('@/lib/public-env', async (orig) => ({ ...(await orig<typeof import('@/lib/public-env')>()), isAuthConfigured: () => true }))
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: async () => ({ auth: { getClaims: async () => { n.claims++; return { data: { claims: { sub: USER, session_id: SESSION, role: 'authenticated' }, header: { kid: 'k', alg: 'ES256' } } } } } }),
}))
vi.mock('@/lib/db/platform', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/platform')>()),
  accessFor: async () => {
    n.access++
    return { email: 'riya@bulk.test', staffRole: null, staffConfirmedAt: null, partnerConfirmedAt: null, partnerHeld: [], builds: [],
      memberships: [{ tenantId: T, tenantName: 'Bulk test', role: 'owner', supportSessionId: support }] }
  },
}))
vi.mock('@/lib/db/tenant', async (orig) => {
  const o = await orig<typeof import('@/lib/db/tenant')>()
  return { ...o, withTenant: (...a: Parameters<typeof o.withTenant>) => { n.tx++; return o.withTenant(...a) } }
})
vi.mock('@/lib/outbox/drain', () => ({ drainSoon: () => {} }))
// The risk median is the shop's hourly cached figure in production (a hit costs no transaction): a hit here.
vi.mock('@/lib/queries/storefront', () => ({ refreshShop: () => {}, shopCached: (name: string, _s: string, f: unknown) => (name === 'risk-median-v1' ? async () => null : f), refreshHosts: () => {}, hostFor: (s: string) => `${s}.test` }))

describe.skipIf(!host)('bulk order actions: one transaction (speed 1·4)', () => {
  let su: ReturnType<typeof postgres>
  let A: typeof import('../actions')
  const reset = () => { n.claims = 0; n.access = 0; n.tx = 0; n.redraw = 0 }
  let seq = 0
  /** COD orders to confirm, a phone each (no history, so none is High risk). */
  const make = async (count: number) => {
    const ids: string[] = []
    for (let i = 0; i < count; i++) {
      seq++
      const [o] = await su`insert into orders (tenant_id, number, payment_method, placed_at, subtotal, total, phone)
        values (${T}, ${seq}, 'cod', now() - interval '1 hour', 100000, 100000, ${'98' + String(10_000_000 + seq)}) returning id`
      ids.push(o!.id as string)
    }
    return ids
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    process.env.PAYMENT_KEYS_SECRET ??= 'int-test-only'
    su = postgres(process.env.INT_DB_SUPER_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 1, onnotice: () => {} })
    await su`insert into tenants (id, slug, name) values (${T}, ${'bulk-' + T.slice(0, 8)}, 'Bulk test')`
    A = await import('../actions')
  })
  afterAll(async () => { await su?.end() })

  it('confirms 25 orders with one access read and one transaction', async () => {
    const ids = await make(25)
    const taken = (await make(1))[0]!
    await su`update orders set confirmed_at = now() where id = ${taken}`
    reset()
    const r = await A.confirmMany([...ids].reverse().concat(taken, randomUUID()))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.done.map((d) => d.id).sort()).toEqual([...ids].sort())
    expect(r.failed.map((f) => f.error).sort()).toEqual(['Already confirmed', 'Order not found.'])
    expect(r.skippedHigh).toBe(0)
    expect(n).toEqual({ claims: 1, access: 1, tx: 1, redraw: 1 })
    const [c] = await su`select count(*)::int n from orders where tenant_id = ${T} and confirmed_at is not null and id = any(${ids})`
    expect(c!.n).toBe(25)
    const [e] = await su`select count(*)::int n from order_events where tenant_id = ${T} and kind = 'confirmed' and order_id = any(${ids})`
    expect(e!.n).toBe(25)
  })

  it('holds and delivers in one transaction each; a support visit gets one audit row per order', async () => {
    const ids = await make(5)
    const [visit] = await su`insert into support_sessions (tenant_id, staff_user_id, staff_email, reason, expires_at) values (${T}, ${USER}, 'staff@frrata.test', 'fix_problem', now() + interval '1 hour') returning id`
    support = visit!.id as string
    try {
      reset()
      const h = await A.holdMany(ids)
      expect(h.ok && h.done.length).toBe(5)
      expect(n.tx).toBe(1)
      const [a] = await su`select count(*)::int n from audit_events where tenant_id = ${T} and action = 'order.hold' and target = any(${ids})`
      expect(a!.n).toBe(5)
    } finally { support = null }
    const shipped = await make(3)
    await su`update orders set confirmed_at = now(), packed_at = now(), invoice_number = 'BULK/' || number, shipped_at = now() where id = any(${shipped})`
    reset()
    const d = await A.deliverMany(shipped.concat(ids[0]!))
    expect(d.ok && d.done.length).toBe(3)
    expect(d.ok && d.failed.map((f) => f.id)).toEqual([ids[0]]) // held, never shipped: refused in its own words
    expect(n.tx).toBe(1)
    const [dv] = await su`select count(*)::int n from orders where id = any(${shipped}) and delivered_at is not null`
    expect(dv!.n).toBe(3)
  })

  it('an order whose work throws rolls back alone (its savepoint); the rest commit', async () => {
    const ids = await make(3)
    // A trigger that fails the second order's event insert, after its order row was updated: its savepoint rolls that
    // update back, the other two commit.
    await su.unsafe(`create or replace function bulk_test_boom() returns trigger language plpgsql as $$ begin if new.order_id = '${ids[1]}' then raise exception 'boom'; end if; return new; end $$`)
    await su.unsafe(`create trigger bulk_test_boom before insert on order_events for each row execute function bulk_test_boom()`)
    try {
      const r = await A.confirmMany(ids)
      expect(r.ok && r.done.map((x) => x.id).sort()).toEqual([ids[0], ids[2]].sort())
      expect(r.ok && r.failed).toEqual([{ id: ids[1], error: 'We couldn’t save that. Nothing was changed.' }])
      const rows = await su`select id, confirmed_at is not null c from orders where id = any(${ids})`
      expect(Object.fromEntries(rows.map((x) => [x.id, x.c]))).toEqual({ [ids[0]!]: true, [ids[1]!]: false, [ids[2]!]: true })
    } finally {
      await su.unsafe('drop trigger bulk_test_boom on order_events; drop function bulk_test_boom()')
    }
  })

  it('two overlapping selections, sent in opposite orders, both finish: no deadlock', async () => {
    const ids = await make(40)
    const [a, b] = await Promise.all([A.holdMany(ids), A.holdMany([...ids].reverse())])
    expect(a.ok && b.ok).toBe(true)
    if (!a.ok || !b.ok) return
    // Each order held exactly once; the other selection is told it already is.
    expect(a.done.length + b.done.length).toBe(40)
    expect(a.failed.length + b.failed.length).toBe(40)
  })

  it('takes at most 50 orders a call, and says so for the rest', async () => {
    const ids = await make(55)
    const r = await A.holdMany(ids)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.done.length).toBe(50)
    expect(r.failed.map((f) => f.error)).toEqual(Array(5).fill('Select at most 50 orders at a time.'))
  })

  it('never confirms a High-risk order in bulk: skipped, counted, left to confirm', async () => {
    // Three pay-on-delivery orders from one phone today: the third is High (codFromPhoneToday ≥ 3).
    const phone = '9700000999'
    const ids: string[] = []
    for (const m of [3, 2, 1]) {
      seq++
      const [o] = await su`insert into orders (tenant_id, number, payment_method, placed_at, subtotal, total, phone)
        values (${T}, ${seq}, 'cod', now() - (${m} || ' minutes')::interval, 100000, 100000, ${phone}) returning id`
      ids.push(o!.id as string)
    }
    reset()
    const r = await A.confirmMany(ids)
    expect(r.ok && { done: r.done.length, skippedHigh: r.skippedHigh, failed: r.failed }).toEqual({ done: 2, skippedHigh: 1, failed: [] })
    const rows = await su`select id, confirmed_at is not null c from orders where id = any(${ids})`
    expect(Object.fromEntries(rows.map((x) => [x.id, x.c]))).toEqual({ [ids[0]!]: true, [ids[1]!]: true, [ids[2]!]: false })
    expect(n).toEqual({ claims: 1, access: 1, tx: 1, redraw: 1 })
  })
})
