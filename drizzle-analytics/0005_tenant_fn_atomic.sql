-- Speed plan X2 (2026-11-29; tenancy-auditor, proved on a throwaway Postgres): app_current_tenant() was a string body
-- with no pinned search_path, so a schema earlier on a caller's search_path holding its own current_setting(text, bool)
-- could hand every policy another shop's id. A BEGIN ATOMIC body is parsed when the function is created: what it calls
-- is bound then (pg_catalog.current_setting, the uuid type) and no search_path can shadow it. No SET clause, so the
-- planner can still inline it into every policy; parallel unsafe, as the main database's (database lane D1).
-- `create or replace` keeps the grants of 0000 (frata_app, frata_admin only).
create or replace function public.app_current_tenant() returns uuid
  language sql stable parallel unsafe
begin atomic
  select nullif(pg_catalog.current_setting('app.tenant_id', true), '')::uuid;
end;
--> statement-breakpoint
alter function public.app_current_tenant() reset all;
