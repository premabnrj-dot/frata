// listPartnerNotices, unreadPartnerNotices and markPartnerNoticesRead on a real Postgres (D·1,
// docs/plans/2026-12-02-partner-notices.md): the caller sees only their own rows, worded from the stored client/detail
// facts; the unread count and a mark-read round-trip agree; an unrelated partner and a removed member see nothing.
// Skipped unless INT_DB_HOST is set (frata-verify: INT_DB_HOST=localhost:54330 INT_DB_NAME=frata_proof).
import { randomUUID } from 'node:crypto'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const host = process.env.INT_DB_HOST
const dbName = process.env.INT_DB_NAME ?? 'frata_proof'
const pass = process.env.INT_DB_PASSWORD ?? 'x'

vi.mock('server-only', () => ({}))

describe.skipIf(!host)('partner-notices', () => {
  let su: ReturnType<typeof postgres>
  let Q: typeof import('../partner-notices')
  const tenant = randomUUID()
  const partnerId = randomUUID()
  const otherPartnerId = randomUUID()
  const owner = randomUUID(), lead = randomUUID(), otherOwner = randomUUID()
  const ownerMember = randomUUID(), leadMember = randomUUID(), otherOwnerMember = randomUUID()

  beforeAll(async () => {
    process.env.DATABASE_URL = `postgresql://frata_app:${pass}@${host}/${dbName}`
    su = postgres(process.env.INT_DB_SUPER_URL ?? `postgresql://postgres@${host}/${dbName}`, { max: 1, onnotice: () => {} })
    await su`insert into auth.users (id, email, email_confirmed_at) values
      (${owner}, ${'owner-' + owner.slice(0, 8) + '@example.in'}, now()),
      (${lead}, ${'lead-' + lead.slice(0, 8) + '@example.in'}, now()),
      (${otherOwner}, ${'other-' + otherOwner.slice(0, 8) + '@example.in'}, now())`
    await su`insert into tenants (id, slug, name) values (${tenant}, ${'pn-' + tenant.slice(0, 8)}, 'Partner Notices Test')`
    await su`insert into partners (id, user_id, email, name, business_name, phone, city, services, work_url, brands_now, terms_version, agreed_at, approved_at) values
      (${partnerId}, ${owner}, ${'owner-' + owner.slice(0, 8) + '@example.in'}, 'O', 'Test Studio', '919000000001', 'Pune', '{}', '', '0', 1, now(), now()),
      (${otherPartnerId}, ${otherOwner}, ${'other-' + otherOwner.slice(0, 8) + '@example.in'}, 'O2', 'Other Studio', '919000000002', 'Pune', '{}', '', '0', 1, now(), now())`
    await su`insert into partner_members (id, partner_id, user_id, email, role, accepted_at) values
      (${ownerMember}, ${partnerId}, ${owner}, ${'owner-' + owner.slice(0, 8) + '@example.in'}, 'owner', now()),
      (${leadMember}, ${partnerId}, ${lead}, ${'lead-' + lead.slice(0, 8) + '@example.in'}, 'lead', now()),
      (${otherOwnerMember}, ${otherPartnerId}, ${otherOwner}, ${'other-' + otherOwner.slice(0, 8) + '@example.in'}, 'owner', now())`
    await su`insert into partner_links (tenant_id, partner_id, share_bps, share_months, notice_days) values (${tenant}, ${partnerId}, 500, 6, 30)`
    await su`insert into partner_notices (partner_id, partner_member_id, kind, tenant_id, client, detail, dedupe) values
      (${partnerId}, ${leadMember}, 'assigned', ${tenant}, 'Partner Notices Test', '', ${'t:' + leadMember})`
    Q = await import('../partner-notices')
  })
  afterAll(async () => { await su.end() })

  it('lists the caller’s own notice, worded from the stored facts', async () => {
    const rows = await Q.listPartnerNotices(lead)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'assigned', title: 'You were assigned to Partner Notices Test', read: false })
  })

  it('shows nothing to an unrelated partner', async () => {
    expect(await Q.listPartnerNotices(otherOwner)).toHaveLength(0)
    expect(await Q.unreadPartnerNotices(otherOwner)).toBe(0)
  })

  it('counts unread, marks read, and the count and the row agree afterwards', async () => {
    expect(await Q.unreadPartnerNotices(lead)).toBe(1)
    const [row] = await Q.listPartnerNotices(lead)
    await Q.markPartnerNoticesRead(lead, [row!.id])
    expect(await Q.unreadPartnerNotices(lead)).toBe(0)
    expect((await Q.listPartnerNotices(lead))[0]!.read).toBe(true)
  })

  it('shows nothing once the recipient is removed', async () => {
    await su`update partner_members set removed_at = now() where id = ${leadMember}`
    expect(await Q.listPartnerNotices(lead)).toHaveLength(0)
    expect(await Q.unreadPartnerNotices(lead)).toBe(0)
  })
})
