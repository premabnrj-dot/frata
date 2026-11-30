-- =============================================================================
-- ADMIN › SPEED's database figures (plan docs/plans/2026-11-29-speed.md SP·0 0·7; architecture review M4, tenancy review
-- M5, security review L4). Hand-written. admin_db_health() (drizzle/0091) EXTENDED, never a second definer: the same
-- fencing (security definer, empty search_path, EXECUTE to frata_admin only), the same aggregates, and three more:
--   - statements: the app roles' (frata_app, frata_admin, frata_builder, frata_studio_cron) top 25 statement shapes by
--     total time, top-level and plannable only (select/insert/update/delete/with: Postgres has already put $n for their
--     constants; utility statements keep their literals, so they never come back), quoted strings and numbers stripped
--     again, cut at 300 characters; with queryid, calls, total/mean/max time and rows, so the hourly snapshot
--     (speed_snapshots, drizzle/0197) can give the hour's deltas;
--   - statements_reset: when pg_stat_statements last reset (a reset makes every counter start again);
--   - connections: counted by role (the app roles by name, every other 'other') and by state: open, busy (active),
--     idle, idle_tx (idle in transaction). Never a session's query, client_addr or application_name;
--   - index_hit beside cache_hit (heap and index blocks found in memory).
-- Every key 0091 returned stays as it was (Admin › Infrastructure reads them).
-- =============================================================================
create or replace function admin_db_health() returns jsonb
language plpgsql security definer set search_path = '' stable as $$
declare
  pss regclass := coalesce(to_regclass('extensions.pg_stat_statements'), to_regclass('public.pg_stat_statements'));
  pssi regclass := coalesce(to_regclass('extensions.pg_stat_statements_info'), to_regclass('public.pg_stat_statements_info'));
  shapes jsonb := '[]'::jsonb;
  statements jsonb := '[]'::jsonb;
  reset timestamptz;
begin
  if pss is not null then
    execute format($q$
      select coalesce(jsonb_agg(s order by s.total_ms desc), '[]'::jsonb) from (
        select left(regexp_replace(regexp_replace(regexp_replace(p.query, '''(?:[^'']|'''')*''', '?', 'g'), '\m\d+(\.\d+)?\M', '?', 'g'), '\s+', ' ', 'g'), 80) as shape,
               p.calls::bigint as calls, round(p.mean_exec_time::numeric, 2) as mean_ms, round(p.total_exec_time::numeric) as total_ms
        from %s p
        join pg_catalog.pg_roles r on r.oid = p.userid
        where r.rolname in ('frata_app', 'frata_admin') and p.toplevel
          and p.dbid = (select oid from pg_catalog.pg_database where datname = pg_catalog.current_database())
          and p.query ~* '^\s*(select|insert|update|delete|with)\M'
        order by p.total_exec_time desc limit 5) s
    $q$, pss) into shapes;
    execute format($q$
      select coalesce(jsonb_agg(s order by s.total_ms desc), '[]'::jsonb) from (
        select p.queryid::text as id, r.rolname as role,
               left(regexp_replace(regexp_replace(regexp_replace(p.query, '''(?:[^'']|'''')*''', '?', 'g'), '\m\d+(\.\d+)?\M', '?', 'g'), '\s+', ' ', 'g'), 300) as text,
               p.calls::bigint as calls, round(p.total_exec_time::numeric, 2) as total_ms, round(p.mean_exec_time::numeric, 2) as mean_ms,
               round(p.max_exec_time::numeric, 2) as max_ms, p.rows::bigint as rows
        from %s p
        join pg_catalog.pg_roles r on r.oid = p.userid
        where r.rolname in ('frata_app', 'frata_admin', 'frata_builder', 'frata_studio_cron') and p.toplevel
          and p.dbid = (select oid from pg_catalog.pg_database where datname = pg_catalog.current_database())
          and p.query ~* '^\s*(select|insert|update|delete|with)\M'
        order by p.total_exec_time desc limit 25) s
    $q$, pss) into statements;
  end if;
  if pssi is not null then execute format('select stats_reset from %s', pssi) into reset; end if;
  return jsonb_build_object(
    'db_bytes', pg_catalog.pg_database_size(pg_catalog.current_database()),
    'max_connections', pg_catalog.current_setting('max_connections')::int,
    'cache_hit', (select round(100.0 * sum(blks_hit) / nullif(sum(blks_hit) + sum(blks_read), 0), 2) from pg_catalog.pg_stat_database where datname = pg_catalog.current_database()),
    'index_hit', (select round(100.0 * sum(idx_blks_hit) / nullif(sum(idx_blks_hit) + sum(idx_blks_read), 0), 2) from pg_catalog.pg_statio_user_tables),
    'connections', (select coalesce(jsonb_agg(c), '[]'::jsonb) from (
        select case when a.usename in ('frata_app', 'frata_admin', 'frata_builder', 'frata_studio_cron') then a.usename else 'other' end as role,
               count(*)::int as open, count(*) filter (where a.state = 'active')::int as busy,
               count(*) filter (where a.state = 'idle')::int as idle,
               count(*) filter (where a.state in ('idle in transaction', 'idle in transaction (aborted)'))::int as idle_tx
        from pg_catalog.pg_stat_activity a where a.datname = pg_catalog.current_database() and a.backend_type = 'client backend'
        group by 1 order by 1) c),
    'outbox_waiting', (select count(*)::int from public.outbox where sent_at is null and dead_at is null),
    'outbox_oldest_s', (select extract(epoch from now() - min(created_at))::int from public.outbox where sent_at is null and dead_at is null),
    'outbox_dead_today', (select count(*)::int from public.outbox where dead_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'),
    'webhooks_waiting', (select count(*)::int from public.webhook_events where processed_at is null),
    'tables', (select coalesce(jsonb_agg(t), '[]'::jsonb) from (
        select c.relname as name, greatest(c.reltuples, 0)::bigint as rows, pg_catalog.pg_total_relation_size(c.oid) as bytes
        from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p') order by 3 desc limit 5) t),
    'queries', shapes,
    'statements', statements,
    'statements_reset', reset);
end $$;
--> statement-breakpoint
revoke execute on function admin_db_health() from public, anon, authenticated, service_role, frata_app, frata_builder, frata_studio_cron;
--> statement-breakpoint
grant execute on function admin_db_health() to frata_admin;
