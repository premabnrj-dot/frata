-- =============================================================================
-- PASSKEYS, SIMPLER — P1, P2a and P2b's database functions and the release step, in one migration (spec
-- docs/specs/2026-11-23-passkeys-simpler.md; owner-approved mockup https://claude.ai/artifact/85e3WTLUVDFYjMnJYC2JG4;
-- plan docs/plans/2026-11-23-passkeys-simpler.md). Hand-written; its columns are drizzle/0188. Three parts, in order:
--   P1   one way: a staff check also makes the partner check;
--   P2a  a partner's first passkey at the first sign-in, nobody approves, nobody calls;
--   P2b  a lost passkey (and a staff person's first) with no call: Allow passkey and a code the approver sends.
-- A later part replaces a function an earlier part also wrote (each builds on the one before). Proof: § 9b, § 79, § 88,
-- § 108 of scripts/verify/tenancy.sql.
-- =============================================================================

-- =============================================================================
-- PASSKEYS, SIMPLER P1 — ONE WAY: A STAFF CHECK ALSO MAKES THE PARTNER CHECK (spec docs/specs/2026-11-23-passkeys-simpler.md
-- § C1, owner-approved 2026-11-23; mockup https://claude.ai/artifact/85e3WTLUVDFYjMnJYC2JG4 screens 1, 2, 14). Hand-written.
-- A staff passkey is approved only by another master admin or added with a staff passkey, so letting its check count in
-- the partner workspace weakens nothing; a partner passkey still never counts as staff (nothing here writes a staff row).
--   1. app_partner_pk_from_staff: after a REAL staff check (a staff_stepups row, never the passkeys-off switch), a partner
--      check for the person's one live membership, tied to that staff row (0188: staff_stepup_id, on delete cascade), its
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

-- ── 3. Studio: as 0187 (K6 partners who are not staff, K7 Builders), and a partner row made from a staff check counts only with that staff row ────────────────────
create or replace function app_studio_proved(p_uid uuid, p_tenant uuid, p_staff uuid, p_partner_stepup uuid) returns table (member_id uuid, partner_id uuid)
  language sql stable security definer set search_path = '' as $$
  select p.member_id, p.partner_id from public.app_studio_person(p_uid, p_tenant) p
   where (exists (select 1 from public.platform_staff ps where ps.user_id = p_uid) or public.app_studio_partners_open())
     and ((p_staff is null and p_partner_stepup is null and public.app_passkeys_off() and exists (select 1 from public.platform_staff ps where ps.user_id = p_uid)
            and not exists (select 1 from public.partner_members pm where pm.id = p.member_id and pm.role = 'builder'))
       or (exists (select 1 from public.partner_stepups s where s.id = p_partner_stepup and s.user_id = p_uid and s.partner_member_id = p.member_id and s.expires_at > now()
                     and (s.staff_stepup_id is null or s.staff_stepup_id = p_staff))
           and ((p_staff is null and public.app_studio_partners_open())
             or exists (select 1 from public.staff_stepups s where s.id = p_staff and s.user_id = p_uid and s.expires_at > now()
                          and exists (select 1 from public.platform_staff ps where ps.user_id = p_uid)))))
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
--> statement-breakpoint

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
  select null, 'system', 'platform.passkeys_first_window', 'release', jsonb_build_object('migration', '0189')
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
         and r.used_at is null and r.declined_at is null and r.approved_at > now() - interval '10 minutes') then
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
                     and r2.used_at is null and r2.declined_at is null and r2.approved_at > now() - interval '10 minutes' order by r2.approved_at desc limit 1)
       and r.used_at is null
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

-- As in P1 above, with 'first' and 'fresh'.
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
                               and a.detail->>'via' = 'first' and a.detail->>'passkey' = k.id::text and a.detail->>'session' <> p_session::text)
     -- Only a browser that raced: it took an 'add' challenge before this passkey was saved (security review P2 M1).
     and exists (select 1 from public.partner_webauthn_challenges c where c.user_id = p_uid and c.session_id = p_session and c.purpose = 'add'
                   and c.expires_at - interval '5 minutes' <= k.created_at)),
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
                   and a.detail->>'via' = 'first' and a.detail->>'passkey' = k.id::text and a.detail->>'session' <> p_session::text)
     -- Only a browser that raced: it took an 'add' challenge before this passkey was saved (security review P2 M1).
     and exists (select 1 from public.partner_webauthn_challenges c where c.user_id = p_uid and c.session_id = p_session and c.purpose = 'add'
                   and c.expires_at - interval '5 minutes' <= k.created_at);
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
--> statement-breakpoint

-- =============================================================================
-- PASSKEYS, SIMPLER P2b — A LOST PASSKEY WITH NO CALL, A STAFF PERSON'S FIRST PASSKEY TOO (spec
-- docs/specs/2026-11-23-passkeys-simpler.md § C2 staff, § C3; owner-approved 2026-11-23: "there is no calling feature setup,
-- neither we want one"; mockup https://claude.ai/artifact/85e3WTLUVDFYjMnJYC2JG4 screens 6b, 7–13). Hand-written.
-- The person asks (no code). The approver presses Allow passkey and is shown a 6-digit code (its hash stored here, 15
-- minutes) to send by a channel THEY already use; the person types it on the browser that asked, which approves THAT
-- request exactly as before (approved_at; the add definers' approved path unchanged: 10 minutes, that session, once).
-- Who allows: the partner owner for a Lead or Builder; a master admin for a partner owner; another master admin for
-- staff (the very first admin: app_staff_bootstrap in the SQL editor, with a code the owner chooses). One open request
-- a person: a second, from another browser, ends both ('twice'). A check with a passkey the person still has ends theirs
-- ('checked'). Stop request ends it ('stopped') and closes a Lead's self path for 7 days. A Lead or Builder alone saves
-- one 24 hours after the warning emails WENT OUT (staff_notices.sent_at, to them and their owner; none sent, none at
-- all: fail closed), counting from when passkeys last came back on if later. A partner owner and staff never save one
-- alone (security review H1, H2). Every open request at release ends ('release'); its person is emailed to ask again.
-- =============================================================================

-- ── Helpers (no role may call them) ──────────────────────────────────────────────────────────────────────────────────
-- When a Lead's or Builder's request opens to them alone: 24 hours after the last warning email went out to them and to
-- their partner's owner (or after passkeys last came back on, if later). Null while either email waits (fail closed).
create or replace function app_partner_self_at(p_request uuid) returns timestamptz
  language plpgsql stable security definer set search_path = '' as $$
declare r record; v_person text; v_owner text; v_sent timestamptz;
begin
  select q.id, q.created_at, q.self_ok, pm.email, pm.partner_id into r from public.partner_passkey_requests q
    join public.partner_members pm on pm.id = q.partner_member_id where q.id = p_request;
  if r.id is null or not r.self_ok then return null; end if;
  v_person := lower(r.email);
  select lower(o.email) into v_owner from public.partner_members o where o.partner_id = r.partner_id and o.role = 'owner' and o.removed_at is null limit 1;
  if v_owner is null then return null; end if;
  if exists (select 1 from (values (v_person), (v_owner)) w(e)
              where not exists (select 1 from public.staff_notices n where n.kind = 'partner_request_made' and n.about = v_person
                                  and n.to_email = w.e and n.created_at >= r.created_at and n.sent_at is not null)) then
    return null;
  end if;
  select max(n.sent_at) into v_sent from public.staff_notices n
   where n.kind = 'partner_request_made' and n.about = v_person and n.created_at >= r.created_at and n.to_email in (v_person, v_owner);
  return greatest(v_sent, (select max(a.at) from public.audit_events a where a.action = 'platform.passkeys_on')) + interval '24 hours';
end $$;--> statement-breakpoint

-- This session's request that may add a passkey alone now (a Lead or Builder, 24 hours passed, passkeys on), or null.
create or replace function app_partner_self_ready(p_uid uuid, p_session uuid) returns uuid
  language sql stable security definer set search_path = '' as $$
  select r.id from public.partner_passkey_requests r join public.app_pm_live(p_uid) me on me.member_id = r.partner_member_id
   where r.session_id = p_session and r.self_ok and me.role in ('lead', 'builder') and not public.app_passkeys_off()
     and r.used_at is null and r.declined_at is null and r.approved_at is null and r.expires_at > now()
     and public.app_partner_self_at(r.id) <= now()
   order by r.created_at desc limit 1
$$;--> statement-breakpoint

-- ── The partner side ─────────────────────────────────────────────────────────────────────────────────────────────────
-- "Send request" (screens 6, 7): one open request a person. This browser's own: kept. Another browser's: both end.
-- p_code_hash is no longer read (the approver's code replaces the one read aloud); the signature stays for callers.
create or replace function app_partner_pk_request(p_uid uuid, p_session uuid, p_code_hash text, p_device text, p_city text) returns jsonb
  language plpgsql security definer set search_path = '' as $$
declare me record; r record; v_self boolean; v_exp timestamptz;
  v_device text := nullif(left(btrim(regexp_replace(coalesce(p_device, ''), '[^[:print:]]', '', 'g')), 60), '');
  v_city text := nullif(left(btrim(regexp_replace(coalesce(p_city, ''), '[^[:print:]]', '', 'g')), 60), '');
begin
  select x.* into me from public.app_pm_live(p_uid) x;
  if me.member_id is null then raise exception 'not_partner' using errcode = 'P0001'; end if;
  if public.app_passkeys_off() then raise exception 'passkeys_off' using errcode = 'P0001'; end if;
  perform public.app_partner_try(p_uid, p_session, 'request');
  select q.* into r from public.partner_passkey_requests q where q.partner_member_id = me.member_id and q.session_id = p_session
     and q.used_at is null and q.declined_at is null and q.expires_at > now() order by q.created_at desc limit 1;
  if r.id is not null then return jsonb_build_object('expiresAt', r.expires_at); end if;
  if exists (select 1 from public.partner_passkey_requests q where q.partner_member_id = me.member_id and q.used_at is null
               and q.declined_at is null and q.expires_at > now()) then
    update public.partner_passkey_requests q set declined_at = now(), ended_reason = 'twice', device = null, city = null
     where q.partner_member_id = me.member_id and q.used_at is null and q.declined_at is null and q.expires_at > now();
    insert into public.partner_passkey_requests (partner_member_id, user_id, session_id, expires_at, declined_at, ended_reason)
      values (me.member_id, p_uid, p_session, now() + interval '48 hours', now(), 'twice');
    insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
      select null, p_uid, pm.email, 'member', 'partner.passkey.request', pm.id::text, '{"twice":true}'::jsonb from public.partner_members pm where pm.id = me.member_id;
    return jsonb_build_object('twice', true);
  end if;
  v_self := me.role in ('lead', 'builder') and not exists (select 1 from public.partner_passkey_requests q where q.partner_member_id = me.member_id
               and q.ended_reason = 'stopped' and q.declined_at > now() - interval '7 days');
  delete from public.partner_passkey_requests q where q.expires_at < now() - interval '90 days';
  insert into public.partner_passkey_requests (partner_member_id, user_id, session_id, expires_at, device, city, self_ok)
    values (me.member_id, p_uid, p_session, now() + interval '48 hours', v_device, v_city, v_self) returning expires_at into v_exp;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    select null, p_uid, pm.email, 'member', 'partner.passkey.request', pm.id::text, jsonb_build_object('self', v_self)
      from public.partner_members pm where pm.id = me.member_id;
  -- The warning emails: the person and their owner; every master admin too for an owner's. A Lead's self path counts
  -- from when these went out.
  perform public.app_partner_notify(me.member_id, 'partner_request_made', null, case when me.role = 'owner' then 'owner' end, me.role = 'owner');
  return jsonb_build_object('expiresAt', v_exp);
end $$;--> statement-breakpoint

-- Allow passkey (Team, screen 11): the owner allows a Lead's or Builder's open request; the code's hash is stored, the code
-- shown to the owner once (15 minutes). A real check in the last 5 minutes. Returns the person's email.
create or replace function app_partner_pk_allow(p_uid uuid, p_session uuid, p_stepup text, p_member uuid, p_code_hash text, p_request uuid default null) returns text
  language plpgsql security definer set search_path = '' as $$
declare me record; t record; v_req uuid; v_by text;
begin
  select x.* into me from public.app_pm_live(p_uid) x where x.role = 'owner';
  if me.member_id is null then raise exception 'not_owner' using errcode = 'P0001'; end if;
  if p_code_hash !~ '^[0-9a-f]{64}$' then raise exception 'bad_input' using errcode = 'P0001'; end if;
  perform public.app_partner_need_real(p_uid, p_session, p_stepup, true);
  select pm.id, pm.email, pm.user_id into t from public.partner_members pm
   where pm.id = p_member and pm.partner_id = me.partner_id and pm.role in ('lead', 'builder') and pm.removed_at is null and pm.accepted_at is not null;
  if t.id is null then raise exception 'no_person' using errcode = 'P0001'; end if;
  if t.user_id = p_uid then raise exception 'own_request' using errcode = 'P0001'; end if;
  update public.partner_passkey_requests r set code_hash = p_code_hash, allowed_at = now(), allowed_by = p_uid, approved_kind = 'owner'
   where r.id = (select r2.id from public.partner_passkey_requests r2 where r2.partner_member_id = t.id and r2.used_at is null
                   and r2.approved_at is null and r2.declined_at is null and r2.expires_at > now() and (p_request is null or r2.id = p_request)
                 order by r2.created_at desc limit 1)
  returning r.id into v_req;
  if v_req is null then raise exception 'no_request' using errcode = 'P0001'; end if;
  select pm.email into v_by from public.partner_members pm where pm.id = me.member_id;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    values (null, p_uid, v_by, 'member', 'partner.passkey.allow', t.id::text, null);
  perform public.app_partner_notify(t.id, 'partner_request_approved', v_by, null, false);
  return t.email;
end $$;--> statement-breakpoint

-- The person types the approver's code on the browser that asked (screen 8): that request is approved for 10 minutes.
-- Tries counted first, failing closed; a wrong code returns false (a raise would roll the count back).
create or replace function app_partner_pk_redeem(p_uid uuid, p_session uuid, p_code_hash text) returns boolean
  language plpgsql security definer set search_path = '' as $$
declare me record; v_req uuid;
begin
  select x.* into me from public.app_pm_live(p_uid) x;
  if me.member_id is null then raise exception 'not_partner' using errcode = 'P0001'; end if;
  -- No allowed request on this browser: nothing to guess, and no try spent (another session can't lock the person out).
  if not exists (select 1 from public.partner_passkey_requests r2 where r2.partner_member_id = me.member_id and r2.session_id = p_session
                   and r2.used_at is null and r2.approved_at is null and r2.declined_at is null and r2.expires_at > now()
                   and r2.allowed_at > now() - interval '15 minutes') then return false; end if;
  perform public.app_partner_try(p_uid, p_session, 'approve');
  update public.partner_passkey_requests r set approved_at = now(), approved_by = r.allowed_by
   where r.id = (select r2.id from public.partner_passkey_requests r2 where r2.partner_member_id = me.member_id and r2.session_id = p_session
                   and r2.used_at is null and r2.approved_at is null and r2.declined_at is null and r2.expires_at > now()
                   and r2.allowed_at > now() - interval '15 minutes' and r2.code_hash = p_code_hash order by r2.created_at desc limit 1)
  returning r.id into v_req;
  return v_req is not null;
end $$;--> statement-breakpoint

-- Stop request (Team): as 0151, and it says why it ended (a Lead's self path closes for 7 days).
create or replace function app_partner_pk_decline(p_uid uuid, p_session uuid, p_stepup text, p_member uuid) returns void
  language plpgsql security definer set search_path = '' as $$
declare me record; t record; n int;
begin
  select x.* into me from public.app_pm_live(p_uid) x where x.role = 'owner';
  if me.member_id is null then raise exception 'not_owner' using errcode = 'P0001'; end if;
  perform public.app_partner_need_real(p_uid, p_session, p_stepup, false);
  select pm.id, pm.user_id into t from public.partner_members pm
   where pm.id = p_member and pm.partner_id = me.partner_id and pm.role in ('lead', 'builder') and pm.removed_at is null;
  if t.id is null or t.user_id = p_uid then raise exception 'no_person' using errcode = 'P0001'; end if;
  update public.partner_passkey_requests r set declined_at = now(), ended_reason = 'stopped', device = null, city = null
   where r.partner_member_id = t.id and r.used_at is null and r.approved_at is null and r.declined_at is null and r.expires_at > now();
  get diagnostics n = row_count;
  if n = 0 then raise exception 'no_request' using errcode = 'P0001'; end if;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    select null, p_uid, pm.email, 'member', 'partner.passkey.decline', t.id::text, null from public.partner_members pm where pm.id = me.member_id;
end $$;--> statement-breakpoint

-- Frrata Admin › Partners › Passkeys (screen 12): a master admin allows or stops a partner OWNER's request. A real staff
-- check (in the last 5 minutes to allow); never their own.
create or replace function admin_partner_pk_allow(p_staff uuid, p_session uuid, p_stepup text, p_partner uuid, p_code_hash text, p_request uuid default null) returns text
  language plpgsql security definer set search_path = '' as $$
declare v_email text; v_role text; v_conf timestamptz; o record; v_req uuid;
begin
  select ps.email, ps.role into v_email, v_role from public.platform_staff ps where ps.user_id = p_staff;
  if v_role is distinct from 'admin' then raise exception 'not_admin' using errcode = 'P0001'; end if;
  if p_code_hash !~ '^[0-9a-f]{64}$' then raise exception 'bad_input' using errcode = 'P0001'; end if;
  v_conf := public.app_staff_live_stepup(p_staff, p_session, p_stepup);
  if v_conf is null or v_conf < now() - interval '5 minutes' then raise exception 'confirm_first' using errcode = 'P0001'; end if;
  select pm.id, pm.email, pm.user_id into o from public.partner_members pm
   where pm.partner_id = p_partner and pm.role = 'owner' and pm.removed_at is null and pm.accepted_at is not null limit 1;
  if o.id is null then raise exception 'no_person' using errcode = 'P0001'; end if;
  if o.user_id = p_staff then raise exception 'own_request' using errcode = 'P0001'; end if;
  update public.partner_passkey_requests r set code_hash = p_code_hash, allowed_at = now(), allowed_by = p_staff, approved_kind = 'staff'
   where r.id = (select r2.id from public.partner_passkey_requests r2 where r2.partner_member_id = o.id and r2.used_at is null
                   and r2.approved_at is null and r2.declined_at is null and r2.expires_at > now() and (p_request is null or r2.id = p_request)
                 order by r2.created_at desc limit 1)
  returning r.id into v_req;
  if v_req is null then raise exception 'no_request' using errcode = 'P0001'; end if;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    values (null, p_staff, v_email, 'staff', 'partner.passkey.allow', o.id::text, jsonb_build_object('partner', p_partner));
  perform public.app_partner_notify(o.id, 'partner_request_approved', v_email, null, true);
  return o.email;
end $$;--> statement-breakpoint
create or replace function admin_partner_pk_stop(p_staff uuid, p_session uuid, p_stepup text, p_partner uuid) returns void
  language plpgsql security definer set search_path = '' as $$
declare v_email text; v_role text; o uuid; n int;
begin
  select ps.email, ps.role into v_email, v_role from public.platform_staff ps where ps.user_id = p_staff;
  if v_role is distinct from 'admin' then raise exception 'not_admin' using errcode = 'P0001'; end if;
  if public.app_staff_live_stepup(p_staff, p_session, p_stepup) is null then raise exception 'confirm_first' using errcode = 'P0001'; end if;
  select pm.id into o from public.partner_members pm where pm.partner_id = p_partner and pm.role = 'owner' and pm.removed_at is null limit 1;
  if o is null then raise exception 'no_person' using errcode = 'P0001'; end if;
  update public.partner_passkey_requests r set declined_at = now(), ended_reason = 'stopped', device = null, city = null
   where r.partner_member_id = o and r.used_at is null and r.approved_at is null and r.declined_at is null and r.expires_at > now();
  get diagnostics n = row_count;
  if n = 0 then raise exception 'no_request' using errcode = 'P0001'; end if;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    values (null, p_staff, v_email, 'staff', 'partner.passkey.stop', o::text, jsonb_build_object('partner', p_partner));
end $$;--> statement-breakpoint

-- A partner check: as 0129, and it ends the person's open request (they still have a passkey).
create or replace function app_partner_pk_confirm(p_uid uuid, p_session uuid, p_challenge text, p_passkey uuid, p_counter bigint, p_token_hash text) returns timestamptz
  language plpgsql security definer set search_path = '' as $$
declare me record; n int; v_name text; v_counter bigint; v_at timestamptz;
begin
  select x.* into me from public.app_pm_live(p_uid) x;
  if me.member_id is null then raise exception 'not_partner' using errcode = 'P0001'; end if;
  delete from public.partner_webauthn_challenges c where c.partner_member_id = me.member_id and c.session_id = p_session and c.purpose = 'confirm'
     and c.challenge = p_challenge and c.used_at > now() - interval '2 minutes';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'no_challenge' using errcode = 'P0001'; end if;
  select k.name, k.counter into v_name, v_counter from public.partner_passkeys k where k.id = p_passkey and k.partner_member_id = me.member_id for update;
  if v_name is null then raise exception 'no_passkey' using errcode = 'P0001'; end if;
  if not (p_counter > v_counter or (p_counter = 0 and v_counter = 0)) then raise exception 'replay' using errcode = 'P0001'; end if;
  update public.partner_passkeys set counter = p_counter, last_used_at = now() where id = p_passkey;
  delete from public.partner_stepups s where s.user_id = p_uid and (s.session_id = p_session or s.expires_at < now());
  insert into public.partner_stepups (partner_member_id, user_id, session_id, passkey_id, token_hash, expires_at)
    values (me.member_id, p_uid, p_session, p_passkey, p_token_hash, now() + interval '12 hours') returning created_at into v_at;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    select null, p_uid, pm.email, 'member', 'partner.passkey.confirm', pm.id::text, jsonb_build_object('passkey', v_name)
      from public.partner_members pm where pm.id = me.member_id;
  -- P2b: a check with a passkey the person still has ends their open request (spec § C3.5).
  update public.partner_passkey_requests r set declined_at = now(), ended_reason = 'checked', device = null, city = null
   where r.partner_member_id = me.member_id and r.used_at is null and r.declined_at is null and r.approved_at is null and r.expires_at > now();
  return v_at;
end $$;--> statement-breakpoint

-- Team's rows: as 0129, with the request's id, whether it is allowed (the code's end) and when a Lead's self path opens.
create or replace function app_partner_team(p_uid uuid, p_session uuid, p_stepup text) returns table (
  member_id uuid, email text, role text, invited_at timestamptz, invite_expires_at timestamptz, accepted_at timestamptz,
  is_you boolean, stores jsonb, passkeys integer, request jsonb)
  language plpgsql stable security definer set search_path = '' as $$
declare me record;
begin
  select x.* into me from public.app_pm_live(p_uid) x where x.role = 'owner';
  if me.member_id is null then raise exception 'not_owner' using errcode = 'P0001'; end if;
  perform public.app_partner_need(p_uid, p_session, p_stepup, false);
  return query
  select pm.id, pm.email, pm.role, pm.invited_at, pm.invite_expires_at, pm.accepted_at, pm.user_id = p_uid,
    coalesce((select jsonb_agg(jsonb_build_object('tenantId', t.id, 'name', t.name) order by t.name)
                from public.partner_assignments a join public.tenants t on t.id = a.tenant_id
                join public.partner_links l on l.tenant_id = a.tenant_id and l.partner_id = me.partner_id and l.removed_at is null
               where a.partner_member_id = pm.id), '[]'::jsonb),
    (select count(*)::int from public.partner_passkeys k where k.partner_member_id = pm.id),
    (select jsonb_build_object('id', r.id, 'createdAt', r.created_at, 'expiresAt', r.expires_at, 'device', r.device, 'city', r.city,
              'allowedUntil', case when r.allowed_at > now() - interval '15 minutes' then r.allowed_at + interval '15 minutes' end,
              'selfAt', case when r.self_ok then public.app_partner_self_at(r.id) end)
       from public.partner_passkey_requests r where r.partner_member_id = pm.id and r.used_at is null and r.approved_at is null
        and r.declined_at is null and r.expires_at > now()
      order by r.created_at desc limit 1)
    from public.partner_members pm
   where pm.partner_id = me.partner_id and pm.removed_at is null
   order by array_position(array['owner','lead','builder'], pm.role), pm.accepted_at is null, pm.invited_at;
end $$;--> statement-breakpoint

-- Frrata Admin › Partners › Passkeys: as 0129, with the request's id and its allowed code's end.
create or replace function admin_partner_pk_state(p_staff uuid, p_session uuid, p_stepup text, p_partner uuid) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
declare o record;
begin
  if public.app_staff_live_stepup(p_staff, p_session, p_stepup) is null then raise exception 'confirm_first' using errcode = 'P0001'; end if;
  select pm.id, pm.email, pa.phone into o from public.partner_members pm join public.partners pa on pa.id = pm.partner_id
   where pm.partner_id = p_partner and pm.role = 'owner' and pm.removed_at is null and pm.accepted_at is not null limit 1;
  if o.id is null then return null; end if;
  return jsonb_build_object('owner', o.email, 'phone', o.phone,
    'passkeys', (select count(*) from public.partner_passkeys k where k.partner_member_id = o.id),
    'lastUsedAt', (select max(k.last_used_at) from public.partner_passkeys k where k.partner_member_id = o.id),
    'request', (select jsonb_build_object('id', r.id, 'createdAt', r.created_at, 'approved', r.approved_at is not null, 'opensAt', r.opens_at,
                         'expiresAt', r.expires_at, 'device', r.device, 'city', r.city,
                         'allowedUntil', case when r.allowed_at > now() - interval '15 minutes' then r.allowed_at + interval '15 minutes' end)
                  from public.partner_passkey_requests r where r.partner_member_id = o.id and r.used_at is null and r.declined_at is null
                   and (r.approved_at is null and r.expires_at > now() or r.approved_at > now() - interval '10 minutes')
                 order by r.created_at desc limit 1));
end $$;--> statement-breakpoint

-- The partner gate's state: as in P2a above, with why a request ended, whether it is allowed, and the self path's time.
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
    -- P2b: ever had a passkey (any membership): the ask screen says 'a new passkey', not 'your first'.
    'hadPasskey', exists (select 1 from public.audit_events a where a.action = 'partner.passkey.add' and a.actor_user_id = p_uid),
    'fresh', (select jsonb_build_object('name', k.name, 'createdAt', k.created_at) from public.partner_passkeys k
               where k.partner_member_id = me.member_id and k.created_at > now() - interval '15 minutes'
                 and (select count(*) from public.partner_passkeys k2 where k2.partner_member_id = me.member_id) = 1
                 and exists (select 1 from public.audit_events a where a.action = 'partner.passkey.add' and a.target = me.member_id::text
                               and a.detail->>'via' = 'first' and a.detail->>'passkey' = k.id::text and a.detail->>'session' <> p_session::text)
     -- Only a browser that raced: it took an 'add' challenge before this passkey was saved (security review P2 M1).
     and exists (select 1 from public.partner_webauthn_challenges c where c.user_id = p_uid and c.session_id = p_session and c.purpose = 'add'
                   and c.expires_at - interval '5 minutes' <= k.created_at)),
    'request', (select jsonb_build_object('expiresAt', r.expires_at, 'approved', r.approved_at is not null, 'declined', r.declined_at is not null,
                         'approvedUntil', r.approved_at + interval '10 minutes', 'opensAt', r.opens_at, 'ended', r.ended_reason,
                         'allowed', r.allowed_at > now() - interval '15 minutes', 'createdAt', r.created_at,
                         'selfAt', case when r.self_ok then public.app_partner_self_at(r.id) end,
                         'approvedBy', case when r.approved_kind = 'staff' then 'Frrata' else (select o.email from public.partner_members o where o.user_id = r.approved_by and o.partner_id = me.partner_id and o.removed_at is null limit 1) end)
                  from public.partner_passkey_requests r
                 where r.partner_member_id = me.member_id and r.session_id = p_session and r.used_at is null
                   and (r.approved_at is null and r.expires_at > now() or r.approved_at > now() - interval '10 minutes')
                   and (r.declined_at is null or r.declined_at > now() - interval '1 day')
                 order by r.created_at desc limit 1)) end
    from (select 1) one left join public.app_pm_live(p_uid) me on true
$$;--> statement-breakpoint

-- As in P2a above, and a Lead's or Builder's request that waited 24 hours may add (the self path).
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
     and not public.app_partner_first_open(p_uid) and public.app_partner_self_ready(p_uid, p_session) is null and not exists (
      select 1 from public.partner_passkey_requests r where r.partner_member_id = me.member_id and r.session_id = p_session
         and r.used_at is null and r.declined_at is null and r.approved_at > now() - interval '10 minutes') then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  delete from public.partner_webauthn_challenges c where c.user_id = p_uid and c.session_id = p_session and (c.purpose = p_purpose or c.expires_at < now());
  insert into public.partner_webauthn_challenges (partner_member_id, user_id, session_id, purpose, challenge, expires_at)
    values (me.member_id, p_uid, p_session, p_purpose, p_challenge, now() + interval '5 minutes');
end $$;--> statement-breakpoint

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
                     and r2.used_at is null and r2.declined_at is null and r2.approved_at > now() - interval '10 minutes' order by r2.approved_at desc limit 1)
       and r.used_at is null
    returning r.id into v_req;
    if v_req is not null then
      v_via := 'approved';
    elsif public.app_partner_self_ready(p_uid, p_session) is not null then
      -- A Lead or Builder whose request waited 24 hours after the warning emails went out, never stopped (P2b).
      update public.partner_passkey_requests r set used_at = now(), device = null, city = null
       where r.id = public.app_partner_self_ready(p_uid, p_session) and r.used_at is null returning r.id into v_req;
      v_via := 'self';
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

-- ── The staff side ───────────────────────────────────────────────────────────────────────────────────────────────────
-- "Send request" (screens 6b, 7): one open request a person; another browser's ends both (returns null then).
create or replace function app_staff_request(p_uid uuid, p_session uuid, p_code_hash text) returns timestamptz
  language plpgsql security definer set search_path = '' as $$
declare v_email text; r record; v_exp timestamptz;
begin
  select ps.email into v_email from public.platform_staff ps where ps.user_id = p_uid;
  if v_email is null then raise exception 'not_staff' using errcode = 'P0001'; end if;
  if public.app_passkeys_off() then raise exception 'passkeys_off' using errcode = 'P0001'; end if;
  perform public.app_staff_try(p_uid, p_session, 'request');
  select q.* into r from public.staff_enrolment_requests q where q.user_id = p_uid and q.session_id = p_session
     and q.used_at is null and q.declined_at is null and q.expires_at > now() order by q.created_at desc limit 1;
  if r.id is not null then return r.expires_at; end if;
  if exists (select 1 from public.staff_enrolment_requests q where q.user_id = p_uid and q.used_at is null and q.declined_at is null and q.expires_at > now()) then
    update public.staff_enrolment_requests q set declined_at = now(), ended_reason = 'twice'
     where q.user_id = p_uid and q.used_at is null and q.declined_at is null and q.expires_at > now();
    insert into public.staff_enrolment_requests (user_id, session_id, expires_at, declined_at, ended_reason)
      values (p_uid, p_session, now() + interval '48 hours', now(), 'twice');
    insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
      values (null, p_uid, v_email, 'staff', 'staff.passkey.request', v_email, '{"twice":true}'::jsonb);
    return null;
  end if;
  delete from public.staff_enrolment_requests q where q.expires_at < now() - interval '90 days'; -- kept 90 days (F6)
  insert into public.staff_enrolment_requests (user_id, session_id, expires_at)
    values (p_uid, p_session, now() + interval '48 hours') returning expires_at into v_exp;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    values (null, p_uid, v_email, 'staff', 'staff.passkey.request', v_email, null);
  return v_exp;
end $$;--> statement-breakpoint

-- Allow passkey (Frrata Admin › Staff): another master admin, a real check in the last 5 minutes, never their own.
create or replace function app_staff_allow(p_admin uuid, p_session uuid, p_stepup text, p_email text, p_code_hash text, p_request uuid default null) returns text
  language plpgsql security definer set search_path = '' as $$
declare v_admin_email text; v_role text; v_conf timestamptz; v_target uuid; v_req uuid;
begin
  select ps.email, ps.role into v_admin_email, v_role from public.platform_staff ps where ps.user_id = p_admin;
  if v_role is distinct from 'admin' then raise exception 'not_admin' using errcode = 'P0001'; end if;
  if p_code_hash !~ '^[0-9a-f]{64}$' then raise exception 'bad_input' using errcode = 'P0001'; end if;
  v_conf := public.app_staff_live_stepup(p_admin, p_session, p_stepup);
  if v_conf is null or v_conf < now() - interval '5 minutes' then raise exception 'confirm_first' using errcode = 'P0001'; end if;
  select ps.user_id into v_target from public.platform_staff ps where ps.email = lower(btrim(p_email));
  if v_target is null then raise exception 'not_staff' using errcode = 'P0001'; end if;
  if v_target = p_admin then raise exception 'own_request' using errcode = 'P0001'; end if;
  update public.staff_enrolment_requests r set code_hash = p_code_hash, allowed_at = now(), allowed_by = p_admin
   where r.id = (select r2.id from public.staff_enrolment_requests r2 where r2.user_id = v_target and r2.used_at is null
                   and r2.approved_at is null and r2.declined_at is null and r2.expires_at > now() and (p_request is null or r2.id = p_request)
                 order by r2.created_at desc limit 1)
  returning r.id into v_req;
  if v_req is null then raise exception 'no_request' using errcode = 'P0001'; end if;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    values (null, p_admin, v_admin_email, 'staff', 'staff.passkey.allow', lower(btrim(p_email)), null);
  perform public.app_staff_notify('request_approved', lower(btrim(p_email)), v_admin_email, null);
  return lower(btrim(p_email));
end $$;--> statement-breakpoint

create or replace function app_staff_redeem(p_uid uuid, p_session uuid, p_code_hash text) returns boolean
  language plpgsql security definer set search_path = '' as $$
declare v_req uuid;
begin
  if not exists (select 1 from public.platform_staff ps where ps.user_id = p_uid) then raise exception 'not_staff' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.staff_enrolment_requests r2 where r2.user_id = p_uid and r2.session_id = p_session
                   and r2.used_at is null and r2.approved_at is null and r2.declined_at is null and r2.expires_at > now()
                   and r2.allowed_at > now() - interval '15 minutes') then return false; end if;
  perform public.app_staff_try(p_uid, p_session, 'approve');
  update public.staff_enrolment_requests r set approved_at = now(), approved_by = r.allowed_by
   where r.id = (select r2.id from public.staff_enrolment_requests r2 where r2.user_id = p_uid and r2.session_id = p_session
                   and r2.used_at is null and r2.approved_at is null and r2.declined_at is null and r2.expires_at > now()
                   and r2.allowed_at > now() - interval '15 minutes' and r2.code_hash = p_code_hash order by r2.created_at desc limit 1)
  returning r.id into v_req;
  return v_req is not null;
end $$;--> statement-breakpoint

create or replace function app_staff_stop(p_admin uuid, p_session uuid, p_stepup text, p_email text) returns void
  language plpgsql security definer set search_path = '' as $$
declare v_admin_email text; v_role text; v_target uuid; n int;
begin
  select ps.email, ps.role into v_admin_email, v_role from public.platform_staff ps where ps.user_id = p_admin;
  if v_role is distinct from 'admin' then raise exception 'not_admin' using errcode = 'P0001'; end if;
  if public.app_staff_live_stepup(p_admin, p_session, p_stepup) is null then raise exception 'confirm_first' using errcode = 'P0001'; end if;
  select ps.user_id into v_target from public.platform_staff ps where ps.email = lower(btrim(p_email));
  if v_target is null then raise exception 'not_staff' using errcode = 'P0001'; end if;
  update public.staff_enrolment_requests r set declined_at = now(), ended_reason = 'stopped'
   where r.user_id = v_target and r.used_at is null and r.approved_at is null and r.declined_at is null and r.expires_at > now();
  get diagnostics n = row_count;
  if n = 0 then raise exception 'no_request' using errcode = 'P0001'; end if;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    values (null, p_admin, v_admin_email, 'staff', 'staff.passkey.stop', lower(btrim(p_email)), null);
end $$;--> statement-breakpoint

-- The owner's break-glass (SQL editor only): allows the open request of a staff member with a 6-digit code the OWNER
-- chooses; the person types it on the browser that asked. For the very first admin, or an only admin with no device left.
create or replace function app_staff_bootstrap(p_email text, p_code text) returns text
  language plpgsql security definer set search_path = '' as $$
declare v_uid uuid; v_req uuid; v_digits text := regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
begin
  if v_digits !~ '^[0-9]{6}$' then raise exception 'six_digits' using errcode = 'P0001'; end if;
  select ps.user_id into v_uid from public.platform_staff ps where ps.email = lower(btrim(p_email));
  if v_uid is null then raise exception 'not_staff' using errcode = 'P0001'; end if;
  update public.staff_enrolment_requests r set code_hash = encode(sha256(convert_to('staff-enrol:' || v_digits, 'UTF8')), 'hex'), allowed_at = now()
   where r.id = (select r2.id from public.staff_enrolment_requests r2 where r2.user_id = v_uid and r2.used_at is null and r2.approved_at is null
                   and r2.declined_at is null and r2.expires_at > now() order by r2.created_at desc limit 1)
  returning r.id into v_req;
  if v_req is null then raise exception 'no_request' using errcode = 'P0001'; end if;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    values (null, v_uid, lower(btrim(p_email)), 'staff', 'staff.passkey.bootstrap', lower(btrim(p_email)), jsonb_build_object('by', 'owner (SQL)'));
  perform public.app_staff_notify('request_approved', lower(btrim(p_email)), 'owner (SQL)', null);
  return 'allowed for 15 minutes: they type the code on the browser that asked';
end $$;--> statement-breakpoint

-- A staff check: as 0109, and it ends the person's open request.
create or replace function app_staff_confirm(p_uid uuid, p_session uuid, p_challenge text, p_passkey uuid, p_counter bigint, p_token_hash text) returns timestamptz
  language plpgsql security definer set search_path = '' as $$
declare n int; v_email text; v_name text; v_counter bigint; v_at timestamptz;
begin
  select ps.email into v_email from public.platform_staff ps where ps.user_id = p_uid;
  if v_email is null then raise exception 'not_staff' using errcode = 'P0001'; end if;
  delete from public.staff_webauthn_challenges c where c.user_id = p_uid and c.session_id = p_session and c.purpose = 'confirm'
     and c.challenge = p_challenge and c.used_at > now() - interval '2 minutes';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'no_challenge' using errcode = 'P0001'; end if;
  select k.name, k.counter into v_name, v_counter from public.staff_passkeys k where k.id = p_passkey and k.user_id = p_uid for update;
  if v_name is null then raise exception 'no_passkey' using errcode = 'P0001'; end if;
  if not (p_counter > v_counter or (p_counter = 0 and v_counter = 0)) then raise exception 'replay' using errcode = 'P0001'; end if;
  update public.staff_passkeys set counter = p_counter, last_used_at = now() where id = p_passkey;
  delete from public.staff_stepups s where s.user_id = p_uid and (s.session_id = p_session or s.expires_at < now());
  insert into public.staff_stepups (user_id, session_id, passkey_id, token_hash, expires_at)
    values (p_uid, p_session, p_passkey, p_token_hash, now() + interval '12 hours') returning created_at into v_at;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    values (null, p_uid, v_email, 'staff', 'staff.passkey.confirm', v_email, jsonb_build_object('passkey', v_name));
  update public.staff_enrolment_requests r set declined_at = now(), ended_reason = 'checked'
   where r.user_id = p_uid and r.used_at is null and r.declined_at is null and r.approved_at is null and r.expires_at > now();
  return v_at;
end $$;--> statement-breakpoint

-- The staff gate's state: as in P1 above, with why a request ended and whether it is allowed.
create or replace function app_staff_state(p_uid uuid, p_session uuid) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select case when not exists (select 1 from public.platform_staff ps where ps.user_id = p_uid) then null else jsonb_build_object(
    'passkeys', (select count(*) from public.staff_passkeys k where k.user_id = p_uid),
    'saved', coalesce((select jsonb_agg(jsonb_build_object('name', k.name, 'createdAt', k.created_at, 'lastUsedAt', k.last_used_at)
                         order by k.last_used_at desc nulls last, k.created_at desc)
                         from public.staff_passkeys k where k.user_id = p_uid), '[]'::jsonb),
    'request', (select jsonb_build_object('expiresAt', r.expires_at, 'approved', r.approved_at is not null, 'createdAt', r.created_at,
                         'ended', r.ended_reason, 'declined', r.declined_at is not null, 'allowed', r.allowed_at > now() - interval '15 minutes',
                         'approvedUntil', r.approved_at + interval '10 minutes', 'approvedBy', (select ps.email from public.platform_staff ps where ps.user_id = r.approved_by))
                  from public.staff_enrolment_requests r
                 where r.user_id = p_uid and r.session_id = p_session and r.used_at is null
                   and (r.approved_at is null and r.expires_at > now() or r.approved_at > now() - interval '10 minutes')
                   and (r.declined_at is null or r.declined_at > now() - interval '1 day')
                 order by r.created_at desc limit 1)) end
$$;--> statement-breakpoint

-- Frrata Admin › Staff's list: as 0171, with the request's id and its allowed code's end.
create or replace function app_staff_list(p_uid uuid, p_session uuid, p_stepup text) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
declare v_role text;
begin
  select ps.role into v_role from public.platform_staff ps where ps.user_id = p_uid;
  if v_role is null or (public.app_staff_live_stepup(p_uid, p_session, p_stepup) is null and not public.app_passkeys_off()) then raise exception 'confirm_first' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'userId', ps.user_id, 'email', ps.email, 'role', ps.role, 'since', ps.created_at,
      'passkeys', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'createdAt', k.created_at, 'lastUsedAt', k.last_used_at) order by k.created_at)
                            from public.staff_passkeys k where k.user_id = ps.user_id), '[]'::jsonb),
      'lastConfirmedAt', (select max(k.last_used_at) from public.staff_passkeys k where k.user_id = ps.user_id),
      'request', (select jsonb_build_object('id', r.id, 'createdAt', r.created_at, 'approved', r.approved_at is not null,
                           'allowedUntil', case when r.allowed_at > now() - interval '15 minutes' then r.allowed_at + interval '15 minutes' end)
                    from public.staff_enrolment_requests r where r.user_id = ps.user_id and r.used_at is null and r.declined_at is null
                     and (r.approved_at is null and r.expires_at > now() or r.approved_at > now() - interval '10 minutes')
                   order by r.created_at desc limit 1)) order by ps.email)
    from public.platform_staff ps where v_role = 'admin' or ps.user_id = p_uid), '[]'::jsonb);
end $$;--> statement-breakpoint

-- ── The release: every open request ends; its person is told to ask again ──────────────────────────────────────────
insert into staff_notices (to_email, kind, about, detail)
  select distinct lower(pm.email), 'passkey_request_closed', lower(pm.email), 'partner' from partner_passkey_requests r join partner_members pm on pm.id = r.partner_member_id
   where pm.removed_at is null and r.used_at is null and r.declined_at is null and r.expires_at > now()
  union
  select distinct lower(ps.email), 'passkey_request_closed', lower(ps.email), null from staff_enrolment_requests r join platform_staff ps on ps.user_id = r.user_id
   where r.used_at is null and r.declined_at is null and r.expires_at > now();--> statement-breakpoint
update partner_passkey_requests set declined_at = now(), ended_reason = 'release', device = null, city = null
 where used_at is null and declined_at is null and expires_at > now();--> statement-breakpoint
update staff_enrolment_requests set declined_at = now(), ended_reason = 'release'
 where used_at is null and declined_at is null and expires_at > now();--> statement-breakpoint

-- ── Grants: the read-aloud approvals retire; the new calls to their own side only ────────────────────────────────────
revoke all on function app_partner_pk_approve(uuid, uuid, text, uuid, text), admin_partner_pk_approve(uuid, uuid, text, uuid, text),
  app_staff_approve(uuid, uuid, text, text, text), app_partner_self_at(uuid), app_partner_self_ready(uuid, uuid),
  app_partner_pk_allow(uuid, uuid, text, uuid, text, uuid), app_partner_pk_redeem(uuid, uuid, text), admin_partner_pk_allow(uuid, uuid, text, uuid, text, uuid),
  admin_partner_pk_stop(uuid, uuid, text, uuid), app_staff_allow(uuid, uuid, text, text, text, uuid), app_staff_redeem(uuid, uuid, text),
  app_staff_stop(uuid, uuid, text, text), app_staff_bootstrap(text, text)
  from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint
grant execute on function app_partner_pk_allow(uuid, uuid, text, uuid, text, uuid), app_partner_pk_redeem(uuid, uuid, text) to frata_app;--> statement-breakpoint
grant execute on function admin_partner_pk_allow(uuid, uuid, text, uuid, text, uuid), admin_partner_pk_stop(uuid, uuid, text, uuid),
  app_staff_allow(uuid, uuid, text, text, text, uuid), app_staff_redeem(uuid, uuid, text), app_staff_stop(uuid, uuid, text, text) to frata_admin;
--> statement-breakpoint

-- ── Tenancy review of P2 (2026-11-29): an ended request ('twice', 'release', 'stopped') never adds, even approved; one
-- approval adds once even when two adds race (the update re-checks used_at). The partner side's copies above say the same.
create or replace function app_staff_challenge(p_uid uuid, p_session uuid, p_purpose text, p_stepup text, p_challenge text) returns void
  language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.platform_staff ps where ps.user_id = p_uid) then raise exception 'not_staff' using errcode = 'P0001'; end if;
  if p_purpose not in ('confirm', 'add') or p_challenge is null or length(p_challenge) < 40 then raise exception 'bad_input' using errcode = 'P0001'; end if;
  perform public.app_staff_try(p_uid, p_session, 'check');
  if p_purpose = 'confirm' and not exists (select 1 from public.staff_passkeys k where k.user_id = p_uid) then
    raise exception 'no_passkey' using errcode = 'P0001';
  end if;
  if p_purpose = 'add' and coalesce(public.app_staff_live_stepup(p_uid, p_session, p_stepup) > now() - interval '5 minutes', false) is false and not exists (
      select 1 from public.staff_enrolment_requests r where r.user_id = p_uid and r.session_id = p_session and r.used_at is null
         and r.declined_at is null and r.approved_at > now() - interval '10 minutes') then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  delete from public.staff_webauthn_challenges c where c.user_id = p_uid and c.session_id = p_session and (c.purpose = p_purpose or c.expires_at < now());
  insert into public.staff_webauthn_challenges (user_id, session_id, purpose, challenge, expires_at)
    values (p_uid, p_session, p_purpose, p_challenge, now() + interval '5 minutes');
end $$;--> statement-breakpoint

create or replace function app_staff_add_passkey(p_uid uuid, p_session uuid, p_stepup text, p_credential text, p_public_key text,
  p_counter bigint, p_transports text[], p_name text) returns uuid
  language plpgsql security definer set search_path = '' as $$
declare n int; v_email text; v_req uuid; v_by uuid; v_id uuid; v_via text;
begin
  select ps.email into v_email from public.platform_staff ps where ps.user_id = p_uid;
  if v_email is null then raise exception 'not_staff' using errcode = 'P0001'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 40 then raise exception 'bad_name' using errcode = 'P0001'; end if;
  delete from public.staff_webauthn_challenges c where c.user_id = p_uid and c.session_id = p_session and c.purpose = 'add'
     and c.used_at > now() - interval '2 minutes';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'no_challenge' using errcode = 'P0001'; end if;
  if coalesce(public.app_staff_live_stepup(p_uid, p_session, p_stepup) > now() - interval '5 minutes', false) then
    v_via := 'second_device';
  else
    update public.staff_enrolment_requests r set used_at = now()
     where r.id = (select r2.id from public.staff_enrolment_requests r2 where r2.user_id = p_uid and r2.session_id = p_session
                     and r2.used_at is null and r2.declined_at is null and r2.approved_at > now() - interval '10 minutes' order by r2.approved_at desc limit 1)
       and r.used_at is null
    returning r.id, r.approved_by into v_req, v_by;
    if v_req is null then raise exception 'not_allowed' using errcode = 'P0001'; end if;
    v_via := 'approved';
  end if;
  if (select count(*) from public.staff_passkeys k where k.user_id = p_uid) >= 10 then raise exception 'too_many_passkeys' using errcode = 'P0001'; end if;
  begin
    insert into public.staff_passkeys (user_id, credential_id, public_key, counter, transports, name)
      values (p_uid, p_credential, p_public_key, greatest(p_counter, 0), coalesce(p_transports, '{}'), btrim(p_name)) returning id into v_id;
  exception when unique_violation then raise exception 'duplicate' using errcode = 'P0001';
  end;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    values (null, p_uid, v_email, 'staff', 'staff.passkey.add', v_email, jsonb_build_object('name', btrim(p_name), 'via', v_via,
            'approvedBy', (select ps.email from public.platform_staff ps where ps.user_id = v_by)));
  perform public.app_staff_notify('passkey_added', v_email, v_email, btrim(p_name));
  return v_id;
end $$;
