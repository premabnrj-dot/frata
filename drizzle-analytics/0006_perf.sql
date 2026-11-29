-- =============================================================================
-- SPEED: REAL USERS' NUMBERS (plan docs/plans/2026-11-29-speed.md SP·0 0·3, 0·4; spec § How it is measured 2 and 5;
-- architecture review H5, M5; tenancy review H2, M3; security review M5). Owner-pasted (ADR-0013,
-- scripts/ops/analytics-paste.mjs). Proved by scripts/verify/analytics-tenancy.sql § 14–16.
--
--   perf_events         raw, the signed-in reporter's (Console, Admin, partner) through /api/perf: partitioned by IST
--                       day, partitions in `ev` (no grant), INSERT only for frata_app through ingest_perf() (an
--                       invoker: the policy holds), never read by any app role. Kept 14 days (deliberately shorter than
--                       events' 90: nothing here is a visit, only a duration on a page template).
--   events              gains a deployment and four metrics (ttfb, fcp, and the shop's marks bag and pay); a web_vital's
--                       path is its page TEMPLATE (src/domains/speed/routes.ts shopRouteOf), set by the ingest.
--   perf_hourly         64-bucket histograms per IST hour × surface × route × metric × deployment, ACROSS shops (it
--                       names no shop: a template and a count). Kept 13 months.
--   perf_tenant_daily   64-bucket histograms per shop × IST day × surface × metric, tenant first (no route). 13 months.
--   perf_fold()         pg_cron every 15 minutes, definer: perf_events and the shop's web_vital events since its own
--                       watermark into both rollups (1-minute lag, as analytics_fold: each event folded exactly once).
--   perf_maintain()     pg_cron hourly, definer: partitions 7 days ahead, raw past 14 days dropped, rollups past 395.
-- Staff read the rollups only through admin_perf() (0007, frata_admin). No app role reads any of these.
-- Buckets are the beacon's own scheme (vitals_daily): i = floor(ln(v + 1) / ln 1.2), capped at 63
-- (src/domains/speed/histogram.ts computes the same index).
-- =============================================================================
do $$ begin
  if to_regclass('public.tenants') is not null or to_regclass('public.orders') is not null then
    raise exception 'drizzle-analytics: this is the main Frrata database, not the analytics one — nothing was applied';
  end if;
end $$;
--> statement-breakpoint

-- ── The shop beacon's new numbers ──────────────────────────────────────────────────────────────────────────────────
alter table events drop constraint if exists events_metric_check;
--> statement-breakpoint
alter table events add constraint events_metric_check check (metric in ('lcp', 'inp', 'cls', 'ttfb', 'fcp', 'bag', 'pay'));
--> statement-breakpoint
alter table events add column deployment text not null default '' check (length(deployment) <= 12);
--> statement-breakpoint
-- 0002's body, and the batch's deployment (the server's own commit id, never the browser's): `create or replace` keeps
-- its grant (frata_app) and its being an invoker.
create or replace function ingest_events(p_tenant uuid, p_input text, p_batch jsonb) returns integer
  language plpgsql set search_path = '' as $$
declare
  v record;
  n integer;
  was text := coalesce(current_setting('app.tenant_id', true), '');
begin
  if was <> '' and was <> p_tenant::text then raise exception 'ingest_events: another shop is set in this transaction'; end if;
  if p_tenant is null or p_batch is null or jsonb_typeof(p_batch -> 'e') is distinct from 'array' then raise exception 'ingest_events: bad batch'; end if;
  if jsonb_array_length(p_batch -> 'e') > 50 then raise exception 'ingest_events: more than 50 events'; end if;
  perform set_config('app.tenant_id', p_tenant::text, true);
  select * into v from public.analytics_visitor(p_tenant, p_input);
  insert into public.events (tenant_id, day, at, visitor, kind, landing, path, product_id, us, um, uc, rh, cc, gads, srs, fb, device, browser, in_app, city, metric, value, deployment)
  select p_tenant, v.salt_day, now() + (e.i - 1) * interval '1 microsecond', v.visitor, e.k, coalesce(e.l, false), e.p, e.pid, e.us, e.um, e.uc, e.rh, e.cc,
         coalesce(e.gads, false), coalesce(e.srs, false), coalesce(e.fb, false),
         coalesce(p_batch ->> 'd', ''), coalesce(p_batch ->> 'b', ''), coalesce(p_batch ->> 'a', ''), coalesce(p_batch ->> 'c', ''), e.m, e.v,
         left(coalesce(p_batch ->> 'dep', ''), 12)
  from rows from (jsonb_to_recordset(p_batch -> 'e') as (k text, l boolean, p text, pid uuid, us text, um text, uc text, rh text, cc text, gads boolean, srs boolean, fb boolean, m text, v integer))
    with ordinality as e(k, l, p, pid, us, um, uc, rh, cc, gads, srs, fb, m, v, i);
  get diagnostics n = row_count;
  perform set_config('app.tenant_id', was, true);
  return n;
end $$;
--> statement-breakpoint

-- ── The signed-in reporter's raw rows ──────────────────────────────────────────────────────────────────────────────
-- tenant_id: the shop requireMember resolved on the server (Console), or the nil uuid for Admin and the partner
-- workspace (no shop). Never the browser's: the body has no tenant field (src/domains/speed/report.ts).
create table perf_events (
  tenant_id uuid not null,
  day date not null,
  at timestamptz not null default now(),
  surface text not null check (surface in ('console', 'admin', 'partner')),
  route text not null check (length(route) between 1 and 120),
  metric text not null check (metric in ('lcp', 'inp', 'cls', 'ttfb', 'fcp', 'nav')),
  value integer not null check (value between 0 and 600000),
  deployment text not null default '' check (length(deployment) <= 12)
) partition by range (day);
--> statement-breakpoint
create index perf_events_at on perf_events using brin (at);
--> statement-breakpoint
create table perf_hourly (
  hour timestamptz not null,
  surface text not null check (surface in ('console', 'admin', 'partner', 'shop')),
  route text not null,
  metric text not null,
  deployment text not null default '',
  n integer not null default 0,
  buckets integer[] not null check (array_length(buckets, 1) = 64),
  primary key (hour, surface, route, metric, deployment)
);
--> statement-breakpoint
create table perf_tenant_daily (
  tenant_id uuid not null,
  day date not null,
  surface text not null check (surface in ('console', 'admin', 'partner', 'shop')),
  metric text not null,
  n integer not null default 0,
  buckets integer[] not null check (array_length(buckets, 1) = 64),
  primary key (tenant_id, day, surface, metric)
);
--> statement-breakpoint
create index perf_tenant_daily_day on perf_tenant_daily using brin (day);
--> statement-breakpoint
create table perf_fold_state (id integer primary key check (id = 1), through timestamptz not null);
--> statement-breakpoint
insert into perf_fold_state (id, through) values (1, now());
--> statement-breakpoint

-- ── Locks ──────────────────────────────────────────────────────────────────────────────────────────────────────────
revoke all on perf_events, perf_hourly, perf_tenant_daily, perf_fold_state from public, anon, authenticated, service_role, frata_app, frata_admin;
--> statement-breakpoint
alter table perf_events enable row level security;
--> statement-breakpoint
alter table perf_hourly enable row level security;
--> statement-breakpoint
alter table perf_tenant_daily enable row level security;
--> statement-breakpoint
alter table perf_fold_state enable row level security;
--> statement-breakpoint
-- perf_events: the app may only add rows under the shop the transaction has set (ingest_perf sets it); it reads none.
grant insert on perf_events to frata_app;
--> statement-breakpoint
create policy tenant_insert on perf_events for insert to frata_app with check (tenant_id = app_current_tenant());
--> statement-breakpoint
-- The rollups and the watermark: no grant to any role, and a restrictive false policy (definers only).
create policy definer_only on perf_hourly as restrictive for all to public using (false) with check (false);
--> statement-breakpoint
create policy definer_only on perf_tenant_daily as restrictive for all to public using (false) with check (false);
--> statement-breakpoint
create policy definer_only on perf_fold_state as restrictive for all to public using (false) with check (false);
--> statement-breakpoint

-- ── The ingest ─────────────────────────────────────────────────────────────────────────────────────────────────────
-- One report: {s: surface, dep: deployment, e: [{r: route template, m: metric, v: value}]}, built by the route from a
-- checked body (src/lib/perf/ingest.ts). As ingest_events: an invoker, so the policy holds; the shop (the server's
-- check) is set around the insert and the caller's put back; another shop already set is refused.
create function ingest_perf(p_tenant uuid, p_batch jsonb) returns integer
  language plpgsql set search_path = '' as $$
declare
  n integer;
  was text := coalesce(current_setting('app.tenant_id', true), '');
begin
  if was <> '' and was <> p_tenant::text then raise exception 'ingest_perf: another shop is set in this transaction'; end if;
  if p_tenant is null or p_batch is null or jsonb_typeof(p_batch -> 'e') is distinct from 'array' then raise exception 'ingest_perf: bad batch'; end if;
  if jsonb_array_length(p_batch -> 'e') > 30 then raise exception 'ingest_perf: more than 30 entries'; end if;
  perform set_config('app.tenant_id', p_tenant::text, true);
  insert into public.perf_events (tenant_id, day, surface, route, metric, value, deployment)
  select p_tenant, (now() at time zone 'Asia/Kolkata')::date, p_batch ->> 's', e.r, e.m, e.v, left(coalesce(p_batch ->> 'dep', ''), 12)
  from jsonb_to_recordset(p_batch -> 'e') as e(r text, m text, v integer);
  get diagnostics n = row_count;
  perform set_config('app.tenant_id', was, true);
  return n;
end $$;
--> statement-breakpoint

-- ── The bucket, and the fold ───────────────────────────────────────────────────────────────────────────────────────
create function perf_bucket(v integer) returns integer
  language sql immutable set search_path = '' as $$ select least(63, floor(ln(greatest(v, 0) + 1) / ln(1.2)))::integer $$;
--> statement-breakpoint
create function perf_fold() returns integer
  language plpgsql security definer set search_path = '' as $$
declare
  t timestamptz;
  upto timestamptz := now() - interval '1 minute';
  d0 date;
  d1 date;
  n integer;
begin
  if not pg_try_advisory_xact_lock(hashtext('frata.perf_fold')) then return 0; end if;
  select f.through into t from public.perf_fold_state f where f.id = 1 for update;
  if upto <= t then return 0; end if;
  d0 := (t at time zone 'Asia/Kolkata')::date;
  d1 := (upto at time zone 'Asia/Kolkata')::date;

  create temp table perf_slice on commit drop as
    select p.tenant_id, p.day, p.at, p.surface, p.route, p.metric, p.value, p.deployment
    from public.perf_events p where p.day between d0 and d1 and p.at > t and p.at <= upto
    union all
    select e.tenant_id, e.day, e.at, 'shop', coalesce(e.path, 'other'), e.metric, e.value, e.deployment
    from public.events e where e.day between d0 and d1 and e.at > t and e.at <= upto and e.kind = 'web_vital';
  get diagnostics n = row_count;

  -- IST hours, so 24 of them are exactly an IST day.
  insert into public.perf_hourly as x (hour, surface, route, metric, deployment, n, buckets)
  with c as (
    select date_trunc('hour', s.at at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' h, s.surface, s.route, s.metric, s.deployment,
           public.perf_bucket(s.value) b, count(*)::integer k
    from pg_temp.perf_slice s group by 1, 2, 3, 4, 5, 6
  ), g as (
    select c.h, c.surface, c.route, c.metric, c.deployment, sum(c.k)::integer n, jsonb_object_agg(c.b::text, c.k) m from c group by 1, 2, 3, 4, 5
  )
  select g.h, g.surface, g.route, g.metric, g.deployment, g.n, array(select coalesce((g.m ->> i::text)::integer, 0) from generate_series(0, 63) i order by i)
  from g
  on conflict (hour, surface, route, metric, deployment) do update set n = x.n + excluded.n, buckets = public.analytics_add_buckets(x.buckets, excluded.buckets);

  -- Per shop: Console's rows and the shop's own; Admin's and the partner workspace's carry no shop (the nil uuid).
  insert into public.perf_tenant_daily as x (tenant_id, day, surface, metric, n, buckets)
  with c as (
    select s.tenant_id, s.day, s.surface, s.metric, public.perf_bucket(s.value) b, count(*)::integer k
    from pg_temp.perf_slice s where s.tenant_id <> '00000000-0000-0000-0000-000000000000'::uuid group by 1, 2, 3, 4, 5
  ), g as (
    select c.tenant_id, c.day, c.surface, c.metric, sum(c.k)::integer n, jsonb_object_agg(c.b::text, c.k) m from c group by 1, 2, 3, 4
  )
  select g.tenant_id, g.day, g.surface, g.metric, g.n, array(select coalesce((g.m ->> i::text)::integer, 0) from generate_series(0, 63) i order by i)
  from g
  on conflict (tenant_id, day, surface, metric) do update set n = x.n + excluded.n, buckets = public.analytics_add_buckets(x.buckets, excluded.buckets);

  update public.perf_fold_state set through = upto where id = 1;
  drop table pg_temp.perf_slice;
  return n;
end $$;
--> statement-breakpoint
create function perf_maintain() returns integer
  language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Kolkata')::date;
  d date;
  r record;
  dropped integer := 0;
begin
  for d in select g::date from generate_series(today - 1, today + 7, interval '1 day') g loop
    continue when to_regclass('ev.perf_events_' || to_char(d, 'YYYYMMDD')) is not null;
    execute format('create table ev.%I partition of public.perf_events for values from (%L) to (%L)', 'perf_events_' || to_char(d, 'YYYYMMDD'), d, d + 1);
    execute format('alter table ev.%I enable row level security', 'perf_events_' || to_char(d, 'YYYYMMDD'));
  end loop;
  for r in
    select c.relname from pg_catalog.pg_inherits i
    join pg_catalog.pg_class c on c.oid = i.inhrelid join pg_catalog.pg_namespace s on s.oid = c.relnamespace
    where i.inhparent = 'public.perf_events'::regclass and s.nspname = 'ev' and c.relname ~ '^perf_events_[0-9]{8}$'
      and to_date(substr(c.relname, 13), 'YYYYMMDD') < today - 14
  loop
    execute format('drop table ev.%I', r.relname);
    dropped := dropped + 1;
  end loop;
  delete from public.perf_hourly where hour < (today - 395)::timestamp at time zone 'Asia/Kolkata';
  delete from public.perf_tenant_daily where day < today - 395;
  return dropped;
end $$;
--> statement-breakpoint
revoke all on function ingest_perf(uuid, jsonb), perf_bucket(integer), perf_fold(), perf_maintain() from public, anon, authenticated, service_role;
--> statement-breakpoint
grant execute on function ingest_perf(uuid, jsonb) to frata_app;
--> statement-breakpoint
do $$ begin perform perf_maintain(); end $$;
--> statement-breakpoint
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') and current_setting('shared_preload_libraries') like '%pg_cron%' then
    create extension if not exists pg_cron;
    perform cron.schedule('perf-fold', '*/15 * * * *', 'select public.perf_fold()');
    perform cron.schedule('perf-maintain', '9 * * * *', 'select public.perf_maintain()');
  end if;
end $$;
