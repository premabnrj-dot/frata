-- =============================================================================
-- THE FOLD TOUCHES ONLY WHAT CHANGED (speed plan 3·7, D9; database lane M6). Owner-pasted (ADR-0013), proved by
-- scripts/verify/analytics-tenancy.sql.
--
-- analytics_fold() rebuilt every shop's four visit rollups for the touched day from visitor_days, every 15 minutes:
-- 5.4–6.1 s at 2M visitor-days (500 shops × 4k), most of it the sources' grouping on nine keys. Now:
--   * the fold keeps, beside its visitor_days upsert and in the same statement, each touched visitor-day as it was
--     (−1) and as it is now (+1): `fold_delta`, a temp table for the call;
--   * traffic_daily and browser_daily add those signed rows (a visitor counted once, a step or an order added when its
--     bit first appears): exactly what a rebuild gives, in time proportional to the slice;
--   * the sources and cities keep their untruncated counts per shop-day in two definer-only tables (source_groups,
--     city_groups), moved by the same signed rows; only the shop-days the slice touched are re-ranked from them
--     (analytics_rank: the same top 200 / top 50 within a shop, the same tie order), never the other shops;
--   * analytics_rollup(day) still rebuilds a whole day from visitor_days (groups included): the reconciliation, and
--     what the proof compares the fold against.
-- Groups are kept for the last two IST days only (a slice never folds older ones); the visitor-days stay 90 days.
-- =============================================================================
create table source_groups (
  tenant_id uuid not null, day date not null,
  us text not null, um text not null, uc text not null, rh text not null, cc text not null,
  gads boolean not null, srs boolean not null, fb boolean not null,
  visitors integer not null default 0, ordered_visitors integer not null default 0,
  primary key (tenant_id, day, us, um, uc, rh, cc, gads, srs, fb)
);
--> statement-breakpoint
create table city_groups (
  tenant_id uuid not null, day date not null, city text not null,
  visitors integer not null default 0, ordered_visitors integer not null default 0,
  primary key (tenant_id, day, city)
);
--> statement-breakpoint
create index source_groups_day on source_groups (day);
--> statement-breakpoint
create index city_groups_day on city_groups (day);
--> statement-breakpoint
revoke all on source_groups, city_groups from public, anon, authenticated, service_role;
--> statement-breakpoint
alter table source_groups enable row level security;
--> statement-breakpoint
alter table city_groups enable row level security;
--> statement-breakpoint
create policy definer_only on source_groups as restrictive for all to public using (false) with check (false);
--> statement-breakpoint
create policy definer_only on city_groups as restrictive for all to public using (false) with check (false);
--> statement-breakpoint

-- ── Ranking: source_daily and city_daily of one day's listed shops, from their groups (0002's rules, unchanged) ─────
-- Written as a difference: a row that keeps its numbers is not rewritten, a row the ranking no longer gives goes
-- (rewriting every touched shop's 200 rows each fold cost more than the ranking itself). The fold and the ranking run
-- with jit off and 64 MB to sort in (JIT compiled 44 functions a call; 400k groups spilled 22 MB to disk at 4 MB).
create function analytics_rank(p_day date, p_tenants uuid[]) returns void
  language plpgsql security definer set search_path = '' set jit = off set work_mem = '64MB' as $$
begin
  with r as (
    select g.*, row_number() over (partition by g.tenant_id order by g.visitors desc, g.us, g.um, g.uc, g.rh, g.cc, g.gads, g.srs, g.fb) <= 200 keep
    from public.source_groups g where g.day = p_day and g.tenant_id = any (p_tenants) and g.visitors > 0
  ), n as (
    select r.tenant_id, p_day as day,
           case when r.keep then r.us else '' end us, case when r.keep then r.um else '' end um, case when r.keep then r.uc else '' end uc,
           case when r.keep then r.rh else '*' end rh, case when r.keep then r.cc else '' end cc,
           r.keep and r.gads gads, r.keep and r.srs srs, r.keep and r.fb fb, sum(r.visitors)::integer visitors, sum(r.ordered_visitors)::integer ordered_visitors
    from r group by 1, 3, 4, 5, 6, 7, 8, 9, 10
  ), gone as (
    delete from public.source_daily x where x.day = p_day and x.tenant_id = any (p_tenants)
      and not exists (select 1 from n where n.tenant_id = x.tenant_id and n.us = x.us and n.um = x.um and n.uc = x.uc and n.rh = x.rh and n.cc = x.cc
                                          and n.gads = x.gads and n.srs = x.srs and n.fb = x.fb)
  )
  insert into public.source_daily as x (tenant_id, day, us, um, uc, rh, cc, gads, srs, fb, visitors, ordered_visitors)
  select * from n
  on conflict (tenant_id, day, us, um, uc, rh, cc, gads, srs, fb) do update set visitors = excluded.visitors, ordered_visitors = excluded.ordered_visitors
    where (x.visitors, x.ordered_visitors) is distinct from (excluded.visitors, excluded.ordered_visitors);

  with r as (
    select g.*, g.city <> '' and row_number() over (partition by g.tenant_id order by (g.city = ''), g.visitors desc, g.city) <= 50 keep
    from public.city_groups g where g.day = p_day and g.tenant_id = any (p_tenants) and g.visitors > 0
  ), n as (
    select r.tenant_id, p_day as day, case when r.keep then r.city else '' end city, sum(r.visitors)::integer visitors, sum(r.ordered_visitors)::integer ordered_visitors
    from r group by 1, 3
  ), gone as (
    delete from public.city_daily x where x.day = p_day and x.tenant_id = any (p_tenants)
      and not exists (select 1 from n where n.tenant_id = x.tenant_id and n.city = x.city)
  )
  insert into public.city_daily as x (tenant_id, day, city, visitors, ordered_visitors)
  select * from n
  on conflict (tenant_id, day, city) do update set visitors = excluded.visitors, ordered_visitors = excluded.ordered_visitors
    where (x.visitors, x.ordered_visitors) is distinct from (excluded.visitors, excluded.ordered_visitors);
end $$;
--> statement-breakpoint

-- ── A whole day rebuilt from visitor_days (the reconciliation; e2e and the proof call it) ───────────────────────────
create or replace function analytics_rollup(p_day date) returns void
  language plpgsql security definer set search_path = '' as $$
begin
  -- The fold's own lock, waited for (tenancy audit LOW, 2026-11-30): a rebuild never interleaves with a fold moving
  -- the same groups (this migration's one-off rebuild while pg_cron folds); a fold that finds it held skips its turn.
  perform pg_advisory_xact_lock(hashtext('frata.analytics_fold'));
  delete from public.traffic_daily where day = p_day;
  insert into public.traffic_daily (tenant_id, day, visitors, views, product_visitors, bag_visitors, checkout_visitors, ordered_visitors, phone, computer, tablet)
  select v.tenant_id, p_day, count(*), sum(v.views),
         count(*) filter (where v.steps & 2 > 0), count(*) filter (where v.steps & 4 > 0),
         count(*) filter (where v.steps & 8 > 0), count(*) filter (where v.steps & 16 > 0),
         count(*) filter (where v.device = 'phone'), count(*) filter (where v.device = 'computer'), count(*) filter (where v.device = 'tablet')
  from public.visitor_days v where v.day = p_day group by v.tenant_id;

  delete from public.browser_daily where day = p_day;
  insert into public.browser_daily (tenant_id, day, device, browser, in_app, visitors, ordered_visitors)
  select v.tenant_id, p_day, v.device, v.browser, v.in_app, count(*), count(*) filter (where v.steps & 16 > 0)
  from public.visitor_days v where v.day = p_day group by v.tenant_id, v.device, v.browser, v.in_app;

  delete from public.source_groups where day = p_day;
  insert into public.source_groups (tenant_id, day, us, um, uc, rh, cc, gads, srs, fb, visitors, ordered_visitors)
  select v.tenant_id, p_day, coalesce(v.us, ''), coalesce(v.um, ''), coalesce(v.uc, ''), coalesce(v.rh, ''), coalesce(v.cc, ''),
         v.gads, v.srs, v.fb, count(*), count(*) filter (where v.steps & 16 > 0)
  from public.visitor_days v where v.day = p_day group by v.tenant_id, 3, 4, 5, 6, 7, v.gads, v.srs, v.fb;

  delete from public.city_groups where day = p_day;
  insert into public.city_groups (tenant_id, day, city, visitors, ordered_visitors)
  select v.tenant_id, p_day, v.city, count(*), count(*) filter (where v.steps & 16 > 0)
  from public.visitor_days v where v.day = p_day group by v.tenant_id, v.city;

  -- Every shop of the day: the ones with visits now, and any whose rows the day still holds.
  perform public.analytics_rank(p_day, array(select distinct g.tenant_id from public.source_groups g where g.day = p_day
    union select s.tenant_id from public.source_daily s where s.day = p_day union select c.tenant_id from public.city_daily c where c.day = p_day));
end $$;
--> statement-breakpoint

-- ── The fold (0003's body for events → visitor_days, products and vitals; the visit rollups by the slice's change) ──
create or replace function analytics_fold() returns integer
  language plpgsql security definer set search_path = '' set jit = off set work_mem = '64MB' as $$
declare
  t timestamptz;
  upto timestamptz := now() - interval '1 minute';
  d0 date;
  d1 date;
  days date[];
  d date;
  others constant uuid := 'ffffffff-ffff-ffff-ffff-ffffffffffff';
begin
  if not pg_try_advisory_xact_lock(hashtext('frata.analytics_fold')) then return 0; end if;
  select f.through into t from public.fold_state f where f.id = 1 for update;
  if upto <= t then return 0; end if;
  d0 := (t at time zone 'Asia/Kolkata')::date;
  d1 := (upto at time zone 'Asia/Kolkata')::date;

  -- Each touched visitor-day as it was (sgn −1; none for a new visitor) and as it is after the upsert (sgn +1).
  drop table if exists pg_temp.fold_delta;
  create temp table fold_delta (sgn integer not null, tenant_id uuid not null, day date not null, steps integer not null, views integer not null,
    device text not null, browser text not null, in_app text not null, city text not null,
    us text, um text, uc text, rh text, cc text, gads boolean not null, srs boolean not null, fb boolean not null) on commit drop;

  with s as (
    select e.tenant_id, e.day, e.visitor, min(e.at) first_at, max(e.at) last_at,
           bit_or(case e.kind when 'page_view' then 1 when 'view_item' then 2 when 'add_to_cart' then 4 when 'begin_checkout' then 8 when 'purchase' then 16 else 0 end) steps,
           count(*) filter (where e.kind = 'page_view') views,
           (array_agg(e.device order by e.at))[1] device, (array_agg(e.browser order by e.at))[1] browser,
           (array_agg(e.in_app order by e.at))[1] in_app, (array_agg(e.city order by e.at))[1] city,
           bool_or(e.landing) landed,
           (array_agg(e.us order by e.at) filter (where e.landing))[1] us, (array_agg(e.um order by e.at) filter (where e.landing))[1] um,
           (array_agg(e.uc order by e.at) filter (where e.landing))[1] uc, (array_agg(e.rh order by e.at) filter (where e.landing))[1] rh,
           (array_agg(e.cc order by e.at) filter (where e.landing))[1] cc,
           coalesce((array_agg(e.gads order by e.at) filter (where e.landing))[1], false) gads,
           coalesce((array_agg(e.srs order by e.at) filter (where e.landing))[1], false) srs,
           coalesce((array_agg(e.fb order by e.at) filter (where e.landing))[1], false) fb
    from public.events e
    where e.day between d0 and d1 and e.at > t and e.at <= upto
    group by e.tenant_id, e.day, e.visitor
  ), was as (
    -- The same statement's snapshot: the rows before this upsert.
    select o.tenant_id, o.day, o.steps, o.views, o.device, o.browser, o.in_app, o.city, o.us, o.um, o.uc, o.rh, o.cc, o.gads, o.srs, o.fb
    from public.visitor_days o join s on o.tenant_id = s.tenant_id and o.day = s.day and o.visitor = s.visitor
  ), ins as (
    insert into public.visitor_days as x (tenant_id, day, visitor, first_at, last_at, steps, views, device, browser, in_app, city, landed, us, um, uc, rh, cc, gads, srs, fb)
    select * from s
    on conflict (tenant_id, day, visitor) do update set
      first_at = least(x.first_at, excluded.first_at), last_at = greatest(x.last_at, excluded.last_at),
      steps = x.steps | excluded.steps, views = x.views + excluded.views,
      -- The day's first landing decides the source; a later one never replaces it.
      landed = x.landed or excluded.landed,
      us = case when x.landed then x.us else excluded.us end, um = case when x.landed then x.um else excluded.um end,
      uc = case when x.landed then x.uc else excluded.uc end, rh = case when x.landed then x.rh else excluded.rh end,
      cc = case when x.landed then x.cc else excluded.cc end, gads = case when x.landed then x.gads else excluded.gads end,
      srs = case when x.landed then x.srs else excluded.srs end, fb = case when x.landed then x.fb else excluded.fb end
    returning x.tenant_id, x.day, x.steps, x.views, x.device, x.browser, x.in_app, x.city, x.us, x.um, x.uc, x.rh, x.cc, x.gads, x.srs, x.fb
  )
  insert into pg_temp.fold_delta
  select -1, w.* from was w
  union all
  select 1, i.* from ins i;

  select array_agg(distinct f.day) into days from pg_temp.fold_delta f;

  -- A shop-day holds at most 1,000 products by name (security review MED-7: a beacon may carry any uuid). A product
  -- already there always adds; a new one gets a name only while there is room, ranked by this slice's views, and the
  -- rest add to one row under OTHERS. A counted view is never deleted (impact review 2026-11-11 HIGH).
  insert into public.product_daily as x (tenant_id, day, product_id, views, adds)
  with s as (
    select e.tenant_id, e.day, e.product_id, count(*) filter (where e.kind = 'view_item') views, count(*) filter (where e.kind = 'add_to_cart') adds
    from public.events e
    where e.day between d0 and d1 and e.at > t and e.at <= upto and e.product_id is not null and e.kind in ('view_item', 'add_to_cart')
    group by e.tenant_id, e.day, e.product_id
  ), held as (
    select p.tenant_id, p.day, count(*) filter (where p.product_id <> others) n from public.product_daily p
    where (p.tenant_id, p.day) in (select distinct s.tenant_id, s.day from s) group by p.tenant_id, p.day
  ), r as (
    select s.*, exists (select 1 from public.product_daily p where p.tenant_id = s.tenant_id and p.day = s.day and p.product_id = s.product_id) known,
           row_number() over (partition by s.tenant_id, s.day, (exists (select 1 from public.product_daily p where p.tenant_id = s.tenant_id and p.day = s.day and p.product_id = s.product_id))
                              order by s.views desc, s.adds desc, s.product_id) rn
    from s
  )
  select r.tenant_id, r.day,
         case when r.known or r.rn + coalesce(h.n, 0) <= 1000 then r.product_id else others end,
         sum(r.views), sum(r.adds)
  from r left join held h on h.tenant_id = r.tenant_id and h.day = r.day
  group by 1, 2, 3
  on conflict (tenant_id, day, product_id) do update set views = x.views + excluded.views, adds = x.adds + excluded.adds;

  insert into public.vitals_daily as x (tenant_id, day, metric, product_id, n, buckets)
  with v as (
    select e.tenant_id, e.day, e.metric, coalesce(e.product_id, '00000000-0000-0000-0000-000000000000'::uuid) pid,
           least(63, floor(ln(e.value + 1) / ln(1.2)))::integer b
    from public.events e where e.day between d0 and d1 and e.at > t and e.at <= upto and e.kind = 'web_vital'
  ), all_pages as (
    -- Per product page only for a product the shop-day names in product_daily (so bounded the same way); every vital
    -- counts in the all-pages row.
    select v.tenant_id, v.day, v.metric, v.pid, v.b from v
    where v.pid <> '00000000-0000-0000-0000-000000000000'::uuid
      and exists (select 1 from public.product_daily p where p.tenant_id = v.tenant_id and p.day = v.day and p.product_id = v.pid)
    union all
    select v.tenant_id, v.day, v.metric, '00000000-0000-0000-0000-000000000000'::uuid, v.b from v
  ), c as (
    select a.tenant_id, a.day, a.metric, a.pid, a.b, count(*)::integer k from all_pages a group by 1, 2, 3, 4, 5
  ), h as (
    select c.tenant_id, c.day, c.metric, c.pid, sum(c.k)::integer n, jsonb_object_agg(c.b::text, c.k) m from c group by 1, 2, 3, 4
  )
  select h.tenant_id, h.day, h.metric, h.pid, h.n, array(select coalesce((h.m ->> g::text)::integer, 0) from generate_series(0, 63) g order by g)
  from h
  on conflict (tenant_id, day, metric, product_id) do update set n = x.n + excluded.n, buckets = public.analytics_add_buckets(x.buckets, excluded.buckets);

  -- The visit rollups by the slice's signed rows: a rebuild's numbers, for the touched shop-days only.
  insert into public.traffic_daily as x (tenant_id, day, visitors, views, product_visitors, bag_visitors, checkout_visitors, ordered_visitors, phone, computer, tablet)
  select f.tenant_id, f.day, sum(f.sgn), sum(f.sgn * f.views),
         coalesce(sum(f.sgn) filter (where f.steps & 2 > 0), 0), coalesce(sum(f.sgn) filter (where f.steps & 4 > 0), 0),
         coalesce(sum(f.sgn) filter (where f.steps & 8 > 0), 0), coalesce(sum(f.sgn) filter (where f.steps & 16 > 0), 0),
         coalesce(sum(f.sgn) filter (where f.device = 'phone'), 0), coalesce(sum(f.sgn) filter (where f.device = 'computer'), 0),
         coalesce(sum(f.sgn) filter (where f.device = 'tablet'), 0)
  from pg_temp.fold_delta f group by f.tenant_id, f.day
  on conflict (tenant_id, day) do update set visitors = x.visitors + excluded.visitors, views = x.views + excluded.views,
    product_visitors = x.product_visitors + excluded.product_visitors, bag_visitors = x.bag_visitors + excluded.bag_visitors,
    checkout_visitors = x.checkout_visitors + excluded.checkout_visitors, ordered_visitors = x.ordered_visitors + excluded.ordered_visitors,
    phone = x.phone + excluded.phone, computer = x.computer + excluded.computer, tablet = x.tablet + excluded.tablet;

  insert into public.browser_daily as x (tenant_id, day, device, browser, in_app, visitors, ordered_visitors)
  select f.tenant_id, f.day, f.device, f.browser, f.in_app, sum(f.sgn), coalesce(sum(f.sgn) filter (where f.steps & 16 > 0), 0)
  from pg_temp.fold_delta f group by 1, 2, 3, 4, 5
  on conflict (tenant_id, day, device, browser, in_app) do update set visitors = x.visitors + excluded.visitors, ordered_visitors = x.ordered_visitors + excluded.ordered_visitors;
  -- A group a rebuild would not have (a visitor moved out of it): gone, as a rebuild leaves it.
  delete from public.browser_daily b using (select distinct f.tenant_id, f.day from pg_temp.fold_delta f) k
   where b.tenant_id = k.tenant_id and b.day = k.day and b.visitors = 0;

  insert into public.source_groups as x (tenant_id, day, us, um, uc, rh, cc, gads, srs, fb, visitors, ordered_visitors)
  select f.tenant_id, f.day, coalesce(f.us, ''), coalesce(f.um, ''), coalesce(f.uc, ''), coalesce(f.rh, ''), coalesce(f.cc, ''), f.gads, f.srs, f.fb,
         sum(f.sgn), coalesce(sum(f.sgn) filter (where f.steps & 16 > 0), 0)
  from pg_temp.fold_delta f group by 1, 2, 3, 4, 5, 6, 7, 8, 9, 10
  on conflict (tenant_id, day, us, um, uc, rh, cc, gads, srs, fb) do update set visitors = x.visitors + excluded.visitors, ordered_visitors = x.ordered_visitors + excluded.ordered_visitors;

  insert into public.city_groups as x (tenant_id, day, city, visitors, ordered_visitors)
  select f.tenant_id, f.day, f.city, sum(f.sgn), coalesce(sum(f.sgn) filter (where f.steps & 16 > 0), 0)
  from pg_temp.fold_delta f group by 1, 2, 3
  on conflict (tenant_id, day, city) do update set visitors = x.visitors + excluded.visitors, ordered_visitors = x.ordered_visitors + excluded.ordered_visitors;

  if days is not null then
    foreach d in array days loop
      perform public.analytics_rank(d, array(select distinct f.tenant_id from pg_temp.fold_delta f where f.day = d));
    end loop;
  end if;
  delete from public.source_groups where day < d0 - 1;
  delete from public.city_groups where day < d0 - 1;

  update public.fold_state set through = upto where id = 1;
  drop table pg_temp.fold_delta;
  return coalesce(array_length(days, 1), 0);
end $$;
--> statement-breakpoint
revoke all on function analytics_rank(date, uuid[]), analytics_rollup(date), analytics_fold() from public, anon, authenticated, service_role;
--> statement-breakpoint
-- The groups start from what visitor_days holds for today and yesterday, so the first fold after this adds to them.
select analytics_rollup(((now() at time zone 'Asia/Kolkata')::date - 1));
--> statement-breakpoint
select analytics_rollup((now() at time zone 'Asia/Kolkata')::date);
