-- Custom SQL migration file, put your code below! --
-- ═══ V2a 1·8c · STUDIO'S CRON ASKS VERCEL FOR A PUSHED PREVIEW'S STATE (owner, 2026-12-04) ══════════════════════════════
-- Observed in production 2026-12-04: a push to `studio/<session>` in FrrataGit/site-d70576bf builds on frrata-sites (READY
-- in ~30 s), but neither GitHub's `deployment_status` (1·8, drizzle/0209) nor Vercel's `repository_dispatch` (1·8b,
-- drizzle/0212) ever reaches the Fleet App (its Recent Deliveries show neither), and Vercel's account webhooks are not
-- available on frrata-sites' Pro trial. So the per-minute Studio cron asks Vercel itself (GET /v6/deployments, team
-- frrata-sites, the site's project, the pushed sha; src/lib/sites/vercel-builds.ts) and records the answer here. The
-- webhook path stays: whichever arrives first fills a timestamp, the first end wins.
--
-- app_site_builds_waiting(limit)                 frata_studio_cron  ids and facts only, across stores (the S4 rule, as
--                                                                   app_studio_due and app_site_to_check): pushed rows with
--                                                                   no end, made in the last 30 minutes, of an OPEN site
--                                                                   with a Vercel project. Nothing personal.
-- app_site_build_polled(row, dpl, state, url)    frata_studio_cron  the store from app_current_tenant() (withCronTenant,
--                                                                   from the list above); the row locked FOR UPDATE in that
--                                                                   store and checked again; Vercel's answer recorded under
--                                                                   0212's rules: only null timestamps filled, the first end
--                                                                   wins, the URL kept only if app_site_url_ok.
-- States (Vercel's readyState): QUEUED, INITIALIZING, BLOCKED → nothing yet; BUILDING → building_at; READY → building_at,
-- ready_at, the URL; ERROR → building_at, failed 'build_error'; CANCELED → canceled_at. A row already tied to another
-- Vercel deployment (host_deployment_id, from a dispatch) answers 'other_deployment'; a deployment id another row holds
-- answers 'taken' (site_deployments_host is unique). Codes: no_store, bad_input, not_found, already_final,
-- other_deployment, taken, waiting, building, ready, failed, canceled.

create function app_site_builds_waiting(p_limit int)
  returns table (deployment_id uuid, tenant_id uuid, host_project_id text, commit_sha text, branch text)
  language sql stable security definer set search_path = '' as $$
  select w.id, w.tenant_id, w.host_project_id, w.commit_sha, w.branch from (
    -- not yet building (site_deployments_one_in_flight's predicate) ...
    select d.id, d.tenant_id, s.host_project_id, d.commit_sha, d.branch, d.created_at
      from public.site_deployments d join public.sites s on s.id = d.site_id and s.tenant_id = d.tenant_id
     where d.building_at is null and d.ready_at is null and d.failed_at is null and d.canceled_at is null
       and d.commit_sha is not null and d.created_at > now() - interval '30 minutes'
       and s.closed_at is null and s.host_project_id is not null
    union all
    -- ... or building (site_deployments_unfinished; a build starts after its row was made, so its start is recent too)
    select d.id, d.tenant_id, s.host_project_id, d.commit_sha, d.branch, d.created_at
      from public.site_deployments d join public.sites s on s.id = d.site_id and s.tenant_id = d.tenant_id
     where d.building_at is not null and d.building_at > now() - interval '30 minutes'
       and d.ready_at is null and d.failed_at is null and d.canceled_at is null
       and d.commit_sha is not null and d.created_at > now() - interval '30 minutes'
       and s.closed_at is null and s.host_project_id is not null
  ) w
  order by w.created_at, w.id
  limit greatest(0, least(coalesce(p_limit, 0), 50))
$$;--> statement-breakpoint

create function app_site_build_polled(p_deployment uuid, p_dpl text, p_state text, p_url text) returns text
  language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := public.app_current_tenant(); d record; v_url text := p_url;
begin
  if t is null then return 'no_store'; end if;
  if p_deployment is null or p_dpl is null or p_dpl !~ '^dpl_[A-Za-z0-9]{1,64}$'
     or p_state is null or p_state not in ('QUEUED', 'INITIALIZING', 'BLOCKED', 'BUILDING', 'READY', 'ERROR', 'CANCELED') then
    return 'bad_input'; end if;
  select x.* into d from public.site_deployments x join public.sites s on s.id = x.site_id and s.tenant_id = x.tenant_id
   where x.id = p_deployment and x.tenant_id = t and x.commit_sha is not null and s.closed_at is null and s.host_project_id is not null
   for update of x;
  if d.id is null then return 'not_found'; end if;
  if d.ready_at is not null or d.failed_at is not null or d.canceled_at is not null then return 'already_final'; end if;
  if d.host_deployment_id is not null and d.host_deployment_id <> p_dpl then return 'other_deployment'; end if;
  if d.host_deployment_id is null then
    if exists (select 1 from public.site_deployments x where x.host_deployment_id = p_dpl) then return 'taken'; end if;
    update public.site_deployments set host_deployment_id = p_dpl where id = d.id;
  end if;
  if p_state in ('BUILDING', 'READY', 'ERROR') then
    update public.site_deployments set building_at = coalesce(building_at, now()) where id = d.id;
  end if;
  if p_state = 'READY' then
    if v_url is not null then
      if length(v_url) > 300 then v_url := null;
      else
        if v_url !~ '^https://' then v_url := 'https://' || v_url; end if;
        v_url := rtrim(v_url, '/');
        if not public.app_site_url_ok(v_url) then v_url := null; end if;
      end if;
    end if;
    update public.site_deployments set ready_at = now(), url = coalesce(url, v_url) where id = d.id;
    return 'ready';
  elsif p_state = 'ERROR' then
    update public.site_deployments set failed_at = now(), failed_code = 'build_error' where id = d.id;
    return 'failed';
  elsif p_state = 'CANCELED' then
    update public.site_deployments set canceled_at = now() where id = d.id;
    return 'canceled';
  elsif p_state = 'BUILDING' then return 'building';
  end if;
  return 'waiting';
end $$;--> statement-breakpoint

revoke all on function app_site_builds_waiting(int), app_site_build_polled(uuid, text, text, text)
  from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder, frata_studio_cron;--> statement-breakpoint
-- The runner's own login only (0209's precedent): the Studio cron's poll step, src/lib/sites/build-poll.ts.
grant execute on function app_site_builds_waiting(int), app_site_build_polled(uuid, text, text, text) to frata_studio_cron;
