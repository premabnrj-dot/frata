-- Speed review F16 (2026-11-30): the console's layout, for a partner inside a client's store, read EVERY client of the
-- partner to find the one it is in. app_partner_clients takes the store as an optional fourth argument: the same
-- rows, the same checks (a live partner person, the step-up), only that store's link. The store is the member's own
-- (requireMember's membership in the layout), never one from a URL; the function returns only links of the caller's
-- own partner anyway. Without it (the workspace's list) it answers as before. As 0174, with the filter.
drop function if exists app_partner_clients(uuid, uuid, text);--> statement-breakpoint
create function app_partner_clients(p_uid uuid, p_session uuid, p_stepup text, p_tenant uuid default null) returns table (
  tenant_id uuid, name text, slug text, linked_at timestamptz, share_starts_at timestamptz, removed_at timestamptz,
  share_months integer, notice_days integer, owner_email text, invite_email text, invite_expires_at timestamptz, plan_name text,
  has_owner boolean, link_id uuid, owner_since timestamptz, invite_sent_at timestamptz, share_bps integer)
  language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.app_pm_live(p_uid)) then return; end if;
  perform public.app_partner_need(p_uid, p_session, p_stepup, false);
  return query
  select l.tenant_id, t.name,
    case when l.removed_at is null then t.slug end,
    l.created_at,
    l.share_starts_at, l.removed_at,
    case when me.role = 'owner' then l.share_months end, case when me.role = 'owner' then l.notice_days end,
    case when me.role = 'owner' and l.removed_at is null then o.email end,
    case when me.role = 'owner' and l.removed_at is null then i.email end,
    case when l.removed_at is null then i.expires_at end,
    case when me.role = 'owner' and l.removed_at is null then (select p.name from public.tenant_plans tp
                                           join public.plan_versions pv on pv.id = tp.plan_version_id
                                           join public.plans p on p.id = pv.plan_id
                                          where tp.tenant_id = l.tenant_id and tp.starts_at <= now()
                                          order by tp.starts_at desc limit 1) end,
    o.member_since is not null,
    l.id,
    case when me.role <> 'builder' and l.removed_at is null then o.member_since end,
    case when me.role <> 'builder' and l.removed_at is null then i.created_at end,
    case when me.role = 'owner' then l.share_bps end
  from public.app_pm_live(p_uid) me
  join public.partner_links l on l.partner_id = me.partner_id
  join public.tenants t on t.id = l.tenant_id
  left join lateral (select u.email::text as email, m.created_at as member_since from public.members m join auth.users u on u.id = m.user_id
                      where m.tenant_id = l.tenant_id and m.role = 'owner' order by m.created_at limit 1) o on true
  left join lateral (select i.email, i.expires_at, i.created_at from public.invites i
                      where i.tenant_id = l.tenant_id and i.role = 'owner' and i.accepted_at is null
                        and i.revoked_at is null and i.expires_at > now()
                      order by i.created_at desc limit 1) i on true
  where (p_tenant is null or l.tenant_id = p_tenant)
    and (me.role = 'owner'
     or (me.role in ('lead', 'builder') and l.removed_at is null
         and exists (select 1 from public.partner_assignments a where a.partner_member_id = me.member_id and a.tenant_id = l.tenant_id)))
  order by l.removed_at nulls first, t.name;
end $$;
--> statement-breakpoint
revoke all on function app_partner_clients(uuid, uuid, text, uuid) from public, anon, authenticated, service_role, frata_admin, frata_builder;
--> statement-breakpoint
grant execute on function app_partner_clients(uuid, uuid, text, uuid) to frata_app;
