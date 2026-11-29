-- =============================================================================
-- PASSKEYS, SIMPLER P2a — A PARTNER'S FIRST PASSKEY AT THE FIRST SIGN-IN, NOBODY APPROVES, NOBODY CALLS (spec
-- docs/specs/2026-11-23-passkeys-simpler.md § C2, owner-approved 2026-11-23; "there is no calling feature setup, neither we
-- want one"; mockup https://claude.ai/artifact/85e3WTLUVDFYjMnJYC2JG4 screens 4, 5, 6, 6a). Hand-written.
-- The invite (a Lead, a Builder) or Frrata's approval of the partner (its owner) is the approval; the email code proves
-- the inbox. The window (app_partner_first_open), each condition from the security and tenancy reviews (§ D, M4, HIGH 4):
--   · no passkey on the membership now, and no 'partner.passkey.add' by this PERSON ever (any membership): a deleted
--     passkey never reopens it;
--   · within 7 days of the latest of: the owner's partner approval or the member's acceptance, this release, and the last
--     time passkeys were turned back on (so a window never runs out while passkeys are off);
--   · never while passkeys are off (no passkey is made with an email alone while nothing would ask for it);
--   · one passkey this way, decided under a lock on the person.
-- A partner owner's first passkey is told to every master admin too. Staff are untouched: another master admin, always.
-- =============================================================================

-- The release marker the window counts from (once).
insert into audit_events (tenant_id, actor_kind, action, target, detail)
  select null, 'system', 'platform.passkeys_first_window', 'release', jsonb_build_object('migration', '0184')
   where not exists (select 1 from audit_events a where a.action = 'platform.passkeys_first_window');--> statement-breakpoint

create or replace function app_partner_first_open(p_uid uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select coalesce((
    select not public.app_passkeys_off()
       and not exists (select 1 from public.partner_passkeys k where k.partner_member_id = me.member_id)
       and not exists (select 1 from public.audit_events a where a.action = 'partner.passkey.add' and a.actor_user_id = p_uid)
       and now() < greatest(
             case when me.role = 'owner' then (select pa.approved_at from public.partners pa where pa.id = me.partner_id)
                  else (select pm.accepted_at from public.partner_members pm where pm.id = me.member_id) end,
             (select max(a.at) from public.audit_events a where a.action in ('platform.passkeys_first_window', 'platform.passkeys_on'))
           ) + interval '7 days'
      from public.app_pm_live(p_uid) me limit 1), false)
$$;--> statement-breakpoint

-- As 0129, and 'add' is allowed while the first window is open.
create or replace function app_partner_pk_challenge(p_uid uuid, p_session uuid, p_purpose text, p_stepup text, p_challenge text) returns void
  language plpgsql security definer set search_path = '' as $$
declare me record;
begin
  select x.* into me from public.app_pm_live(p_uid) x;
  if me.member_id is null then raise exception 'not_partner' using errcode = 'P0001'; end if;
  if p_purpose not in ('confirm', 'add') or p_challenge is null or length(p_challenge) < 40 then raise exception 'bad_input' using errcode = 'P0001'; end if;
  perform public.app_partner_try(p_uid, p_session, 'check');
  if p_purpose = 'confirm' and not exists (select 1 from public.partner_passkeys k where k.partner_member_id = me.member_id) then
    raise exception 'no_passkey' using errcode = 'P0001';
  end if;
  if p_purpose = 'add' and coalesce(public.app_partner_live_stepup(p_uid, p_session, p_stepup) > now() - interval '5 minutes', false) is false
     and not public.app_partner_first_open(p_uid) and not exists (
      select 1 from public.partner_passkey_requests r where r.partner_member_id = me.member_id and r.session_id = p_session
         and r.used_at is null and r.approved_at > now() - interval '10 minutes') then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  delete from public.partner_webauthn_challenges c where c.user_id = p_uid and c.session_id = p_session and (c.purpose = p_purpose or c.expires_at < now());
  insert into public.partner_webauthn_challenges (partner_member_id, user_id, session_id, purpose, challenge, expires_at)
    values (me.member_id, p_uid, p_session, p_purpose, p_challenge, now() + interval '5 minutes');
end $$;--> statement-breakpoint

-- As 0129, and the first passkey saves in the window with no approval (via 'first'), one only.
create or replace function app_partner_pk_add(p_uid uuid, p_session uuid, p_stepup text, p_credential text, p_public_key text,
  p_counter bigint, p_transports text[], p_name text) returns uuid
  language plpgsql security definer set search_path = '' as $$
declare me record; n int; v_req uuid; v_id uuid; v_via text; v_name text := btrim(coalesce(p_name, ''));
begin
  select x.* into me from public.app_pm_live(p_uid) x;
  if me.member_id is null then raise exception 'not_partner' using errcode = 'P0001'; end if;
  if v_name !~ '^[[:alnum:] ''-]{1,40}$' then raise exception 'bad_name' using errcode = 'P0001'; end if;
  delete from public.partner_webauthn_challenges c where c.partner_member_id = me.member_id and c.session_id = p_session and c.purpose = 'add'
     and c.used_at > now() - interval '2 minutes';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'no_challenge' using errcode = 'P0001'; end if;
  if coalesce(public.app_partner_live_stepup(p_uid, p_session, p_stepup) > now() - interval '5 minutes', false) then
    v_via := 'second_device';
  else
    -- An approved request is used first (so it never stays open beside a first passkey), then the first window (P2a).
    update public.partner_passkey_requests r set used_at = now(), device = null, city = null
     where r.id = (select r2.id from public.partner_passkey_requests r2 where r2.partner_member_id = me.member_id and r2.session_id = p_session
                     and r2.used_at is null and r2.approved_at > now() - interval '10 minutes' order by r2.approved_at desc limit 1)
    returning r.id into v_req;
    if v_req is not null then
      v_via := 'approved';
    else
      -- The first passkey, no approval: one only, decided under a lock on the person so two browsers can't both.
      perform pg_advisory_xact_lock(hashtextextended('partner-first:' || p_uid::text, 0));
      if not public.app_partner_first_open(p_uid) then raise exception 'not_allowed' using errcode = 'P0001'; end if;
      v_via := 'first';
    end if;
  end if;
  if (select count(*) from public.partner_passkeys k where k.partner_member_id = me.member_id) >= 10 then raise exception 'too_many_passkeys' using errcode = 'P0001'; end if;
  begin
    insert into public.partner_passkeys (partner_member_id, user_id, credential_id, public_key, counter, transports, name)
      values (me.member_id, p_uid, p_credential, p_public_key, greatest(p_counter, 0), coalesce(p_transports, '{}'), v_name) returning id into v_id;
  exception when unique_violation then raise exception 'duplicate' using errcode = 'P0001';
  end;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    select null, p_uid, pm.email, 'member', 'partner.passkey.add', pm.id::text, jsonb_build_object('name', v_name, 'via', v_via, 'session', p_session, 'passkey', v_id)
      from public.partner_members pm where pm.id = me.member_id;
  -- A partner owner's first passkey is told to every master admin too (spec § C2).
  perform public.app_partner_notify(me.member_id, 'partner_passkey_added', null, v_name, v_via = 'first' and me.role = 'owner');
  return v_id;
end $$;--> statement-breakpoint

-- As 0183, with 'first' and 'fresh'.
create or replace function app_partner_pk_state(p_uid uuid, p_session uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select case when me.member_id is null then null else jsonb_build_object(
    'role', me.role,
    'passkeys', (select count(*) from public.partner_passkeys k where k.partner_member_id = me.member_id),
    'saved', coalesce((select jsonb_agg(jsonb_build_object('name', k.name, 'createdAt', k.created_at, 'lastUsedAt', k.last_used_at)
                         order by k.last_used_at desc nulls last, k.created_at desc)
                         from public.partner_passkeys k where k.partner_member_id = me.member_id), '[]'::jsonb),
    -- P2a: the first passkey may be saved now with no approval (screen 4); one just saved by another browser (screen 6a).
    'first', public.app_partner_first_open(p_uid),
    'fresh', (select jsonb_build_object('name', k.name, 'createdAt', k.created_at) from public.partner_passkeys k
               where k.partner_member_id = me.member_id and k.created_at > now() - interval '15 minutes'
                 and (select count(*) from public.partner_passkeys k2 where k2.partner_member_id = me.member_id) = 1
                 and exists (select 1 from public.audit_events a where a.action = 'partner.passkey.add' and a.target = me.member_id::text
                               and a.detail->>'via' = 'first' and a.detail->>'passkey' = k.id::text and a.detail->>'session' <> p_session::text)),
    'request', (select jsonb_build_object('expiresAt', r.expires_at, 'approved', r.approved_at is not null, 'declined', r.declined_at is not null,
                         'approvedUntil', r.approved_at + interval '10 minutes', 'opensAt', r.opens_at,
                         'approvedBy', case when r.approved_kind = 'staff' then 'Frrata' else (select o.email from public.partner_members o where o.user_id = r.approved_by and o.partner_id = me.partner_id and o.removed_at is null limit 1) end)
                  from public.partner_passkey_requests r
                 where r.partner_member_id = me.member_id and r.session_id = p_session and r.used_at is null
                   and (r.approved_at is null and r.expires_at > now() or r.approved_at > now() - interval '10 minutes')
                 order by r.created_at desc limit 1)) end
    from (select 1) one left join public.app_pm_live(p_uid) me on true
$$;--> statement-breakpoint

-- "That wasn't me" (screen 6a): this browser lost the race for the first passkey and its person did not make it. The
-- passkey (the only one, saved as the first in the last 15 minutes, by ANOTHER browser session, as its audit row says) is deleted with its
-- checks; everyone concerned is told; the window stays closed (the add is on the record), so the next passkey goes
-- through a person (P2b).
create or replace function app_partner_pk_disown(p_uid uuid, p_session uuid) returns void
  language plpgsql security definer set search_path = '' as $$
declare me record; v_id uuid; v_name text;
begin
  select x.* into me from public.app_pm_live(p_uid) x;
  if me.member_id is null then raise exception 'not_partner' using errcode = 'P0001'; end if;
  perform public.app_partner_try(p_uid, p_session, 'request');
  select k.id, k.name into v_id, v_name from public.partner_passkeys k
   where k.partner_member_id = me.member_id and k.created_at > now() - interval '15 minutes'
     and (select count(*) from public.partner_passkeys k2 where k2.partner_member_id = me.member_id) = 1
     and exists (select 1 from public.audit_events a where a.action = 'partner.passkey.add' and a.target = me.member_id::text
                   and a.detail->>'via' = 'first' and a.detail->>'passkey' = k.id::text and a.detail->>'session' <> p_session::text);
  if v_id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  delete from public.partner_passkeys where id = v_id;
  delete from public.partner_stepups where partner_member_id = me.member_id;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    select null, p_uid, pm.email, 'member', 'partner.passkey.disown', pm.id::text, jsonb_build_object('name', v_name)
      from public.partner_members pm where pm.id = me.member_id;
  perform public.app_partner_notify(me.member_id, 'partner_passkey_removed', null, v_name, me.role = 'owner');
end $$;--> statement-breakpoint

revoke all on function app_partner_first_open(uuid), app_partner_pk_disown(uuid, uuid)
  from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint
grant execute on function app_partner_pk_disown(uuid, uuid) to frata_app;
