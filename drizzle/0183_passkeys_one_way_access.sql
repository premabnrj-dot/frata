-- =============================================================================
-- PASSKEYS, SIMPLER P1 — ONE WAY: A STAFF CHECK ALSO MAKES THE PARTNER CHECK (spec docs/specs/2026-11-23-passkeys-simpler.md
-- § C1, owner-approved 2026-11-23; mockup https://claude.ai/artifact/85e3WTLUVDFYjMnJYC2JG4 screens 1, 2, 14). Hand-written.
-- A staff passkey is approved only by another master admin or added with a staff passkey, so letting its check count in
-- the partner workspace weakens nothing; a partner passkey still never counts as staff (nothing here writes a staff row).
--   1. app_partner_pk_from_staff: after a REAL staff check (a staff_stepups row, never the passkeys-off switch), a partner
--      check for the person's one live membership, tied to that staff row (0182: staff_stepup_id, on delete cascade), its
--      expiry the staff row's. Staff sign-out, expiry or removal from staff ends it. frata_admin only (security M2).
--   2. One credential id across staff_passkeys and partner_passkeys (security M2): a trigger on each refuses an id the
--      other holds ('duplicate', as the add definers already say).
--   3. Studio's proof: a partner row made from a staff check counts only with THAT staff row (tenancy review).
--   4. The gates' states list where each passkey is saved (screen 2): names and dates, never key material. A staff
--      person's own staff list reaches the partner gate through frata_admin (gateState), never through frata_app.
-- =============================================================================

-- ── 1. The partner check made by a staff check ───────────────────────────────────────────────────────────────────────
create or replace function app_partner_pk_from_staff(p_uid uuid, p_session uuid, p_staff_hash text, p_token_hash text) returns timestamptz
  language plpgsql security definer set search_path = '' as $$
declare v_staff record; me record; v_at timestamptz;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$' or p_staff_hash !~ '^[0-9a-f]{64}$' then raise exception 'bad_input' using errcode = 'P0001'; end if;
  select s.id, s.expires_at into v_staff from public.staff_stepups s
    join public.platform_staff ps on ps.user_id = s.user_id
   where s.user_id = p_uid and s.session_id = p_session and s.token_hash = p_staff_hash and s.expires_at > now()
   order by s.created_at desc limit 1;
  if v_staff.id is null then raise exception 'confirm_first' using errcode = 'P0001'; end if;
  select x.* into me from public.app_pm_live(p_uid) x;
  if me.member_id is null then return null; end if;
  -- One partner row per staff check (a repeat call replaces it).
  delete from public.partner_stepups s where s.staff_stepup_id = v_staff.id;
  insert into public.partner_stepups (partner_member_id, user_id, session_id, passkey_id, staff_stepup_id, token_hash, expires_at)
    values (me.member_id, p_uid, p_session, null, v_staff.id, p_token_hash, v_staff.expires_at)
  returning created_at into v_at;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    select null, p_uid, pm.email, 'member', 'partner.passkey.confirm', pm.id::text, '{"via":"staff"}'::jsonb
      from public.partner_members pm where pm.id = me.member_id;
  return v_at;
end $$;--> statement-breakpoint

-- ── 2. One credential id across both kinds ───────────────────────────────────────────────────────────────────────────
create or replace function app_passkey_credential_once() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  -- Two registrations of one id, one per table, at the same moment: the second waits and then sees the first.
  perform pg_advisory_xact_lock(hashtextextended('passkey-credential:' || new.credential_id, 0));
  if (tg_table_name = 'staff_passkeys' and exists (select 1 from public.partner_passkeys k where k.credential_id = new.credential_id))
     or (tg_table_name = 'partner_passkeys' and exists (select 1 from public.staff_passkeys k where k.credential_id = new.credential_id)) then
    raise exception 'duplicate' using errcode = 'P0001';
  end if;
  return new;
end $$;--> statement-breakpoint
do $$ begin
  if exists (select 1 from public.staff_passkeys s join public.partner_passkeys p on p.credential_id = s.credential_id) then
    raise exception 'a credential id is in both staff_passkeys and partner_passkeys: settle it before this migration';
  end if;
end $$;--> statement-breakpoint
create trigger staff_passkeys_credential_once before insert or update of credential_id on staff_passkeys
  for each row execute function app_passkey_credential_once();--> statement-breakpoint
create trigger partner_passkeys_credential_once before insert or update of credential_id on partner_passkeys
  for each row execute function app_passkey_credential_once();--> statement-breakpoint

-- ── 3. Studio: as 0171, and a partner row made from a staff check counts only with that staff row ────────────────────
create or replace function app_studio_proved(p_uid uuid, p_tenant uuid, p_staff uuid, p_partner_stepup uuid) returns table (member_id uuid, partner_id uuid)
  language sql stable security definer set search_path = '' as $$
  select p.member_id, p.partner_id from public.app_studio_person(p_uid, p_tenant) p
   where exists (select 1 from public.platform_staff ps where ps.user_id = p_uid)
     and ((p_staff is null and p_partner_stepup is null and public.app_passkeys_off())
       or (exists (select 1 from public.staff_stepups s where s.id = p_staff and s.user_id = p_uid and s.expires_at > now())
           and exists (select 1 from public.partner_stepups s where s.id = p_partner_stepup and s.user_id = p_uid and s.partner_member_id = p.member_id
                         and s.expires_at > now() and (s.staff_stepup_id is null or s.staff_stepup_id = p_staff))))
$$;--> statement-breakpoint

-- ── 4. The gates' states: as 0109 and 0129, with `saved` (where each passkey is saved; screen 2) ─────────────────────
create or replace function app_staff_state(p_uid uuid, p_session uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select case when not exists (select 1 from public.platform_staff ps where ps.user_id = p_uid) then null else jsonb_build_object(
    'passkeys', (select count(*) from public.staff_passkeys k where k.user_id = p_uid),
    'saved', coalesce((select jsonb_agg(jsonb_build_object('name', k.name, 'createdAt', k.created_at, 'lastUsedAt', k.last_used_at)
                         order by k.last_used_at desc nulls last, k.created_at desc)
                         from public.staff_passkeys k where k.user_id = p_uid), '[]'::jsonb),
    'request', (select jsonb_build_object('expiresAt', r.expires_at, 'approved', r.approved_at is not null,
                         'approvedUntil', r.approved_at + interval '10 minutes', 'approvedBy', (select ps.email from public.platform_staff ps where ps.user_id = r.approved_by))
                  from public.staff_enrolment_requests r
                 where r.user_id = p_uid and r.session_id = p_session and r.used_at is null
                   and (r.approved_at is null and r.expires_at > now() or r.approved_at > now() - interval '10 minutes')
                 order by r.created_at desc limit 1)) end
$$;--> statement-breakpoint
create or replace function app_partner_pk_state(p_uid uuid, p_session uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select case when me.member_id is null then null else jsonb_build_object(
    'role', me.role,
    'passkeys', (select count(*) from public.partner_passkeys k where k.partner_member_id = me.member_id),
    'saved', coalesce((select jsonb_agg(jsonb_build_object('name', k.name, 'createdAt', k.created_at, 'lastUsedAt', k.last_used_at)
                         order by k.last_used_at desc nulls last, k.created_at desc)
                         from public.partner_passkeys k where k.partner_member_id = me.member_id), '[]'::jsonb),
    'request', (select jsonb_build_object('expiresAt', r.expires_at, 'approved', r.approved_at is not null, 'declined', r.declined_at is not null,
                         'approvedUntil', r.approved_at + interval '10 minutes', 'opensAt', r.opens_at,
                         'approvedBy', case when r.approved_kind = 'staff' then 'Frrata' else (select o.email from public.partner_members o where o.user_id = r.approved_by and o.partner_id = me.partner_id and o.removed_at is null limit 1) end)
                  from public.partner_passkey_requests r
                 where r.partner_member_id = me.member_id and r.session_id = p_session and r.used_at is null
                   and (r.approved_at is null and r.expires_at > now() or r.approved_at > now() - interval '10 minutes')
                 order by r.created_at desc limit 1)) end
    from (select 1) one left join public.app_pm_live(p_uid) me on true
$$;--> statement-breakpoint

-- ── Grants (new functions start with PUBLIC's EXECUTE: take it away first) ───────────────────────────────────────────
revoke all on function app_partner_pk_from_staff(uuid, uuid, text, text), app_passkey_credential_once()
  from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint
grant execute on function app_partner_pk_from_staff(uuid, uuid, text, text) to frata_admin;
