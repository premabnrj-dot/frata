-- Speed plan 3·2 (D1; docs/research/2026-11-29-speed/database.md H1; ADR-0002 amendment 2026-11-29). Every tenant
-- policy calls app_current_tenant(). 0003 pinned its search_path with a SET clause, and Postgres never inlines a
-- function that has one: each place a policy is not an index condition (a subplan's filter, a join filter, a scan)
-- paid a full SQL-function call per row (2 µs a row; Analytics' 30-day window 1,354 -> ~900 ms without it).
-- A BEGIN ATOMIC body is parsed when the function is created: what it calls is bound then (pg_catalog.current_setting,
-- the uuid type), so no caller's search_path can shadow it: the protection 0003 wanted holds without the SET clause, and
-- the planner inlines it. PARALLEL UNSAFE on purpose: parallel plans measured slower here (couriers 10 -> 78 ms).
-- `create or replace` keeps the grants (frata_app, frata_admin, frata_builder). Same body as drizzle-analytics/0005.
-- Supabase lint 0011 (function_search_path_mutable) will flag it again: docs/decisions/accepted-findings.md.
create or replace function public.app_current_tenant() returns uuid
  language sql stable parallel unsafe
begin atomic
  select nullif(pg_catalog.current_setting('app.tenant_id', true), '')::uuid;
end;
--> statement-breakpoint
alter function public.app_current_tenant() reset all;
