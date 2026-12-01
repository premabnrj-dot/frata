-- =============================================================================
-- SIGN-OUT ON A DEAD SESSION STILL ENDS THE STAFF STEP-UP AND THE SUPPORT VISIT (speed plan 1·3, security review LOW3).
-- Hand-written; expand only (app_staff_signout, 0109, stays for the build before this one).
-- Since 0196 a session signed out elsewhere, revoked or banned is refused before sign-out can ask who is signing out, so
-- the visit was left open until it expired. app_staff_signout_v2(token hash): the browser's staff step-up cookie, hashed,
-- is the proof: its row goes, and every open support visit of the staff member it belonged to ends, each with the same
-- `support.end` audit row Admin writes (detail {"by":"sign-out"}). An unknown hash ends nothing. frata_app only, as 0109's.
-- Proof: § 113c of scripts/verify/tenancy.sql.
-- =============================================================================
create or replace function app_staff_signout_v2(p_token_hash text) returns integer
  language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid; v_email text; n integer;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then return 0; end if;
  delete from public.staff_stepups where token_hash = p_token_hash returning user_id into v_uid;
  if v_uid is null then return 0; end if;
  select coalesce((select ps.email from public.platform_staff ps where ps.user_id = v_uid), (select u.email from auth.users u where u.id = v_uid)) into v_email;
  with ended as (
    update public.support_sessions set ended_at = now() where staff_user_id = v_uid and ended_at is null returning id, tenant_id)
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, support_session_id, action, detail)
  select e.tenant_id, v_uid, v_email, 'staff', e.id, 'support.end', '{"by":"sign-out"}'::jsonb from ended e;
  get diagnostics n = row_count;
  return n;
end $$;--> statement-breakpoint
revoke all on function app_staff_signout_v2(text) from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint
grant execute on function app_staff_signout_v2(text) to frata_app;
