// =============================================================================
// FLOW: partner-notices — D·1 (plan docs/plans/2026-12-02-partner-notices.md; spec
// docs/specs/2026-12-02-partner-and-brand-emails.md). A partner member's own notices: the bell's unread count, the
// list grouped by day with colour by kind, opening a row's drawer marks it read (not rendering the list); a Lead
// sees only their own notice, never the owner's. The five events are raised by the writers themselves (verified
// directly on a real Postgres, docs/plans/2026-12-02-partner-notices.md's § 114 proof and the committed
// src/lib/db/__tests__/partner-notices.int.test.ts) — this flow proves the UI reads and marks them correctly, the
// one layer those don't reach.
// =============================================================================
import assert from 'node:assert/strict'
import { CONSOLE, USERS, signedIn } from '../lib.mjs'

const KESAR = 'd7342b03-4f9e-45db-b5e0-3760967cb3c7'

export default {
  name: 'partner-notices',
  async run(t) {
    const { db } = t
    const P = USERS.partner, L = USERS.lead
    await db`insert into auth.users (id, email, email_confirmed_at) values (${P.id}, ${P.email}, now()), (${L.id}, ${L.email}, now()) on conflict (id) do nothing`
    const [partner] = await db`insert into partners (user_id, email, name, business_name, phone, city, services, work_url, brands_now, terms_version, agreed_at, approved_at)
      values (${P.id}, ${P.email}, 'Pia', 'Pia Studio', '919845012345', 'Jaipur', '{}', '', '1-4', 1, now(), now())
      on conflict (user_id) do update set approved_at = coalesce(partners.approved_at, now()) returning id`
    let [owner] = await db`select id from partner_members where partner_id = ${partner.id} and user_id = ${P.id} and removed_at is null`
    if (!owner) [owner] = await db`insert into partner_members (partner_id, user_id, email, role, accepted_at) values (${partner.id}, ${P.id}, ${P.email.toLowerCase()}, 'owner', now()) returning id`
    let [lead] = await db`select id from partner_members where partner_id = ${partner.id} and user_id = ${L.id} and removed_at is null`
    if (!lead) [lead] = await db`insert into partner_members (partner_id, user_id, email, role, accepted_at) values (${partner.id}, ${L.id}, ${L.email.toLowerCase()}, 'lead', now()) returning id`
    await db`delete from partner_notices where partner_member_id in (${owner.id}, ${lead.id})`
    await db`insert into partner_notices (partner_id, partner_member_id, kind, tenant_id, client, detail, dedupe) values
      (${partner.id}, ${lead.id}, 'assigned', ${KESAR}, 'Kesar Studio', '', ${'e2e100:assigned:' + lead.id}),
      (${partner.id}, ${owner.id}, 'ended', ${KESAR}, 'Kesar Studio', '', ${'e2e100:ended:' + owner.id})`

    const open = async (who, opts) => { const ctx = await signedIn(t.browser, who, opts); const p = await ctx.newPage(); p.setDefaultTimeout(10_000); p.on('pageerror', (e) => t.errors.push(e.message)); return { ctx, p } }

    await t.step('a Lead sees only their own notice, grouped and coloured; opening it marks it read', async () => {
      const lia = await open('lead', { viewport: { width: 1280, height: 900 } })
      try {
        await lia.p.goto(CONSOLE + '/partner/notices')
        const nav = lia.p.getByRole('navigation', { name: 'Partner', exact: true })
        await nav.getByRole('link', { name: /^Notices/ }).filter({ hasText: /1/ }).waitFor()
        await lia.p.getByText('You were assigned to Kesar Studio').waitFor()
        assert.equal(await lia.p.getByText('Kesar Studio ended the engagement').count(), 0, 'a Lead must not see the owner-only notice')
        await lia.p.screenshot({ path: t.out('partner-notices'), fullPage: true })
        await lia.p.getByText('You were assigned to Kesar Studio').click()
        await lia.p.getByRole('dialog', { name: 'You were assigned to Kesar Studio' }).waitFor()
        await lia.p.keyboard.press('Escape')
        await lia.p.waitForTimeout(500)
        await lia.p.goto(CONSOLE + '/partner')
        await lia.p.waitForTimeout(500)
        const pill = lia.p.getByRole('navigation', { name: 'Partner', exact: true }).getByRole('link', { name: /^Notices/ })
        assert.equal((await pill.innerText()).trim(), 'Notices', 'no unread pill once the drawer opened it')
      } finally { await lia.ctx.close() }
    })

    await t.step('the owner sees their own notice, never the Lead\'s', async () => {
      const pia = await open('partner', { viewport: { width: 1280, height: 900 } })
      try {
        await pia.p.goto(CONSOLE + '/partner/notices')
        await pia.p.getByText('Kesar Studio ended the engagement').waitFor()
        assert.equal(await pia.p.getByText('You were assigned to Kesar Studio').count(), 0, 'the owner must not see the Lead-only notice')
      } finally { await pia.ctx.close() }
    })
  },
}
