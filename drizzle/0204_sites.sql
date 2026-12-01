CREATE TABLE "host_teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"external_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_teams_role" CHECK ("host_teams"."role" in ('console','sites','fleet','staging')),
	CONSTRAINT "host_teams_external_shape" CHECK ("host_teams"."external_id" ~ '^team_[A-Za-z0-9]{1,64}$'),
	CONSTRAINT "host_teams_slug_shape" CHECK ("host_teams"."slug" ~ '^[a-z0-9][a-z0-9-]{0,62}$')
);
--> statement-breakpoint
CREATE TABLE "site_deployments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"session_id" uuid,
	"cause" text NOT NULL,
	"branch" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"commit_sha" text,
	"pushed_at" timestamp with time zone,
	"source_deployment_id" bigint,
	"host_deployment_id" text,
	"url" text,
	"building_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"failed_code" text,
	"canceled_at" timestamp with time zone,
	"checks_passed" boolean,
	"checks" jsonb,
	"checks_version" integer,
	"checked_at" timestamp with time zone,
	CONSTRAINT "site_deployments_scope" UNIQUE("tenant_id","site_id","id"),
	CONSTRAINT "site_deployments_cause" CHECK ("site_deployments"."cause" in ('agent','person','patch','rollback')),
	CONSTRAINT "site_deployments_branch" CHECK ("site_deployments"."branch" ~ '^studio/[a-z0-9-]{1,64}$'),
	CONSTRAINT "site_deployments_sha" CHECK ("site_deployments"."commit_sha" is null or "site_deployments"."commit_sha" ~ '^[0-9a-f]{40}$'),
	CONSTRAINT "site_deployments_pushed" CHECK (("site_deployments"."commit_sha" is null) = ("site_deployments"."pushed_at" is null)),
	CONSTRAINT "site_deployments_source_positive" CHECK ("site_deployments"."source_deployment_id" is null or "site_deployments"."source_deployment_id" > 0),
	CONSTRAINT "site_deployments_host_shape" CHECK ("site_deployments"."host_deployment_id" is null or "site_deployments"."host_deployment_id" ~ '^dpl_[A-Za-z0-9]{1,64}$'),
	CONSTRAINT "site_deployments_url" CHECK ("site_deployments"."url" is null or "site_deployments"."url" ~ '^https://[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?\.(vercel\.app|frratapreview\.online)$'),
	CONSTRAINT "site_deployments_one_end" CHECK (num_nonnulls("site_deployments"."ready_at", "site_deployments"."failed_at", "site_deployments"."canceled_at") <= 1),
	CONSTRAINT "site_deployments_failed" CHECK (("site_deployments"."failed_at" is null) = ("site_deployments"."failed_code" is null)),
	CONSTRAINT "site_deployments_failed_code" CHECK ("site_deployments"."failed_code" is null or "site_deployments"."failed_code" ~ '^[a-z_]{1,40}$'),
	CONSTRAINT "site_deployments_checked" CHECK (("site_deployments"."checked_at" is null) = ("site_deployments"."checks_passed" is null) and ("site_deployments"."checked_at" is null) = ("site_deployments"."checks_version" is null)
    and ("site_deployments"."checked_at" is null or "site_deployments"."ready_at" is not null) and ("site_deployments"."checks" is null or "site_deployments"."checked_at" is not null)),
	CONSTRAINT "site_deployments_checks_size" CHECK ("site_deployments"."checks" is null or octet_length("site_deployments"."checks"::text) <= 65536)
);
--> statement-breakpoint
CREATE TABLE "site_selections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"deployment_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"by" uuid,
	CONSTRAINT "site_selections_kind" CHECK ("site_selections"."kind" in ('preview','live'))
);
--> statement-breakpoint
CREATE TABLE "sites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"host_team_id" uuid NOT NULL,
	"repository_id" bigint,
	"host_project_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"built_by_partner_id" uuid,
	"closed_at" timestamp with time zone,
	CONSTRAINT "sites_scope" UNIQUE("tenant_id","id"),
	CONSTRAINT "sites_repository_positive" CHECK ("sites"."repository_id" is null or "sites"."repository_id" > 0),
	CONSTRAINT "sites_host_project_shape" CHECK ("sites"."host_project_id" is null or "sites"."host_project_id" ~ '^prj_[A-Za-z0-9]{1,64}$'),
	CONSTRAINT "sites_registered_together" CHECK (("sites"."repository_id" is null) = ("sites"."host_project_id" is null))
);
--> statement-breakpoint
ALTER TABLE "studio_sessions" ADD CONSTRAINT "studio_sessions_tenant_scope" UNIQUE("tenant_id","id");--> statement-breakpoint
ALTER TABLE "site_deployments" ADD CONSTRAINT "site_deployments_site" FOREIGN KEY ("tenant_id","site_id") REFERENCES "public"."sites"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_deployments" ADD CONSTRAINT "site_deployments_session" FOREIGN KEY ("tenant_id","session_id") REFERENCES "public"."studio_sessions"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_selections" ADD CONSTRAINT "site_selections_deployment" FOREIGN KEY ("tenant_id","site_id","deployment_id") REFERENCES "public"."site_deployments"("tenant_id","site_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_host_team_id_host_teams_id_fk" FOREIGN KEY ("host_team_id") REFERENCES "public"."host_teams"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_built_by_partner_id_partners_id_fk" FOREIGN KEY ("built_by_partner_id") REFERENCES "public"."partners"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "host_teams_slug" ON "host_teams" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "host_teams_external" ON "host_teams" USING btree ("external_id");--> statement-breakpoint
CREATE UNIQUE INDEX "host_teams_one_console" ON "host_teams" USING btree ("role") WHERE "host_teams"."role" = 'console';--> statement-breakpoint
CREATE INDEX "site_deployments_latest" ON "site_deployments" USING btree ("tenant_id","site_id","created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE UNIQUE INDEX "site_deployments_one_in_flight" ON "site_deployments" USING btree ("site_id") WHERE "site_deployments"."building_at" is null and "site_deployments"."ready_at" is null and "site_deployments"."failed_at" is null and "site_deployments"."canceled_at" is null;--> statement-breakpoint
CREATE INDEX "site_deployments_commit" ON "site_deployments" USING btree ("site_id","commit_sha") WHERE "site_deployments"."commit_sha" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "site_deployments_source" ON "site_deployments" USING btree ("source_deployment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "site_deployments_host" ON "site_deployments" USING btree ("host_deployment_id");--> statement-breakpoint
CREATE INDEX "site_deployments_unfinished" ON "site_deployments" USING btree ("building_at") WHERE "site_deployments"."building_at" is not null and "site_deployments"."ready_at" is null and "site_deployments"."failed_at" is null and "site_deployments"."canceled_at" is null;--> statement-breakpoint
CREATE INDEX "site_selections_latest" ON "site_selections" USING btree ("tenant_id","site_id","kind","at" DESC NULLS FIRST);--> statement-breakpoint
CREATE UNIQUE INDEX "sites_one_open" ON "sites" USING btree ("tenant_id") WHERE "sites"."closed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "sites_repository" ON "sites" USING btree ("repository_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sites_host_project" ON "sites" USING btree ("host_project_id");