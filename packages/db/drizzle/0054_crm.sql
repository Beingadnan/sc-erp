CREATE TABLE "inquiry_followups" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"inquiry_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"outcome" text NOT NULL,
	"next_follow_up_on" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inquiry_followups_kind_chk" CHECK ("inquiry_followups"."kind" in ('call', 'visit', 'message', 'note')),
	CONSTRAINT "inquiry_followups_outcome_chk" CHECK (char_length("inquiry_followups"."outcome") between 2 and 1000)
);
--> statement-breakpoint
ALTER TABLE "admission_inquiries" ADD COLUMN "assigned_to" uuid;--> statement-breakpoint
ALTER TABLE "admission_inquiries" ADD COLUMN "interest" text DEFAULT 'warm' NOT NULL;--> statement-breakpoint
ALTER TABLE "admission_inquiries" ADD COLUMN "next_follow_up_on" date;--> statement-breakpoint
ALTER TABLE "admission_inquiries" ADD COLUMN "lost_reason" text;--> statement-breakpoint
ALTER TABLE "inquiry_followups" ADD CONSTRAINT "inquiry_followups_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiry_followups" ADD CONSTRAINT "inquiry_followups_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiry_followups" ADD CONSTRAINT "inquiry_followups_inquiry_fk" FOREIGN KEY ("tenant_id","inquiry_id") REFERENCES "public"."admission_inquiries"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inquiry_followups_inquiry_idx" ON "inquiry_followups" USING btree ("tenant_id","inquiry_id","created_at");--> statement-breakpoint
ALTER TABLE "admission_inquiries" ADD CONSTRAINT "admission_inquiries_assignee_fk" FOREIGN KEY ("tenant_id","assigned_to") REFERENCES "public"."tenant_memberships"("tenant_id","id") ON DELETE SET NULL ("assigned_to") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admission_inquiries_follow_idx" ON "admission_inquiries" USING btree ("tenant_id","next_follow_up_on");--> statement-breakpoint
ALTER TABLE "admission_inquiries" ADD CONSTRAINT "admission_inquiries_interest_chk" CHECK ("admission_inquiries"."interest" in ('hot', 'warm', 'cold'));--> statement-breakpoint
ALTER TABLE "admission_inquiries" ADD CONSTRAINT "admission_inquiries_lost_chk" CHECK ("admission_inquiries"."lost_reason" is null or "admission_inquiries"."lost_reason" in ('joined_other_school', 'fees', 'distance', 'no_seat', 'not_reachable', 'not_interested', 'admitted', 'other'));