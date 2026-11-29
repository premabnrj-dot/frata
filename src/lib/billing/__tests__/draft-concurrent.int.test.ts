// Two billing runs drafting the same shop's month at once (production, 2026-11-29: the second failed on
// frrata_invoices_tenant_period). Both must succeed, and one invoice row remains. Skipped unless INT_DB_HOST is set.
import { beforeAll, describe, expect, it } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'
const ist = (s: string) => new Date(`${s}+05:30`)

describe.skipIf(!host)('draftInvoice twice at once', () => {
  let tenantId = ''
  beforeAll(async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    process.env.ADMIN_DATABASE_URL = `postgresql://frata_admin:${pass}@${host}/${dbName}`
    const admin = await import('@/lib/admin/merchants')
    const staff = { ok: true as const, userId: 'aaaaaaaa-0000-0000-0000-0000000000ff', email: 'int@frata.test', role: 'admin' as const, sessionId: '00000000-0000-4000-8000-000000000000', confirmedAt: new Date() }
    tenantId = (await admin.createMerchant(staff, { name: 'Race Store', slug: `race-${Date.now()}`, ownerEmail: 'o@race.test', planCode: 'launch', trialEndsAt: null, now: ist('2026-10-01T00:00:00') })).id
  })

  it('both runs succeed and leave one draft', async () => {
    const { draftInvoice } = await import('../draft')
    const { withTenant } = await import('@/lib/db/tenant')
    const { frrataInvoices } = await import('@/lib/db/schema-billing')
    const { eq } = await import('drizzle-orm')
    const dec = ist('2026-12-01T00:00:00'), at = ist('2026-11-29T08:47:00')
    const runs = await Promise.allSettled([draftInvoice(tenantId, dec, at), draftInvoice(tenantId, dec, at), draftInvoice(tenantId, dec, at)])
    expect(runs.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled'])
    const rows = await withTenant(tenantId, (tx) => tx.select({ id: frrataInvoices.id }).from(frrataInvoices).where(eq(frrataInvoices.tenantId, tenantId)))
    expect(rows).toHaveLength(1)
  })
})
