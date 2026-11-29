-- ═══ V3b K6 (docs/plans/2026-11-24-v3b-first.md § K6): Studio's door for partners who are not Frrata staff ════════════
-- Row 2 (tenancy M1): the Studio runner's own login. The cron's ids-only lists (what is due, a session's facts, its
-- clean-up and deletion ids, the marks, the bind sweep) run only as frata_studio_cron, never as the app's login, so a
-- person's request can't reach them. It holds no table and no other function: the cron's ends and settles (also the
-- person's, so the app keeps them too) and nothing else. No password here (the owner sets one; DATABASE_URL_STUDIO_CRON).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'frata_studio_cron') then
    create role frata_studio_cron login noinherit nobypassrls nocreaterole nocreatedb;
  end if;
end $$;--> statement-breakpoint
grant usage on schema public to frata_studio_cron;--> statement-breakpoint
grant execute on function app_studio_end_session(uuid, text, bigint), app_studio_settle_ended(uuid, bigint) to frata_studio_cron;--> statement-breakpoint
revoke all on function app_studio_due(integer), app_studio_session_facts(uuid), app_studio_cleanup_of(uuid), app_studio_delete_of(uuid),
  app_studio_mark(uuid, text), app_studio_sweep_binds() from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint
grant execute on function app_studio_due(integer), app_studio_session_facts(uuid), app_studio_cleanup_of(uuid), app_studio_delete_of(uuid),
  app_studio_mark(uuid, text), app_studio_sweep_binds() to frata_studio_cron;--> statement-breakpoint

-- Row 5: the database's own switch for partners who are not staff (platform_switches 'studio_partners', 0187; its
-- trigger writes the audit row). Off, the door is staff only, as before, whatever the code's switch says.
create function app_studio_partners_open() returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_switches w where w.key = 'studio_partners' and (w.until is null or w.until > now()))
$$;--> statement-breakpoint
revoke all on function app_studio_partners_open() from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint

-- The person proved (as 0171): Frrata staff with both live step-ups; or, with the partners switch on, any partner
-- person (an owner, or a Lead assigned to the store: app_studio_person) with a live partner step-up of that membership;
-- or, passkeys off, the person alone (staff, or anyone while the partners switch is on).
create or replace function app_studio_proved(p_uid uuid, p_tenant uuid, p_staff uuid, p_partner_stepup uuid) returns table (member_id uuid, partner_id uuid)
  language sql stable security definer set search_path = '' as $$
  select p.member_id, p.partner_id from public.app_studio_person(p_uid, p_tenant) p
   where (exists (select 1 from public.platform_staff ps where ps.user_id = p_uid) or public.app_studio_partners_open())
     and ((p_staff is null and p_partner_stepup is null and public.app_passkeys_off())
       or (exists (select 1 from public.partner_stepups s where s.id = p_partner_stepup and s.user_id = p_uid and s.partner_member_id = p.member_id and s.expires_at > now())
           and ((p_staff is null and public.app_studio_partners_open())
             or exists (select 1 from public.staff_stepups s where s.id = p_staff and s.user_id = p_uid and s.expires_at > now()
                          and exists (select 1 from public.platform_staff ps where ps.user_id = p_uid)))))
$$;--> statement-breakpoint

-- The bind (as 0171), and row 9 (tenancy L2): the browser's Supabase session must still be live in auth.sessions (a sign
-- out deletes it), whatever the step-ups say. The partner step-up alone binds while the partners switch is on.
create or replace function app_studio_partner(p_uid uuid, p_session uuid, p_staff_hash text, p_partner_hash text) returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
declare v_t uuid := public.app_current_tenant(); v_staff uuid; v_ps uuid; m record;
begin
  if v_t is null or p_uid is null or p_session is null then return null; end if;
  if not exists (select 1 from auth.sessions a where a.id = p_session and a.user_id = p_uid and (a.not_after is null or a.not_after > now())) then return null; end if;
  select s.id into v_staff from public.staff_stepups s
   where s.user_id = p_uid and s.session_id = p_session and s.token_hash = p_staff_hash and s.expires_at > now() order by s.created_at desc limit 1;
  select s.id into v_ps from public.partner_stepups s
   where s.user_id = p_uid and s.session_id = p_session and s.token_hash = p_partner_hash and s.expires_at > now() order by s.created_at desc limit 1;
  if v_ps is null then
    -- Passkeys off (0171): the person alone binds, with no step-up; a turn then re-checks the person only.
    if not public.app_passkeys_off() then return null; end if;
    v_staff := null;
  elsif v_staff is null and not public.app_studio_partners_open() then
    if not public.app_passkeys_off() then return null; end if;
    v_ps := null;
  end if;
  select x.* into m from public.app_studio_proved(p_uid, v_t, v_staff, v_ps) x;
  if m.partner_id is null then return null; end if;
  perform public.app_studio_write_bind(v_t, m.partner_id, p_uid, m.member_id, v_staff, v_ps);
  return m.partner_id;
end $$;--> statement-breakpoint

-- A session for the bound person (as 0171): the bind's partner step-up now counts, not the staff one.
create or replace function app_studio_new_session() returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
declare b record; v uuid;
begin
  select x.* into b from public.app_studio_bound() x;
  if b.token is null or (b.partner_stepup_id is null and not public.app_passkeys_off()) then raise exception 'not_bound' using errcode = 'P0001'; end if;
  insert into public.studio_sessions (tenant_id, partner_id, partner_member_id, user_id)
    values (b.tenant_id, b.partner_id, b.member_id, b.user_id) returning id into v;
  return v;
end $$;--> statement-breakpoint

-- Row 9 (tenancy L3): a store's partner row points at a partner membership OF THE SAME PERSON (a composite key with the
-- user), not only at some membership.
alter table partner_members add constraint partner_members_id_user_key unique (id, user_id);--> statement-breakpoint
alter table members add constraint members_partner_member_user_fk foreign key (partner_member_id, user_id)
  references partner_members (id, user_id) on delete cascade;
