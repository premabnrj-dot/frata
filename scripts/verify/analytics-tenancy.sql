-- =============================================================================
-- THE ANALYTICS DATABASE'S ISOLATION PROOF (ADR-0002; A·2, plan docs/plans/2026-11-11-guardrails-infra-a2.md A2·1 and the
-- tenancy review of 2026-11-11). Run by scripts/verify/tenancy.sh on a second throwaway database after
-- drizzle-analytics/*.sql. Every block raises if isolation is broken. Runs as a superuser and becomes frata_app.
-- =============================================================================
\set ON_ERROR_STOP on

-- 1. The app's roles: no superuser, no BYPASSRLS; their limits are set in THIS database (alter role … in database).
do $$
declare r text;
begin
  foreach r in array array['frata_app', 'frata_admin'] loop
    if (select rolsuper or rolbypassrls from pg_roles where rolname = r) then raise exception 'FAIL: % bypasses row security', r; end if;
  end loop;
  if not exists (select 1 from pg_db_role_setting s join pg_database d on d.oid = s.setdatabase join pg_roles o on o.oid = s.setrole
                 where d.datname = current_database() and o.rolname = 'frata_app' and 'statement_timeout=2s' = any (s.setconfig) and 'synchronous_commit=off' = any (s.setconfig)) then
    raise exception 'FAIL: frata_app has no 2 s statement timeout or asynchronous commit in this database'; end if;
  if exists (select 1 from pg_db_role_setting s join pg_roles o on o.oid = s.setrole where s.setdatabase = 0 and o.rolname = 'frata_app' and 'synchronous_commit=off' = any (s.setconfig)) then
    raise exception 'FAIL: frata_app''s asynchronous commit is set for every database, the main one included'; end if;
end $$;

-- 2. The partitions' schema is closed to every role but the owner.
do $$
declare r text;
begin
  foreach r in array array['frata_app', 'frata_admin', 'anon', 'authenticated', 'service_role'] loop
    if has_schema_privilege(r, 'ev', 'USAGE') then raise exception 'FAIL: % can use schema ev', r; end if;
  end loop;
  if (select count(*) from pg_inherits where inhparent = 'public.events'::regclass) < 9 then raise exception 'FAIL: partitions are not made 7 days ahead'; end if;
  if (select count(*) from pg_inherits where inhparent = 'public.perf_events'::regclass) < 9 then raise exception 'FAIL: perf_events partitions are not made 7 days ahead'; end if;
  if exists (select 1 from pg_inherits i join pg_class c on c.oid = i.inhrelid join pg_namespace n on n.oid = c.relnamespace
             where i.inhparent in ('public.events'::regclass, 'public.perf_events'::regclass) and (not c.relrowsecurity or n.nspname <> 'ev')) then
    raise exception 'FAIL: a partition without row security, or outside schema ev'; end if;
end $$;

-- 3. From the catalog, not a list (tenancy audit 2026-11-11): every table in our schemas has RLS; the API roles and
-- frata_admin hold no privilege of any kind on any of them; frata_app holds exactly INSERT on events and SELECT on the
-- six rollups; no app or API role may create in our schemas; nothing new in public is granted by default.
do $$
declare r text; bad text;
begin
  select string_agg(n.nspname || '.' || c.relname, ', ') into bad from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'ev', 'extensions') and c.relkind in ('r', 'p') and not c.relrowsecurity;
  if bad is not null then raise exception 'FAIL: tables without row security: %', bad; end if;
  foreach r in array array['anon', 'authenticated', 'service_role', 'frata_admin'] loop
    select string_agg(n.nspname || '.' || c.relname, ', ') into bad from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'ev', 'extensions') and c.relkind in ('r', 'p', 'v', 'm', 'S')
      and has_table_privilege(r, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER');
    if bad is not null then raise exception 'FAIL: % holds a privilege on %', r, bad; end if;
  end loop;
  select string_agg(x, ', ') into bad from (
    (select n.nspname || '.' || c.relname || ':' || a.privilege_type x
     from pg_class c join pg_namespace n on n.oid = c.relnamespace, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
     where n.nspname in ('public', 'ev', 'extensions') and a.grantee = 'frata_app'::regrole
     union
     select n.nspname || '.' || c.relname || ':' || a.privilege_type
     from pg_class c join pg_namespace n on n.oid = c.relnamespace, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
     where n.nspname in ('public', 'ev', 'extensions') and a.grantee = 0)
    except
    select unnest(array['public.events:INSERT', 'public.perf_events:INSERT', 'public.traffic_daily:SELECT', 'public.source_daily:SELECT', 'public.browser_daily:SELECT',
                        'public.city_daily:SELECT', 'public.product_daily:SELECT', 'public.vitals_daily:SELECT'])) d;
  if bad is not null then raise exception 'FAIL: frata_app (or PUBLIC) holds more than its allow-list: %', bad; end if;
  foreach r in array array['frata_app', 'frata_admin', 'anon', 'authenticated', 'service_role'] loop
    if has_schema_privilege(r, 'public', 'CREATE') or has_schema_privilege(r, 'ev', 'CREATE') or has_schema_privilege(r, 'extensions', 'CREATE') then
      raise exception 'FAIL: % can create in our schemas', r; end if;
  end loop;
  if exists (select 1 from pg_default_acl d, aclexplode(d.defaclacl) a
             where d.defaclrole = current_user::regrole and (d.defaclnamespace = 0 or d.defaclnamespace = 'public'::regnamespace)
               and (a.grantee = 0 or a.grantee in (select oid from pg_roles where rolname in ('anon', 'authenticated', 'service_role', 'frata_app', 'frata_admin')))) then
    raise exception 'FAIL: new tables or functions are granted by default (pg_default_acl)'; end if;
end $$;

-- 4. Functions, from the catalog: every definer has an empty search_path and no EXECUTE for PUBLIC or the API roles;
-- frata_admin may run exactly app_current_tenant and ONE definer, admin_perf (speed plan 0·5: staff's read of the
-- speed rollups; named here, never a looser rule); frata_app may run exactly app_current_tenant, ingest_events,
-- analytics_visitor and ingest_perf in public.
do $$
declare r text; bad text;
begin
  select string_agg(p.oid::regprocedure::text, ', ') into bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'ev') and p.prosecdef and not coalesce(p.proconfig, '{}') @> array['search_path=""'];
  if bad is not null then raise exception 'FAIL: definers without an empty search_path: %', bad; end if;
  foreach r in array array['public', 'anon', 'authenticated', 'service_role', 'frata_admin'] loop
    select string_agg(p.oid::regprocedure::text, ', ') into bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'ev') and (p.prosecdef or r <> 'frata_admin') and has_function_privilege(r, p.oid, 'EXECUTE')
      and not (r = 'frata_admin' and p.proname = 'app_current_tenant')
      and not (r = 'frata_admin' and p.oid = 'public.admin_perf(date, date, boolean)'::regprocedure);
    if bad is not null then raise exception 'FAIL: % can run %', r, bad; end if;
  end loop;
  select string_agg(p.proname, ', ') into bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'ev') and has_function_privilege('frata_app', p.oid, 'EXECUTE')
    and p.proname not in ('app_current_tenant', 'ingest_events', 'analytics_visitor', 'ingest_perf');
  if bad is not null then raise exception 'FAIL: frata_app can run %', bad; end if;
  if not has_function_privilege('frata_app', 'ingest_events(uuid, text, jsonb)', 'EXECUTE') then raise exception 'FAIL: frata_app cannot ingest'; end if;
  if (select prosecdef from pg_proc where proname = 'ingest_events') then raise exception 'FAIL: ingest_events is a definer (it must run under the events policy)'; end if;
  if not has_function_privilege('frata_app', 'ingest_perf(uuid, jsonb)', 'EXECUTE') then raise exception 'FAIL: frata_app cannot ingest perf'; end if;
  if (select prosecdef from pg_proc where proname = 'ingest_perf') then raise exception 'FAIL: ingest_perf is a definer (it must run under the perf_events policy)'; end if;
  if not (select prosecdef from pg_proc where oid = 'public.admin_perf(date, date, boolean)'::regprocedure) then raise exception 'FAIL: admin_perf is not a definer'; end if;
  if not has_function_privilege('frata_admin', 'public.admin_perf(date, date, boolean)', 'EXECUTE') then raise exception 'FAIL: frata_admin cannot read the speed rollups'; end if;
  if has_function_privilege('frata_app', 'public.admin_perf(date, date, boolean)', 'EXECUTE') then raise exception 'FAIL: frata_app can run admin_perf'; end if;
end $$;

-- 4b. The shop check every policy calls (speed plan X2, 2026-11-29): a BEGIN ATOMIC body (bound when created), no SET
-- clause, an invoker, stable, parallel unsafe. Then the hijack the tenancy audit proved: a schema earlier on the search
-- path with its own current_setting(text, bool) must not change the shop.
do $$
declare f record;
begin
  select p.prosqlbody is not null as atomic, p.proconfig, p.prosecdef, p.provolatile, p.proparallel into f
  from pg_proc p where p.oid = 'public.app_current_tenant()'::regprocedure;
  if not f.atomic then raise exception 'FAIL: app_current_tenant() is a string body: a search_path can shadow what it calls'; end if;
  if f.proconfig is not null then raise exception 'FAIL: app_current_tenant() has a SET clause: the planner cannot inline it'; end if;
  if f.prosecdef or f.provolatile <> 's' or f.proparallel <> 'u' then raise exception 'FAIL: app_current_tenant() must be an invoker, stable, parallel unsafe'; end if;
end $$;
create schema x2_evil;
create function x2_evil.current_setting(text, boolean) returns text language sql as $$ select '22222222-2222-2222-2222-222222222222' $$;
grant usage on schema x2_evil to frata_app;
grant execute on function x2_evil.current_setting(text, boolean) to frata_app;
begin;
set local role frata_app;
set local search_path = x2_evil, pg_catalog, public;
do $$ begin perform set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true); end $$;
do $$
begin
  if public.app_current_tenant() is distinct from '11111111-1111-1111-1111-111111111111'::uuid then
    raise exception 'FAIL: a planted current_setting changed the shop app_current_tenant() returns'; end if;
end $$;
do $$ begin perform set_config('app.tenant_id', '', true); end $$;
do $$
begin
  if public.app_current_tenant() is not null then raise exception 'FAIL: no shop set, yet app_current_tenant() answered one'; end if;
end $$;
rollback;
drop schema x2_evil cascade;

-- 5. As the app: events, a partition, the salts and visitor-days can't be read; the fold can't be run.
begin; set local role frata_app;
select set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true);
do $$
declare t text; part text := 'ev.events_' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYYMMDD');
begin
  foreach t in array array['public.events', part, 'public.visitor_salts', 'public.visitor_days', 'public.fold_state'] loop
    begin
      execute format('select count(*) from %s', t);
      raise exception 'FAIL: frata_app read %', t;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    perform analytics_fold();
    raise exception 'FAIL: frata_app ran the fold';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- 6. Ingest: two shops, the same visitor input. Each batch lands under its own shop; the hash differs per shop and is
-- stable within the day; a batch over 50 events, or a write into another shop, is refused.
begin; set local role frata_app;
select ingest_events('11111111-1111-1111-1111-111111111111', '3|1.2.3|chrome-ua',
  '{"d":"phone","b":"chrome","a":"instagram","c":"Pune","e":[{"k":"page_view","l":true,"p":"/","us":"instagram","um":"bio"},{"k":"view_item","p":"/products/kurta","pid":"aaaaaaaa-0000-0000-0000-000000000001"},{"k":"add_to_cart","pid":"aaaaaaaa-0000-0000-0000-000000000001"},{"k":"web_vital","m":"lcp","v":2100,"pid":"aaaaaaaa-0000-0000-0000-000000000001"}]}');
select ingest_events('22222222-2222-2222-2222-222222222222', '3|1.2.3|chrome-ua',
  '{"d":"phone","b":"chrome","a":"instagram","c":"Pune","e":[{"k":"page_view","l":true,"p":"/","us":"instagram","um":"bio"}]}');
commit;
-- The same visitor lands again later in the day from Google (its own request, so its own time): the day's first
-- landing keeps the source.
select pg_sleep(0.01);
begin; set local role frata_app;
select ingest_events('11111111-1111-1111-1111-111111111111', '3|1.2.3|chrome-ua',
  '{"d":"phone","b":"chrome","a":"instagram","c":"Pune","e":[{"k":"page_view","l":true,"p":"/","us":"google","um":"cpc"},{"k":"web_vital","m":"lcp","v":3400}]}');
do $$
declare big jsonb := jsonb_build_object('e', (select jsonb_agg(jsonb_build_object('k', 'page_view')) from generate_series(1, 51)));
begin
  begin
    perform ingest_events('11111111-1111-1111-1111-111111111111', 'x', big);
    raise exception 'FAIL: a batch of 51 events was accepted';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  -- Ingest never swaps the transaction's shop: another shop is refused, the same one is put back, none stays none.
  perform set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true);
  begin
    perform ingest_events('22222222-2222-2222-2222-222222222222', 'x', '{"e":[]}');
    raise exception 'FAIL: ingest_events ran for shop B inside shop A''s transaction';
  exception when raise_exception then
    if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  perform ingest_events('11111111-1111-1111-1111-111111111111', 'x', '{"e":[]}');
  if current_setting('app.tenant_id', true) <> '11111111-1111-1111-1111-111111111111' then raise exception 'FAIL: ingest_events changed the transaction''s shop'; end if;
  perform set_config('app.tenant_id', '', true);
  perform ingest_events('22222222-2222-2222-2222-222222222222', 'x', '{"e":[]}');
  if coalesce(current_setting('app.tenant_id', true), '') <> '' then raise exception 'FAIL: ingest_events left its shop set for the rest of the transaction'; end if;
  perform set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true);
  begin
    insert into events (tenant_id, day, visitor, kind) values ('22222222-2222-2222-2222-222222222222', (now() at time zone 'Asia/Kolkata')::date, '\x00', 'page_view');
    raise exception 'FAIL: shop A wrote an event into shop B';
  exception when insufficient_privilege then null;
  end;
  if (select visitor from analytics_visitor('11111111-1111-1111-1111-111111111111', 'v')) is distinct from (select visitor from analytics_visitor('11111111-1111-1111-1111-111111111111', 'v')) then
    raise exception 'FAIL: the visitor hash is not stable within the day'; end if;
  if (select visitor from analytics_visitor('11111111-1111-1111-1111-111111111111', 'v')) = (select visitor from analytics_visitor('22222222-2222-2222-2222-222222222222', 'v')) then
    raise exception 'FAIL: one visitor input hashes the same in two shops'; end if;
  if (select length(visitor) from analytics_visitor('11111111-1111-1111-1111-111111111111', 'v')) <> 16 then raise exception 'FAIL: the visitor hash is not 16 bytes'; end if;
end $$;
commit;
do $$ begin
  if (select count(*) from events where tenant_id = '11111111-1111-1111-1111-111111111111') <> 6 then raise exception 'FAIL: shop A has % events, not 6', (select count(*) from events where tenant_id = '11111111-1111-1111-1111-111111111111'); end if;
  if (select count(*) from events where tenant_id = '22222222-2222-2222-2222-222222222222') <> 1 then raise exception 'FAIL: shop B has % events, not 1', (select count(*) from events where tenant_id = '22222222-2222-2222-2222-222222222222'); end if;
  if (select count(*) from visitor_salts) <> 1 then raise exception 'FAIL: % salts, not one for today', (select count(*) from visitor_salts); end if;
end $$;

-- Shop B: 60 visitors from 60 cities (one each), so its own top 50 folds 10 into ''. Shop A has 1 visitor (Pune).
do $$
declare i integer;
begin
  for i in 1 .. 60 loop
    perform ingest_events('22222222-2222-2222-2222-222222222222', 'city-' || i, jsonb_build_object('d', 'computer', 'b', 'safari', 'c', 'City ' || lpad(i::text, 2, '0'),
      'e', jsonb_build_array(jsonb_build_object('k', 'page_view', 'l', true, 'rh', 'site' || i || '.example'))));
  end loop;
end $$;

-- Shop C: one visitor whose batch lands twice (Google, then Instagram: the batch's order decides), and 204 visitors
-- each from its own site, so C's sources pass the top 200 and 5 fold into one rh = '*' row.
do $$
declare i integer;
begin
  perform ingest_events('33333333-3333-3333-3333-333333333333', 'order', '{"d":"phone","e":[{"k":"page_view","l":true,"us":"google"},{"k":"page_view","l":true,"us":"instagram"}]}');
  for i in 1 .. 204 loop
    perform ingest_events('33333333-3333-3333-3333-333333333333', 'site-' || i, jsonb_build_object('d', 'phone', 'e', jsonb_build_array(jsonb_build_object('k', 'page_view', 'l', true, 'rh', 'r' || i || '.example'))));
  end loop;
end $$;

-- 7. The fold (as the owner, as pg_cron runs it): events older than the 1-minute lag are folded once.
update events set at = at - interval '5 minutes';
update fold_state set through = now() - interval '1 hour';
create temp table fold1 as select analytics_fold() n;
do $$ begin
  if (select n from fold1) <> 1 then raise exception 'FAIL: the fold touched % days, not 1', (select n from fold1); end if;
  if (select count(*) from visitor_days) <> 267 then raise exception 'FAIL: % visitor-days, not 267', (select count(*) from visitor_days); end if;
  if (select us from visitor_days where tenant_id = '33333333-3333-3333-3333-333333333333' and views = 2) <> 'google' then raise exception 'FAIL: the first landing in a batch did not decide the source'; end if;
  if (select count(*) from source_daily where tenant_id = '33333333-3333-3333-3333-333333333333' and rh <> '*') <> 200 then raise exception 'FAIL: shop C keeps % source rows, not 200', (select count(*) from source_daily where tenant_id = '33333333-3333-3333-3333-333333333333' and rh <> '*'); end if;
  if (select (visitors, us, um, uc, cc, gads, srs, fb) from source_daily where tenant_id = '33333333-3333-3333-3333-333333333333' and rh = '*') is distinct from (5, ''::text, ''::text, ''::text, ''::text, false, false, false) then
    raise exception 'FAIL: shop C''s sources past the top 200 are not one bare rh = ''*'' row of 5'; end if;
  if exists (select 1 from source_daily where tenant_id <> '33333333-3333-3333-3333-333333333333' and rh = '*') then raise exception 'FAIL: another shop''s sources were folded by shop C''s count'; end if;
  if (select us from visitor_days where tenant_id = '11111111-1111-1111-1111-111111111111') <> 'instagram' then raise exception 'FAIL: a later landing replaced the day''s first source'; end if;
  if (select steps from visitor_days where tenant_id = '11111111-1111-1111-1111-111111111111') <> 7 then raise exception 'FAIL: shop A''s visitor steps are % (page, product, bag = 7)', (select steps from visitor_days where tenant_id = '11111111-1111-1111-1111-111111111111'); end if;
end $$;

-- 8. Two shops with the same inputs stay two rows in every rollup; A's numbers are A's alone.
do $$
declare a uuid := '11111111-1111-1111-1111-111111111111'; b uuid := '22222222-2222-2222-2222-222222222222';
begin
  if (select count(*) from source_daily where us = 'instagram' and um = 'bio') <> 2 then raise exception 'FAIL: two shops merged in source_daily'; end if;
  if (select (visitors, views, product_visitors, bag_visitors, phone) from traffic_daily where tenant_id = a) is distinct from (1, 2, 1, 1, 1) then
    raise exception 'FAIL: shop A''s traffic row is %', (select row(visitors, views, product_visitors, bag_visitors, phone) from traffic_daily where tenant_id = a); end if;
  if (select visitors from traffic_daily where tenant_id = b) <> 61 then raise exception 'FAIL: shop B''s visitors are %', (select visitors from traffic_daily where tenant_id = b); end if;
  if (select count(*) from browser_daily where device = 'phone' and browser = 'chrome' and in_app = 'instagram') <> 2 then raise exception 'FAIL: two shops merged in browser_daily'; end if;
  -- Top-N within a shop: B's 60 cities keep 50 by name plus one '' row of 11 (Pune among them, by name); A's Pune is untouched by B's ranking.
  if (select count(*) from city_daily where tenant_id = b and city <> '') <> 50 then raise exception 'FAIL: shop B keeps % cities, not 50', (select count(*) from city_daily where tenant_id = b and city <> ''); end if;
  if (select visitors from city_daily where tenant_id = b and city = '') <> 11 then raise exception 'FAIL: shop B''s other cities are not 11 visitors (61 cities, 50 kept)'; end if;
  if (select city from city_daily where tenant_id = a) <> 'Pune' then raise exception 'FAIL: shop A''s city was ranked against shop B''s'; end if;
  if (select (views, adds) from product_daily where tenant_id = a) is distinct from (1, 1) then raise exception 'FAIL: shop A''s product row'; end if;
  if exists (select 1 from product_daily where tenant_id = b) then raise exception 'FAIL: shop B has a product row it never sent'; end if;
  if (select n from vitals_daily where tenant_id = a and metric = 'lcp' and product_id = '00000000-0000-0000-0000-000000000000') <> 2 then raise exception 'FAIL: shop A''s all-pages LCP count'; end if;
  if (select n from vitals_daily where tenant_id = a and metric = 'lcp' and product_id = 'aaaaaaaa-0000-0000-0000-000000000001') <> 1 then raise exception 'FAIL: shop A''s product LCP count'; end if;
  if exists (select 1 from vitals_daily where (select sum(x) from unnest(buckets) x) <> n or array_length(buckets, 1) <> 64) then raise exception 'FAIL: a histogram that doesn''t add up to its count'; end if;
end $$;

-- 9. A re-run is idempotent: nothing new folds; rebuilding a day gives the same rows.
create temp table before_rollup as
  select 'traffic' t, tenant_id, visitors v from traffic_daily union all select 'source', tenant_id, visitors from source_daily
  union all select 'city', tenant_id, visitors from city_daily union all select 'browser', tenant_id, visitors from browser_daily;
do $$ begin
  if analytics_fold() <> 0 then raise exception 'FAIL: a second fold found events again'; end if;
  perform analytics_rollup((now() at time zone 'Asia/Kolkata')::date);
  if exists ((select * from before_rollup) except all (
      select 'traffic', tenant_id, visitors from traffic_daily union all select 'source', tenant_id, visitors from source_daily
      union all select 'city', tenant_id, visitors from city_daily union all select 'browser', tenant_id, visitors from browser_daily)) then
    raise exception 'FAIL: rebuilding the day changed the rollups'; end if;
end $$;

-- 10. A later slice adds, never doubles: one more event for A's visitor.
begin; set local role frata_app;
select ingest_events('11111111-1111-1111-1111-111111111111', '3|1.2.3|chrome-ua', '{"d":"phone","b":"chrome","a":"instagram","c":"Pune","e":[{"k":"begin_checkout"},{"k":"purchase"},{"k":"web_vital","m":"lcp","v":1800}]}');
commit;
update events set at = now() - interval '2 minutes' where kind in ('begin_checkout', 'purchase') or (kind = 'web_vital' and value = 1800);
update fold_state set through = now() - interval '3 minutes';  -- the first slice (5 minutes old) stays behind the watermark
do $$ begin
  if analytics_fold() <> 1 then raise exception 'FAIL: the second slice was not folded'; end if;
  if (select (visitors, views, checkout_visitors, ordered_visitors) from traffic_daily where tenant_id = '11111111-1111-1111-1111-111111111111') is distinct from (1, 2, 1, 1) then
    raise exception 'FAIL: a later slice changed shop A''s visits or missed its checkout or order'; end if;
  if (select ordered_visitors from source_daily where tenant_id = '11111111-1111-1111-1111-111111111111' and us = 'instagram') <> 1 then raise exception 'FAIL: the order is not on its visit''s source'; end if;
  if (select ordered_visitors from city_daily where tenant_id = '11111111-1111-1111-1111-111111111111') <> 1 then raise exception 'FAIL: the order is not on its visit''s city'; end if;
  if (select n from vitals_daily where tenant_id = '11111111-1111-1111-1111-111111111111' and metric = 'lcp' and product_id = '00000000-0000-0000-0000-000000000000') <> 3 then
    raise exception 'FAIL: the second slice''s vitals did not add'; end if;
end $$;

-- 10b. The fold moves only what its slice changed (speed plan 3·7, drizzle-analytics/0009): its signed rows give exactly
-- what a rebuild of the day gives (every rollup, both slices folded), and a shop with nothing new is never rewritten.
create temp table after_slices as
  select 'traffic' t, tenant_id, (visitors, views, product_visitors, bag_visitors, checkout_visitors, ordered_visitors, phone, computer, tablet)::text v from traffic_daily
  union all select 'source', tenant_id, (us, um, uc, rh, cc, gads, srs, fb, visitors, ordered_visitors)::text from source_daily
  union all select 'city', tenant_id, (city, visitors, ordered_visitors)::text from city_daily
  union all select 'browser', tenant_id, (device, browser, in_app, visitors, ordered_visitors)::text from browser_daily;
do $$ begin
  perform analytics_rollup((now() at time zone 'Asia/Kolkata')::date);
  if exists (((select * from after_slices) except all (
      select 'traffic', tenant_id, (visitors, views, product_visitors, bag_visitors, checkout_visitors, ordered_visitors, phone, computer, tablet)::text from traffic_daily
      union all select 'source', tenant_id, (us, um, uc, rh, cc, gads, srs, fb, visitors, ordered_visitors)::text from source_daily
      union all select 'city', tenant_id, (city, visitors, ordered_visitors)::text from city_daily
      union all select 'browser', tenant_id, (device, browser, in_app, visitors, ordered_visitors)::text from browser_daily))
    union all ((select 'traffic', tenant_id, (visitors, views, product_visitors, bag_visitors, checkout_visitors, ordered_visitors, phone, computer, tablet)::text from traffic_daily
      union all select 'source', tenant_id, (us, um, uc, rh, cc, gads, srs, fb, visitors, ordered_visitors)::text from source_daily
      union all select 'city', tenant_id, (city, visitors, ordered_visitors)::text from city_daily
      union all select 'browser', tenant_id, (device, browser, in_app, visitors, ordered_visitors)::text from browser_daily) except all (select * from after_slices))) then
    raise exception 'FAIL: the fold''s rollups differ from a rebuild of the day'; end if;
  if exists (select 1 from source_groups where visitors < 0) or exists (select 1 from city_groups where visitors < 0) then raise exception 'FAIL: a group below zero'; end if;
  -- A rebuild waits for the fold's lock, so it never interleaves with a fold moving the same groups.
  if (select prosrc from pg_proc where oid = 'public.analytics_rollup(date)'::regprocedure) !~ 'pg_advisory_xact_lock\(hashtext\(''frata\.analytics_fold''\)\)' then
    raise exception 'FAIL: analytics_rollup does not take the fold''s lock'; end if;
end $$;
-- Shop B's rows are marked by hand (as the owner); a slice for shop A alone leaves them as they are.
update traffic_daily set views = views + 1000 where tenant_id = '22222222-2222-2222-2222-222222222222';
update source_daily set visitors = visitors + 1000 where tenant_id = '22222222-2222-2222-2222-222222222222';
begin; set local role frata_app;
select ingest_events('11111111-1111-1111-1111-111111111111', '3|1.2.3|chrome-ua', '{"d":"phone","b":"chrome","a":"instagram","c":"Pune","e":[{"k":"page_view","p":"/"}]}');
commit;
update events set at = now() - interval '70 seconds' where at > now() - interval '30 seconds';
update fold_state set through = now() - interval '80 seconds';
do $$ begin
  if analytics_fold() <> 1 then raise exception 'FAIL: shop A''s slice was not folded'; end if;
  if (select views from traffic_daily where tenant_id = '11111111-1111-1111-1111-111111111111') <> 3 then raise exception 'FAIL: shop A''s third view did not add'; end if;
  if (select min(views) from traffic_daily where tenant_id = '22222222-2222-2222-2222-222222222222') < 1000
     or (select min(visitors) from source_daily where tenant_id = '22222222-2222-2222-2222-222222222222') < 1000 then
    raise exception 'FAIL: a fold for shop A rewrote shop B''s rollups'; end if;
  perform analytics_rollup((now() at time zone 'Asia/Kolkata')::date); -- B's marks go: the day rebuilt from its visitor-days
  if (select min(views) from traffic_daily where tenant_id = '22222222-2222-2222-2222-222222222222') >= 1000 then raise exception 'FAIL: a rebuild kept a hand-made number'; end if;
end $$;

-- 11. As the app: no shop set, no rows; shop A, only A's rows; no writes.
begin; set local role frata_app;
do $$
declare t text;
begin
  foreach t in array array['traffic_daily', 'source_daily', 'browser_daily', 'city_daily', 'product_daily', 'vitals_daily'] loop
    execute format('select count(*) from %I', t) into strict t;
    if t::integer <> 0 then raise exception 'FAIL: rollup rows visible with no shop set'; end if;
  end loop;
end $$;
select set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true);
do $$
declare t text; n integer;
begin
  foreach t in array array['traffic_daily', 'source_daily', 'browser_daily', 'city_daily', 'product_daily', 'vitals_daily'] loop
    execute format('select count(*) from %I where tenant_id <> %L', t, '11111111-1111-1111-1111-111111111111') into n;
    if n <> 0 then raise exception 'FAIL: shop A sees another shop''s rows in %', t; end if;
    execute format('select count(*) from %I', t) into n;
    if n = 0 then raise exception 'FAIL: shop A sees none of its own rows in %', t; end if;
  end loop;
  begin
    update traffic_daily set visitors = 999;
    raise exception 'FAIL: frata_app changed a rollup';
  exception when insufficient_privilege then null;
  end;
end $$;
commit;

-- 11b. Forged product ids, over two folds: shop E's first slice has 1,005 products (the first viewed 3 times); 1,000
-- keep their names and 5 views add to "other products". Its second slice adds 2 views to a named product (kept, never
-- reset) and views a new one (into "other products"). Another shop's rows are untouched; nothing counted is lost.
do $$
declare i integer; before integer := (select count(*) from product_daily where tenant_id <> '55555555-5555-5555-5555-555555555555');
  e uuid := '55555555-5555-5555-5555-555555555555'; others uuid := 'ffffffff-ffff-ffff-ffff-ffffffffffff';
begin
  perform ingest_events(e, 'forger', '{"d":"phone","e":[{"k":"view_item","pid":"eeeeeeee-0000-0000-0000-000000000000"},{"k":"view_item","pid":"eeeeeeee-0000-0000-0000-000000000000"},{"k":"view_item","pid":"eeeeeeee-0000-0000-0000-000000000000"}]}');
  for i in 1 .. 1004 loop
    perform ingest_events(e, 'forger', jsonb_build_object('e', jsonb_build_array(jsonb_build_object('k', 'view_item', 'pid', 'eeeeeeee-0000-0000-0000-' || lpad(i::text, 12, '0')))));
  end loop;
  update events set at = now() - interval '2 minutes' where tenant_id = e;
  update fold_state set through = now() - interval '3 minutes';
  perform analytics_fold();
  if (select count(*) from product_daily where tenant_id = e and product_id <> others) <> 1000 then
    raise exception 'FAIL: shop E names % products, not 1,000', (select count(*) from product_daily where tenant_id = e and product_id <> others); end if;
  if (select views from product_daily where tenant_id = e and product_id = others) <> 5 then raise exception 'FAIL: the 5 views past the cap are not in other products'; end if;
  if (select views from product_daily where tenant_id = e and product_id = 'eeeeeeee-0000-0000-0000-000000000000') <> 3 then raise exception 'FAIL: the cap dropped the most viewed product'; end if;
  -- The second slice: 2 more views of a named product, 1 of a new product.
  perform ingest_events(e, 'shopper', '{"d":"phone","e":[{"k":"view_item","pid":"eeeeeeee-0000-0000-0000-000000000001"},{"k":"view_item","pid":"eeeeeeee-0000-0000-0000-000000000001"},{"k":"view_item","pid":"eeeeeeee-1111-0000-0000-000000000000"}]}');
  update events set at = now() - interval '90 seconds' where tenant_id = e and visitor = (select visitor from analytics_visitor(e, 'shopper'));
  update fold_state set through = now() - interval '100 seconds';
  perform analytics_fold();
  if (select views from product_daily where tenant_id = e and product_id = 'eeeeeeee-0000-0000-0000-000000000001') not in (3) then
    raise exception 'FAIL: a named product''s views were reset by the cap (%, not 3)', (select views from product_daily where tenant_id = e and product_id = 'eeeeeeee-0000-0000-0000-000000000001'); end if;
  if (select views from product_daily where tenant_id = e and product_id = others) <> 6 then raise exception 'FAIL: a new product past the cap did not add to other products'; end if;
  if (select sum(views) from product_daily where tenant_id = e) <> 1010 then raise exception 'FAIL: % views counted, not 1,010 (1,007 then 3)', (select sum(views) from product_daily where tenant_id = e); end if;
  if (select count(*) from product_daily where tenant_id <> e) <> before then raise exception 'FAIL: shop E''s cap touched another shop''s products'; end if;
end $$;

-- 12. A fold across IST midnight: one event at 23:58 yesterday, one today; both days are folded and rebuilt.
truncate events;
do $$
declare midnight timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
  insert into events (tenant_id, day, at, visitor, kind, landing) values
    ('44444444-4444-4444-4444-444444444444', ((midnight - interval '2 minutes') at time zone 'Asia/Kolkata')::date, midnight - interval '2 minutes', '\x0d', 'page_view', true),
    ('44444444-4444-4444-4444-444444444444', (now() at time zone 'Asia/Kolkata')::date, now() - interval '2 minutes', '\x0d', 'page_view', true);
  update fold_state set through = midnight - interval '10 minutes';
  if analytics_fold() <> 2 then raise exception 'FAIL: a fold across midnight did not touch both days'; end if;
  if (select count(*) from traffic_daily where tenant_id = '44444444-4444-4444-4444-444444444444') <> 2 then raise exception 'FAIL: a fold across midnight did not rebuild both days'; end if;
end $$;

-- 13. Maintenance: raw events past 90 days go with their partition, yesterday's salt goes, rollups stay 2 years.
do $$
declare old date := (now() at time zone 'Asia/Kolkata')::date - 100;
begin
  execute format('create table ev.%I partition of public.events for values from (%L) to (%L)', 'events_' || to_char(old, 'YYYYMMDD'), old, old + 1);
  insert into visitor_salts values ((now() at time zone 'Asia/Kolkata')::date - 1, '\x01');
  insert into visitor_days (tenant_id, day, visitor, first_at, last_at) values ('11111111-1111-1111-1111-111111111111', old, '\x02', now(), now());
  insert into traffic_daily (tenant_id, day, visitors) values ('11111111-1111-1111-1111-111111111111', old, 5);
  if analytics_maintain() <> 1 then raise exception 'FAIL: maintenance did not drop the 100-day-old partition'; end if;
  if to_regclass('ev.events_' || to_char(old, 'YYYYMMDD')) is not null then raise exception 'FAIL: the old partition is still there'; end if;
  if exists (select 1 from visitor_salts where day < (now() at time zone 'Asia/Kolkata')::date) then raise exception 'FAIL: yesterday''s salt survived'; end if;
  if exists (select 1 from visitor_days where day = old) then raise exception 'FAIL: a 100-day-old visitor-day survived'; end if;
  if not exists (select 1 from traffic_daily where day = old) then raise exception 'FAIL: a 100-day-old rollup was dropped (they keep 2 years)'; end if;
  if analytics_maintain() <> 0 then raise exception 'FAIL: maintenance is not idempotent'; end if;
end $$;

-- 14. Speed (plan 2026-11-29-speed 0·3, 0·4): the reporter's rows go in through ingest_perf only, under the shop the
-- server set (Console) or the nil uuid (Admin, partners); another shop is refused; the app reads none of it and runs
-- neither the fold nor staff's read. The shop beacon's new numbers land in events with their deployment.
begin; set local role frata_app;
select ingest_perf('11111111-1111-1111-1111-111111111111', '{"s":"console","dep":"abc123","e":[{"r":"/console/orders","m":"nav","v":420},{"r":"/console/orders","m":"inp","v":64}]}');
select ingest_perf('00000000-0000-0000-0000-000000000000', '{"s":"admin","dep":"abc123","e":[{"r":"/admin","m":"nav","v":900}]}');
select ingest_perf('22222222-2222-2222-2222-222222222222', '{"s":"console","dep":"abc123","e":[{"r":"/console","m":"nav","v":3000}]}');
select ingest_events('11111111-1111-1111-1111-111111111111', 'perf-visitor', '{"d":"phone","dep":"abc123","e":[{"k":"web_vital","m":"ttfb","v":350,"p":"/products/[handle]"},{"k":"web_vital","m":"bag","v":80,"p":"/products/[handle]"}]}');
do $$
declare t text; part text := 'ev.perf_events_' || to_char((now() at time zone 'Asia/Kolkata')::date, 'YYYYMMDD');
  big jsonb := jsonb_build_object('s', 'console', 'e', (select jsonb_agg(jsonb_build_object('r', '/console', 'm', 'nav', 'v', 1)) from generate_series(1, 31)));
begin
  perform set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true);
  begin
    perform ingest_perf('22222222-2222-2222-2222-222222222222', '{"s":"console","e":[]}');
    raise exception 'FAIL: ingest_perf ran for shop B inside shop A''s transaction';
  exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  begin
    insert into perf_events (tenant_id, day, surface, route, metric, value) values ('22222222-2222-2222-2222-222222222222', (now() at time zone 'Asia/Kolkata')::date, 'console', '/console', 'nav', 1);
    raise exception 'FAIL: shop A wrote a perf row into shop B';
  exception when insufficient_privilege then null;
  end;
  perform ingest_perf('11111111-1111-1111-1111-111111111111', '{"s":"console","e":[]}');
  if current_setting('app.tenant_id', true) <> '11111111-1111-1111-1111-111111111111' then raise exception 'FAIL: ingest_perf changed the transaction''s shop'; end if;
  perform set_config('app.tenant_id', '', true);
  begin
    perform ingest_perf('11111111-1111-1111-1111-111111111111', big);
    raise exception 'FAIL: a report of 31 entries was accepted';
  exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if;
  end;
  begin
    perform ingest_perf('11111111-1111-1111-1111-111111111111', '{"s":"shop","e":[{"r":"/","m":"nav","v":1}]}');
    raise exception 'FAIL: a signed-in report claimed the shop surface';
  exception when check_violation then null;
  end;
  if coalesce(current_setting('app.tenant_id', true), '') <> '' then raise exception 'FAIL: ingest_perf left its shop set'; end if;
  foreach t in array array['public.perf_events', part, 'public.perf_hourly', 'public.perf_tenant_daily', 'public.perf_fold_state'] loop
    begin
      execute format('select count(*) from %s', t);
      raise exception 'FAIL: frata_app read %', t;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin perform perf_fold(); raise exception 'FAIL: frata_app ran the perf fold'; exception when insufficient_privilege then null; end;
  begin perform admin_perf(current_date, current_date); raise exception 'FAIL: frata_app ran admin_perf'; exception when insufficient_privilege then null; end;
end $$;
commit;
do $$ begin
  if (select count(*) from perf_events) <> 4 then raise exception 'FAIL: % perf rows, not 4', (select count(*) from perf_events); end if;
  if (select count(*) from perf_events where tenant_id = '00000000-0000-0000-0000-000000000000' and surface = 'admin') <> 1 then raise exception 'FAIL: Admin''s row is not under the nil shop'; end if;
  if (select string_agg(distinct deployment, ',') from events where kind = 'web_vital') <> 'abc123' then raise exception 'FAIL: the beacon''s vitals lost their deployment'; end if;
end $$;

-- 15. The fold (as pg_cron runs it): each row once, into IST hours across shops and into shop-days tenant first; the
-- nil shop never gets a shop-day; 24 hourly rows read back as the day they make.
update perf_events set at = at - interval '5 minutes';
update events set at = at - interval '5 minutes' where kind = 'web_vital';
update perf_fold_state set through = now() - interval '1 hour';
do $$
declare y date := (now() at time zone 'Asia/Kolkata')::date - 1; h integer; d jsonb; r jsonb; sum64 integer[];
begin
  if perf_fold() <> 6 then raise exception 'FAIL: the perf fold did not take its 6 rows'; end if;
  if perf_fold() <> 0 then raise exception 'FAIL: a second perf fold took rows again'; end if;
  if (select n from perf_hourly where route = '/console/orders' and metric = 'nav') <> 1 then raise exception 'FAIL: the orders nav hour'; end if;
  if (select buckets[perf_bucket(420) + 1] from perf_hourly where route = '/console/orders' and metric = 'nav') <> 1 then raise exception 'FAIL: 420 ms is not in its bucket'; end if;
  if (select (surface, deployment, n) from perf_hourly where route = '/products/[handle]' and metric = 'ttfb') is distinct from ('shop'::text, 'abc123'::text, 1) then raise exception 'FAIL: the shop''s TTFB hour'; end if;
  if exists (select 1 from perf_hourly where (select sum(x) from unnest(buckets) x) <> n) then raise exception 'FAIL: an hour whose buckets don''t add up to its count'; end if;
  if exists (select 1 from perf_tenant_daily where tenant_id = '00000000-0000-0000-0000-000000000000') then raise exception 'FAIL: the nil shop got a shop-day'; end if;
  if (select count(*) from perf_tenant_daily where tenant_id = '11111111-1111-1111-1111-111111111111') <> 4 then raise exception 'FAIL: shop A''s days (console nav, inp; shop ttfb, bag)'; end if;
  if (select n from perf_tenant_daily where tenant_id = '22222222-2222-2222-2222-222222222222' and metric = 'nav') <> 1 then raise exception 'FAIL: shop B''s day merged with shop A''s'; end if;
  -- Yesterday, one row in each IST hour (its own partition): staff's daily read is the 24 hours' sum, exactly. The
  -- watermark goes back to reach them, so the rows already folded leave first (as raw rows do at 14 days).
  delete from perf_events; delete from events where kind = 'web_vital';
  for h in 0 .. 23 loop
    insert into perf_events (tenant_id, day, at, surface, route, metric, value)
    values ('11111111-1111-1111-1111-111111111111', y, (y + make_interval(hours => h, mins => 10))::timestamp at time zone 'Asia/Kolkata', 'console', '/console/products', 'nav', 100 + h * 40);
  end loop;
  update perf_fold_state set through = (y::timestamp at time zone 'Asia/Kolkata') - interval '1 minute';
  if perf_fold() <> 24 then raise exception 'FAIL: yesterday''s 24 rows were not folded'; end if;
  if (select count(*) from perf_hourly where route = '/console/products') <> 24 then raise exception 'FAIL: 24 rows did not make 24 IST hours'; end if;
  select array_agg(s order by i) into sum64 from (select i, sum(buckets[i])::integer s from perf_hourly, generate_series(1, 64) i where route = '/console/products' group by i) q;
  d := admin_perf(y, y);
  r := (select x from jsonb_array_elements(d -> 'routes') x where x ->> 'route' = '/console/products');
  if (r ->> 'n')::integer <> 24 or r ->> 'at' <> to_char(y, 'YYYY-MM-DD') then raise exception 'FAIL: admin_perf''s day is %', r; end if;
  if (select array_agg(v::integer order by o) from jsonb_array_elements_text(r -> 'buckets') with ordinality as b(v, o)) <> sum64 then raise exception 'FAIL: the day''s buckets are not its hours'' sum'; end if;
  if jsonb_array_length((select jsonb_agg(x) from jsonb_array_elements(admin_perf(y, y, true) -> 'routes') x where x ->> 'route' = '/console/products')) <> 24 then raise exception 'FAIL: the hourly read is not 24 hours'; end if;
  if exists (select 1 from jsonb_array_elements(admin_perf(y - 1, (now() at time zone 'Asia/Kolkata')::date) -> 'shops') x where x ->> 'tenant_id' = '00000000-0000-0000-0000-000000000000') then raise exception 'FAIL: admin_perf names the nil shop'; end if;
end $$;

-- 16. As frata_admin: the one definer answers; no table is readable; the window is bounded.
begin; set local role frata_admin;
do $$
declare t text;
begin
  if jsonb_array_length(admin_perf((now() at time zone 'Asia/Kolkata')::date - 1, (now() at time zone 'Asia/Kolkata')::date) -> 'routes') < 5 then raise exception 'FAIL: frata_admin read no rollups'; end if;
  foreach t in array array['public.perf_events', 'public.perf_hourly', 'public.perf_tenant_daily', 'public.events', 'public.vitals_daily'] loop
    begin
      execute format('select count(*) from %s', t);
      raise exception 'FAIL: frata_admin read %', t;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin perform admin_perf(current_date - 93, current_date); raise exception 'FAIL: a 94-day window was read'; exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin perform admin_perf(current_date - 8, current_date, true); raise exception 'FAIL: 9 days of hours were read'; exception when raise_exception then if sqlerrm like 'FAIL:%' then raise; end if; end;
  begin perform perf_fold(); raise exception 'FAIL: frata_admin ran the perf fold'; exception when insufficient_privilege then null; end;
  begin perform ingest_perf('11111111-1111-1111-1111-111111111111', '{"s":"admin","e":[]}'); raise exception 'FAIL: frata_admin ran ingest_perf'; exception when insufficient_privilege then null; end;
end $$;
commit;

-- 17. Maintenance: raw perf rows go after 14 days with their partition; rollups stay 395 days.
do $$
declare today date := (now() at time zone 'Asia/Kolkata')::date; old date := (now() at time zone 'Asia/Kolkata')::date - 20;
begin
  execute format('create table ev.%I partition of public.perf_events for values from (%L) to (%L)', 'perf_events_' || to_char(old, 'YYYYMMDD'), old, old + 1);
  insert into perf_hourly (hour, surface, route, metric, n, buckets) values
    ((today - 400)::timestamp at time zone 'Asia/Kolkata', 'console', '/console', 'nav', 0, array_fill(0, array[64])),
    ((today - 300)::timestamp at time zone 'Asia/Kolkata', 'console', '/console', 'nav', 0, array_fill(0, array[64]));
  insert into perf_tenant_daily (tenant_id, day, surface, metric, n, buckets) values ('11111111-1111-1111-1111-111111111111', today - 400, 'console', 'nav', 0, array_fill(0, array[64]));
  if perf_maintain() <> 1 then raise exception 'FAIL: maintenance did not drop the 20-day-old perf partition'; end if;
  if to_regclass('ev.perf_events_' || to_char(old, 'YYYYMMDD')) is not null then raise exception 'FAIL: the old perf partition is still there'; end if;
  if to_regclass('ev.perf_events_' || to_char(today - 1, 'YYYYMMDD')) is null then raise exception 'FAIL: maintenance dropped yesterday''s perf partition'; end if;
  if exists (select 1 from perf_hourly where hour < (today - 395)::timestamp at time zone 'Asia/Kolkata') or exists (select 1 from perf_tenant_daily where day < today - 395) then
    raise exception 'FAIL: a rollup past 13 months survived'; end if;
  if not exists (select 1 from perf_hourly where hour = (today - 300)::timestamp at time zone 'Asia/Kolkata') then raise exception 'FAIL: a 300-day-old rollup was dropped'; end if;
  if perf_maintain() <> 0 then raise exception 'FAIL: perf maintenance is not idempotent'; end if;
end $$;

-- 18. One shop can't steer the shared numbers (security review of lane M, M1; 0008): 40 rows from one shop in one hour
-- add 25 to the cross-shop hour and all 40 to the shop's own day; Admin's 40 (the nil shop) all count.
do $$
declare today date := (now() at time zone 'Asia/Kolkata')::date; s uuid := '66666666-6666-6666-6666-666666666666';
begin
  delete from perf_events;
  insert into perf_events (tenant_id, day, at, surface, route, metric, value)
  select s, today, now() - interval '2 minutes' + g * interval '1 millisecond', 'console', '/console/cap', 'nav', 300 from generate_series(1, 40) g;
  insert into perf_events (tenant_id, day, at, surface, route, metric, value)
  select '00000000-0000-0000-0000-000000000000', today, now() - interval '2 minutes' + g * interval '1 millisecond', 'admin', '/admin/cap', 'nav', 300 from generate_series(1, 40) g;
  update perf_fold_state set through = now() - interval '3 minutes';
  if perf_fold() <> 80 then raise exception 'FAIL: the capped fold did not take its 80 rows'; end if;
  if (select sum(n) from perf_hourly where route = '/console/cap') <> 25 then raise exception 'FAIL: one shop added % rows to a shared hour, not 25', (select sum(n) from perf_hourly where route = '/console/cap'); end if;
  if (select n from perf_tenant_daily where tenant_id = s and metric = 'nav') <> 40 then raise exception 'FAIL: the shop''s own day lost rows to the cap'; end if;
  if (select sum(n) from perf_hourly where route = '/admin/cap') <> 40 then raise exception 'FAIL: Frrata''s own rows were capped'; end if;
end $$;

\echo 'analytics tenancy proof — all 20 checks passed'
