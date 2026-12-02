-- =============================================================================
-- 0206 · D·2 Frrata → partner lifecycle mail (plan docs/plans/2026-12-02-partner-lifecycle.md,
-- spec docs/specs/2026-12-02-partner-and-brand-emails.md § D·2; proof scripts/verify/tenancy.sql).
--
-- Five mails, no new table. Four ride the existing `staff_notices` pipe (application approved/declined, member
-- invited, member removed) — each written inside the state-changing definer that already resolved its own facts,
-- never a separate `notify(kind)` call a lower-privileged role could reach. The fifth (member accepted) is in-app
-- only, through D·1's `partner_notices` and its own drain — a second mail would double the one D·1's drain already
-- sends. Passkey request is not here: it already has a working mail (`app_partner_notify`, drizzle/0190).
--
-- The decision and its mail are now one definer (`admin_decide_partner`), not a plain UPDATE followed by a later
-- queue write: the old shape's "is it decided" re-check read columns frata_admin could write itself, proving
-- nothing, and nothing stopped the same decided partner being mailed twice. frata_admin's column UPDATE grant on
-- the decision columns is revoked here — only this definer may set them now.
-- =============================================================================

-- ── Decide an application and queue its one mail, atomically (security review FIX BEFORE MERGE: the split version
--    was replayable and its admin re-check was circular). Shaped like admin_end_partner (drizzle/0124). ──
create or replace function admin_decide_partner(p_staff uuid, p_partner uuid, p_approve boolean, p_reason text) returns boolean
  language plpgsql volatile security definer set search_path = '' as $$
declare v_staff_email text; v_reason text := btrim(coalesce(p_reason, '')); v_email text; v_name text;
begin
  select ps.email into v_staff_email from public.platform_staff ps where ps.user_id = p_staff and ps.role = 'admin';
  if v_staff_email is null then raise exception 'not_admin' using errcode = 'P0001'; end if;
  if not p_approve and length(v_reason) not between 1 and 300 then raise exception 'bad_reason' using errcode = 'P0001'; end if;
  if p_approve then
    update public.partners set approved_at = now(), approved_by = p_staff
     where id = p_partner and approved_at is null and declined_at is null
    returning email, coalesce(nullif(business_name, ''), name) into v_email, v_name;
  else
    update public.partners set declined_at = now(), declined_by = p_staff, decline_reason = v_reason
     where id = p_partner and approved_at is null and declined_at is null
    returning email, coalesce(nullif(business_name, ''), name) into v_email, v_name;
  end if;
  if v_email is null then return false; end if; -- already decided: no second mail, ever
  insert into public.staff_notices (to_email, kind, about, by_email, detail)
    values (v_email, case when p_approve then 'application_approved' else 'application_declined' end, v_name, null,
      case when p_approve then null else v_reason end);
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    values (null, p_staff, v_staff_email, 'staff', case when p_approve then 'partner.approved' else 'partner.declined' end,
      p_partner::text, case when p_approve then null else jsonb_build_object('reason', v_reason) end);
  return true;
end $$;
--> statement-breakpoint

revoke update (approved_at, approved_by, declined_at, declined_by, decline_reason) on partners from frata_admin;--> statement-breakpoint

-- ── Internal: one in-app notice when an invite is accepted, to the live owner only (D·2; no grant, like
--    partner_notice_from_removal/_assign/_budget — never partner_notice_from_brand's frata_app grant). The joined
--    person has no name column, only an email: that email is the one fact `client` holds for this kind. ──
create or replace function partner_notice_from_accept(p_member uuid, p_partner uuid, p_role text, p_email text) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare v_owner uuid;
begin
  select pm.id into v_owner from public.partner_members pm where pm.partner_id = p_partner and pm.role = 'owner' and pm.removed_at is null;
  if v_owner is null then return; end if;
  perform public.partner_notice_write(p_partner, v_owner, 'member_joined', null, p_email, p_role, '/partner/team',
    'member_joined:' || p_member); -- one-shot per accepted invite row, never a day suffix: two joins the same day must not share a key
end $$;
--> statement-breakpoint

-- ── Accept: unchanged except the new in-app notice to the owner (0131's version otherwise unchanged). ──
create or replace function app_partner_accept(p_uid uuid, p_member uuid) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare v_email text; r record; a record; v_skipped text[] := '{}';
begin
  select lower(u.email) into v_email from auth.users u where u.id = p_uid and u.email_confirmed_at is not null;
  if v_email is null then raise exception 'email_unconfirmed' using errcode = 'P0001'; end if;
  select pm.* into r from public.partner_members pm join public.partners pa on pa.id = pm.partner_id
   where pm.id = p_member and pm.email = v_email and pm.accepted_at is null and pm.removed_at is null and pm.invite_expires_at > now()
     and pa.approved_at is not null and pa.declined_at is null and pa.suspended_at is null
   for update of pm;
  if r.id is null then raise exception 'no_invite' using errcode = 'P0001'; end if;
  if r.role not in ('lead', 'builder') then raise exception 'bad_role' using errcode = 'P0001'; end if;
  if exists (select 1 from public.partners p where p.user_id = p_uid and p.declined_at is null) then
    raise exception 'own_partner' using errcode = 'P0001';
  end if;
  with ended as (
    update public.partner_members set removed_at = now(), removed_by = p_uid
     where user_id = p_uid and removed_at is null
       and partner_id in (select p.id from public.partners p where p.user_id = p_uid and p.declined_at is not null)
    returning id)
  delete from public.partner_passkeys k where k.partner_member_id in (select id from ended);
  if exists (select 1 from public.partner_members pm where pm.user_id = p_uid and pm.removed_at is null) then
    raise exception 'in_team' using errcode = 'P0001';
  end if;
  update public.partner_members set user_id = p_uid, accepted_at = now() where id = p_member;
  perform public.partner_notice_from_accept(p_member, r.partner_id, r.role, v_email);
  for a in select x.tenant_id, t.name from public.partner_assignments x join public.tenants t on t.id = x.tenant_id
            join public.partner_links l on l.tenant_id = x.tenant_id and l.partner_id = r.partner_id and l.removed_at is null
           where x.partner_member_id = p_member loop
    if exists (select 1 from public.members m where m.tenant_id = a.tenant_id and m.user_id = p_uid) then
      delete from public.partner_assignments where partner_member_id = p_member and tenant_id = a.tenant_id;
      v_skipped := v_skipped || a.name;
    else
      insert into public.members (tenant_id, user_id, role, partner_member_id) values (a.tenant_id, p_uid, 'partner', p_member);
      insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target)
        values (a.tenant_id, p_uid, v_email, 'member', 'shop.partner_person_added', null);
    end if;
  end loop;
  return jsonb_build_object('partnerId', r.partner_id, 'skipped', to_jsonb(v_skipped), 'role', r.role);
end $$;
--> statement-breakpoint

-- ── Invite: unchanged except the new "you were invited" mail (0131's version otherwise unchanged). The real OTP
--    sign-in mail is untouched and still sent separately by the caller; this is a second, informational mail with
--    a static button, never a credential. `about` is the inviting studio's own name, capped and stripped — never
--    put in an href. ──
create or replace function app_partner_invite(p_uid uuid, p_session uuid, p_stepup text, p_email text, p_role text, p_tenants uuid[]) returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
declare me record; v_email text := lower(btrim(p_email)); v_id uuid; v_t uuid; v_about text;
begin
  select x.* into me from public.app_pm_live(p_uid) x where x.role = 'owner';
  if me.member_id is null then raise exception 'not_owner' using errcode = 'P0001'; end if;
  perform public.app_partner_need(p_uid, p_session, p_stepup, true);
  if p_role is null or p_role not in ('lead', 'builder') then raise exception 'bad_role' using errcode = 'P0001'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200 then raise exception 'bad_email' using errcode = 'P0001'; end if;
  if coalesce(array_length(p_tenants, 1), 0) > 200 then raise exception 'bad_store' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('partner_team:' || me.partner_id::text));
  if (select count(*) from public.partner_members pm where pm.partner_id = me.partner_id and pm.removed_at is null
        and (pm.accepted_at is not null or pm.invite_expires_at > now())) >= 50 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  update public.partner_members set removed_at = now(), removed_by = p_uid
   where partner_id = me.partner_id and email = v_email and removed_at is null and accepted_at is null and invite_expires_at <= now();
  if exists (select 1 from public.partner_members pm where pm.partner_id = me.partner_id and pm.email = v_email and pm.removed_at is null) then
    raise exception 'already_invited' using errcode = 'P0001';
  end if;
  foreach v_t in array coalesce(p_tenants, '{}') loop
    if not exists (select 1 from public.partner_links l where l.tenant_id = v_t and l.partner_id = me.partner_id and l.removed_at is null) then
      raise exception 'bad_store' using errcode = 'P0001';
    end if;
  end loop;
  insert into public.partner_members (partner_id, email, role, invited_by, invite_expires_at)
    values (me.partner_id, v_email, p_role, p_uid, now() + interval '7 days') returning id into v_id;
  insert into public.partner_assignments (partner_member_id, tenant_id) select v_id, x from unnest(coalesce(p_tenants, '{}')) x on conflict do nothing;
  select left(regexp_replace(coalesce(nullif(business_name, ''), name), '[\x00-\x1f]', '', 'g'), 60) into v_about
    from public.partners where id = me.partner_id;
  insert into public.staff_notices (to_email, kind, about, by_email, detail) values (v_email, 'member_invited', v_about, null, p_role);
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    select null, p_uid, u.email, 'member', 'partner.person_invited', v_id::text, jsonb_build_object('role', p_role) from auth.users u where u.id = p_uid;
  return v_id;
end $$;
--> statement-breakpoint

-- ── Remove: unchanged except the new "your access ended" mail, sent only when the person had actually accepted
--    (0129's version otherwise unchanged — the `if r.user_id is not null` guard already means "was accepted",
--    read from the locked row, never a parameter). The address comes from auth.users via r.user_id, never the
--    invite-time partner_members.email, which can go stale. ──
create or replace function app_partner_remove_member(p_uid uuid, p_session uuid, p_stepup text, p_member uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare me record; r record; v_email text; v_removed_email text; v_about text;
begin
  select x.* into me from public.app_pm_live(p_uid) x where x.role = 'owner';
  if me.member_id is null then raise exception 'not_owner' using errcode = 'P0001'; end if;
  perform public.app_partner_need(p_uid, p_session, p_stepup, true);
  select * into r from public.partner_members pm where pm.id = p_member and pm.partner_id = me.partner_id and pm.removed_at is null for update;
  if r.id is null then raise exception 'no_person' using errcode = 'P0001'; end if;
  if r.role = 'owner' then raise exception 'is_owner' using errcode = 'P0001'; end if;
  select u.email into v_email from auth.users u where u.id = p_uid;
  if r.user_id is not null then
    insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target)
      select m.tenant_id, p_uid, v_email, 'member', 'shop.partner_person_removed', null from public.members m where m.partner_member_id = r.id;
    update public.invites set revoked_at = now()
     where created_by = r.user_id and accepted_at is null and revoked_at is null
       and tenant_id in (select l.tenant_id from public.partner_links l where l.partner_id = me.partner_id);
    delete from public.members m where m.partner_member_id = r.id;
    select u.email into v_removed_email from auth.users u where u.id = r.user_id;
    if v_removed_email is not null then
      select left(regexp_replace(coalesce(nullif(business_name, ''), name), '[\x00-\x1f]', '', 'g'), 60) into v_about
        from public.partners where id = me.partner_id;
      insert into public.staff_notices (to_email, kind, about, by_email, detail) values (v_removed_email, 'member_removed', v_about, null, null);
    end if;
  end if;
  delete from public.partner_assignments where partner_member_id = r.id;
  delete from public.partner_passkeys where partner_member_id = r.id;
  delete from public.partner_passkey_requests where partner_member_id = r.id;
  delete from public.partner_webauthn_challenges where partner_member_id = r.id;
  delete from public.partner_stepups where partner_member_id = r.id;
  update public.partner_members set removed_at = now(), removed_by = p_uid where id = r.id;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target)
    values (null, p_uid, v_email, 'member', 'partner.person_removed', r.id::text);
end $$;
--> statement-breakpoint

-- ── Carry-over fix (D·1's spec claimed this was already folded in; it wasn't): a suspended partner's open notices
--    stop mailing, same as every other partner-side read already checks suspension. ──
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
    (select lower(u.email::text) from public.partner_members pm join public.partners p on p.id = pm.partner_id join auth.users u on u.id = pm.user_id
      where pm.id = d.partner_member_id and pm.removed_at is null and pm.accepted_at is not null and p.suspended_at is null)
  from bumped d;
end $$;
--> statement-breakpoint

revoke all on function admin_decide_partner(uuid,uuid,boolean,text), partner_notice_from_accept(uuid,uuid,text,text)
  from public, anon, authenticated, service_role, frata_app;--> statement-breakpoint
grant execute on function admin_decide_partner(uuid,uuid,boolean,text) to frata_admin;--> statement-breakpoint
grant execute on function partner_notice_from_accept(uuid,uuid,text,text) to frata_app;
