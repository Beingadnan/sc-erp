CREATE TABLE "payroll_runs" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"month" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"gross" bigint DEFAULT 0 NOT NULL,
	"deductions" bigint DEFAULT 0 NOT NULL,
	"net" bigint DEFAULT 0 NOT NULL,
	"employer_cost" bigint DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"accrual_journal_id" uuid,
	"paid_on" date,
	"paid_by" uuid,
	"pay_mode" text,
	"pay_reference" text DEFAULT '' NOT NULL,
	"payment_journal_id" uuid,
	CONSTRAINT "payroll_runs_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "payroll_runs_month_uq" UNIQUE("tenant_id","campus_id","month"),
	CONSTRAINT "payroll_runs_month_chk" CHECK ("payroll_runs"."month" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "payroll_runs_status_chk" CHECK ("payroll_runs"."status" in ('draft', 'approved', 'paid')),
	CONSTRAINT "payroll_runs_mode_chk" CHECK ("payroll_runs"."pay_mode" is null or "payroll_runs"."pay_mode" in ('bank_transfer', 'cash', 'cheque')),
	CONSTRAINT "payroll_runs_shape_chk" CHECK (("payroll_runs"."status" = 'draft') or ("payroll_runs"."accrual_journal_id" is not null and "payroll_runs"."approved_at" is not null)),
	CONSTRAINT "payroll_runs_paid_chk" CHECK (("payroll_runs"."status" <> 'paid') or ("payroll_runs"."payment_journal_id" is not null and "payroll_runs"."paid_on" is not null))
);
--> statement-breakpoint
CREATE TABLE "payroll_settings" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"lop_basis" text DEFAULT 'working' NOT NULL,
	"pay_day" integer DEFAULT 1 NOT NULL,
	"pf_enabled" boolean DEFAULT false NOT NULL,
	"pf_employee_bp" integer DEFAULT 1200 NOT NULL,
	"pf_employer_bp" integer DEFAULT 1200 NOT NULL,
	"pf_wage_cap" bigint DEFAULT 1500000 NOT NULL,
	"esi_enabled" boolean DEFAULT false NOT NULL,
	"esi_employee_bp" integer DEFAULT 75 NOT NULL,
	"esi_employer_bp" integer DEFAULT 325 NOT NULL,
	"esi_wage_limit" bigint DEFAULT 2100000 NOT NULL,
	"pt_enabled" boolean DEFAULT false NOT NULL,
	"pt_amount" bigint DEFAULT 20000 NOT NULL,
	"overtime_per_day" bigint DEFAULT 0 NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_settings_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "payroll_settings_campus_uq" UNIQUE("tenant_id","campus_id"),
	CONSTRAINT "payroll_settings_basis_chk" CHECK ("payroll_settings"."lop_basis" in ('working', 'calendar')),
	CONSTRAINT "payroll_settings_payday_chk" CHECK ("payroll_settings"."pay_day" between 1 and 28),
	CONSTRAINT "payroll_settings_rates_chk" CHECK ("payroll_settings"."pf_employee_bp" between 0 and 5000 and "payroll_settings"."pf_employer_bp" between 0 and 5000
          and "payroll_settings"."esi_employee_bp" between 0 and 2000 and "payroll_settings"."esi_employer_bp" between 0 and 2000),
	CONSTRAINT "payroll_settings_amounts_chk" CHECK ("payroll_settings"."pf_wage_cap" >= 0 and "payroll_settings"."esi_wage_limit" >= 0 and "payroll_settings"."pt_amount" between 0 and 1000000 and "payroll_settings"."overtime_per_day" between 0 and 10000000)
);
--> statement-breakpoint
CREATE TABLE "payslips" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"working_days" numeric(4, 1) NOT NULL,
	"lop_days" numeric(4, 1) NOT NULL,
	"overtime_days" numeric(4, 1) DEFAULT '0' NOT NULL,
	"gross" bigint NOT NULL,
	"deductions" bigint NOT NULL,
	"net" bigint NOT NULL,
	"employer_cost" bigint DEFAULT 0 NOT NULL,
	"adjustments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"detail" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payslips_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "payslips_run_member_uq" UNIQUE("tenant_id","run_id","membership_id"),
	CONSTRAINT "payslips_net_chk" CHECK ("payslips"."net" >= 0 and "payslips"."gross" >= 0 and "payslips"."deductions" >= 0)
);
--> statement-breakpoint
CREATE TABLE "salary_structures" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"lines" jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "salary_structures_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "salary_structures_from_uq" UNIQUE("tenant_id","membership_id","effective_from"),
	CONSTRAINT "salary_structures_dates_chk" CHECK ("salary_structures"."effective_to" is null or "salary_structures"."effective_to" >= "salary_structures"."effective_from"),
	CONSTRAINT "salary_structures_lines_chk" CHECK (jsonb_typeof("salary_structures"."lines") = 'array' and jsonb_array_length("salary_structures"."lines") between 1 and 20)
);
--> statement-breakpoint
CREATE TABLE "staff_overtime" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"on_date" date NOT NULL,
	"days" numeric(2, 1) NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_overtime_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "staff_overtime_day_uq" UNIQUE("tenant_id","membership_id","on_date"),
	CONSTRAINT "staff_overtime_days_chk" CHECK ("staff_overtime"."days" in (0.5, 1)),
	CONSTRAINT "staff_overtime_status_chk" CHECK ("staff_overtime"."status" in ('pending', 'approved', 'rejected')),
	CONSTRAINT "staff_overtime_note_chk" CHECK (char_length("staff_overtime"."note") <= 200)
);
--> statement-breakpoint
ALTER TABLE "staff_profiles" ADD COLUMN "left_on" date;--> statement-breakpoint
ALTER TABLE "staff_profiles" ADD COLUMN "bank_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_profiles" ADD COLUMN "bank_account" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_profiles" ADD COLUMN "bank_ifsc" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_profiles" ADD COLUMN "pan" text;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_accrual_fk" FOREIGN KEY ("tenant_id","accrual_journal_id") REFERENCES "public"."ledger_journals"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_payment_fk" FOREIGN KEY ("tenant_id","payment_journal_id") REFERENCES "public"."ledger_journals"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_run_fk" FOREIGN KEY ("tenant_id","run_id") REFERENCES "public"."payroll_runs"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_member_fk" FOREIGN KEY ("tenant_id","membership_id") REFERENCES "public"."tenant_memberships"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_structures" ADD CONSTRAINT "salary_structures_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_structures" ADD CONSTRAINT "salary_structures_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_structures" ADD CONSTRAINT "salary_structures_member_fk" FOREIGN KEY ("tenant_id","membership_id") REFERENCES "public"."tenant_memberships"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_overtime" ADD CONSTRAINT "staff_overtime_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_overtime" ADD CONSTRAINT "staff_overtime_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_overtime" ADD CONSTRAINT "staff_overtime_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_overtime" ADD CONSTRAINT "staff_overtime_member_fk" FOREIGN KEY ("tenant_id","membership_id") REFERENCES "public"."tenant_memberships"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payslips_member_idx" ON "payslips" USING btree ("tenant_id","membership_id");--> statement-breakpoint
CREATE INDEX "salary_structures_member_idx" ON "salary_structures" USING btree ("tenant_id","membership_id","effective_from");--> statement-breakpoint
CREATE INDEX "staff_overtime_campus_idx" ON "staff_overtime" USING btree ("tenant_id","campus_id","on_date");