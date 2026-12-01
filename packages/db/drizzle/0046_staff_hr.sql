CREATE TABLE "leave_allocations" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"leave_type_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"carried" numeric(5, 1) DEFAULT '0' NOT NULL,
	"adjusted" numeric(5, 1) DEFAULT '0' NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_allocations_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "leave_allocations_uq" UNIQUE("tenant_id","membership_id","leave_type_id","academic_year_id"),
	CONSTRAINT "leave_allocations_days_chk" CHECK ("leave_allocations"."carried" between 0 and 365 and "leave_allocations"."adjusted" between -365 and 365)
);
--> statement-breakpoint
CREATE TABLE "leave_types" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"paid" boolean DEFAULT true NOT NULL,
	"days_per_year" numeric(5, 1) DEFAULT '0' NOT NULL,
	"carry_forward_max" numeric(5, 1) DEFAULT '0' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_types_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "leave_types_code_uq" UNIQUE("tenant_id","code"),
	CONSTRAINT "leave_types_code_chk" CHECK ("leave_types"."code" ~ '^[A-Z][A-Z0-9]{0,5}$'),
	CONSTRAINT "leave_types_name_chk" CHECK (char_length("leave_types"."name") between 2 and 40),
	CONSTRAINT "leave_types_days_chk" CHECK ("leave_types"."days_per_year" between 0 and 365 and "leave_types"."carry_forward_max" between 0 and 365)
);
--> statement-breakpoint
CREATE TABLE "staff_attendance" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"on_date" date NOT NULL,
	"status" text NOT NULL,
	"check_in_at" timestamp with time zone,
	"check_out_at" timestamp with time zone,
	"source" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"marked_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_attendance_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "staff_attendance_day_uq" UNIQUE("tenant_id","membership_id","on_date"),
	CONSTRAINT "staff_attendance_status_chk" CHECK ("staff_attendance"."status" in ('present', 'late', 'half_day', 'absent', 'on_leave')),
	CONSTRAINT "staff_attendance_source_chk" CHECK ("staff_attendance"."source" in ('office', 'self', 'leave')),
	CONSTRAINT "staff_attendance_note_chk" CHECK (char_length("staff_attendance"."note") <= 200),
	CONSTRAINT "staff_attendance_out_chk" CHECK ("staff_attendance"."check_out_at" is null or ("staff_attendance"."check_in_at" is not null and "staff_attendance"."check_out_at" >= "staff_attendance"."check_in_at"))
);
--> statement-breakpoint
CREATE TABLE "staff_attendance_settings" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"starts_at" time DEFAULT '08:00' NOT NULL,
	"late_after_minutes" integer DEFAULT 10 NOT NULL,
	"half_day_after" time,
	"self_check_in" boolean DEFAULT false NOT NULL,
	"require_qr" boolean DEFAULT false NOT NULL,
	"geo_lat" numeric(9, 6),
	"geo_lng" numeric(9, 6),
	"geo_radius_m" integer,
	"qr_secret" text NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_attendance_settings_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "staff_attendance_settings_campus_uq" UNIQUE("tenant_id","campus_id"),
	CONSTRAINT "staff_att_settings_late_chk" CHECK ("staff_attendance_settings"."late_after_minutes" between 0 and 240),
	CONSTRAINT "staff_att_settings_geo_chk" CHECK (("staff_attendance_settings"."geo_radius_m" is null) or ("staff_attendance_settings"."geo_radius_m" between 25 and 5000 and "staff_attendance_settings"."geo_lat" between -90 and 90 and "staff_attendance_settings"."geo_lng" between -180 and 180))
);
--> statement-breakpoint
CREATE TABLE "staff_leave_requests" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"leave_type_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"from_date" date NOT NULL,
	"to_date" date NOT NULL,
	"half_day" boolean DEFAULT false NOT NULL,
	"days" numeric(5, 1) NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_leave_requests_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "staff_leave_requests_status_chk" CHECK ("staff_leave_requests"."status" in ('pending', 'approved', 'rejected', 'cancelled')),
	CONSTRAINT "staff_leave_requests_dates_chk" CHECK ("staff_leave_requests"."to_date" >= "staff_leave_requests"."from_date"),
	CONSTRAINT "staff_leave_requests_half_chk" CHECK (not "staff_leave_requests"."half_day" or "staff_leave_requests"."to_date" = "staff_leave_requests"."from_date"),
	CONSTRAINT "staff_leave_requests_days_chk" CHECK ("staff_leave_requests"."days" > 0 and "staff_leave_requests"."days" <= 120),
	CONSTRAINT "staff_leave_requests_reason_chk" CHECK (char_length("staff_leave_requests"."reason") between 3 and 500)
);
--> statement-breakpoint
CREATE TABLE "staff_task_comments" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"author_id" uuid,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_task_comments_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "staff_task_comments_body_chk" CHECK (char_length("staff_task_comments"."body") between 1 and 1000)
);
--> statement-breakpoint
CREATE TABLE "staff_tasks" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"title" text NOT NULL,
	"details" text DEFAULT '' NOT NULL,
	"assigned_to" uuid NOT NULL,
	"created_by" uuid,
	"due_on" date,
	"priority" text DEFAULT 'normal' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_tasks_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "staff_tasks_title_chk" CHECK (char_length("staff_tasks"."title") between 3 and 120),
	CONSTRAINT "staff_tasks_details_chk" CHECK (char_length("staff_tasks"."details") <= 2000),
	CONSTRAINT "staff_tasks_priority_chk" CHECK ("staff_tasks"."priority" in ('low', 'normal', 'high')),
	CONSTRAINT "staff_tasks_status_chk" CHECK ("staff_tasks"."status" in ('open', 'in_progress', 'done', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "leave_allocations" ADD CONSTRAINT "leave_allocations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_allocations" ADD CONSTRAINT "leave_allocations_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_allocations" ADD CONSTRAINT "leave_allocations_member_fk" FOREIGN KEY ("tenant_id","membership_id") REFERENCES "public"."tenant_memberships"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_allocations" ADD CONSTRAINT "leave_allocations_type_fk" FOREIGN KEY ("tenant_id","leave_type_id") REFERENCES "public"."leave_types"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_allocations" ADD CONSTRAINT "leave_allocations_year_fk" FOREIGN KEY ("tenant_id","academic_year_id") REFERENCES "public"."academic_years"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_types" ADD CONSTRAINT "leave_types_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance" ADD CONSTRAINT "staff_attendance_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance" ADD CONSTRAINT "staff_attendance_marked_by_users_id_fk" FOREIGN KEY ("marked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance" ADD CONSTRAINT "staff_attendance_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance" ADD CONSTRAINT "staff_attendance_member_fk" FOREIGN KEY ("tenant_id","membership_id") REFERENCES "public"."tenant_memberships"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD CONSTRAINT "staff_attendance_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD CONSTRAINT "staff_attendance_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_attendance_settings" ADD CONSTRAINT "staff_attendance_settings_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leave_requests" ADD CONSTRAINT "staff_leave_requests_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leave_requests" ADD CONSTRAINT "staff_leave_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leave_requests" ADD CONSTRAINT "staff_leave_requests_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leave_requests" ADD CONSTRAINT "staff_leave_requests_member_fk" FOREIGN KEY ("tenant_id","membership_id") REFERENCES "public"."tenant_memberships"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leave_requests" ADD CONSTRAINT "staff_leave_requests_type_fk" FOREIGN KEY ("tenant_id","leave_type_id") REFERENCES "public"."leave_types"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_leave_requests" ADD CONSTRAINT "staff_leave_requests_year_fk" FOREIGN KEY ("tenant_id","academic_year_id") REFERENCES "public"."academic_years"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_task_comments" ADD CONSTRAINT "staff_task_comments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_task_comments" ADD CONSTRAINT "staff_task_comments_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_task_comments" ADD CONSTRAINT "staff_task_comments_task_fk" FOREIGN KEY ("tenant_id","task_id") REFERENCES "public"."staff_tasks"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_tasks" ADD CONSTRAINT "staff_tasks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_tasks" ADD CONSTRAINT "staff_tasks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_tasks" ADD CONSTRAINT "staff_tasks_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_tasks" ADD CONSTRAINT "staff_tasks_assignee_fk" FOREIGN KEY ("tenant_id","assigned_to") REFERENCES "public"."tenant_memberships"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_attendance_campus_day_idx" ON "staff_attendance" USING btree ("tenant_id","campus_id","on_date");--> statement-breakpoint
CREATE INDEX "staff_leave_requests_member_idx" ON "staff_leave_requests" USING btree ("tenant_id","membership_id","from_date");--> statement-breakpoint
CREATE INDEX "staff_leave_requests_campus_idx" ON "staff_leave_requests" USING btree ("tenant_id","campus_id","status");--> statement-breakpoint
CREATE INDEX "staff_task_comments_task_idx" ON "staff_task_comments" USING btree ("tenant_id","task_id","created_at");--> statement-breakpoint
CREATE INDEX "staff_tasks_assignee_idx" ON "staff_tasks" USING btree ("tenant_id","assigned_to","status");--> statement-breakpoint
CREATE INDEX "staff_tasks_campus_idx" ON "staff_tasks" USING btree ("tenant_id","campus_id","status");