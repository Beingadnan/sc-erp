CREATE TABLE "homework_checks" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"homework_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"status" text NOT NULL,
	"checked_by" uuid,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "homework_checks_uq" UNIQUE("tenant_id","homework_id","student_id"),
	CONSTRAINT "homework_checks_status_chk" CHECK ("homework_checks"."status" in ('done', 'late', 'not_done'))
);
--> statement-breakpoint
CREATE TABLE "online_class_joins" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"online_class_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"user_id" uuid,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "online_class_joins_uq" UNIQUE("tenant_id","online_class_id","student_id")
);
--> statement-breakpoint
CREATE TABLE "online_classes" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"teacher_id" uuid,
	"title" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"minutes" integer NOT NULL,
	"link" text NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "online_classes_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "online_classes_title_chk" CHECK (char_length("online_classes"."title") between 2 and 120),
	CONSTRAINT "online_classes_minutes_chk" CHECK ("online_classes"."minutes" between 10 and 240),
	CONSTRAINT "online_classes_link_chk" CHECK ("online_classes"."link" ~ '^https://' and char_length("online_classes"."link") <= 500),
	CONSTRAINT "online_classes_status_chk" CHECK ("online_classes"."status" in ('scheduled', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "syllabus_progress" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"topic_id" uuid NOT NULL,
	"covered_on" date NOT NULL,
	"covered_by" uuid,
	"note" text DEFAULT '' NOT NULL,
	CONSTRAINT "syllabus_progress_uq" UNIQUE("tenant_id","section_id","topic_id"),
	CONSTRAINT "syllabus_progress_note_chk" CHECK (char_length("syllabus_progress"."note") <= 300)
);
--> statement-breakpoint
CREATE TABLE "syllabus_topics" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"grade_level_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"seq" smallint NOT NULL,
	"title" text NOT NULL,
	"planned_month" smallint,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "syllabus_topics_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "syllabus_topics_title_chk" CHECK (char_length("syllabus_topics"."title") between 2 and 200),
	CONSTRAINT "syllabus_topics_seq_chk" CHECK ("syllabus_topics"."seq" between 1 and 200),
	CONSTRAINT "syllabus_topics_month_chk" CHECK ("syllabus_topics"."planned_month" is null or "syllabus_topics"."planned_month" between 1 and 12)
);
--> statement-breakpoint
ALTER TABLE "notification_rules" DROP CONSTRAINT "notification_rules_event_chk";--> statement-breakpoint
ALTER TABLE "homework_checks" ADD CONSTRAINT "homework_checks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homework_checks" ADD CONSTRAINT "homework_checks_checked_by_users_id_fk" FOREIGN KEY ("checked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homework_checks" ADD CONSTRAINT "homework_checks_homework_fk" FOREIGN KEY ("tenant_id","homework_id") REFERENCES "public"."homework"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homework_checks" ADD CONSTRAINT "homework_checks_student_fk" FOREIGN KEY ("tenant_id","student_id") REFERENCES "public"."students"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_class_joins" ADD CONSTRAINT "online_class_joins_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_class_joins" ADD CONSTRAINT "online_class_joins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_class_joins" ADD CONSTRAINT "online_class_joins_class_fk" FOREIGN KEY ("tenant_id","online_class_id") REFERENCES "public"."online_classes"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_class_joins" ADD CONSTRAINT "online_class_joins_student_fk" FOREIGN KEY ("tenant_id","student_id") REFERENCES "public"."students"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_classes" ADD CONSTRAINT "online_classes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_classes" ADD CONSTRAINT "online_classes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_classes" ADD CONSTRAINT "online_classes_section_fk" FOREIGN KEY ("tenant_id","section_id") REFERENCES "public"."sections"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_classes" ADD CONSTRAINT "online_classes_subject_fk" FOREIGN KEY ("tenant_id","subject_id") REFERENCES "public"."subjects"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_classes" ADD CONSTRAINT "online_classes_teacher_fk" FOREIGN KEY ("tenant_id","teacher_id") REFERENCES "public"."tenant_memberships"("tenant_id","id") ON DELETE SET NULL ("teacher_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syllabus_progress" ADD CONSTRAINT "syllabus_progress_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syllabus_progress" ADD CONSTRAINT "syllabus_progress_covered_by_users_id_fk" FOREIGN KEY ("covered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syllabus_progress" ADD CONSTRAINT "syllabus_progress_section_fk" FOREIGN KEY ("tenant_id","section_id") REFERENCES "public"."sections"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syllabus_progress" ADD CONSTRAINT "syllabus_progress_topic_fk" FOREIGN KEY ("tenant_id","topic_id") REFERENCES "public"."syllabus_topics"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syllabus_topics" ADD CONSTRAINT "syllabus_topics_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syllabus_topics" ADD CONSTRAINT "syllabus_topics_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syllabus_topics" ADD CONSTRAINT "syllabus_topics_class_fk" FOREIGN KEY ("tenant_id","grade_level_id") REFERENCES "public"."grade_levels"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syllabus_topics" ADD CONSTRAINT "syllabus_topics_subject_fk" FOREIGN KEY ("tenant_id","subject_id") REFERENCES "public"."subjects"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "homework_checks_student_idx" ON "homework_checks" USING btree ("tenant_id","student_id");--> statement-breakpoint
CREATE INDEX "online_classes_section_idx" ON "online_classes" USING btree ("tenant_id","section_id","starts_at");--> statement-breakpoint
CREATE INDEX "syllabus_topics_class_idx" ON "syllabus_topics" USING btree ("tenant_id","grade_level_id","subject_id","seq");--> statement-breakpoint
ALTER TABLE "notification_rules" ADD CONSTRAINT "notification_rules_event_chk" CHECK ("notification_rules"."event" in ('attendance.absent', 'fees.payment_received', 'fees.cheque_bounced',
        'notice.published', 'homework.given', 'exam.results_published', 'leave.decided',
        'student.gate_pass', 'complaint.updated', 'online_class.scheduled'));