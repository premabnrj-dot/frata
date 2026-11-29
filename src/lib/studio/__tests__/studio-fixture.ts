// A throwaway Studio store for the int tests (made as the superuser): a partner owner who is Frrata staff, with real staff
// and partner step-ups on one browser session, an active product, and the StudioOk requireStudio would answer for them.
import type { Sql } from 'postgres'

export type StudioFixture = {
  tenant: string; partner: string; member: string; user: string; browser: string; staffStepup: string; partnerStepup: string
  auth: { ok: true; userId: string; email: string; tenantId: string; tenantName: string; authSession: string; staffHash: string; partnerHash: string; builder: boolean }
}

export async function makeStudioStore(su: Sql, stamp: string): Promise<StudioFixture> {
  const [u] = await su<[{ u: string; b: string }]>`select gen_random_uuid() as u, gen_random_uuid() as b`
  const email = `${stamp}@int.test`
  const [t] = await su<[{ id: string }]>`insert into tenants (slug, name) values (${'int-st-' + stamp}, 'Int Studio') returning id`
  const [p] = await su<[{ id: string }]>`insert into partners (user_id, email, name, phone, city, brands_now, terms_version, agreed_at, approved_at)
    values (${u.u}, ${email}, 'Int P', '919800000102', 'Jaipur', '0', 1, now(), now()) returning id`
  const [pm] = await su<[{ id: string }]>`insert into partner_members (partner_id, user_id, email, role, accepted_at) values (${p.id}, ${u.u}, ${email}, 'owner', now()) returning id`
  await su`insert into partner_links (tenant_id, partner_id, share_bps, share_months, notice_days) values (${t.id}, ${p.id}, 2000, 24, 90)`
  await su`insert into members (tenant_id, user_id, role, partner_member_id) values (${t.id}, ${u.u}, 'partner', ${pm.id})`
  await su`insert into shop_settings (tenant_id) values (${t.id}) on conflict do nothing`
  // The browser's Supabase session, live (the bind checks auth.sessions: V3b K6, tenancy L2).
  await su`insert into auth.sessions (id, user_id) values (${u.b}, ${u.u})`
  await su`insert into platform_staff (user_id, email, role) values (${u.u}, ${email}, 'support')`
  const [sk] = await su<[{ id: string }]>`insert into staff_passkeys (user_id, credential_id, public_key, name) values (${u.u}, ${'int-' + stamp}, 'k', 'Int') returning id`
  const [ss] = await su<[{ id: string }]>`insert into staff_stepups (user_id, session_id, passkey_id, token_hash, expires_at) values (${u.u}, ${u.b}, ${sk.id}, ${'sh-' + stamp}, now() + interval '1 hour') returning id`
  const [pk] = await su<[{ id: string }]>`insert into partner_passkeys (partner_member_id, user_id, credential_id, public_key, name) values (${pm.id}, ${u.u}, ${'intp-' + stamp}, 'k', 'Int') returning id`
  const [ps] = await su<[{ id: string }]>`insert into partner_stepups (partner_member_id, user_id, session_id, passkey_id, token_hash, expires_at) values (${pm.id}, ${u.u}, ${u.b}, ${pk.id}, ${'ph-' + stamp}, now() + interval '1 hour') returning id`
  const [prod] = await su<[{ id: string }]>`insert into products (tenant_id, handle, title, options, status, hsn) values (${t.id}, ${'kurta-' + stamp}, 'Indigo kurta', '{Size}', 'active', '6109') returning id`
  await su`insert into variants (tenant_id, product_id, option_values, price, stock) values (${t.id}, ${prod.id}, '{M}', 149900, 7)`
  // Turns are paid in credits (V3b K3): the partner's free lot, and a fresh dollar rate for today.
  // (an approved partner's 20 free credits are granted by the database; the fixture's lot is larger, for many turns)
  await su`insert into partner_credit_entries (partner_id, kind, credits, expires_at) values (${p.id}, 'grant', 1000, now() + interval '1 year')
    on conflict (partner_id) where kind = 'grant' and granted_by is null do update set credits = 1000`
  await su`insert into fx_rates (day, rate_e4, source) values ((now() at time zone 'Asia/Kolkata')::date, 941997, 'manual') on conflict (day) do nothing`
  return {
    tenant: t.id, partner: p.id, member: pm.id, user: u.u, browser: u.b, staffStepup: ss.id, partnerStepup: ps.id,
    auth: { ok: true, userId: u.u, email, tenantId: t.id, tenantName: 'Int Studio', authSession: u.b, staffHash: 'sh-' + stamp, partnerHash: 'ph-' + stamp, builder: false },
  }
}

/** A second person of the same partner on the same store: a Lead assigned to it, staff, with their own live checks.
 *  The partner lock in the database is the partner's; only the person filters keep the two apart (tenancy audit of R7). */
export async function addLead(su: Sql, f: StudioFixture, stamp: string): Promise<StudioFixture['auth']> {
  const [u] = await su<[{ u: string; b: string }]>`select gen_random_uuid() as u, gen_random_uuid() as b`
  const email = `lead-${stamp}@int.test`
  const [pm] = await su<[{ id: string }]>`insert into partner_members (partner_id, user_id, email, role, accepted_at) values (${f.partner}, ${u.u}, ${email}, 'lead', now()) returning id`
  await su`insert into partner_assignments (partner_member_id, tenant_id) values (${pm.id}, ${f.tenant})`
  await su`insert into members (tenant_id, user_id, role, partner_member_id) values (${f.tenant}, ${u.u}, 'partner', ${pm.id})`
  await su`insert into auth.sessions (id, user_id) values (${u.b}, ${u.u})`
  await su`insert into platform_staff (user_id, email, role) values (${u.u}, ${email}, 'support')`
  const [sk] = await su<[{ id: string }]>`insert into staff_passkeys (user_id, credential_id, public_key, name) values (${u.u}, ${'intl-' + stamp}, 'k', 'Int') returning id`
  await su`insert into staff_stepups (user_id, session_id, passkey_id, token_hash, expires_at) values (${u.u}, ${u.b}, ${sk.id}, ${'shl-' + stamp}, now() + interval '1 hour')`
  const [pk] = await su<[{ id: string }]>`insert into partner_passkeys (partner_member_id, user_id, credential_id, public_key, name) values (${pm.id}, ${u.u}, ${'intlp-' + stamp}, 'k', 'Int') returning id`
  await su`insert into partner_stepups (partner_member_id, user_id, session_id, passkey_id, token_hash, expires_at) values (${pm.id}, ${u.u}, ${u.b}, ${pk.id}, ${'phl-' + stamp}, now() + interval '1 hour')`
  return { ok: true, userId: u.u, email, tenantId: f.tenant, tenantName: 'Int Studio', authSession: u.b, staffHash: 'shl-' + stamp, partnerHash: 'phl-' + stamp, builder: false }
}
