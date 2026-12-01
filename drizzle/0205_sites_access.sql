-- Custom SQL migration file, put your code below! --
-- ═══ V2a phase 0 · SITES: ACCESS (docs/plans/2026-11-24-v2a-builds-and-previews.md § Phase 0 and § Pilot re-cut,
--     owner 2026-12-01; the architecture, security and tenancy reviews of 2026-11-24 and 2026-12-01 folded in) ══════════
-- HELD: written and proved (tenancy.sql § 90) but NOT applied to production until spike 1·0 reads one real
-- `deployment_status` delivery. The lines that rest on that payload, or on an id the owner sends, are marked
-- CONFIRM AT 1·0. Apply 0204 and 0205 in one release step (0204 alone leaves four tables without RLS; tenancy LOW).
--
-- host_teams: platform scope. No role holds a grant; RLS on; a restrictive deny-all policy; definers read it. Seeded with
--   the console's team (ADR-0017 rule 3) and frrata-sites' (role `sites`; its slug is app_sites_team_slug() below, its
--   team id a placeholder: both CONFIRM AT 1·0, the owner sends them).
-- sites, site_deployments, site_selections: the store's. frata_app may only SELECT, under tenant_rows (no null-store
--   branch); every write is a definer below. No `partner_only` policy: the site is the store's, its owners read it (a new
--   partner's Studio sees the old partner's site: accepted, the plan's Phase 0). frata_admin: none. frata_builder (K7):
--   named columns of `sites` and `site_deployments` under builder_rows + builder_only; never created_by, repository_id,
--   host_project_id, host_team_id, built_by_partner_id, the deployment ids or `checks`. check:tenant § 7b names them.
-- Definers: security definer, search_path '', EXECUTE revoked from public, anon, authenticated, service_role,
--   frata_admin, frata_builder, and from every login but its one caller's. Each takes the store from
--   app_current_tenant() and, for a person's call, the person from Studio's bind (app_studio_bound()), never from an
--   argument. The background steps run as frata_studio_cron (0186's runner login), never as frata_app, so no person's
--   request, console page or storefront path can forge a pushed commit, a delivery or a verdict (tenancy MEDIUM and
--   security pinning, 2026-12-01); check:studio pins each to its one file, check:tenant § 7d to its login:
--   app_site_create()                              frata_app          the preview_build tool executor: the store's one site
--   app_site_request(session)                       frata_app          the preview_build tool executor: the requested row (1·7)
--   app_site_register(staff, site, repo, project)   nobody             the SQL editor, once, by a master admin, audited (Q2)
--   app_site_push_result(outbox, sha, code)         frata_studio_cron  the site.build sender records its commit or refusal (1·7)
--   app_site_event_store(payload)                   frata_studio_cron  the GitHub webhook route stores one pinned delivery (1·8)
--   app_site_deployment_seen(webhook_event)         frata_studio_cron  the webhook processor and the drain fill the row (1·8)
--   app_site_checks(deployment, passed, checks, v)  frata_studio_cron  the gate's verdict, once (1·9)
--   app_site_to_check(limit)                       frata_studio_cron  the gate's work list: ready rows with no verdict (1·9)
--   app_site_preview_set comes with phase 2.
-- A deployment's state is its timestamps; app_site_deployment_state is the SQL mirror of src/domains/sites/state.ts.

-- ── The one frrata-sites team slug (security MED-1): every preview URL kept must be `<…>-<slug>.vercel.app`, the shape
--    of that team's deployments, so a row never holds another Vercel account's host (Studio would open it; 1·9 would
--    send it the Protection Bypass secret). CONFIRM AT 1·0: the owner sends frrata-sites' team slug; it replaces the
--    placeholder here, once, before 0205 is applied. Proof § 90 swaps in a test slug inside its own transaction. ──
create function app_sites_team_slug() returns text
  language sql immutable set search_path = '' as $$ select 'confirm-at-1-0'::text $$;--> statement-breakpoint
revoke all on function app_sites_team_slug() from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder, frata_studio_cron;--> statement-breakpoint
-- A preview URL Frrata keeps: https, host only, this team's `*.vercel.app` or the preview domain (1b).
create function app_site_url_ok(p_url text) returns boolean
  language sql immutable set search_path = '' as $$
  select p_url ~ ('^https://[a-z0-9][a-z0-9-]{0,62}-' || public.app_sites_team_slug() || '\.vercel\.app$')
      or p_url ~ '^https://[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?\.frratapreview\.online$'
$$;--> statement-breakpoint
revoke all on function app_site_url_ok(text) from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder, frata_studio_cron;--> statement-breakpoint
alter table site_deployments add constraint site_deployments_url check (url is null or public.app_site_url_ok(url));--> statement-breakpoint

-- ── host_teams ───────────────────────────────────────────────────────────────────────────────────────────────────────
alter table host_teams enable row level security;--> statement-breakpoint
revoke all on host_teams from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder, frata_studio_cron;--> statement-breakpoint
create policy definer_only on host_teams as restrictive for all to public using (false) with check (false);--> statement-breakpoint
insert into host_teams (slug, external_id, role) values ('premabnrj-dots-projects', 'team_bqC0of2bJVsfNi2b8fKOPaEx', 'console');--> statement-breakpoint
-- CONFIRM AT 1·0: frrata-sites' team id (`team_…`) replaces the placeholder; its slug is the constant above.
insert into host_teams (slug, external_id, role) values (app_sites_team_slug(), 'team_CONFIRMAT10', 'sites');--> statement-breakpoint

-- ── The store's tables: SELECT for frata_app, named columns for a Builder ────────────────────────────────────────────
revoke all on sites, site_deployments, site_selections from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder, frata_studio_cron;--> statement-breakpoint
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

-- ── GitHub's deliveries are written only by the definers below (security MED-2): frata_app keeps every other
--    provider's insert and update exactly as 0043 left them (tenant_id = app_current_tenant()), and loses `github`. ──
alter policy webhook_insert on webhook_events with check (tenant_id = app_current_tenant() and provider <> 'github');--> statement-breakpoint
alter policy webhook_update on webhook_events using (tenant_id = app_current_tenant() and provider <> 'github')
  with check (tenant_id = app_current_tenant() and provider <> 'github');--> statement-breakpoint

-- ── The SQL mirror of deploymentState() (src/domains/sites/state.ts; parity: src/lib/db/__tests__/site-state.int.test.ts).
--    Stale is measured from the build's start, else the push, else the request (security LOW-4). ──
create function app_site_deployment_state(p_created timestamptz, p_pushed timestamptz, p_building timestamptz, p_ready timestamptz,
    p_failed timestamptz, p_canceled timestamptz, p_has_later boolean, p_now timestamptz) returns text
  language sql immutable set search_path = '' as $$
  select case
    when p_canceled is not null then 'canceled'
    when p_failed is not null then 'failed'
    when p_ready is not null then 'ready'
    when p_has_later then 'superseded'
    when p_now - coalesce(p_building, p_pushed, p_created) > interval '15 minutes' then 'stale'
    when p_building is not null then 'building'
    else 'requested' end
$$;--> statement-breakpoint
revoke all on function app_site_deployment_state(timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, boolean, timestamptz)
  from public, anon, authenticated, service_role, frata_admin, frata_builder, frata_studio_cron;--> statement-breakpoint
grant execute on function app_site_deployment_state(timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, boolean, timestamptz) to frata_app;--> statement-breakpoint

-- ── ADR-0017 rule 3, forced from both sides: no open site in the console's team for a store with a live partner link,
--    and never a second open one there. Triggers, so every writer (this file's definers, a later Admin one, the SQL
--    editor) meets them. Both lock the console's host_teams row first, so a site and a link written at once queue and
--    the second sees the first (tenancy LOW). Closing a site always goes through: it is the way out (tenancy LOW). ──
create function app_sites_console_rules() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if new.closed_at is not null then return new; end if;
  if exists (select 1 from public.host_teams h where h.id = new.host_team_id and h.role = 'console') then
    perform 1 from public.host_teams h where h.role = 'console' for update;
    if exists (select 1 from public.partner_links l where l.tenant_id = new.tenant_id and l.removed_at is null) then
      raise exception 'console_partner' using errcode = 'P0001'; end if;
    if exists (select 1 from public.sites s join public.host_teams h on h.id = s.host_team_id
                where h.role = 'console' and s.closed_at is null and s.id <> new.id) then
      raise exception 'console_taken' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;--> statement-breakpoint
revoke all on function app_sites_console_rules() from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder, frata_studio_cron;--> statement-breakpoint
create trigger sites_console_rules before insert or update of host_team_id, tenant_id, closed_at on sites
  for each row execute function app_sites_console_rules();--> statement-breakpoint
-- A live partner link (a new one, or one put back) on a store whose open site is in the console's team: refused
-- (tenancy HIGH, 2026-12-01). The site is closed first, or moved to `sites`, by staff.
create function app_partner_links_console_site() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.host_teams h where h.role = 'console' for update;
  if exists (select 1 from public.sites s join public.host_teams h on h.id = s.host_team_id
              where s.tenant_id = new.tenant_id and s.closed_at is null and h.role = 'console') then
    raise exception 'console_site' using errcode = 'P0001'; end if;
  return new;
end $$;--> statement-breakpoint
revoke all on function app_partner_links_console_site() from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder, frata_studio_cron;--> statement-breakpoint
create trigger partner_links_console_site before insert or update of removed_at, tenant_id on partner_links
  for each row when (new.removed_at is null) execute function app_partner_links_console_site();--> statement-breakpoint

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
revoke all on function app_site_builder_bind() from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder, frata_studio_cron;--> statement-breakpoint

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

-- ── app_site_request: the requested row, from the bound person's open turn on their own session (1·7). Only a site in
--    the `sites` team builds (tenancy HIGH: never Studio code in the console's team). One in flight a site: a queued row
--    not yet pushed is replaced (canceled); one pushed and unheard of for 15 minutes is failed 'stale'; else 'busy'. At
--    most 20 requests a site in any 24 hours. ──
create function app_site_request(p_session uuid) returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
declare b public.studio_binds; s record; d record; v uuid;
begin
  b := public.app_site_builder_bind();
  if not exists (select 1 from public.studio_sessions x where x.id = p_session and x.tenant_id = b.tenant_id and x.partner_id = b.partner_id
                   and x.user_id = b.user_id and x.ended_at is null) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.studio_turns t where t.session_id = p_session and t.tenant_id = b.tenant_id
                   and t.ended_at is null and t.paused_at is null and t.failed_at is null) then raise exception 'no_turn' using errcode = 'P0001'; end if;
  select x.id, x.repository_id, h.role into s from public.sites x join public.host_teams h on h.id = x.host_team_id
   where x.tenant_id = b.tenant_id and x.closed_at is null for update of x;
  if s.id is null then raise exception 'no_site' using errcode = 'P0001'; end if;
  if s.role <> 'sites' then raise exception 'wrong_team' using errcode = 'P0001'; end if;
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

-- ── app_site_push_result: the site.build sender (1·7) records the commit it built, or why it pushed nothing, BEFORE it
--    moves the ref (it moves it only on 'pushed'). It names the outbox row it claimed, never a deployment: the row is
--    the store's own unsent `site.build` (payload `{"deployment": "<id>"}`, ids only), and the deployment comes from it
--    (tenancy MEDIUM (c)). A retry of the same commit answers 'already'; any other commit or a refusal after a push,
--    'conflict' (security LOW-3). A row replaced meanwhile answers 'canceled'; a site outside the `sites` team,
--    'wrong_team' (tenancy HIGH). ──
create function app_site_push_result(p_outbox uuid, p_sha text, p_failed_code text) returns text
  language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := public.app_current_tenant(); v_dep text; d record; s record;
begin
  if t is null then return 'no_store'; end if;
  if (p_sha is null) = (p_failed_code is null) or (p_sha is not null and p_sha !~ '^[0-9a-f]{40}$')
     or (p_failed_code is not null and p_failed_code !~ '^[a-z_]{1,40}$') then raise exception 'bad_input' using errcode = 'P0001'; end if;
  select o.payload ->> 'deployment' into v_dep from public.outbox o
   where o.id = p_outbox and o.tenant_id = t and o.kind = 'site.build' and o.sent_at is null and o.dead_at is null;
  if v_dep is null or v_dep !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return 'not_found'; end if;
  select x.* into d from public.site_deployments x where x.id = v_dep::uuid and x.tenant_id = t for update;
  if d.id is null then return 'not_found'; end if;
  select x.closed_at, h.role into s from public.sites x join public.host_teams h on h.id = x.host_team_id where x.tenant_id = t and x.id = d.site_id;
  if s.role is distinct from 'sites' then return 'wrong_team'; end if;
  if d.pushed_at is not null then return case when d.commit_sha = p_sha then 'already' else 'conflict' end; end if;
  if d.canceled_at is not null or d.failed_at is not null or d.ready_at is not null or s.closed_at is not null then return 'canceled'; end if;
  if p_failed_code is not null then
    update public.site_deployments set failed_at = now(), failed_code = p_failed_code where id = d.id;
    return 'failed';
  end if;
  update public.site_deployments set commit_sha = p_sha, pushed_at = now() where id = d.id;
  return 'pushed';
end $$;--> statement-breakpoint

-- ── Internal: a delivery's shape and pins (security MED-2). Null when it is a `deployment_status` this pilot believes;
--    else 'bad_payload' (a field missing or misshapen) or 'pinned_out' (not the Fleet App's installation, not Vercel's
--    bot, not a Preview deployment). Read by the store and again by the seen definer, so a row that reached the table
--    any other way still fills nothing. CONFIRM AT 1·0, from one real delivery (GitHub's documented shape until then):
--    deployment_status.{id, state, environment_url}, deployment.{id, sha, ref, environment, creator.login},
--    repository.id, installation.id (the Fleet App's installation, 185265402), the creator `vercel[bot]`, and the
--    environment's exact name for a frrata-sites preview ("Preview", or "Preview – <project>"). ──
create function app_site_event_refused(p jsonb) returns text
  language sql immutable set search_path = '' as $$
  select case
    when coalesce(p #>> '{repository,id}', '') !~ '^[0-9]{1,18}$' or coalesce(p #>> '{deployment,id}', '') !~ '^[0-9]{1,18}$'
      or coalesce(p #>> '{deployment_status,id}', '') !~ '^[0-9]{1,18}$' or coalesce(p #>> '{deployment,sha}', '') !~ '^[0-9a-f]{40}$'
      or p #>> '{deployment,ref}' is null or length(p #>> '{deployment,ref}') > 80
      or coalesce(p #>> '{deployment_status,state}', '') !~ '^[a-z_]{1,20}$' then 'bad_payload'
    when p #>> '{installation,id}' is distinct from '185265402'
      or p #>> '{deployment,creator,login}' is distinct from 'vercel[bot]'
      or coalesce(p #>> '{deployment,environment}', '') !~ '^Preview( – [a-z0-9-]{1,100})?$' then 'pinned_out'
  end
$$;--> statement-breakpoint
revoke all on function app_site_event_refused(jsonb) from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder, frata_studio_cron;--> statement-breakpoint

-- ── app_site_event_store: the GitHub webhook route (1·8), after its body cap and HMAC, stores one delivery here and
--    nowhere else (frata_app holds no insert for `github`). Pinned, trimmed to the fields read (no person's data), keyed
--    on signed content (`github:deployment_status:<deployment_status.id>`, never X-GitHub-Delivery: security LOW), with
--    the store of the OPEN site that holds the repository (the same look-up as the seen definer). Answers a code, and
--    for 'stored' the event and its store, for the route's after(). ──
create function app_site_event_store(p_payload jsonb) returns table (code text, event_id uuid, tenant_id uuid)
  language plpgsql volatile security definer set search_path = '' as $$
declare v_refused text; s record; v uuid; v_url text;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then return query select 'bad_payload'::text, null::uuid, null::uuid; return; end if;
  v_refused := public.app_site_event_refused(p_payload);
  if v_refused is not null then return query select v_refused, null::uuid, null::uuid; return; end if;
  select x.id, x.tenant_id into s from public.sites x where x.repository_id = (p_payload #>> '{repository,id}')::bigint and x.closed_at is null;
  if s.id is null then return query select 'no_site'::text, null::uuid, null::uuid; return; end if;
  v_url := p_payload #>> '{deployment_status,environment_url}';
  if v_url is not null and length(v_url) > 300 then v_url := null; end if;
  insert into public.webhook_events (provider, event_key, tenant_id, payload)
    values ('github', 'github:deployment_status:' || (p_payload #>> '{deployment_status,id}'), s.tenant_id, jsonb_build_object(
      'repository', jsonb_build_object('id', p_payload #> '{repository,id}'),
      'installation', jsonb_build_object('id', p_payload #> '{installation,id}'),
      'deployment', jsonb_build_object('id', p_payload #> '{deployment,id}', 'sha', p_payload #> '{deployment,sha}', 'ref', p_payload #> '{deployment,ref}',
        'environment', p_payload #> '{deployment,environment}', 'creator', jsonb_build_object('login', p_payload #> '{deployment,creator,login}')),
      'deployment_status', jsonb_strip_nulls(jsonb_build_object('id', p_payload #> '{deployment_status,id}', 'state', p_payload #> '{deployment_status,state}',
        'environment_url', to_jsonb(v_url)))))
    on conflict (event_key) do nothing returning id into v;
  if v is null then return query select 'duplicate'::text, null::uuid, null::uuid; return; end if;
  return query select 'stored'::text, v, s.tenant_id;
end $$;--> statement-breakpoint

-- ── app_site_deployment_seen: one stored GitHub delivery fills its row. The pins are checked again here. The site comes
--    from the payload's repository id among OPEN sites; the row from that site, by GitHub's deployment id once known,
--    else by the pushed commit on its branch. Only null timestamps are filled, so deliveries out of order are safe; the
--    first end wins (a CHECK allows one); a URL off this team's hosts is not kept (security MED-1). The event is marked
--    processed here (frata_app no longer updates a `github` row), with our code as its error unless it was used; a
--    'no_deployment' stays pending for 15 minutes (the push may not be recorded yet), then is marked. Sets no store;
--    returns a code and ids. CONFIRM AT 1·0: whether a `dpl_` id is carried (host_deployment_id stays unwritten until
--    then); how a canceled Vercel build reports. ──
create function app_site_deployment_seen(p_event uuid) returns table (code text, deployment_id uuid, site_id uuid)
  language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := public.app_current_tenant(); e record; s record; d record; v_site uuid; v_dep uuid;
  v_code text; v_gh text; v_sha text; v_ref text; v_state text; v_url text;
begin
  if t is null then return query select 'no_store'::text, null::uuid, null::uuid; return; end if;
  select x.id, x.payload, x.received_at into e from public.webhook_events x where x.id = p_event and x.provider = 'github' and x.tenant_id = t for update;
  if e.id is null then return query select 'not_found'::text, null::uuid, null::uuid; return; end if;
  v_code := public.app_site_event_refused(e.payload);
  if v_code is null then
    v_gh := e.payload #>> '{deployment,id}'; v_sha := e.payload #>> '{deployment,sha}'; v_ref := e.payload #>> '{deployment,ref}';
    v_state := e.payload #>> '{deployment_status,state}'; v_url := e.payload #>> '{deployment_status,environment_url}';
    select x.id, x.tenant_id into s from public.sites x where x.repository_id = (e.payload #>> '{repository,id}')::bigint and x.closed_at is null;
    if s.id is null then v_code := 'no_site';
    elsif s.tenant_id <> t then v_code := 'deployment_elsewhere';
    else v_site := s.id;
    end if;
  end if;
  if v_code is null then
    select x.* into d from public.site_deployments x
     where x.tenant_id = t and x.site_id = v_site and x.source_deployment_id = v_gh::bigint for update;
    if d.id is null then
      select x.* into d from public.site_deployments x
       where x.tenant_id = t and x.site_id = v_site and x.commit_sha = v_sha and x.branch = v_ref and x.source_deployment_id is null
       order by x.created_at desc, x.id desc limit 1 for update;
    end if;
    if d.id is null then
      if e.received_at > now() - interval '15 minutes' then return query select 'no_deployment'::text, null::uuid, v_site; return; end if;
      v_code := 'no_deployment';
    else v_dep := d.id;
    end if;
  end if;
  if v_code is null then
    if v_url is not null then
      v_url := rtrim(v_url, '/');
      if not public.app_site_url_ok(v_url) then v_url := null; end if;
    end if;
    update public.site_deployments set source_deployment_id = coalesce(source_deployment_id, v_gh::bigint) where id = d.id;
    if v_state in ('queued', 'pending', 'in_progress', 'success', 'failure', 'error') then
      update public.site_deployments set building_at = coalesce(building_at, now()) where id = d.id;
    end if;
    if d.ready_at is not null or d.failed_at is not null or d.canceled_at is not null then
      v_code := case when v_state in ('success', 'failure', 'error') then 'already_final' else 'seen' end;
    elsif v_state = 'success' then
      update public.site_deployments set ready_at = now(), url = coalesce(url, v_url) where id = d.id; v_code := 'seen';
    elsif v_state in ('failure', 'error') then
      update public.site_deployments set failed_at = now(), failed_code = 'build_' || v_state where id = d.id; v_code := 'seen';
    elsif v_state in ('queued', 'pending', 'in_progress') then v_code := 'seen';
    else v_code := 'ignored';
    end if;
  end if;
  update public.webhook_events set processed_at = now(), last_error = case when v_code in ('seen', 'already_final', 'ignored') then null else v_code end
   where id = e.id and processed_at is null;
  return query select v_code, v_dep, v_site;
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

-- ── app_site_to_check: the gate's work list (1·9). A ready deployment with no verdict is the row the gate's outside call
--    stands on (ADR-0006: the row is there before the request; app_site_checks closes it once). Ids, the site's Vercel
--    project id (the gate sends that project's own bypass secret only, security MED-1) and the kept URL only,
--    oldest ready first, of OPEN sites in the `sites` team, ready within the last day (an older one is left unchecked:
--    the card reads it as not checked). With a store set (withCronTenant: the webhook's after()), that store's only; with
--    none (the drain), every store's. At most 20. ──
create function app_site_to_check(p_limit integer) returns table (tenant_id uuid, site_id uuid, project_id text, deployment_id uuid, url text, ready_at timestamptz)
  language sql stable security definer set search_path = '' as $$
  select d.tenant_id, d.site_id, s.host_project_id, d.id, d.url, d.ready_at
    from public.site_deployments d
    join public.sites s on s.tenant_id = d.tenant_id and s.id = d.site_id and s.closed_at is null
    join public.host_teams h on h.id = s.host_team_id and h.role = 'sites'
   where d.ready_at is not null and d.checked_at is null and d.ready_at > now() - interval '1 day'
     and (public.app_current_tenant() is null or d.tenant_id = public.app_current_tenant())
   order by d.ready_at, d.id
   limit least(greatest(coalesce(p_limit, 0), 0), 20)
$$;--> statement-breakpoint

revoke all on function app_site_create(), app_site_register(uuid, uuid, bigint, text), app_site_request(uuid),
  app_site_push_result(uuid, text, text), app_site_event_store(jsonb), app_site_deployment_seen(uuid), app_site_checks(uuid, boolean, jsonb, integer),
  app_site_to_check(integer)
  from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder, frata_studio_cron;--> statement-breakpoint
-- The bound person's two, through the preview_build tool executor (the app's login).
grant execute on function app_site_create(), app_site_request(uuid) to frata_app;--> statement-breakpoint
-- The background steps: the runner's own login only (0186's precedent).
grant execute on function app_site_push_result(uuid, text, text), app_site_event_store(jsonb), app_site_deployment_seen(uuid),
  app_site_checks(uuid, boolean, jsonb, integer), app_site_to_check(integer) to frata_studio_cron;
