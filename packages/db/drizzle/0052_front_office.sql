CREATE TABLE "complaints" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"source" text NOT NULL,
	"from_name" text NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"student_id" uuid,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"assigned_to" uuid,
	"resolution" text DEFAULT '' NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "complaints_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "complaints_number_uq" UNIQUE("tenant_id","campus_id","number"),
	CONSTRAINT "complaints_source_chk" CHECK ("complaints"."source" in ('desk', 'parent')),
	CONSTRAINT "complaints_from_chk" CHECK (char_length("complaints"."from_name") between 2 and 80),
	CONSTRAINT "complaints_phone_chk" CHECK ("complaints"."phone" ~ '^([0-9]{10})?$'),
	CONSTRAINT "complaints_category_chk" CHECK ("complaints"."category" in ('academics', 'fees', 'transport', 'facilities', 'staff', 'safety', 'other')),
	CONSTRAINT "complaints_desc_chk" CHECK (char_length("complaints"."description") between 10 and 2000),
	CONSTRAINT "complaints_status_chk" CHECK ("complaints"."status" in ('open', 'in_progress', 'resolved')),
	CONSTRAINT "complaints_resolution_chk" CHECK (char_length("complaints"."resolution") <= 1000),
	CONSTRAINT "complaints_resolved_chk" CHECK (("complaints"."status" = 'resolved') = ("complaints"."resolved_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "desk_logs" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"on_date" date NOT NULL,
	"party" text NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"subject" text NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"follow_up_on" date,
	"done" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "desk_logs_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "desk_logs_kind_chk" CHECK ("desk_logs"."kind" in ('call_in', 'call_out', 'post_in', 'post_out')),
	CONSTRAINT "desk_logs_party_chk" CHECK (char_length("desk_logs"."party") between 2 and 80),
	CONSTRAINT "desk_logs_phone_chk" CHECK ("desk_logs"."phone" ~ '^([0-9]{10})?$'),
	CONSTRAINT "desk_logs_subject_chk" CHECK (char_length("desk_logs"."subject") between 2 and 200),
	CONSTRAINT "desk_logs_reference_chk" CHECK (char_length("desk_logs"."reference") <= 60),
	CONSTRAINT "desk_logs_note_chk" CHECK (char_length("desk_logs"."note") <= 500),
	CONSTRAINT "desk_logs_follow_chk" CHECK ("desk_logs"."follow_up_on" is null or "desk_logs"."follow_up_on" >= "desk_logs"."on_date")
);
--> statement-breakpoint
CREATE TABLE "gate_passes" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"pass_no" integer NOT NULL,
	"student_id" uuid NOT NULL,
	"out_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reason" text NOT NULL,
	"picked_by" text NOT NULL,
	"relation" text NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"issued_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	CONSTRAINT "gate_passes_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "gate_passes_pass_uq" UNIQUE("tenant_id","campus_id","pass_no"),
	CONSTRAINT "gate_passes_reason_chk" CHECK (char_length("gate_passes"."reason") between 3 and 200),
	CONSTRAINT "gate_passes_picked_chk" CHECK (char_length("gate_passes"."picked_by") between 2 and 80),
	CONSTRAINT "gate_passes_relation_chk" CHECK (char_length("gate_passes"."relation") between 2 and 40),
	CONSTRAINT "gate_passes_phone_chk" CHECK ("gate_passes"."phone" ~ '^([0-9]{10})?$'),
	CONSTRAINT "gate_passes_note_chk" CHECK (char_length("gate_passes"."note") <= 300)
);
--> statement-breakpoint
CREATE TABLE "visitors" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"pass_no" integer NOT NULL,
	"name" text NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"purpose" text NOT NULL,
	"to_meet" text DEFAULT '' NOT NULL,
	"people" integer DEFAULT 1 NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"in_at" timestamp with time zone DEFAULT now() NOT NULL,
	"out_at" timestamp with time zone,
	"created_by" uuid,
	"checked_out_by" uuid,
	CONSTRAINT "visitors_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "visitors_pass_uq" UNIQUE("tenant_id","campus_id","pass_no"),
	CONSTRAINT "visitors_name_chk" CHECK (char_length("visitors"."name") between 2 and 80),
	CONSTRAINT "visitors_phone_chk" CHECK ("visitors"."phone" ~ '^([0-9]{10})?$'),
	CONSTRAINT "visitors_purpose_chk" CHECK ("visitors"."purpose" in ('admission', 'parent_meeting', 'fees', 'interview', 'vendor', 'official', 'other')),
	CONSTRAINT "visitors_to_meet_chk" CHECK (char_length("visitors"."to_meet") <= 80),
	CONSTRAINT "visitors_people_chk" CHECK ("visitors"."people" between 1 and 50),
	CONSTRAINT "visitors_note_chk" CHECK (char_length("visitors"."note") <= 300),
	CONSTRAINT "visitors_out_chk" CHECK ("visitors"."out_at" is null or "visitors"."out_at" >= "visitors"."in_at")
);
--> statement-breakpoint
ALTER TABLE "notification_rules" DROP CONSTRAINT "notification_rules_event_chk";--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_student_fk" FOREIGN KEY ("tenant_id","student_id") REFERENCES "public"."students"("tenant_id","id") ON DELETE SET NULL ("student_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_assignee_fk" FOREIGN KEY ("tenant_id","assigned_to") REFERENCES "public"."tenant_memberships"("tenant_id","id") ON DELETE SET NULL ("assigned_to") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "desk_logs" ADD CONSTRAINT "desk_logs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "desk_logs" ADD CONSTRAINT "desk_logs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "desk_logs" ADD CONSTRAINT "desk_logs_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_passes" ADD CONSTRAINT "gate_passes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_passes" ADD CONSTRAINT "gate_passes_issued_by_users_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_passes" ADD CONSTRAINT "gate_passes_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_passes" ADD CONSTRAINT "gate_passes_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_passes" ADD CONSTRAINT "gate_passes_student_fk" FOREIGN KEY ("tenant_id","student_id") REFERENCES "public"."students"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visitors" ADD CONSTRAINT "visitors_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visitors" ADD CONSTRAINT "visitors_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visitors" ADD CONSTRAINT "visitors_checked_out_by_users_id_fk" FOREIGN KEY ("checked_out_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visitors" ADD CONSTRAINT "visitors_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "complaints_status_idx" ON "complaints" USING btree ("tenant_id","campus_id","status");--> statement-breakpoint
CREATE INDEX "desk_logs_date_idx" ON "desk_logs" USING btree ("tenant_id","campus_id","on_date");--> statement-breakpoint
CREATE INDEX "gate_passes_out_idx" ON "gate_passes" USING btree ("tenant_id","campus_id","out_at");--> statement-breakpoint
CREATE INDEX "gate_passes_student_idx" ON "gate_passes" USING btree ("tenant_id","student_id");--> statement-breakpoint
CREATE INDEX "visitors_in_idx" ON "visitors" USING btree ("tenant_id","campus_id","in_at");--> statement-breakpoint
ALTER TABLE "notification_rules" ADD CONSTRAINT "notification_rules_event_chk" CHECK ("notification_rules"."event" in ('attendance.absent', 'fees.payment_received', 'fees.cheque_bounced',
        'notice.published', 'homework.given', 'exam.results_published', 'leave.decided',
        'student.gate_pass', 'complaint.updated'));