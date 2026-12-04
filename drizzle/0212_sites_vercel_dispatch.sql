-- Custom SQL migration file, put your code below! --
-- ═══ V2a 1·8b · VERCEL'S `repository_dispatch` FILLS A SITE'S DEPLOYMENT ROWS (owner, 2026-12-04) ══════════════════════
-- Observed 2026-12-04: Vercel no longer creates GitHub Deployments for frrata-sites' projects, so the Fleet App's
-- `deployment_status` (1·8, drizzle/0209) never comes and Studio's card stays on "Building". Vercel for GitHub sends a
-- `repository_dispatch` to the repository instead whenever a deployment's status changes (event types
-- `vercel.deployment.{pending,success,error,failed,canceled,ignored,skipped,promoted}`; vercel.com/docs/git/vercel-for-github
-- § Repository dispatch events, read 2026-12-04). The Fleet App receives it once it holds Contents: read and subscribes to
-- "Repository dispatch" (docs.github.com webhook-events-and-payloads § repository_dispatch: availability `app`). Same
-- route (/api/webhooks/github), same secret, same provider `github`, so the drain, frata_app's policies (no `github` row)
-- and the processor are unchanged. 0212 is taken here; the Studio plan's migrations (2026-12-04 plan) move to 0213–0215.
--
-- app_site_dispatch_refused(payload)   nobody             the shape and the pins, read by both definers below
-- app_site_dispatch_store(payload)     frata_studio_cron  the route stores one pinned, trimmed dispatch, with the store of
--                                                         the OPEN site that holds the repository (as app_site_event_store)
-- app_site_dispatch_seen(event, …)     nobody             called only by app_site_deployment_seen (replaced below, its
--                                                         signature and grants unchanged) for a dispatch row
-- Pins (as 0209's): the Fleet App's installation (185265402), the sender `vercel[bot]` (Vercel's GitHub App posts the
-- dispatch; CONFIRM from the first real delivery), `client_payload.environment` = 'preview'; and the dispatch's project
-- must be the site's own `host_project_id`; only the six types acted on (pending, success, ready, error, failed,
-- canceled; the route drops the rest). Keyed on signed content (security review 2026-12-04, replay):
-- `dispatch:<event type>:<deployment id>`, so a redelivery or a replayed signed body dedupes; the error and failed events
-- carry no deployment id (vercel/repository-dispatch `data/deployment.ts`), so theirs is `dispatch:<type>:<project>:<sha>`.
-- Stored trimmed to ids, state, sha, ref and URL (the sender's login only; no commit author or message).
-- States, as 0209's rules: pending → building_at; success → ready_at (and building_at) with the URL, kept only if
-- app_site_url_ok (https, frrata-sites' slug; at most 300 characters or not kept); error → failed 'build_error'; failed →
-- failed 'build_failure'; canceled → canceled_at. A row already ready, failed or canceled answers 'already_final' to an end
-- (a replayed error never overwrites a ready row); a ready row still waits for the 1·9 gate (`checked_at`). The row is matched by Vercel's deployment id once known (host_deployment_id, written from the first event
-- that carries it), else by the pushed commit on its branch. Only null timestamps are filled, the first end wins; a
-- `no_deployment` waits 15 minutes, then is marked.

-- ── Internal: the dispatch's shape and pins. Null when it is one this pilot believes; else 'bad_payload' or 'pinned_out'. ──
create function app_site_dispatch_refused(p jsonb) returns text
  language sql immutable set search_path = '' as $$
  select case
    when coalesce(p #>> '{repository,id}', '') !~ '^[0-9]{1,18}$'
      or coalesce(p ->> 'action', '') not in ('vercel.deployment.pending', 'vercel.deployment.success', 'vercel.deployment.ready',
                                               'vercel.deployment.error', 'vercel.deployment.failed', 'vercel.deployment.canceled')
      or coalesce(p #>> '{client_payload,git,sha}', '') !~ '^[0-9a-f]{40}$'
      or p #>> '{client_payload,git,ref}' is null or length(p #>> '{client_payload,git,ref}') > 80
      or coalesce(p #>> '{client_payload,project,id}', '') !~ '^prj_[A-Za-z0-9]{1,64}$'
      or (p #>> '{client_payload,id}' is not null and p #>> '{client_payload,id}' !~ '^dpl_[A-Za-z0-9]{1,64}$') then 'bad_payload'
    when p #>> '{installation,id}' is distinct from '185265402'
      or p #>> '{sender,login}' is distinct from 'vercel[bot]'
      or p #>> '{client_payload,environment}' is distinct from 'preview' then 'pinned_out'
  end
$$;--> statement-breakpoint

-- ── app_site_dispatch_store: the GitHub webhook route (after its body cap and HMAC) stores one dispatch here. ──
create function app_site_dispatch_store(p_payload jsonb) returns table (code text, event_id uuid, tenant_id uuid)
  language plpgsql volatile security definer set search_path = '' as $$
declare v_refused text; s record; v uuid; v_url text; v_key text;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then return query select 'bad_payload'::text, null::uuid, null::uuid; return; end if;
  v_refused := public.app_site_dispatch_refused(p_payload);
  if v_refused is not null then return query select v_refused, null::uuid, null::uuid; return; end if;
  select x.id, x.tenant_id, x.host_project_id into s from public.sites x where x.repository_id = (p_payload #>> '{repository,id}')::bigint and x.closed_at is null;
  if s.id is null then return query select 'no_site'::text, null::uuid, null::uuid; return; end if;
  if s.host_project_id is distinct from p_payload #>> '{client_payload,project,id}' then return query select 'pinned_out'::text, null::uuid, null::uuid; return; end if;
  v_url := p_payload #>> '{client_payload,url}';
  if v_url is not null and length(v_url) > 300 then v_url := null; end if;
  v_key := 'dispatch:' || (p_payload ->> 'action') || ':' || coalesce(p_payload #>> '{client_payload,id}',
             (p_payload #>> '{client_payload,project,id}') || ':' || (p_payload #>> '{client_payload,git,sha}'));
  insert into public.webhook_events (provider, event_key, tenant_id, payload)
    values ('github', v_key, s.tenant_id, jsonb_build_object(
      'action', p_payload -> 'action',
      'repository', jsonb_build_object('id', p_payload #> '{repository,id}'),
      'installation', jsonb_build_object('id', p_payload #> '{installation,id}'),
      'sender', jsonb_build_object('login', p_payload #> '{sender,login}'),
      'client_payload', jsonb_strip_nulls(jsonb_build_object('id', p_payload #> '{client_payload,id}', 'url', to_jsonb(v_url),
        'environment', p_payload #> '{client_payload,environment}',
        'git', jsonb_build_object('sha', p_payload #> '{client_payload,git,sha}', 'ref', p_payload #> '{client_payload,git,ref}'),
        'project', jsonb_build_object('id', p_payload #> '{client_payload,project,id}')))))
    on conflict (event_key) do nothing returning id into v;
  if v is null then return query select 'duplicate'::text, null::uuid, null::uuid; return; end if;
  return query select 'stored'::text, v, s.tenant_id;
end $$;--> statement-breakpoint

-- ── Internal: one stored dispatch fills its row. Called only by app_site_deployment_seen, which has locked the event row
--    and taken the store from the transaction. Marks the event itself. ──
create function app_site_dispatch_seen(p_event uuid, p_payload jsonb, p_received timestamptz, p_tenant uuid)
  returns table (code text, deployment_id uuid, site_id uuid)
  language plpgsql volatile security definer set search_path = '' as $$
declare s record; d record; v_site uuid; v_dep uuid; v_code text; v_dpl text; v_sha text; v_ref text; v_type text; v_url text;
begin
  v_code := public.app_site_dispatch_refused(p_payload);
  if v_code is null then
    v_type := substr(p_payload ->> 'action', length('vercel.deployment.') + 1);
    v_dpl := p_payload #>> '{client_payload,id}'; v_sha := p_payload #>> '{client_payload,git,sha}';
    v_ref := p_payload #>> '{client_payload,git,ref}'; v_url := p_payload #>> '{client_payload,url}';
    select x.id, x.tenant_id, x.host_project_id into s from public.sites x where x.repository_id = (p_payload #>> '{repository,id}')::bigint and x.closed_at is null;
    if s.id is null then v_code := 'no_site';
    elsif s.tenant_id <> p_tenant then v_code := 'deployment_elsewhere';
    elsif s.host_project_id is distinct from p_payload #>> '{client_payload,project,id}' then v_code := 'pinned_out';
    else v_site := s.id;
    end if;
  end if;
  if v_code is null then
    -- (no id: `= null` finds nothing, and assigns d)
    select x.* into d from public.site_deployments x where x.tenant_id = p_tenant and x.site_id = v_site and x.host_deployment_id = v_dpl for update;
    if d.id is null then
      -- by the commit on its branch: one not yet tied to a Vercel deployment, or (an event with no id) the newest of them
      select x.* into d from public.site_deployments x
       where x.tenant_id = p_tenant and x.site_id = v_site and x.commit_sha = v_sha and x.branch = v_ref
         and (x.host_deployment_id is null or v_dpl is null)
       order by x.created_at desc, x.id desc limit 1 for update;
    end if;
    if d.id is null then
      if p_received > now() - interval '15 minutes' then return query select 'no_deployment'::text, null::uuid, v_site; return; end if;
      v_code := 'no_deployment';
    else v_dep := d.id;
    end if;
  end if;
  if v_code is null then
    if v_url is not null then
      if v_url !~ '^https://' then v_url := 'https://' || v_url; end if;
      v_url := rtrim(v_url, '/');
      if not public.app_site_url_ok(v_url) then v_url := null; end if;
    end if;
    if v_dpl is not null then
      update public.site_deployments set host_deployment_id = coalesce(host_deployment_id, v_dpl) where id = d.id;
    end if;
    if v_type in ('pending', 'success', 'ready', 'error', 'failed') then
      update public.site_deployments set building_at = coalesce(building_at, now()) where id = d.id;
    end if;
    if d.ready_at is not null or d.failed_at is not null or d.canceled_at is not null then
      v_code := case when v_type in ('success', 'ready', 'error', 'failed', 'canceled') then 'already_final' else 'seen' end;
    elsif v_type in ('success', 'ready') then
      update public.site_deployments set ready_at = now(), url = coalesce(url, v_url) where id = d.id; v_code := 'seen';
    elsif v_type = 'error' then
      update public.site_deployments set failed_at = now(), failed_code = 'build_error' where id = d.id; v_code := 'seen';
    elsif v_type = 'failed' then
      update public.site_deployments set failed_at = now(), failed_code = 'build_failure' where id = d.id; v_code := 'seen';
    elsif v_type = 'canceled' then
      update public.site_deployments set canceled_at = now() where id = d.id; v_code := 'seen';
    elsif v_type = 'pending' then v_code := 'seen';
    else v_code := 'ignored';
    end if;
  end if;
  update public.webhook_events set processed_at = now(), last_error = case when v_code in ('seen', 'already_final', 'ignored') then null else v_code end
   where id = p_event and processed_at is null;
  return query select v_code, v_dep, v_site;
end $$;--> statement-breakpoint

-- ── app_site_deployment_seen, replaced: a dispatch row goes to app_site_dispatch_seen; a `deployment_status` row is
--    handled exactly as 0209 wrote it. `create or replace` keeps its grants (frata_studio_cron only). ──
create or replace function app_site_deployment_seen(p_event uuid) returns table (code text, deployment_id uuid, site_id uuid)
  language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := public.app_current_tenant(); e record; s record; d record; v_site uuid; v_dep uuid;
  v_code text; v_gh text; v_sha text; v_ref text; v_state text; v_url text;
begin
  if t is null then return query select 'no_store'::text, null::uuid, null::uuid; return; end if;
  select x.id, x.event_key, x.payload, x.received_at into e from public.webhook_events x where x.id = p_event and x.provider = 'github' and x.tenant_id = t for update;
  if e.id is null then return query select 'not_found'::text, null::uuid, null::uuid; return; end if;
  if e.event_key like 'dispatch:%' then
    return query select * from public.app_site_dispatch_seen(e.id, e.payload, e.received_at, t); return;
  end if;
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

revoke all on function app_site_dispatch_refused(jsonb), app_site_dispatch_store(jsonb), app_site_dispatch_seen(uuid, jsonb, timestamptz, uuid)
  from public, anon, authenticated, service_role, frata_app, frata_admin, frata_builder, frata_studio_cron;--> statement-breakpoint
-- The route's store: the runner's own login only (0209's precedent). The seen step stays app_site_deployment_seen's.
grant execute on function app_site_dispatch_store(jsonb) to frata_studio_cron;
