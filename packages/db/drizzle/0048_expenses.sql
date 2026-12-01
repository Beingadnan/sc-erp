CREATE TABLE "cash_transfers" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"from_user" uuid NOT NULL,
	"to_user" uuid,
	"amount" bigint NOT NULL,
	"on_date" date NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"journal_id" uuid,
	"recorded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_transfers_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "cash_transfers_kind_chk" CHECK ("cash_transfers"."kind" in ('handover', 'deposit')),
	CONSTRAINT "cash_transfers_shape_chk" CHECK (("cash_transfers"."kind" = 'handover' and "cash_transfers"."to_user" is not null and "cash_transfers"."to_user" <> "cash_transfers"."from_user" and "cash_transfers"."journal_id" is null)
          or ("cash_transfers"."kind" = 'deposit' and "cash_transfers"."to_user" is null and "cash_transfers"."journal_id" is not null)),
	CONSTRAINT "cash_transfers_amount_chk" CHECK ("cash_transfers"."amount" > 0 and "cash_transfers"."amount" <= 10000000000)
);
--> statement-breakpoint
CREATE TABLE "expense_budgets" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"academic_year_id" uuid NOT NULL,
	"month" text,
	"amount" bigint NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_budgets_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "expense_budgets_uq" UNIQUE NULLS NOT DISTINCT("tenant_id","campus_id","category_id","academic_year_id","month"),
	CONSTRAINT "expense_budgets_month_chk" CHECK ("expense_budgets"."month" is null or "expense_budgets"."month" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "expense_budgets_amount_chk" CHECK ("expense_budgets"."amount" >= 0 and "expense_budgets"."amount" <= 100000000000)
);
--> statement-breakpoint
CREATE TABLE "expense_categories" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"account_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_categories_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "expense_categories_name_uq" UNIQUE("tenant_id","name"),
	CONSTRAINT "expense_categories_name_chk" CHECK (char_length("expense_categories"."name") between 2 and 60),
	CONSTRAINT "expense_categories_desc_chk" CHECK (char_length("expense_categories"."description") <= 200)
);
--> statement-breakpoint
CREATE TABLE "expense_settings" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"approval_above" bigint DEFAULT 0 NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_settings_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "expense_settings_campus_uq" UNIQUE("tenant_id","campus_id"),
	CONSTRAINT "expense_settings_limit_chk" CHECK ("expense_settings"."approval_above" between 0 and 100000000000)
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"kind" text DEFAULT 'expense' NOT NULL,
	"number" text NOT NULL,
	"spent_on" date NOT NULL,
	"category_id" uuid NOT NULL,
	"vendor_id" uuid,
	"claimant_id" uuid,
	"amount" bigint NOT NULL,
	"description" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"mode" text,
	"reference" text DEFAULT '' NOT NULL,
	"paid_on" date,
	"paid_by" uuid,
	"journal_id" uuid,
	"bill_key" text,
	"bill_type" text,
	"bill_name" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"note" text DEFAULT '' NOT NULL,
	CONSTRAINT "expenses_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "expenses_number_uq" UNIQUE("tenant_id","number"),
	CONSTRAINT "expenses_kind_chk" CHECK ("expenses"."kind" in ('expense', 'claim')),
	CONSTRAINT "expenses_claim_chk" CHECK (("expenses"."kind" = 'claim') = ("expenses"."claimant_id" is not null)),
	CONSTRAINT "expenses_status_chk" CHECK ("expenses"."status" in ('pending', 'approved', 'paid', 'rejected', 'cancelled')),
	CONSTRAINT "expenses_mode_chk" CHECK ("expenses"."mode" is null or "expenses"."mode" in ('cash', 'bank_transfer', 'upi', 'cheque', 'card')),
	CONSTRAINT "expenses_amount_chk" CHECK ("expenses"."amount" > 0 and "expenses"."amount" <= 10000000000),
	CONSTRAINT "expenses_paid_chk" CHECK (("expenses"."status" <> 'paid') or ("expenses"."mode" is not null and "expenses"."paid_on" is not null and "expenses"."journal_id" is not null)),
	CONSTRAINT "expenses_desc_chk" CHECK (char_length("expenses"."description") between 3 and 500),
	CONSTRAINT "expenses_bill_chk" CHECK (("expenses"."bill_key" is null) = ("expenses"."bill_type" is null) and coalesce("expenses"."bill_type", 'application/pdf') in ('application/pdf', 'image/jpeg', 'image/png'))
);
--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"contact_person" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"gstin" text,
	"pan" text,
	"upi_id" text DEFAULT '' NOT NULL,
	"bank_name" text DEFAULT '' NOT NULL,
	"account_number" text DEFAULT '' NOT NULL,
	"ifsc" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vendors_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "vendors_name_uq" UNIQUE("tenant_id","name"),
	CONSTRAINT "vendors_name_chk" CHECK (char_length("vendors"."name") between 2 and 100),
	CONSTRAINT "vendors_gstin_chk" CHECK ("vendors"."gstin" is null or "vendors"."gstin" ~ '^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$'),
	CONSTRAINT "vendors_pan_chk" CHECK ("vendors"."pan" is null or "vendors"."pan" ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
	CONSTRAINT "vendors_text_chk" CHECK (char_length("vendors"."address") <= 300 and char_length("vendors"."notes") <= 500 and char_length("vendors"."account_number") <= 20)
);
--> statement-breakpoint
ALTER TABLE "cash_transfers" ADD CONSTRAINT "cash_transfers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_transfers" ADD CONSTRAINT "cash_transfers_from_user_users_id_fk" FOREIGN KEY ("from_user") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_transfers" ADD CONSTRAINT "cash_transfers_to_user_users_id_fk" FOREIGN KEY ("to_user") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_transfers" ADD CONSTRAINT "cash_transfers_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_transfers" ADD CONSTRAINT "cash_transfers_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_transfers" ADD CONSTRAINT "cash_transfers_journal_fk" FOREIGN KEY ("tenant_id","journal_id") REFERENCES "public"."ledger_journals"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_budgets" ADD CONSTRAINT "expense_budgets_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_budgets" ADD CONSTRAINT "expense_budgets_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_budgets" ADD CONSTRAINT "expense_budgets_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_budgets" ADD CONSTRAINT "expense_budgets_category_fk" FOREIGN KEY ("tenant_id","category_id") REFERENCES "public"."expense_categories"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_budgets" ADD CONSTRAINT "expense_budgets_year_fk" FOREIGN KEY ("tenant_id","academic_year_id") REFERENCES "public"."academic_years"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_account_fk" FOREIGN KEY ("tenant_id","account_id") REFERENCES "public"."ledger_accounts"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_settings" ADD CONSTRAINT "expense_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_settings" ADD CONSTRAINT "expense_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_settings" ADD CONSTRAINT "expense_settings_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_category_fk" FOREIGN KEY ("tenant_id","category_id") REFERENCES "public"."expense_categories"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_vendor_fk" FOREIGN KEY ("tenant_id","vendor_id") REFERENCES "public"."vendors"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_claimant_fk" FOREIGN KEY ("tenant_id","claimant_id") REFERENCES "public"."tenant_memberships"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_journal_fk" FOREIGN KEY ("tenant_id","journal_id") REFERENCES "public"."ledger_journals"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_transfers_campus_idx" ON "cash_transfers" USING btree ("tenant_id","campus_id","on_date");--> statement-breakpoint
CREATE INDEX "expenses_campus_idx" ON "expenses" USING btree ("tenant_id","campus_id","spent_on");--> statement-breakpoint
CREATE INDEX "expenses_status_idx" ON "expenses" USING btree ("tenant_id","campus_id","status");--> statement-breakpoint
CREATE INDEX "expenses_paid_idx" ON "expenses" USING btree ("tenant_id","campus_id","paid_on");