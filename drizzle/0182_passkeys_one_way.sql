ALTER TABLE "partner_stepups" ALTER COLUMN "passkey_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "partner_stepups" ADD COLUMN "staff_stepup_id" uuid;--> statement-breakpoint
ALTER TABLE "partner_stepups" ADD CONSTRAINT "partner_stepups_staff_stepup_id_staff_stepups_id_fk" FOREIGN KEY ("staff_stepup_id") REFERENCES "public"."staff_stepups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "partner_stepups_staff" ON "partner_stepups" USING btree ("staff_stepup_id");--> statement-breakpoint
ALTER TABLE "partner_stepups" ADD CONSTRAINT "partner_stepups_one_source" CHECK (num_nonnulls("partner_stepups"."passkey_id", "partner_stepups"."staff_stepup_id") = 1);