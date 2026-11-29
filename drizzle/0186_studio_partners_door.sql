-- ═══ V3b K6 (docs/plans/2026-11-24-v3b-first.md § K6): Studio's door for partners who are not Frrata staff ════════════
-- Row 2 (tenancy M1): the Studio runner's own login. The cron's ids-only lists (what is due, a session's facts, its
-- clean-up and deletion ids, the marks, the bind sweep) run only as frata_studio_cron, never as the app's login, so a
-- person's request can't reach them. It holds no table and no other function: the cron's unbound ends and settles
-- (below) and nothing else; the app's login keeps only the bound person's own end and settle (tenancy audit 2026-11-29). No password here (the owner sets one; DATABASE_URL_STUDIO_CRON).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'frata_studio_cron') then
    create role frata_studio_cron login noinherit nobypassrls nocreaterole nocreatedb;
  end if;
end $$;--> statement-breakpoint
grant usage on schema public to frata_studio_cron;--> statement-breakpoint

revoke all on function app_studio_due(integer), app_studio_session_facts(uuid), app_studio_cleanup_of(uuid), app_studio_delete_of(uuid),
  app_studio_mark(uuid, text), app_studio_sweep_binds() from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint
grant execute on function app_studio_due(integer), app_studio_session_facts(uuid), app_studio_cleanup_of(uuid), app_studio_delete_of(uuid),
  app_studio_mark(uuid, text), app_studio_sweep_binds() to frata_studio_cron;--> statement-breakpoint

-- Row 5: the database's own switch for partners who are not staff (platform_switches 'studio_partners', 0185; its
-- trigger writes the audit row). Off, the door is staff only, as before, whatever the code's switch says.
create function app_studio_partners_open() returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_switches w where w.key = 'studio_partners' and (w.until is null or w.until > now()))
$$;--> statement-breakpoint
revoke all on function app_studio_partners_open() from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint

-- The person proved (as 0171): Frrata staff with both live step-ups; or, with the partners switch on, any partner
-- person (an owner, or a Lead assigned to the store: app_studio_person) with a live partner step-up of that membership;
-- or, passkeys off, Frrata staff alone (security review 2026-11-29, M1: a partner who is not staff always needs their
-- live partner step-up; an emailed code never opens a tool-running agent to them).
create or replace function app_studio_proved(p_uid uuid, p_tenant uuid, p_staff uuid, p_partner_stepup uuid) returns table (member_id uuid, partner_id uuid)
  language sql stable security definer set search_path = '' as $$
  select p.member_id, p.partner_id from public.app_studio_person(p_uid, p_tenant) p
   where (exists (select 1 from public.platform_staff ps where ps.user_id = p_uid) or public.app_studio_partners_open())
     and ((p_staff is null and p_partner_stepup is null and public.app_passkeys_off() and exists (select 1 from public.platform_staff ps where ps.user_id = p_uid))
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
  references partner_members (id, user_id) on delete restrict;
--> statement-breakpoint

-- ── A session's facts for the cron (as 0167): its person is live while they are staff, or while the partners switch is
--    on (tenancy audit 2026-11-29, HIGH: else the cron ended a partner's session as 'actor' within the minute). ──
create or replace function app_studio_session_facts(p_session uuid)
  returns table (created_at timestamptz, last_activity_at timestamptz, ended_at timestamptz, cleaned_at timestamptz, person_live boolean,
                 turn_open boolean, turn_sent_at timestamptz, turn_started boolean, runtime_id text, spent_micro bigint)
  language sql stable security definer set search_path = '' as $$
  select s.created_at, s.last_activity_at, s.ended_at, s.cleaned_at,
         exists (select 1 from public.app_studio_person(s.user_id, s.tenant_id) p where p.partner_id = s.partner_id and p.member_id = s.partner_member_id)
           and (exists (select 1 from public.platform_staff ps where ps.user_id = s.user_id) or public.app_studio_partners_open()),
         t.id is not null, t.sent_at, t.started_at is not null, s.runtime_id, coalesce(x.spent_micro, 0)
    from public.studio_sessions s
    left join public.studio_spend_sessions x on x.session_id = s.id
    left join lateral (select tn.id, tn.sent_at, tn.started_at from public.studio_turns tn
                        where tn.session_id = s.id and tn.ended_at is null and tn.paused_at is null and tn.failed_at is null limit 1) t on true
   where s.id = p_session and s.tenant_id = public.app_current_tenant()
$$;--> statement-breakpoint

-- ── Ends and settles, split by login (tenancy audit 2026-11-29, M: the app's login ended any session of its store for
--    the cron's reasons). The bodies are 0177's and 0167's, now internal; the app's login ends or settles only the bound
--    person's own session (stopped, restart, a start that failed); the runner's, any session of the store it set, for
--    the cron's reasons. ──
create function app_studio_end(p_session uuid, p_reason text, p_measured bigint) returns boolean
  language plpgsql volatile security definer set search_path = '' as $$
declare s record; t record; b record;
begin
  if p_reason not in ('stopped', 'switch', 'idle', 'age', 'actor', 'start_failed', 'restart') then raise exception 'bad_input' using errcode = 'P0001'; end if;
  select x.* into s from public.studio_sessions x where x.id = p_session and x.tenant_id = public.app_current_tenant() and x.ended_at is null for update;
  if s.id is null then return false; end if;
  select x.* into b from public.app_studio_bound() x;
  if p_reason in ('stopped', 'restart') and (b.token is null or b.user_id <> s.user_id or b.partner_id <> s.partner_id) then return false; end if;
  update public.studio_sessions set ended_at = now(), end_reason = p_reason where id = s.id;
  select x.* into t from public.studio_turns x where x.session_id = s.id and x.ended_at is null and x.paused_at is null and x.failed_at is null for update;
  if t.id is not null then
    update public.studio_turns set failed_at = now(),
      failed_reason = case p_reason when 'stopped' then 'runtime' when 'switch' then 'switch' when 'actor' then 'actor' when 'start_failed' then 'start' else 'expired' end
     where id = t.id;
    perform public.app_studio_settle(t.id, s.id, p_measured, null, b.token is null or b.user_id <> s.user_id);
  end if;
  return true;
end $$;--> statement-breakpoint
create or replace function app_studio_end_session(p_session uuid, p_reason text, p_measured bigint) returns boolean
  language plpgsql volatile security definer set search_path = '' as $$
declare s record; b record;
begin
  if p_reason not in ('stopped', 'restart', 'start_failed') then raise exception 'bad_input' using errcode = 'P0001'; end if;
  select x.user_id, x.partner_id into s from public.studio_sessions x where x.id = p_session and x.tenant_id = public.app_current_tenant();
  select x.* into b from public.app_studio_bound() x;
  if s.user_id is null or b.token is null or b.user_id <> s.user_id or b.partner_id <> s.partner_id then return false; end if;
  return public.app_studio_end(p_session, p_reason, p_measured);
end $$;--> statement-breakpoint
create function app_studio_end_unbound(p_session uuid, p_reason text, p_measured bigint) returns boolean
  language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_reason not in ('switch', 'idle', 'age', 'actor', 'start_failed') then raise exception 'bad_input' using errcode = 'P0001'; end if;
  return public.app_studio_end(p_session, p_reason, p_measured);
end $$;--> statement-breakpoint
create function app_studio_settle_end(p_session uuid, p_measured bigint) returns boolean
  language plpgsql volatile security definer set search_path = '' as $$
declare s record; t record; b record;
begin
  if p_measured is null or p_measured < 0 then return false; end if;
  select x.* into s from public.studio_sessions x where x.id = p_session and x.tenant_id = public.app_current_tenant() and x.ended_at is not null;
  if s.id is null then return false; end if;
  select st.turn_id into t from public.studio_spend_turns st join public.studio_turns tn on tn.id = st.turn_id
   where tn.session_id = s.id and st.settled_at is null order by tn.sent_at desc limit 1;
  if t.turn_id is null then return false; end if;
  select x.* into b from public.app_studio_bound() x;
  perform public.app_studio_settle(t.turn_id, s.id, p_measured, null, b.token is null or b.user_id <> s.user_id or b.partner_id <> s.partner_id);
  return true;
end $$;--> statement-breakpoint
create or replace function app_studio_settle_ended(p_session uuid, p_measured bigint) returns boolean
  language plpgsql volatile security definer set search_path = '' as $$
declare s record; b record;
begin
  select x.user_id, x.partner_id into s from public.studio_sessions x where x.id = p_session and x.tenant_id = public.app_current_tenant();
  select x.* into b from public.app_studio_bound() x;
  if s.user_id is null or b.token is null or b.user_id <> s.user_id or b.partner_id <> s.partner_id then return false; end if;
  return public.app_studio_settle_end(p_session, p_measured);
end $$;--> statement-breakpoint
create function app_studio_settle_ended_unbound(p_session uuid, p_measured bigint) returns boolean
  language plpgsql volatile security definer set search_path = '' as $$
begin
  return public.app_studio_settle_end(p_session, p_measured);
end $$;--> statement-breakpoint
revoke all on function app_studio_end(uuid, text, bigint), app_studio_settle_end(uuid, bigint), app_studio_end_unbound(uuid, text, bigint),
  app_studio_settle_ended_unbound(uuid, bigint) from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint
grant execute on function app_studio_end_unbound(uuid, text, bigint), app_studio_settle_ended_unbound(uuid, bigint) to frata_studio_cron;--> statement-breakpoint

-- ── A switch's audit row names its own switch (security review 2026-11-29, LOW: it said passkeys for every key). ──
create or replace function app_platform_switch_audit() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare k text := coalesce(new.key, old.key);
begin
  insert into public.audit_events (tenant_id, actor_kind, action, target, detail)
  values (null, 'system',
          case when k = 'passkeys_off' then case when tg_op = 'DELETE' then 'platform.passkeys_on' else 'platform.passkeys_off' end
               else case when tg_op = 'DELETE' then 'platform.' || k || '.off' else 'platform.' || k || '.on' end end, k,
          case when tg_op = 'DELETE' then jsonb_build_object('was_until', old.until, 'was_set_by', old.set_by)
               else jsonb_build_object('until', new.until, 'set_by', new.set_by, 'reason', new.reason) end);
  return coalesce(new, old);
end $$;
