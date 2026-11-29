ALTER TABLE "brand_proposals" DROP CONSTRAINT "brand_proposals_kind";--> statement-breakpoint
ALTER TABLE "checkout_design" DROP CONSTRAINT "checkout_design_trust";--> statement-breakpoint
ALTER TABLE "shop_settings" ADD COLUMN "refund_days_min" smallint DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "shop_settings" ADD COLUMN "refund_days_max" smallint DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "checkout_design" ADD COLUMN "site_links" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "checkout_design" ADD COLUMN "placed_photo" uuid;--> statement-breakpoint
ALTER TABLE "checkout_design" ADD COLUMN "site_links_approved" jsonb;--> statement-breakpoint
ALTER TABLE "shop_settings" ADD CONSTRAINT "shop_settings_refund_days" CHECK (1 <= "shop_settings"."refund_days_min" and "shop_settings"."refund_days_min" <= "shop_settings"."refund_days_max" and "shop_settings"."refund_days_max" <= 30);--> statement-breakpoint
ALTER TABLE "brand_proposals" ADD CONSTRAINT "brand_proposals_kind" CHECK ("brand_proposals"."kind" in ('brand','checkout','menus'));--> statement-breakpoint
ALTER TABLE "checkout_design" ADD CONSTRAINT "checkout_design_links_approved" CHECK ("checkout_design"."site_links_approved" is null or (jsonb_typeof("checkout_design"."site_links_approved") = 'object' and octet_length("checkout_design"."site_links_approved"::text) <= 4096));--> statement-breakpoint
ALTER TABLE "checkout_design" ADD CONSTRAINT "checkout_design_trust" CHECK (cardinality("checkout_design"."trust") <= 4 and "checkout_design"."trust" <@ array['delivery','returns','cod','secure','gst','freeship']::text[] and array_position("checkout_design"."trust", null) is null);--> statement-breakpoint
-- =============================================================================
-- S5a·1 — ACCESS (plan docs/plans/2026-11-29-s5a-policies-and-checkout.md § S5a·1; tenancy review 2026-11-29). Hand-written
-- below the generated columns, as 0161 is.
--
-- shop_settings.refund_days_min/max (the store's promise of when it sends a refund): frata_app needs no grant (its
--   update on shop_settings is table-wide, 0008); frata_admin reads them under 0008's table read (public facts the
--   policy states); frata_builder reads them by name (its preview words the returns block, the trust line and the policy).
-- checkout_design.site_links, placed_photo, site_links_approved: frata_app updates them by name (0161 names columns);
--   frata_builder reads them by name (labels and store paths the live pages already show). frata_admin: none, as 0161.
--   site_links_approved has one writer in code (pinMenus, S5a·8): Postgres can't hold that, a gate line does.
-- brand_proposals.kind gains 'menus' (generated above). app_brand_notice points a menus change at Brand › Checkout, as
--   a checkout change; same signature, so its grants stay.
-- =============================================================================
grant select (refund_days_min, refund_days_max) on shop_settings to frata_builder;
--> statement-breakpoint
grant update (site_links, placed_photo, site_links_approved) on checkout_design to frata_app;
--> statement-breakpoint
grant select (site_links, placed_photo, site_links_approved) on checkout_design to frata_builder;
--> statement-breakpoint
-- 0161's, with a menus change pointed at the Checkout tab. Same signature: its grants stay.
create or replace function app_brand_notice(p_proposal uuid) returns uuid
  language plpgsql volatile security definer set search_path = '' as $$
declare t uuid := public.app_current_tenant(); p record;
begin
  if t is null or p_proposal is null then return null; end if;
  select bp.id, bp.proposed_by, bp.kind into p from public.brand_proposals bp where bp.tenant_id = t and bp.id = p_proposal and bp.decided_at is null;
  if p.id is null then return null; end if;
  if exists (select 1 from public.notices n where n.tenant_id = t and n.source_kind = 'brand' and n.source_id = p.id) then return null; end if;
  return public.notice_write(t, 'needs_you', 'brand', p.id, null, null, case when p.kind in ('checkout', 'menus') then '/console/brand/checkout' else '/console/brand' end, false, true, null, p.proposed_by);
end $$;
--> statement-breakpoint
revoke all on function app_brand_notice(uuid) from public, anon, authenticated, service_role, frata_admin, frata_builder;
--> statement-breakpoint
grant execute on function app_brand_notice(uuid) to frata_app;
