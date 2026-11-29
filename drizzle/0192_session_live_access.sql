-- =============================================================================
-- THE SIGN-IN CHECKED ON OUR SIDE (speed plan 1·3, owner call 2: docs/plans/2026-11-29-speed.md; security review
-- 2026-11-29 H1, M1, L1; tenancy review H1). Hand-written. EXPAND ONLY: app_access_for (0151) stays, unchanged, so a
-- build from before this one still runs after an instant rollback; a later migration whose first line is
-- `-- apply: after-live` drops it once this build serves (frata-architecture § Definers).
--   1. app_session_live(user, session): the browser's Supabase session is live. Its auth.sessions row exists for this
--      user and is not past `not_after` (Studio's predicate, 0186), and the user is not banned (`banned_until`), not
--      deleted (`deleted_at`) and not anonymous. Whether GoTrue's ban and soft delete remove sessions is unconfirmed, so
--      it is checked here, one primary-key join. Definers only: no role executes it.
--   2. app_access_for_v2(user, session, staff hash, partner hash): 0151's answer behind that one gate. A null or dead
--      session answers NULL: no memberships, builds, staffRole, staffConfirmedAt, partnerConfirmedAt, partnerHeld or
--      support visit, whatever the passkeys-off switch says (0151 counted staff as checked with no session at all). Live,
--      it adds `email`, read from auth.users (fresh: a token's email is as old as the token). frata_app only.
-- The app sends the session id from the verified token's claims (`sub` the same user) on every signed-in request, flag
-- AUTH_LOCAL_CLAIMS on or off (src/lib/auth/session.ts). Proof: § 113 of scripts/verify/tenancy.sql.
-- =============================================================================
create or replace function app_session_live(p_user uuid, p_session uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.sessions a join auth.users u on u.id = a.user_id
     where a.id = p_session and a.user_id = p_user
       and (a.not_after is null or a.not_after > now())
       and (u.banned_until is null or u.banned_until <= now())
       and u.deleted_at is null
       and not coalesce(u.is_anonymous, false))
$$;--> statement-breakpoint
create or replace function app_access_for_v2(p_user uuid, p_session uuid, p_stepup text, p_partner text) returns jsonb
  language sql stable security definer set search_path = '' as $$
  -- 0151's query, unchanged, behind the gate in its last line.
  with conf as (select case when public.app_passkeys_off() and exists (select 1 from public.platform_staff ps where ps.user_id = p_user)
                            then now() else public.app_staff_live_stepup(p_user, p_session, p_stepup) end as at),
  pconf as (select me.member_id, now() as at from public.app_pm_live(p_user) me where public.app_passkeys_off()
            union all
            (select s.partner_member_id as member_id, s.created_at as at from public.partner_stepups s
              join public.app_pm_live(p_user) me on me.member_id = s.partner_member_id
             where not public.app_passkeys_off() and p_partner is not null and s.user_id = p_user and s.session_id = p_session
               and s.token_hash = p_partner and s.expires_at > now()
             order by s.created_at desc limit 1)),
  prow as (select m.tenant_id, m.partner_member_id from public.members m
             join public.app_pm_live(p_user) me on me.member_id = m.partner_member_id
             join public.partner_links l on l.partner_id = me.partner_id and l.tenant_id = m.tenant_id and l.removed_at is null
            where m.user_id = p_user)
  select jsonb_build_object(
    'email', (select u.email from auth.users u where u.id = p_user),
    'staffRole', (select ps.role from public.platform_staff ps where ps.user_id = p_user),
    'staffConfirmedAt', (select at from conf),
    'partnerConfirmedAt', (select max(at) from pconf),
    'partnerHeld', coalesce((select jsonb_agg(r.tenant_id) from prow r where not exists (select 1 from pconf c where c.member_id = r.partner_member_id)), '[]'::jsonb),
    'memberships', coalesce((
      select jsonb_agg(d.x order by d.name)
      from (
        select distinct on (u.tenant_id) u.tenant_id, u.tenant_name as name,
          jsonb_build_object('tenantId', u.tenant_id, 'tenantName', u.tenant_name,
                             'role', u.role, 'supportSessionId', u.support_session_id) as x
        from (
          select s.tenant_id, t.name as tenant_name, 'owner'::text as role, s.id as support_session_id, 0 as pref
            from public.support_sessions s
            join public.tenants t on t.id = s.tenant_id
            join public.platform_staff ps on ps.user_id = s.staff_user_id
           where s.staff_user_id = p_user and s.ended_at is null and s.expires_at > now()
             and (select at from conf) is not null
          union all
          select m.tenant_id, t.name, m.role, null::uuid, 1
            from public.members m join public.tenants t on t.id = m.tenant_id
           where m.user_id = p_user
             and (m.partner_member_id is null or exists (
                   select 1 from prow r join pconf c on c.member_id = r.partner_member_id
                    where r.tenant_id = m.tenant_id and r.partner_member_id = m.partner_member_id))
        ) u
        order by u.tenant_id, u.pref
      ) d), '[]'::jsonb))
  -- THE GATE: one row only for a live session of this user. Dead, null or another person's: no row, so NULL.
  where public.app_session_live(p_user, p_session)
$$;--> statement-breakpoint
revoke all on function app_session_live(uuid, uuid), app_access_for_v2(uuid, uuid, text, text)
  from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint
grant execute on function app_access_for_v2(uuid, uuid, text, text) to frata_app;
