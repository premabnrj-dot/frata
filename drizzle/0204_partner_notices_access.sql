-- =============================================================================
-- 0204 · D·1 partner notices: the only door to 0203's `partner_notices` (plan docs/plans/2026-12-02-partner-notices.md,
-- spec docs/specs/2026-12-02-partner-and-brand-emails.md § D·1; proof scripts/verify/tenancy.sql).
--
-- Platform scope, no tenant: `partner_notices` reaches NO Frrata role (frata_app, frata_admin, frata_builder hold no
-- grant; RLS on; a restrictive definer_only policy) — the same shape as schema-credits.ts's partner_credit_notices.
-- A partner has no tenant_id of its own (one partner serves many client tenants), so a tenant-scoped policy cannot be
-- the lock here; every definer resolves the caller's own live partner_member_id from app_pm_live, never a tenant id
-- from a form or body. `tenant_id` on the row is the notice's SUBJECT (which client it is about), never an access key.
--
-- Two families:
--   WRITE (internal, no grant): one per event, called only from inside the state-changing definer that already
--     resolved and checked its own facts (decideBrand's frata_app transaction for the brand case; app_remove_partner,
--     app_partner_assign, app_partner_set_budget for the rest) — never a separate `notify(kind)` a lower-privileged
--     role could reach on its own. Each re-derives the recipient's live partner_member_id and the active link itself;
--     none trusts an id handed to it beyond what its caller already owns.
--   READ (p_uid only, like app_partner_clients): the caller's own rows, via app_pm_live — never a partner id as input.
-- =============================================================================

alter table partner_notices enable row level security;--> statement-breakpoint
revoke all on partner_notices from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint
create policy definer_only on partner_notices as restrictive for all to public using (false) with check (false);--> statement-breakpoint

-- ── Internal: write one notice row, facts already resolved and checked by the caller (no grant). ──
create or replace function partner_notice_write(p_partner uuid, p_member uuid, p_kind text, p_tenant uuid, p_client text,
  p_detail text, p_href text, p_dedupe text) returns void
  language sql volatile security definer set search_path = '' as $$
  insert into public.partner_notices (partner_id, partner_member_id, kind, tenant_id, client, detail, href, dedupe)
  values (p_partner, p_member, p_kind, p_tenant, left(coalesce(p_client, ''), 80), left(coalesce(p_detail, ''), 160), p_href, p_dedupe)
  on conflict (dedupe) do nothing
$$;
--> statement-breakpoint

-- ── A client approved or declined a partner's brand/checkout change (called from decideBrand, frata_app's own
--    transaction). The proposer must be a partner seat still live on this tenant's active link — an owner's own save
--    (proposed_by with no partner_member_id) raises nothing. ──
create or replace function partner_notice_from_brand(p_tenant uuid, p_proposal_id uuid, p_user_id uuid, p_decision text,
  p_summary text) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare v_pm uuid; v_partner uuid; v_client text;
begin
  if p_decision not in ('approved', 'declined') then return; end if;
  select m.partner_member_id into v_pm from public.members m
   where m.tenant_id = p_tenant and m.user_id = p_user_id and m.partner_member_id is not null;
  if v_pm is null then return; end if;
  select pm.partner_id into v_partner from public.partner_members pm where pm.id = v_pm and pm.removed_at is null;
  if v_partner is null then return; end if;
  if not exists (select 1 from public.partner_links l where l.partner_id = v_partner and l.tenant_id = p_tenant and l.removed_at is null) then
    return;
  end if;
  select t.name into v_client from public.tenants t where t.id = p_tenant;
  if v_client is null then return; end if;
  perform public.partner_notice_write(v_partner, v_pm, p_decision, p_tenant, v_client, coalesce(p_summary, ''), null,
    p_decision || ':' || p_proposal_id);
end $$;
--> statement-breakpoint

-- ── A client ended the engagement (called from inside app_remove_partner, after it resolves v_partner). One notice,
--    to the owner — never one per thing the removal also closes. ──
create or replace function partner_notice_from_removal(p_tenant uuid, p_partner uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare v_owner uuid; v_client text;
begin
  select pm.id into v_owner from public.partner_members pm where pm.partner_id = p_partner and pm.role = 'owner' and pm.removed_at is null;
  if v_owner is null then return; end if;
  select t.name into v_client from public.tenants t where t.id = p_tenant;
  if v_client is null then return; end if;
  -- The day is part of the key (impact review: without it, a later, genuine re-engagement-then-ending the same
  -- tenant would collide with this one forever, not "one open notice per subject per day" as intended).
  perform public.partner_notice_write(p_partner, v_owner, 'ended', p_tenant, v_client, '', null,
    'ended:' || p_tenant || ':' || p_partner || ':' || to_char(now(), 'YYYY-MM-DD'));
end $$;
--> statement-breakpoint

-- ── A person was assigned (called from inside app_partner_assign only when the assignment is newly made — a no-op
--    re-assign raises nothing). To the assigned person, never the owner who assigned them. ──
create or replace function partner_notice_from_assign(p_tenant uuid, p_member uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare v_partner uuid; v_client text;
begin
  select pm.partner_id into v_partner from public.partner_members pm where pm.id = p_member and pm.removed_at is null;
  if v_partner is null then return; end if;
  select t.name into v_client from public.tenants t where t.id = p_tenant;
  if v_client is null then return; end if;
  -- The day is part of the key, for the same reason as `ended`: an unassign followed by a genuine, later
  -- reassignment must not be swallowed by the first one's key forever.
  perform public.partner_notice_write(v_partner, p_member, 'assigned', p_tenant, v_client, '', null,
    'assigned:' || p_tenant || ':' || p_member || ':' || to_char(now(), 'YYYY-MM-DD'));
end $$;
--> statement-breakpoint

-- ── Budget raised — partner-internal only (called from inside app_partner_set_budget, only on a raise). The owner,
--    plus every Lead assigned to this client; never the merchant. ──
create or replace function partner_notice_from_budget(p_partner uuid, p_tenant uuid, p_credits integer) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare v_client text; v_owner uuid; r record;
begin
  select t.name into v_client from public.tenants t where t.id = p_tenant;
  if v_client is null then return; end if;
  select pm.id into v_owner from public.partner_members pm where pm.partner_id = p_partner and pm.role = 'owner' and pm.removed_at is null;
  if v_owner is not null then
    -- The day is part of the key: a lower, then a later raise back to the same number must still tell the owner
    -- (impact review) — not swallowed by a same-amount raise from weeks before.
    perform public.partner_notice_write(p_partner, v_owner, 'budget_raised', p_tenant, v_client, p_credits::text, null,
      'budget:' || p_tenant || ':' || v_owner || ':' || p_credits || ':' || to_char(now(), 'YYYY-MM-DD'));
  end if;
  for r in select pm.id from public.partner_members pm
             join public.partner_assignments a on a.partner_member_id = pm.id and a.tenant_id = p_tenant
            where pm.partner_id = p_partner and pm.role = 'lead' and pm.removed_at is null
  loop
    perform public.partner_notice_write(p_partner, r.id, 'budget_raised', p_tenant, v_client, p_credits::text, null,
      'budget:' || p_tenant || ':' || r.id || ':' || p_credits || ':' || to_char(now(), 'YYYY-MM-DD'));
  end loop;
end $$;
--> statement-breakpoint

-- ── Read: this caller's own notices, newest 50 (app_partner_clients' shape — p_uid only, never a partner id). ──
create or replace function app_partner_notices(p_uid uuid) returns table (
  id uuid, kind text, tenant_id uuid, client text, detail text, href text, created_at timestamptz, read_at timestamptz)
  language sql stable security definer set search_path = '' as $$
  select n.id, n.kind, n.tenant_id, n.client, n.detail, n.href, n.created_at, n.read_at
  from public.partner_notices n
  where n.partner_member_id = (select x.member_id from public.app_pm_live(p_uid) x limit 1)
  order by n.created_at desc limit 50
$$;
--> statement-breakpoint

-- ── Read: unread count, capped at 10 (the bell shows "9+", the merchant pattern). ──
create or replace function app_partner_notices_unread(p_uid uuid) returns integer
  language sql stable security definer set search_path = '' as $$
  select count(*)::integer from (
    select 1 from public.partner_notices n
     where n.partner_member_id = (select x.member_id from public.app_pm_live(p_uid) x limit 1) and n.read_at is null
     limit 10
  ) x
$$;
--> statement-breakpoint

-- ── Write: mark read, only this caller's own rows. ──
create or replace function app_partner_notices_read(p_uid uuid, p_ids uuid[]) returns void
  language sql volatile security definer set search_path = '' as $$
  update public.partner_notices set read_at = now()
   where partner_member_id = (select x.member_id from public.app_pm_live(p_uid) x limit 1)
     and id = any (coalesce(p_ids, '{}'::uuid[])) and read_at is null
$$;
--> statement-breakpoint

-- ── System: the mail drain's claim, re-checking the recipient is still live (security review: a notice queued just
--    before removal or suspension must not still reach them) — a removed member's row comes back with no email, and
--    the drain marks it done with nothing to send, no retry. Ids and the already-stored words only. ──
create or replace function partner_notices_claim(p_limit integer, p_skip uuid[]) returns table (
  id uuid, kind text, client text, detail text, href text, email text)
  language plpgsql volatile security definer set search_path = '' as $$
begin
  return query
  with due as (
    select n.* from public.partner_notices n where n.mail_sent_at is null and n.mail_failed_at is null
      and not (n.id = any (coalesce(p_skip, '{}'::uuid[])))
     order by n.created_at limit least(p_limit, 100) for update skip locked),
  bumped as (update public.partner_notices n set mail_tries = n.mail_tries + 1 from due where n.id = due.id returning n.*)
  select d.id, d.kind, d.client, d.detail, d.href,
    (select lower(u.email::text) from public.partner_members pm join auth.users u on u.id = pm.user_id
      where pm.id = d.partner_member_id and pm.removed_at is null and pm.accepted_at is not null)
  from bumped d;
end $$;
--> statement-breakpoint

create or replace function partner_notices_mail_done(p_notice uuid, p_ok boolean, p_error text) returns void
  language sql volatile security definer set search_path = '' as $$
  update public.partner_notices set mail_sent_at = case when p_ok then now() end,
    mail_failed_at = case when not p_ok and mail_tries >= 5 then now() end,
    mail_error = case when p_ok then null else left(p_error, 40) end
   where id = p_notice and mail_sent_at is null
$$;
--> statement-breakpoint

-- ── app_remove_partner: adds the one "ended" notice (owner, 2026-11-07's version, 0124), unchanged otherwise. ──
create or replace function app_remove_partner(p_tenant uuid, p_uid uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare v_partner uuid; v_email text;
begin
  if not exists (select 1 from public.members m where m.tenant_id = p_tenant and m.user_id = p_uid and m.role = 'owner') then
    raise exception 'not_owner' using errcode = 'P0001';
  end if;
  update public.partner_links l set removed_at = now(), removed_by = p_uid
   where l.tenant_id = p_tenant and l.removed_at is null
  returning l.partner_id into v_partner;
  if v_partner is null then raise exception 'no_partner' using errcode = 'P0001'; end if;
  perform public.partner_notice_from_removal(p_tenant, v_partner);
  update public.invites set revoked_at = now()
   where tenant_id = p_tenant and accepted_at is null and revoked_at is null
     and created_by in (select pm.user_id from public.partner_members pm where pm.partner_id = v_partner and pm.user_id is not null);
  delete from public.members m where m.tenant_id = p_tenant
     and m.partner_member_id in (select pm.id from public.partner_members pm where pm.partner_id = v_partner);
  delete from public.partner_assignments a where a.tenant_id = p_tenant
     and a.partner_member_id in (select pm.id from public.partner_members pm where pm.partner_id = v_partner);
  select u.email into v_email from auth.users u where u.id = p_uid;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target)
    values (p_tenant, p_uid, v_email, 'member', 'shop.partner_removed', null);
end $$;
--> statement-breakpoint

-- ── app_partner_assign: adds the "assigned" notice, only on an actual change (0131's version, otherwise unchanged). ──
create or replace function app_partner_assign(p_uid uuid, p_session uuid, p_stepup text, p_member uuid, p_tenant uuid, p_on boolean) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare me record; r record; v_email text; v_changed boolean := false;
begin
  select x.* into me from public.app_pm_live(p_uid) x where x.role = 'owner';
  if me.member_id is null then raise exception 'not_owner' using errcode = 'P0001'; end if;
  perform public.app_partner_need(p_uid, p_session, p_stepup, true);
  select * into r from public.partner_members pm where pm.id = p_member and pm.partner_id = me.partner_id and pm.removed_at is null for update;
  if r.id is null or r.role not in ('lead', 'builder') then raise exception 'no_person' using errcode = 'P0001'; end if;
  perform 1 from public.tenants t where t.id = p_tenant for update;
  if not exists (select 1 from public.partner_links l where l.tenant_id = p_tenant and l.partner_id = me.partner_id and l.removed_at is null) then
    raise exception 'bad_store' using errcode = 'P0001';
  end if;
  select u.email into v_email from auth.users u where u.id = p_uid;
  if p_on then
    if r.user_id is not null and exists (select 1 from public.members m where m.tenant_id = p_tenant and m.user_id = r.user_id
                                           and m.partner_member_id is distinct from r.id) then
      raise exception 'already_member' using errcode = 'P0001';
    end if;
    insert into public.partner_assignments (partner_member_id, tenant_id) values (r.id, p_tenant)
      on conflict do nothing returning true into v_changed;
    if coalesce(v_changed, false) then perform public.partner_notice_from_assign(p_tenant, r.id); end if;
    if r.user_id is not null then
      insert into public.members (tenant_id, user_id, role, partner_member_id) values (p_tenant, r.user_id, 'partner', r.id) on conflict do nothing;
      insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target)
        values (p_tenant, p_uid, v_email, 'member', 'shop.partner_person_added', null);
    end if;
  else
    delete from public.partner_assignments where partner_member_id = r.id and tenant_id = p_tenant;
    if r.user_id is not null then
      delete from public.members m where m.tenant_id = p_tenant and m.partner_member_id = r.id;
      update public.invites set revoked_at = now() where tenant_id = p_tenant and created_by = r.user_id and accepted_at is null and revoked_at is null;
      insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target)
        values (p_tenant, p_uid, v_email, 'member', 'shop.partner_person_removed', null);
    end if;
  end if;
end $$;
--> statement-breakpoint

-- ── app_partner_set_budget: adds the "budget_raised" notice, only when it actually rose (0164's version otherwise
--    unchanged; the same "a raise" predicate app_partner_need already used for the fresh-passkey decision). ──
create or replace function app_partner_set_budget(p_uid uuid, p_session uuid, p_stepup text, p_link uuid, p_credits integer) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare o record; v_old integer; v_used integer; v_tenant uuid;
begin
  select x.member_id, x.partner_id into o from public.app_pm_live(p_uid) x where x.role = 'owner';
  if o.member_id is null then raise exception 'not_owner' using errcode = 'P0001'; end if;
  select l.tenant_id into v_tenant from public.partner_links l where l.id = p_link and l.partner_id = o.partner_id and l.removed_at is null;
  if v_tenant is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  select b.credits into v_old from public.partner_client_budgets b where b.partner_id = o.partner_id and b.link_id = p_link;
  perform public.app_partner_need(p_uid, p_session, p_stepup, v_old is null or p_credits > v_old);
  perform pg_advisory_xact_lock(hashtextextended(o.partner_id::text || ':credits', 0));
  v_used := public.app_pc_link_used(o.partner_id, p_link);
  if p_credits is null or p_credits < 1 or p_credits > 100000 then raise exception 'bad_input' using errcode = 'P0001'; end if;
  if p_credits < v_used then raise exception 'below_used' using errcode = 'P0001'; end if;
  if v_old is null or p_credits > v_old then perform public.partner_notice_from_budget(o.partner_id, v_tenant, p_credits); end if;
  insert into public.partner_client_budgets (partner_id, link_id, credits, set_by, set_at)
    values (o.partner_id, p_link, p_credits, o.member_id, now())
  on conflict (partner_id, link_id) do update
    set credits = excluded.credits, set_by = excluded.set_by, set_at = now(),
        warned_at = case when excluded.credits > public.partner_client_budgets.credits then null else public.partner_client_budgets.warned_at end;
end $$;
--> statement-breakpoint

revoke all on function partner_notice_write(uuid,uuid,text,uuid,text,text,text,text),
  partner_notice_from_brand(uuid,uuid,uuid,text,text), partner_notice_from_removal(uuid,uuid), partner_notice_from_assign(uuid,uuid),
  partner_notice_from_budget(uuid,uuid,integer), app_partner_notices(uuid), app_partner_notices_unread(uuid),
  app_partner_notices_read(uuid,uuid[]), partner_notices_claim(integer,uuid[]), partner_notices_mail_done(uuid,boolean,text)
  from public, anon, authenticated, service_role;--> statement-breakpoint
grant execute on function partner_notice_from_brand(uuid,uuid,uuid,text,text) to frata_app;--> statement-breakpoint
grant execute on function app_partner_notices(uuid), app_partner_notices_unread(uuid), app_partner_notices_read(uuid,uuid[]) to frata_app;--> statement-breakpoint
grant execute on function partner_notices_claim(integer,uuid[]), partner_notices_mail_done(uuid,boolean,text) to frata_app;
