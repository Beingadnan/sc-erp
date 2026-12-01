CREATE TABLE "exam_settings" (
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"rank_rule" text DEFAULT 'passed_only' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_settings_campus_uq" UNIQUE("tenant_id","campus_id"),
	CONSTRAINT "exam_settings_rank_chk" CHECK ("exam_settings"."rank_rule" in ('passed_only', 'everyone'))
);
--> statement-breakpoint
ALTER TABLE "exam_settings" ADD CONSTRAINT "exam_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_settings" ADD CONSTRAINT "exam_settings_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;