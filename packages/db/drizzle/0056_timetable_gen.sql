CREATE TABLE "teacher_unavailability" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"weekday" smallint NOT NULL,
	"slot_id" uuid NOT NULL,
	CONSTRAINT "teacher_unavailability_uq" UNIQUE("tenant_id","membership_id","weekday","slot_id"),
	CONSTRAINT "teacher_unavailability_day_chk" CHECK ("teacher_unavailability"."weekday" between 1 and 6)
);
--> statement-breakpoint
CREATE TABLE "timetable_settings" (
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"days" smallint[] DEFAULT '{1,2,3,4,5,6}' NOT NULL,
	"teacher_max_per_day" smallint DEFAULT 6 NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "timetable_settings_campus_uq" UNIQUE("tenant_id","campus_id"),
	CONSTRAINT "timetable_settings_days_chk" CHECK (cardinality("timetable_settings"."days") between 1 and 6 and "timetable_settings"."days" <@ '{1,2,3,4,5,6}'::smallint[]),
	CONSTRAINT "timetable_settings_max_chk" CHECK ("timetable_settings"."teacher_max_per_day" between 1 and 12)
);
--> statement-breakpoint
ALTER TABLE "class_subjects" ADD COLUMN "periods_per_week" smallint;--> statement-breakpoint
ALTER TABLE "class_subjects" ADD COLUMN "max_per_day" smallint DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "class_subjects" ADD COLUMN "prefer_morning" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "teacher_unavailability" ADD CONSTRAINT "teacher_unavailability_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_unavailability" ADD CONSTRAINT "teacher_unavailability_member_fk" FOREIGN KEY ("tenant_id","membership_id") REFERENCES "public"."tenant_memberships"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_unavailability" ADD CONSTRAINT "teacher_unavailability_slot_fk" FOREIGN KEY ("tenant_id","slot_id") REFERENCES "public"."period_slots"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_settings" ADD CONSTRAINT "timetable_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_settings" ADD CONSTRAINT "timetable_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timetable_settings" ADD CONSTRAINT "timetable_settings_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_subjects" ADD CONSTRAINT "class_subjects_periods_chk" CHECK ("class_subjects"."periods_per_week" is null or "class_subjects"."periods_per_week" between 1 and 40);--> statement-breakpoint
ALTER TABLE "class_subjects" ADD CONSTRAINT "class_subjects_max_day_chk" CHECK ("class_subjects"."max_per_day" between 1 and 8);