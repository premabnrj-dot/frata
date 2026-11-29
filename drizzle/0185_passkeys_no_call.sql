ALTER TABLE "staff_notices" DROP CONSTRAINT "staff_notices_kind";--> statement-breakpoint
ALTER TABLE "partner_passkey_requests" ALTER COLUMN "code_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_enrolment_requests" ALTER COLUMN "code_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "partner_passkey_requests" ADD COLUMN "allowed_by" uuid;--> statement-breakpoint
ALTER TABLE "partner_passkey_requests" ADD COLUMN "allowed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "partner_passkey_requests" ADD COLUMN "self_ok" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "partner_passkey_requests" ADD COLUMN "ended_reason" text;--> statement-breakpoint
ALTER TABLE "staff_enrolment_requests" ADD COLUMN "allowed_by" uuid;--> statement-breakpoint
ALTER TABLE "staff_enrolment_requests" ADD COLUMN "allowed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "staff_enrolment_requests" ADD COLUMN "declined_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "staff_enrolment_requests" ADD COLUMN "ended_reason" text;--> statement-breakpoint
ALTER TABLE "staff_enrolment_requests" ADD CONSTRAINT "staff_enrolment_requests_allowed_by_platform_staff_user_id_fk" FOREIGN KEY ("allowed_by") REFERENCES "public"."platform_staff"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_passkey_requests" ADD CONSTRAINT "partner_passkey_requests_ended" CHECK ("partner_passkey_requests"."ended_reason" is null or "partner_passkey_requests"."ended_reason" in ('stopped','twice','checked','release'));--> statement-breakpoint
ALTER TABLE "staff_enrolment_requests" ADD CONSTRAINT "staff_enrolment_requests_ended" CHECK ("staff_enrolment_requests"."ended_reason" is null or "staff_enrolment_requests"."ended_reason" in ('stopped','twice','checked','release'));--> statement-breakpoint
ALTER TABLE "staff_notices" ADD CONSTRAINT "staff_notices_kind" CHECK ("staff_notices"."kind" in ('staff_added','staff_removed','request_approved','passkey_added','passkey_removed','partner_passkey_added','partner_passkey_removed','partner_request_made','partner_request_approved','partner_role_changed','passkeys_off','passkeys_on','store_invite','store_partner_invite','passkey_request_closed'));