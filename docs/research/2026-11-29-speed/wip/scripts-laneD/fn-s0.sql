create or replace function public.app_current_tenant() returns uuid
  language sql stable as $$ select nullif(current_setting('app.tenant_id', true), '')::uuid $$;
alter function public.app_current_tenant() set search_path = '';
