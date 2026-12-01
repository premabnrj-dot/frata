-- Custom SQL migration file, put your code below! --
-- ═══ V2a phase 0 · SITES: ACCESS (docs/plans/2026-11-24-v2a-builds-and-previews.md § Phase 0 and § Pilot re-cut,
--     owner 2026-12-01; the architecture, security and tenancy reviews of 2026-11-24 folded in) ═══════════════════════
-- HELD: written and proved (tenancy.sql § 90) but NOT applied to production until spike 1·0 reads one real
-- `deployment_status` delivery. The lines that rest on that payload are marked CONFIRM AT 1·0.
--
-- host_teams: platform scope. No role holds a grant; RLS on; a restrictive deny-all policy; definers read it. Seeded with
--   the console's team (ADR-0017 rule 3). The `sites` row (frrata-sites) is added here, before this file is applied,
--   once its team id is sent (CONFIRM AT 1·0).
-- sites, site_deployments, site_selections: the store's. frata_app may only SELECT, under tenant_rows (no null-store
--   branch); every write is a definer below. No `partner_only` policy: the site is the store's, its owners read it (a new
--   partner's Studio sees the old partner's site: accepted, the plan's Phase 0). frata_admin: none. frata_builder (K7):
--   named columns of `sites` and `site_deployments` under builder_rows + builder_only; never created_by, repository_id,
--   host_project_id, host_team_id, built_by_partner_id, the deployment ids or `checks`. check:tenant § 7b names them.
-- Definers: security definer, search_path '', EXECUTE revoked from public, anon, authenticated, service_role,
--   frata_admin, frata_builder (and frata_app where it is not the caller). Each takes the store from
--   app_current_tenant() and the person from Studio's bind (app_studio_bound()), never from an argument.
--   app_site_create()                              frata_app   Studio's bound person makes the store's one site
--   app_site_register(staff, site, repo, project)   nobody      the SQL editor, once, by a master admin, audited (Q2)
--   app_site_request(session)                       frata_app   the bound turn's requested row (1·7)
--   app_site_push_result(deployment, sha, code)     frata_app   the site.build sender records its commit or refusal (1·7)
--   app_site_deployment_seen(webhook_event)         frata_app   the stored GitHub delivery fills the row (1·8)
--   app_site_checks(deployment, passed, checks, v)  frata_app   the gate's verdict, once (1·9)
--   app_site_preview_set comes with phase 2.
-- A deployment's state is its timestamps; app_site_deployment_state is the SQL mirror of src/domains/sites/state.ts.

-- ── host_teams ───────────────────────────────────────────────────────────────────────────────────────────────────────
alter table host_teams enable row level security;--> statement-breakpoint
revoke all on host_teams from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint
create policy definer_only on host_teams as restrictive for all to public using (false) with check (false);--> statement-breakpoint
insert into host_teams (slug, external_id, role) values ('premabnrj-dots-projects', 'team_bqC0of2bJVsfNi2b8fKOPaEx', 'console');--> statement-breakpoint

-- ── The store's tables: SELECT for frata_app, named columns for a Builder ────────────────────────────────────────────
revoke all on sites, site_deployments, site_selections from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint
alter table sites enable row level security;--> statement-breakpoint
alter table site_deployments enable row level security;--> statement-breakpoint
alter table site_selections enable row level security;--> statement-breakpoint
grant select on sites to frata_app;--> statement-breakpoint
grant select on site_deployments to frata_app;--> statement-breakpoint
grant select on site_selections to frata_app;--> statement-breakpoint
create policy tenant_rows on sites for select to frata_app using (tenant_id = app_current_tenant());--> statement-breakpoint
create policy tenant_rows on site_deployments for select to frata_app using (tenant_id = app_current_tenant());--> statement-breakpoint
create policy tenant_rows on site_selections for select to frata_app using (tenant_id = app_current_tenant());--> statement-breakpoint
grant select (id, tenant_id, created_at, closed_at) on sites to frata_builder;--> statement-breakpoint
grant select (id, tenant_id, site_id, session_id, cause, branch, created_at, commit_sha, pushed_at, url, building_at, ready_at, failed_at, failed_code, canceled_at, checks_passed, checked_at) on site_deployments to frata_builder;--> statement-breakpoint
create policy builder_rows on sites as permissive for select to frata_builder using (tenant_id = app_current_tenant());--> statement-breakpoint
create policy builder_only on sites as restrictive for select to frata_builder using ((select app_member_role()) = 'builder');--> statement-breakpoint
create policy builder_rows on site_deployments as permissive for select to frata_builder using (tenant_id = app_current_tenant());--> statement-breakpoint
create policy builder_only on site_deployments as restrictive for select to frata_builder using ((select app_member_role()) = 'builder');--> statement-breakpoint

-- ── The SQL mirror of deploymentState() (src/domains/sites/state.ts; parity: src/lib/db/__tests__/site-state.int.test.ts) ──
create function app_site_deployment_state(p_created timestamptz, p_building timestamptz, p_ready timestamptz, p_failed timestamptz,
    p_canceled timestamptz, p_has_later boolean, p_now timestamptz) returns text
  language sql immutable set search_path = '' as $$
  select case
    when p_canceled is not null then 'canceled'
    when p_failed is not null then 'failed'
    when p_ready is not null then 'ready'
    when p_has_later then 'superseded'
    when p_now - coalesce(p_building, p_created) > interval '15 minutes' then 'stale'
    when p_building is not null then 'building'
    else 'requested' end
$$;--> statement-breakpoint
revoke all on function app_site_deployment_state(timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, boolean, timestamptz)
  from public, anon, authenticated, service_role, frata_admin, frata_builder;--> statement-breakpoint
grant execute on function app_site_deployment_state(timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, boolean, timestamptz) to frata_app;--> statement-breakpoint

-- ── ADR-0017 rule 3, forced: no site in the console's team for a store with a partner, and never a second one there.
--    A trigger, so every writer (this file's definer, a later Admin one, the SQL editor) meets it. ──
create function app_sites_console_rules() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.host_teams h where h.id = new.host_team_id and h.role = 'console') then
    if exists (select 1 from public.partner_links l where l.tenant_id = new.tenant_id and l.removed_at is null) then
      raise exception 'console_partner' using errcode = 'P0001'; end if;
    if exists (select 1 from public.sites s join public.host_teams h on h.id = s.host_team_id
                where h.role = 'console' and s.closed_at is null and s.id <> new.id) then
      raise exception 'console_taken' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;--> statement-breakpoint
revoke all on function app_sites_console_rules() from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint
create trigger sites_console_rules before insert or update of host_team_id, tenant_id, closed_at on sites
  for each row execute function app_sites_console_rules();--> statement-breakpoint

-- ── Internal: the bound person who may build (Studio's bind with its partner step-up, as app_studio_new_session; a
--    Builder's cards are read-only, K7, so a Builder never builds). Raises not_bound or not_allowed. ──
create function app_site_builder_bind() returns public.studio_binds
  language plpgsql stable security definer set search_path = '' as $$
declare b public.studio_binds;
begin
  select x.* into b from public.app_studio_bound() x;
  if b.token is null or (b.partner_stepup_id is null and not public.app_passkeys_off()) then raise exception 'not_bound' using errcode = 'P0001'; end if;
  if exists (select 1 from public.partner_members pm where pm.id = b.member_id and pm.role = 'builder') then
    raise exception 'not_allowed' using errcode = 'P0001'; end if;
  return b;
end $$;--> statement-breakpoint
revoke all on function app_site_builder_bind() from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint

-- ── app_site_create: the store's one open site, in the one `sites` team (the caller names none). ──
create function app_site_create() returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
declare b public.studio_binds; v_team uuid; v_n int; v uuid;
begin
  b := public.app_site_builder_bind();
  if exists (select 1 from public.sites s where s.tenant_id = b.tenant_id and s.closed_at is null) then raise exception 'site_exists' using errcode = 'P0001'; end if;
  select count(*), min(h.id::text)::uuid into v_n, v_team from public.host_teams h where h.role = 'sites';
  if v_n <> 1 then raise exception 'no_team' using errcode = 'P0001'; end if;
  begin
    insert into public.sites (tenant_id, host_team_id, created_by, built_by_partner_id) values (b.tenant_id, v_team, b.user_id, b.partner_id) returning id into v;
  exception when unique_violation then raise exception 'site_exists' using errcode = 'P0001';
  end;
  return v;
end $$;--> statement-breakpoint

-- ── app_site_register: the repository and project ids, set once (Q2, owner 2026-12-01: the SQL editor, by a master
--    admin, audited, as app_admin_credit_lot; the Admin action comes with V2a·10). ──
create function app_site_register(p_staff uuid, p_site uuid, p_repository_id bigint, p_project_id text) returns void
  language plpgsql volatile security definer set search_path = '' as $$
declare v_email text; s record;
begin
  select ps.email into v_email from public.platform_staff ps where ps.user_id = p_staff and ps.role = 'admin';
  if v_email is null then raise exception 'register: master admins only' using errcode = 'insufficient_privilege'; end if;
  if p_repository_id is null or p_repository_id < 1 or p_project_id is null or p_project_id !~ '^prj_[A-Za-z0-9]{1,64}$' then
    raise exception 'bad_input' using errcode = 'P0001'; end if;
  select x.id, x.tenant_id, x.repository_id into s from public.sites x where x.id = p_site and x.closed_at is null for update;
  if s.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if s.repository_id is not null then raise exception 'already_registered' using errcode = 'P0001'; end if;
  begin
    update public.sites set repository_id = p_repository_id, host_project_id = p_project_id where id = s.id;
  exception when unique_violation then raise exception 'taken' using errcode = 'P0001';
  end;
  insert into public.audit_events (tenant_id, actor_user_id, actor_email, actor_kind, action, target, detail)
    values (s.tenant_id, p_staff, v_email, 'staff', 'sites.register', s.id::text,
            jsonb_build_object('repository_id', p_repository_id, 'project_id', p_project_id));
end $$;--> statement-breakpoint

-- ── app_site_request: the requested row, from the bound person's open turn on their own session (1·7). One in flight a
--    site: a queued row not yet pushed is replaced (canceled); one pushed and unheard of for 15 minutes is failed
--    'stale'; else 'busy'. At most 20 requests a site in any 24 hours. ──
create function app_site_request(p_session uuid) returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
declare b public.studio_binds; s record; d record; v uuid;
begin
  b := public.app_site_builder_bind();
  if not exists (select 1 from public.studio_sessions x where x.id = p_session and x.tenant_id = b.tenant_id and x.partner_id = b.partner_id
                   and x.user_id = b.user_id and x.ended_at is null) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.studio_turns t where t.session_id = p_session and t.tenant_id = b.tenant_id
                   and t.ended_at is null and t.paused_at is null and t.failed_at is null) then raise exception 'no_turn' using errcode = 'P0001'; end if;
  select x.id, x.repository_id into s from public.sites x where x.tenant_id = b.tenant_id and x.closed_at is null for update;
  if s.id is null then raise exception 'no_site' using errcode = 'P0001'; end if;
  if s.repository_id is null then raise exception 'not_registered' using errcode = 'P0001'; end if;
  select x.id, x.commit_sha, x.created_at, x.pushed_at into d from public.site_deployments x
   where x.tenant_id = b.tenant_id and x.site_id = s.id and x.building_at is null and x.ready_at is null and x.failed_at is null and x.canceled_at is null
   for update;
  if d.id is not null then
    if d.commit_sha is null then
      update public.site_deployments set canceled_at = now() where id = d.id;
    elsif coalesce(d.pushed_at, d.created_at) < now() - interval '15 minutes' then
      update public.site_deployments set failed_at = now(), failed_code = 'stale' where id = d.id;
    else
      raise exception 'busy' using errcode = 'P0001';
    end if;
  end if;
  if (select count(*) from public.site_deployments x where x.tenant_id = b.tenant_id and x.site_id = s.id and x.created_at > now() - interval '24 hours') >= 20 then
    raise exception 'daily_cap' using errcode = 'P0001'; end if;
  insert into public.site_deployments (tenant_id, site_id, session_id, cause, branch)
    values (b.tenant_id, s.id, p_session, 'agent', 'studio/' || p_session::text) returning id into v;
  return v;
end $$;--> statement-breakpoint

-- ── app_site_push_result: the site.build sender (1·7) records the commit it pushed, or why it pushed nothing. Ids
--    only; the store from the sender's tenant transaction. A retry pushes the same commit: 'already'. A row replaced
--    meanwhile answers 'canceled' and the sender drops its push. ──
create function app_site_push_result(p_deployment uuid, p_sha text, p_failed_code text) returns text
  language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := public.app_current_tenant(); d record;
begin
  if t is null then return 'no_store'; end if;
  if (p_sha is null) = (p_failed_code is null) or (p_sha is not null and p_sha !~ '^[0-9a-f]{40}$')
     or (p_failed_code is not null and p_failed_code !~ '^[a-z_]{1,40}$') then raise exception 'bad_input' using errcode = 'P0001'; end if;
  select x.* into d from public.site_deployments x where x.id = p_deployment and x.tenant_id = t for update;
  if d.id is null then return 'not_found'; end if;
  if d.pushed_at is not null then return 'already'; end if;
  if d.canceled_at is not null or d.failed_at is not null or d.ready_at is not null then return 'canceled'; end if;
  if p_failed_code is not null then
    update public.site_deployments set failed_at = now(), failed_code = p_failed_code where id = d.id;
    return 'failed';
  end if;
  update public.site_deployments set commit_sha = p_sha, pushed_at = now() where id = d.id;
  return 'pushed';
end $$;--> statement-breakpoint

-- ── app_site_deployment_seen: one stored GitHub delivery (1·8: stored with its store, `github:<delivery>`) fills its
--    row. The site comes from the payload's repository id among OPEN sites; the row from that site, by GitHub's
--    deployment id once known, else by the pushed commit on its branch. Only null timestamps are filled, so deliveries
--    out of order are safe; the first end wins (a CHECK allows one). Sets no store; returns a code and ids.
--    CONFIRM AT 1·0 (the payload paths below, from GitHub's documented shape): deployment_status.state,
--    deployment.{id, sha, ref}, repository.id, deployment_status.environment_url (the preview's address); whether a
--    `dpl_` id is carried (host_deployment_id stays unwritten until then); how a canceled Vercel build reports. ──
create function app_site_deployment_seen(p_event uuid) returns table (code text, deployment_id uuid, site_id uuid)
  language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := public.app_current_tenant(); e record; s record; d record;
  v_repo text; v_gh text; v_sha text; v_ref text; v_state text; v_url text;
begin
  if t is null then return query select 'no_store'::text, null::uuid, null::uuid; return; end if;
  select x.id, x.payload into e from public.webhook_events x where x.id = p_event and x.provider = 'github' and x.tenant_id = t;
  if e.id is null then return query select 'not_found'::text, null::uuid, null::uuid; return; end if;
  v_repo := e.payload #>> '{repository,id}'; v_gh := e.payload #>> '{deployment,id}';
  v_sha := e.payload #>> '{deployment,sha}'; v_ref := e.payload #>> '{deployment,ref}';
  v_state := e.payload #>> '{deployment_status,state}'; v_url := e.payload #>> '{deployment_status,environment_url}';
  if v_repo is null or v_gh is null or v_sha is null or v_repo !~ '^[0-9]{1,18}$' or v_gh !~ '^[0-9]{1,18}$' or v_sha !~ '^[0-9a-f]{40}$' or v_ref is null or length(v_ref) > 80 or v_state is null then
    return query select 'bad_payload'::text, null::uuid, null::uuid; return; end if;
  select x.id, x.tenant_id into s from public.sites x where x.repository_id = v_repo::bigint and x.closed_at is null;
  if s.id is null then return query select 'no_site'::text, null::uuid, null::uuid; return; end if;
  if s.tenant_id <> t then return query select 'deployment_elsewhere'::text, null::uuid, null::uuid; return; end if;
  select x.* into d from public.site_deployments x
   where x.tenant_id = t and x.site_id = s.id and x.source_deployment_id = v_gh::bigint for update;
  if d.id is null then
    select x.* into d from public.site_deployments x
     where x.tenant_id = t and x.site_id = s.id and x.commit_sha = v_sha and x.branch = v_ref and x.source_deployment_id is null
     order by x.created_at desc, x.id desc limit 1 for update;
  end if;
  if d.id is null then return query select 'no_deployment'::text, null::uuid, s.id; return; end if;
  if v_url is not null then
    v_url := rtrim(v_url, '/');
    if v_url !~ '^https://[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?\.(vercel\.app|frratapreview\.online)$' then v_url := null; end if;
  end if;
  update public.site_deployments set source_deployment_id = coalesce(source_deployment_id, v_gh::bigint) where id = d.id;
  if v_state in ('queued', 'pending', 'in_progress', 'success', 'failure', 'error') then
    update public.site_deployments set building_at = coalesce(building_at, now()) where id = d.id;
  end if;
  if d.ready_at is not null or d.failed_at is not null or d.canceled_at is not null then
    return query select (case when v_state in ('success', 'failure', 'error') then 'already_final' else 'seen' end)::text, d.id, s.id; return;
  end if;
  if v_state = 'success' then
    update public.site_deployments set ready_at = now(), url = coalesce(url, v_url) where id = d.id;
  elsif v_state in ('failure', 'error') then
    update public.site_deployments set failed_at = now(), failed_code = 'build_' || v_state where id = d.id;
  elsif v_state not in ('queued', 'pending', 'in_progress') then
    return query select 'ignored'::text, d.id, s.id; return;
  end if;
  return query select 'seen'::text, d.id, s.id;
end $$;--> statement-breakpoint

-- ── app_site_checks: the gate's verdict (1·9), once, on a ready row, never by hand. ──
create function app_site_checks(p_deployment uuid, p_passed boolean, p_checks jsonb, p_version integer) returns boolean
  language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := public.app_current_tenant(); n int;
begin
  if t is null then return false; end if;
  if p_passed is null or p_version is null or p_version < 1 or p_version > 10000 or p_checks is null or jsonb_typeof(p_checks) <> 'object'
     or octet_length(p_checks::text) > 65536 then raise exception 'bad_input' using errcode = 'P0001'; end if;
  update public.site_deployments set checks_passed = p_passed, checks = p_checks, checks_version = p_version, checked_at = now()
   where id = p_deployment and tenant_id = t and ready_at is not null and checked_at is null;
  get diagnostics n = row_count;
  return n = 1;
end $$;--> statement-breakpoint

revoke all on function app_site_create(), app_site_register(uuid, uuid, bigint, text), app_site_request(uuid),
  app_site_push_result(uuid, text, text), app_site_deployment_seen(uuid), app_site_checks(uuid, boolean, jsonb, integer)
  from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder;--> statement-breakpoint
grant execute on function app_site_create(), app_site_request(uuid), app_site_push_result(uuid, text, text),
  app_site_deployment_seen(uuid), app_site_checks(uuid, boolean, jsonb, integer) to frata_app;
