-- =============================================================================
-- SPEED: STAFF'S ONE READ (plan docs/plans/2026-11-29-speed.md SP·0 0·5; tenancy review H3; architecture review M5).
-- Owner-pasted (ADR-0013). Admin connects to this database as frata_admin (ANALYTICS_ADMIN_DATABASE_URL, read only in
-- src/lib/admin/speed.ts) and may run exactly this definer: it holds no grant on any table here, and
-- scripts/verify/analytics-tenancy.sql § 4 names this one function, never a looser rule.
--
-- admin_perf(from, to, hourly) answers the rollups of 0006 for a window of IST days (at most 92; hourly at most 7):
--   routes:  per period (an IST day, or an IST hour when `hourly`) × surface × route × metric × deployment;
--   shops:   per shop × surface × metric, merged over the window (the nil uuid, Admin's and partners' own, never named).
-- Bucket counts only (64 each), never a raw row, a value list or anything a browser sent but a template.
-- =============================================================================
create function admin_perf(p_from date, p_to date, p_hourly boolean default false) returns jsonb
  language plpgsql security definer set search_path = '' stable as $$
declare
  a timestamptz;
  b timestamptz;
begin
  if p_from is null or p_to is null or p_to < p_from then raise exception 'admin_perf: bad window'; end if;
  if p_to - p_from > (case when p_hourly then 7 else 92 end) then raise exception 'admin_perf: window too long'; end if;
  a := p_from::timestamp at time zone 'Asia/Kolkata';
  b := (p_to + 1)::timestamp at time zone 'Asia/Kolkata';
  return jsonb_build_object(
    'routes', (
      with h as (
        select case when p_hourly then pg_catalog.to_char(x.hour at time zone 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24":00"')
                    else pg_catalog.to_char(x.hour at time zone 'Asia/Kolkata', 'YYYY-MM-DD') end as at,
               x.surface, x.route, x.metric, x.deployment, x.buckets
        from public.perf_hourly x where x.hour >= a and x.hour < b
      ), u as (
        select h.at, h.surface, h.route, h.metric, h.deployment, u.i, sum(u.c)::integer c
        from h, unnest(h.buckets) with ordinality as u(c, i) group by 1, 2, 3, 4, 5, 6
      ), g as (
        select u.at, u.surface, u.route, u.metric, u.deployment, sum(u.c)::integer n, array_agg(u.c order by u.i) buckets from u group by 1, 2, 3, 4, 5
      )
      select coalesce(jsonb_agg(g order by g.at, g.surface, g.route, g.metric, g.deployment), '[]'::jsonb) from g),
    'shops', (
      with u as (
        select t.tenant_id, t.surface, t.metric, u.i, sum(u.c)::integer c
        from public.perf_tenant_daily t, unnest(t.buckets) with ordinality as u(c, i)
        where t.day between p_from and p_to group by 1, 2, 3, 4
      ), g as (
        select u.tenant_id, u.surface, u.metric, sum(u.c)::integer n, array_agg(u.c order by u.i) buckets from u group by 1, 2, 3
      )
      select coalesce(jsonb_agg(g order by g.tenant_id, g.surface, g.metric), '[]'::jsonb) from g));
end $$;
--> statement-breakpoint
revoke all on function admin_perf(date, date, boolean) from public, anon, authenticated, service_role, frata_app;
--> statement-breakpoint
grant execute on function admin_perf(date, date, boolean) to frata_admin;
