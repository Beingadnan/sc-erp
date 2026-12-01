CREATE TABLE "co_scholastic_areas" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "co_scholastic_areas_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "co_scholastic_areas_name_uq" UNIQUE("tenant_id","campus_id","name"),
	CONSTRAINT "co_scholastic_areas_name_chk" CHECK (char_length("co_scholastic_areas"."name") between 2 and 60)
);
--> statement-breakpoint
CREATE TABLE "exam_co_scholastic" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"exam_id" uuid NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"area_id" uuid NOT NULL,
	"grade" text NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_co_scholastic_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "exam_co_scholastic_uq" UNIQUE("tenant_id","exam_id","enrollment_id","area_id"),
	CONSTRAINT "exam_co_scholastic_grade_chk" CHECK ("exam_co_scholastic"."grade" in ('A', 'B', 'C', 'D', 'E'))
);
--> statement-breakpoint
CREATE TABLE "final_result_exams" (
	"tenant_id" uuid NOT NULL,
	"final_result_id" uuid NOT NULL,
	"exam_id" uuid NOT NULL,
	"weight" integer NOT NULL,
	CONSTRAINT "final_result_exams_uq" UNIQUE("tenant_id","final_result_id","exam_id"),
	CONSTRAINT "final_result_exams_weight_chk" CHECK ("final_result_exams"."weight" between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "final_results" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "final_results_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "final_results_name_uq" UNIQUE("tenant_id","campus_id","academic_year_id","name"),
	CONSTRAINT "final_results_name_chk" CHECK (char_length("final_results"."name") between 2 and 80)
);
--> statement-breakpoint
ALTER TABLE "exam_marks" ADD COLUMN "parts" jsonb;--> statement-breakpoint
ALTER TABLE "exam_papers" ADD COLUMN "components" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "exam_settings" ADD COLUMN "admit_card_block_dues" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "exams" ADD COLUMN "kind" text DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE "co_scholastic_areas" ADD CONSTRAINT "co_scholastic_areas_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "co_scholastic_areas" ADD CONSTRAINT "co_scholastic_areas_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_co_scholastic" ADD CONSTRAINT "exam_co_scholastic_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_co_scholastic" ADD CONSTRAINT "exam_co_scholastic_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_co_scholastic" ADD CONSTRAINT "exam_co_scholastic_exam_fk" FOREIGN KEY ("tenant_id","exam_id") REFERENCES "public"."exams"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_co_scholastic" ADD CONSTRAINT "exam_co_scholastic_enrollment_fk" FOREIGN KEY ("tenant_id","enrollment_id") REFERENCES "public"."student_enrollments"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_co_scholastic" ADD CONSTRAINT "exam_co_scholastic_area_fk" FOREIGN KEY ("tenant_id","area_id") REFERENCES "public"."co_scholastic_areas"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_result_exams" ADD CONSTRAINT "final_result_exams_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_result_exams" ADD CONSTRAINT "final_result_exams_result_fk" FOREIGN KEY ("tenant_id","final_result_id") REFERENCES "public"."final_results"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_result_exams" ADD CONSTRAINT "final_result_exams_exam_fk" FOREIGN KEY ("tenant_id","exam_id") REFERENCES "public"."exams"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_results" ADD CONSTRAINT "final_results_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_results" ADD CONSTRAINT "final_results_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_results" ADD CONSTRAINT "final_results_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_results" ADD CONSTRAINT "final_results_year_fk" FOREIGN KEY ("tenant_id","academic_year_id") REFERENCES "public"."academic_years"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_kind_chk" CHECK ("exams"."kind" in ('unit_test', 'periodic', 'half_yearly', 'annual', 'pre_board', 'other'));