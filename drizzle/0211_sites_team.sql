-- Custom SQL migration file, put your code below! --
-- ═══ V2a · frrata-sites' real team (owner, 2026-12-04) ═══════════════════════════════════════════════════════════════
-- 0209 was applied with two placeholders (owner, 2026-12-03: "apply now with placeholders"): the team slug in
-- app_sites_team_slug() and the `sites` row's team id. This puts the real ones in. The slug function keeps its revokes
-- (create or replace keeps grants); the URL CHECK is dropped and re-added so existing rows are re-checked against the new
-- slug (changing an immutable function re-checks nothing). src/domains/sites/team.ts holds the same slug (gate.test.ts).
create or replace function app_sites_team_slug() returns text
  language sql immutable set search_path = '' as $$ select 'frrata-sites'::text $$;--> statement-breakpoint
update host_teams set slug = 'frrata-sites', external_id = 'team_UX6jhs3fgQllUYDB5zss13eE'
 where role = 'sites' and external_id = 'team_CONFIRMAT10';--> statement-breakpoint
alter table site_deployments drop constraint site_deployments_url;--> statement-breakpoint
alter table site_deployments add constraint site_deployments_url check (url is null or public.app_site_url_ok(url));
