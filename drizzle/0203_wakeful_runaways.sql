CREATE TABLE "partner_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partner_id" uuid NOT NULL,
	"partner_member_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"tenant_id" uuid,
	"client" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"href" text,
	"dedupe" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	"mail_sent_at" timestamp with time zone,
	"mail_tries" smallint DEFAULT 0 NOT NULL,
	"mail_failed_at" timestamp with time zone,
	"mail_error" text,
	CONSTRAINT "partner_notices_kind" CHECK ("partner_notices"."kind" in ('approved','declined','ended','assigned','budget_raised')),
	CONSTRAINT "partner_notices_client" CHECK (char_length("partner_notices"."client") between 1 and 80),
	CONSTRAINT "partner_notices_detail" CHECK (char_length("partner_notices"."detail") <= 160),
	CONSTRAINT "partner_notices_href" CHECK ("partner_notices"."href" is null or "partner_notices"."href" ~ '^/partner/[a-z0-9/_-]*$'),
	CONSTRAINT "partner_notices_mail_error" CHECK ("partner_notices"."mail_error" is null or length("partner_notices"."mail_error") <= 40)
);
--> statement-breakpoint
ALTER TABLE "partner_notices" ADD CONSTRAINT "partner_notices_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_notices" ADD CONSTRAINT "partner_notices_partner_member_id_partner_members_id_fk" FOREIGN KEY ("partner_member_id") REFERENCES "public"."partner_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "partner_notices_dedupe" ON "partner_notices" USING btree ("dedupe");--> statement-breakpoint
CREATE INDEX "partner_notices_member" ON "partner_notices" USING btree ("partner_member_id","created_at");--> statement-breakpoint
CREATE INDEX "partner_notices_unread" ON "partner_notices" USING btree ("partner_member_id") WHERE "partner_notices"."read_at" is null;--> statement-breakpoint
CREATE INDEX "partner_notices_mail_due" ON "partner_notices" USING btree ("created_at") WHERE "partner_notices"."mail_sent_at" is null and "partner_notices"."mail_failed_at" is null;