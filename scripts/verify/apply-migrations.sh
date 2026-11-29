#!/usr/bin/env bash
# Applies every drizzle/*.sql migration to a THROWAWAY Postgres, after creating
# what Supabase provides and a plain Postgres does not (the API roles, auth.users
# as far as the definer functions read it: app_session_live, drizzle/0192, reads the ban, delete and anonymous marks). Used by tenancy.sh and e2e/stack.mjs.
#   ADMIN_URL=postgres://postgres@localhost:5432/frata_proof scripts/verify/apply-migrations.sh
# FROM=0019 applies only migrations from that number on; UNTIL=0018 stops after that one (backfill tests).
set -euo pipefail
: "${ADMIN_URL:?set ADMIN_URL to a superuser URL of a throwaway database}"
cd "$(dirname "$0")/../.."
if [ -z "${FROM:-}" ]; then
psql "$ADMIN_URL" -q -v ON_ERROR_STOP=1 -c "do \$\$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end \$\$;"
# As on Supabase: every new table and function in public is granted to service_role unless a migration revokes it.
psql "$ADMIN_URL" -q -v ON_ERROR_STOP=1 -c "alter default privileges in schema public grant all on tables to service_role;
  alter default privileges in schema public grant all on functions to service_role;"
psql "$ADMIN_URL" -q -v ON_ERROR_STOP=1 -c "create schema if not exists auth;
  create table if not exists auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, last_sign_in_at timestamptz);
  create table if not exists auth.sessions (id uuid not null, user_id uuid not null, not_after timestamptz);
  alter table auth.users add column if not exists banned_until timestamptz, add column if not exists deleted_at timestamptz,
    add column if not exists is_anonymous boolean not null default false;"
fi
for f in drizzle/*.sql; do
  n=$(basename "$f" | cut -c1-4)
  if [ -n "${FROM:-}" ] && [ "$n" \< "$FROM" ]; then continue; fi
  if [ -n "${UNTIL:-}" ] && [ "$n" \> "$UNTIL" ]; then continue; fi
  sed 's/--> statement-breakpoint//' "$f" | psql "$ADMIN_URL" -q -v ON_ERROR_STOP=1; done
