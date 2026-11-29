CREATE TABLE "past_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"source" text NOT NULL,
	"order_name" text NOT NULL,
	"phone" text NOT NULL,
	"placed_at" timestamp with time zone NOT NULL,
	"cod" boolean NOT NULL,
	"outcome" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "past_orders_tenant_id" UNIQUE("tenant_id","id"),
	CONSTRAINT "past_orders_source" CHECK ("past_orders"."source" in ('shopify', 'woocommerce')),
	CONSTRAINT "past_orders_phone" CHECK ("past_orders"."phone" ~ '^[6-9][0-9]{9}$'),
	CONSTRAINT "past_orders_name_size" CHECK (length("past_orders"."order_name") between 1 and 40),
	CONSTRAINT "past_orders_outcome" CHECK ("past_orders"."outcome" in ('delivered', 'cancelled', 'refunded', 'open', 'came_back'))
);
--> statement-breakpoint
ALTER TABLE "import_jobs" DROP CONSTRAINT "import_jobs_counts";--> statement-breakpoint
ALTER TABLE "shop_customers" ADD COLUMN "import_job_id" uuid;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD COLUMN "kind" text DEFAULT 'products' NOT NULL;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD COLUMN "run_id" uuid;--> statement-breakpoint
ALTER TABLE "past_orders" ADD CONSTRAINT "past_orders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "past_orders" ADD CONSTRAINT "past_orders_job_fk" FOREIGN KEY ("tenant_id","job_id") REFERENCES "public"."import_jobs"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "past_orders_name" ON "past_orders" USING btree ("tenant_id","source","order_name");--> statement-breakpoint
CREATE INDEX "past_orders_job" ON "past_orders" USING btree ("tenant_id","job_id");--> statement-breakpoint
CREATE INDEX "past_orders_old" ON "past_orders" USING btree ("placed_at");--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_kind" CHECK ("import_jobs"."kind" in ('products', 'customers', 'past_orders'));--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_counts" CHECK ("import_jobs"."planned" between 0 and (case when "import_jobs"."kind" = 'products' then 600 else 100000 end) and "import_jobs"."added" >= 0 and "import_jobs"."left_out" >= 0 and "import_jobs"."in_shop" >= 0);--> statement-breakpoint
-- ═══ ACCESS (hand-written; Bring your store SI·1, plan docs/plans/2026-11-29-store-import.md tasks 1, 3, 5; tenancy and security
-- reviews 2026-11-29). frata_app reads and writes past orders as the shop (one tenant_rows policy); no other role holds anything.
-- The run groups a store import's jobs (a composite self-FK: never another shop's job). An imported customer may be deleted by
-- its import's Undo only while nothing else has touched it (a restrictive policy). The daily erase finds shops with past orders
-- older than two years through an ids-only definer. ═══
--> statement-breakpoint
alter table import_jobs add constraint import_jobs_run_fk foreign key (tenant_id, run_id) references import_jobs (tenant_id, id) on delete restrict;
--> statement-breakpoint
create index past_orders_phone on past_orders (tenant_id, phone, placed_at) include (outcome);
--> statement-breakpoint
alter table shop_customers add constraint shop_customers_import_fk foreign key (tenant_id, import_job_id) references import_jobs (tenant_id, id) on delete set null (import_job_id);
--> statement-breakpoint
revoke all on past_orders from public, anon, authenticated, service_role, frata_admin, frata_builder;
--> statement-breakpoint
alter table past_orders enable row level security;
--> statement-breakpoint
grant select, insert, delete on past_orders to frata_app;
--> statement-breakpoint
create policy tenant_rows on past_orders for all to frata_app using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
--> statement-breakpoint
grant delete on shop_customers to frata_app;
--> statement-breakpoint
create policy import_undo_only on shop_customers as restrictive for delete to frata_app using (tenant_id = app_current_tenant() and
  source = 'import' and import_job_id is not null and pairwise is null
  and not exists (select 1 from orders o where o.tenant_id = shop_customers.tenant_id and o.customer_id = shop_customers.id)
  and not exists (select 1 from customer_sessions s where s.tenant_id = shop_customers.tenant_id and s.customer_id = shop_customers.id)
  and not exists (select 1 from customer_consents c where c.tenant_id = shop_customers.tenant_id and c.customer_id = shop_customers.id));
--> statement-breakpoint
create or replace function app_shops_with_old_past_orders(p_before timestamptz) returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct p.tenant_id from public.past_orders p where p.placed_at < p_before
$$;
--> statement-breakpoint
revoke all on function app_shops_with_old_past_orders(timestamptz) from public, anon, authenticated, service_role, frata_admin, frata_builder;
--> statement-breakpoint
grant execute on function app_shops_with_old_past_orders(timestamptz) to frata_app;
