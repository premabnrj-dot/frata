CREATE TABLE "speed_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"ok" boolean NOT NULL,
	"why" text,
	"data" jsonb,
	CONSTRAINT "speed_snapshots_source" CHECK ("speed_snapshots"."source" in ('database', 'vercel', 'probe')),
	CONSTRAINT "speed_snapshots_why" CHECK ("speed_snapshots"."why" is null or length("speed_snapshots"."why") <= 40)
);
--> statement-breakpoint
CREATE INDEX "speed_snapshots_recent" ON "speed_snapshots" USING btree ("source","at");--> statement-breakpoint
-- Access in the same migration (CLAUDE.md; plan 2026-11-29-speed 0·7, tenancy review M5): a platform table of Admin ›
-- Speed's hourly snapshots, no tenant. frata_admin reads, writes and prunes it (the infra cron through
-- src/lib/admin/speed.ts); frata_app, frata_builder and the API roles hold nothing.
revoke all on speed_snapshots from public, anon, authenticated, service_role, frata_app, frata_builder;
--> statement-breakpoint
alter table speed_snapshots enable row level security;
--> statement-breakpoint
grant select, insert, delete on speed_snapshots to frata_admin;
--> statement-breakpoint
create policy admin_speed on speed_snapshots for all to frata_admin using (true) with check (true);
