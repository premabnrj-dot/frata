-- =============================================================================
-- 0210 · Partner earnings (plan docs/plans/2026-12-03-partner-referrals.md): the window/month share rule that
-- app_partner_client_shares already computes (0147), pulled into one function so Admin's new cross-partner read
-- never drifts from the owner's own read. partner_link_shares_for and admin_partner_earnings are SECURITY INVOKER
-- (not definer): frata_admin already holds its own select grants on partner_links, frrata_invoices, frrata_payments
-- and frrata_credit_notes (drizzle/0023, 0048, 0055) under its own admin_read RLS policies, so no new table grant
-- is needed — only execute on these two functions. Called from inside app_partner_client_shares (still security
-- definer, unchanged), the nested call runs under that function's owner, same as the inlined SQL it replaces.
-- Proof: scripts/verify/tenancy.sql § 85 (cont.).
-- =============================================================================

-- ── Every active link's share month, for one partner (p_partner_id) or every partner (null). The latest-opened
--    link per tenant *per partner*, within its own window, for an issued, non-test, unrolled invoice in the given
--    IST month. `distinct on (tenant_id)` alone (0147's own shape) is only safe because 0147's caller always passes
--    its own partner_id, so one tenant can match at most one partner there; this function is also called with
--    p_partner_id = null (admin_partner_earnings, across every partner), where a tenant whose old and new partner's
--    windows briefly overlap in one invoice month would otherwise collapse to one row and silently drop the other
--    partner's earned month. Keyed on (tenant_id, partner_id) so each partner keeps its own row regardless. ──
create or replace function partner_link_shares_for(p_partner_id uuid, v_month timestamptz) returns table (
  partner_id uuid, link_id uuid, tenant_id uuid, share_bps integer, issued_at timestamptz, has_number boolean,
  total bigint, paid bigint, credited bigint, net_taxable bigint)
  language sql stable set search_path = '' as $$
  select distinct on (l.tenant_id, l.partner_id) l.partner_id, l.id, l.tenant_id, l.share_bps, f.issued_at, f.number is not null, f.total,
    coalesce((select sum(p.amount) from public.frrata_payments p where p.tenant_id = f.tenant_id and p.invoice_id = f.id and p.captured_at is not null), 0)::bigint,
    coalesce((select sum(c.total) from public.frrata_credit_notes c where c.tenant_id = f.tenant_id and c.invoice_id = f.id and not c.test_mode), 0)::bigint,
    (f.taxable - coalesce((select sum(c.taxable) from public.frrata_credit_notes c where c.tenant_id = f.tenant_id and c.invoice_id = f.id and not c.test_mode), 0))::bigint
  from public.partner_links l
  join lateral (select l.share_starts_at as starts_at,
                       least(l.share_starts_at + make_interval(months => l.share_months),
                             coalesce(l.removed_at + make_interval(days => l.notice_days), 'infinity'::timestamptz)) as ends_at) w on true
  join public.frrata_invoices f on f.tenant_id = l.tenant_id and f.period_start = v_month
  where (p_partner_id is null or l.partner_id = p_partner_id)
    and l.share_starts_at is not null and (l.removed_at is null or l.removed_at >= l.share_starts_at)
    and f.period_end > w.starts_at and f.period_start < w.ends_at
    and f.issued_at is not null and not f.test_mode and not f.rolled
  order by l.tenant_id, l.partner_id, l.share_starts_at desc
$$;
--> statement-breakpoint

revoke all on function partner_link_shares_for(uuid, timestamptz) from public, anon, authenticated, service_role, frata_app, frata_builder;
--> statement-breakpoint
grant execute on function partner_link_shares_for(uuid, timestamptz) to frata_admin;
--> statement-breakpoint

-- ── app_partner_client_shares, rewritten to call the shared function instead of repeating its query. Same
--    signature, same security definer, same behaviour — only the share-month rule's one home changed. ──
create or replace function app_partner_client_shares(p_uid uuid, p_session uuid, p_stepup text) returns table (
  link_id uuid, share_bps integer, issued_at timestamptz, has_number boolean, total bigint, paid bigint, credited bigint,
  net_taxable bigint)
  language plpgsql stable security definer set search_path = '' as $$
declare me record;
  v_month timestamptz := (date_trunc('month', now() at time zone 'Asia/Kolkata') - interval '1 month') at time zone 'Asia/Kolkata';
begin
  select x.* into me from public.app_pm_live(p_uid) x where x.role = 'owner';
  if me.member_id is null then return; end if;
  perform public.app_partner_need(p_uid, p_session, p_stepup, false);
  return query
  select s.link_id, s.share_bps, s.issued_at, s.has_number, s.total, s.paid, s.credited, s.net_taxable
  from public.partner_link_shares_for(me.partner_id, v_month) s;
end $$;
--> statement-breakpoint

-- ── Admin's own read: every partner's current month, in one statement (no per-partner call, no N+1). Column
--    order matches partner_link_shares_for's own output exactly: a SQL function's RETURNS TABLE binds by
--    position, not by name, so the two must agree. ──
create or replace function admin_partner_earnings() returns table (
  partner_id uuid, link_id uuid, tenant_id uuid, share_bps integer, issued_at timestamptz, has_number boolean,
  total bigint, paid bigint, credited bigint, net_taxable bigint)
  language sql stable set search_path = '' as $$
  select partner_id, link_id, tenant_id, share_bps, issued_at, has_number, total, paid, credited, net_taxable
  from public.partner_link_shares_for(null, (date_trunc('month', now() at time zone 'Asia/Kolkata') - interval '1 month') at time zone 'Asia/Kolkata')
$$;
--> statement-breakpoint

revoke all on function admin_partner_earnings() from public, anon, authenticated, service_role, frata_app, frata_builder;
--> statement-breakpoint
grant execute on function admin_partner_earnings() to frata_admin;
