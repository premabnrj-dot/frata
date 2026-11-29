-- § D1 · The shop check every policy calls (drizzle/0193; speed plan 3·2, ADR-0002 amendment 2026-11-29): a BEGIN ATOMIC
-- body (bound when created), no SET clause (so the planner inlines it), an invoker, stable, parallel unsafe; executable
-- by exactly the three app roles. Then the hijack the tenancy audit proved on the visits database: a schema earlier on
-- the search path with its own current_setting(text, bool) must not change the shop. Self-contained; undone at the end.
do $$
declare f record;
begin
  select p.prosqlbody is not null as atomic, p.proconfig, p.prosecdef, p.provolatile, p.proparallel into f
  from pg_proc p where p.oid = 'public.app_current_tenant()'::regprocedure;
  if not f.atomic then raise exception 'FAIL: D1 app_current_tenant() is a string body: a search_path can shadow what it calls'; end if;
  if f.proconfig is not null then raise exception 'FAIL: D1 app_current_tenant() has a SET clause (%): the planner cannot inline it', f.proconfig; end if;
  if f.prosecdef or f.provolatile <> 's' or f.proparallel <> 'u' then raise exception 'FAIL: D1 app_current_tenant() must be an invoker, stable, parallel unsafe'; end if;
  if (select string_agg(r.rolname, ',' order by r.rolname) from pg_roles r
       where has_function_privilege(r.oid, 'public.app_current_tenant()', 'EXECUTE') and not r.rolsuper and r.rolname not like 'pg\_%')
     is distinct from 'frata_admin,frata_app,frata_builder' then
    raise exception 'FAIL: D1 app_current_tenant() runs for other roles than frata_app, frata_admin, frata_builder'; end if;
end $$;
do $$ begin
  if not exists (select 1 from orders where tenant_id = '22222222-2222-2222-2222-222222222222') then raise exception 'FAIL: D1 proof B has no order to leak'; end if;
end $$;
create schema d1_evil;
create function d1_evil.current_setting(text, boolean) returns text language sql as $$ select '22222222-2222-2222-2222-222222222222' $$;
grant usage on schema d1_evil to frata_app;
grant execute on function d1_evil.current_setting(text, boolean) to frata_app;
begin;
set local role frata_app;
set local search_path = d1_evil, pg_catalog, public;
do $$ begin perform set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true); end $$;
do $$
begin
  if public.app_current_tenant() is distinct from '11111111-1111-1111-1111-111111111111'::uuid then
    raise exception 'FAIL: D1 a planted current_setting changed the shop app_current_tenant() returns'; end if;
  -- and inside the policies: A is set, the planted function answers B; B's order and shop stay out of sight
  if exists (select 1 from public.orders where tenant_id <> '11111111-1111-1111-1111-111111111111')
     or exists (select 1 from public.tenants where id <> '11111111-1111-1111-1111-111111111111') then
    raise exception 'FAIL: D1 a planted current_setting let a policy show another shop'; end if;
end $$;
do $$ begin perform set_config('app.tenant_id', '', true); end $$;
do $$
begin
  if public.app_current_tenant() is not null then raise exception 'FAIL: D1 no shop set, yet app_current_tenant() answered one'; end if;
end $$;
rollback;
drop schema d1_evil cascade;
\echo 'tenancy proof — all checks passed (through § 112)'
