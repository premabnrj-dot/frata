-- =============================================================================
-- SPEED: NO ONE SHOP STEERS THE SHARED NUMBERS (security review of lane M, M1; plan docs/plans/2026-11-29-speed.md
-- SP·0 0·4). Owner-pasted with 0006–0007 (ADR-0013). perf_fold() as 0006 built it, but its cross-shop rollup
-- (perf_hourly) takes at most 25 rows from one shop per IST hour × surface × route × metric in each fold: one trial store
-- sending thousands of reports a minute moves a route's numbers no more than any other shop. A shop's own day
-- (perf_tenant_daily) keeps all its rows: Admin › Speed judges Console and the store websites on the MEDIAN of shops'
-- p75s (src/domains/speed/verdict.ts surfaceVerdicts), so one shop moves that by one place at most.
-- Proved by scripts/verify/analytics-tenancy.sql § 18.
-- =============================================================================
do $$ begin
  if to_regclass('public.tenants') is not null or to_regclass('public.orders') is not null then
    raise exception 'drizzle-analytics: this is the main Frrata database, not the analytics one — nothing was applied';
  end if;
end $$;
--> statement-breakpoint
create or replace function perf_fold() returns integer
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

  -- IST hours, so 24 of them are exactly an IST day. One shop adds at most 25 rows per hour × surface × route × metric
  -- in a fold (folds run every 15 minutes: about 100 an hour), so no one shop steers the numbers every shop shares.
  -- Admin's and partners' rows (the nil shop: Frrata's own people) are not capped.
  insert into public.perf_hourly as x (hour, surface, route, metric, deployment, n, buckets)
  with r as (
    select date_trunc('hour', s.at at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' h, s.*,
           row_number() over (partition by s.tenant_id, date_trunc('hour', s.at at time zone 'Asia/Kolkata'), s.surface, s.route, s.metric order by s.at) k
    from pg_temp.perf_slice s
  ), c as (
    select r.h, r.surface, r.route, r.metric, r.deployment, public.perf_bucket(r.value) b, count(*)::integer k
    from r where r.k <= 25 or r.tenant_id = '00000000-0000-0000-0000-000000000000'::uuid group by 1, 2, 3, 4, 5, 6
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
revoke all on function perf_fold() from public, anon, authenticated, service_role;
