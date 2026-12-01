CREATE TABLE "fee_discount_rules" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"name" text NOT NULL,
	"min_installments" smallint NOT NULL,
	"percent_bp" integer NOT NULL,
	"max_discount" bigint,
	"fee_head_id" uuid,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_discount_rules_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "fee_discount_rules_min_chk" CHECK ("fee_discount_rules"."min_installments" between 2 and 24),
	CONSTRAINT "fee_discount_rules_percent_chk" CHECK ("fee_discount_rules"."percent_bp" between 1 and 5000),
	CONSTRAINT "fee_discount_rules_cap_chk" CHECK ("fee_discount_rules"."max_discount" is null or "fee_discount_rules"."max_discount" > 0)
);
--> statement-breakpoint
CREATE TABLE "gateway_settlements" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"settled_on" date NOT NULL,
	"gross" bigint NOT NULL,
	"charges" bigint NOT NULL,
	"reference" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"journal_id" uuid NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gateway_settlements_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "gateway_settlements_reference_uq" UNIQUE("tenant_id","campus_id","reference"),
	CONSTRAINT "gateway_settlements_gross_chk" CHECK ("gateway_settlements"."gross" > 0),
	CONSTRAINT "gateway_settlements_charges_chk" CHECK ("gateway_settlements"."charges" >= 0 and "gateway_settlements"."charges" < "gateway_settlements"."gross")
);
--> statement-breakpoint
CREATE TABLE "online_payment_orders" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"gateway_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"amount" bigint NOT NULL,
	"discount" bigint DEFAULT 0 NOT NULL,
	"discount_rule_id" uuid,
	"provider_order_id" text NOT NULL,
	"provider_payment_id" text,
	"status" text DEFAULT 'created' NOT NULL,
	"failure_reason" text DEFAULT '' NOT NULL,
	"payment_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone,
	CONSTRAINT "online_payment_orders_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "online_payment_orders_order_uq" UNIQUE("tenant_id","provider","provider_order_id"),
	CONSTRAINT "online_payment_orders_payment_uq" UNIQUE("tenant_id","provider","provider_payment_id"),
	CONSTRAINT "online_payment_orders_status_chk" CHECK ("online_payment_orders"."status" in ('created', 'paid', 'failed')),
	CONSTRAINT "online_payment_orders_amount_chk" CHECK ("online_payment_orders"."amount" >= 100),
	CONSTRAINT "online_payment_orders_discount_chk" CHECK ("online_payment_orders"."discount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "payment_gateways" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"key_id" text DEFAULT '' NOT NULL,
	"key_secret_enc" text DEFAULT '' NOT NULL,
	"webhook_secret_enc" text DEFAULT '' NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_gateways_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "payment_gateways_campus_uq" UNIQUE("tenant_id","campus_id"),
	CONSTRAINT "payment_gateways_provider_chk" CHECK ("payment_gateways"."provider" in ('razorpay', 'mock'))
);
--> statement-breakpoint
ALTER TABLE "fee_adjustments" DROP CONSTRAINT "fee_adjustments_kind_chk";--> statement-breakpoint
ALTER TABLE "fee_discount_rules" ADD CONSTRAINT "fee_discount_rules_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_discount_rules" ADD CONSTRAINT "fee_discount_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_discount_rules" ADD CONSTRAINT "fee_discount_rules_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_discount_rules" ADD CONSTRAINT "fee_discount_rules_head_fk" FOREIGN KEY ("tenant_id","fee_head_id") REFERENCES "public"."fee_heads"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gateway_settlements" ADD CONSTRAINT "gateway_settlements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gateway_settlements" ADD CONSTRAINT "gateway_settlements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gateway_settlements" ADD CONSTRAINT "gateway_settlements_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gateway_settlements" ADD CONSTRAINT "gateway_settlements_journal_fk" FOREIGN KEY ("tenant_id","journal_id") REFERENCES "public"."ledger_journals"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payment_orders" ADD CONSTRAINT "online_payment_orders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payment_orders" ADD CONSTRAINT "online_payment_orders_gateway_fk" FOREIGN KEY ("tenant_id","gateway_id") REFERENCES "public"."payment_gateways"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payment_orders" ADD CONSTRAINT "online_payment_orders_request_fk" FOREIGN KEY ("tenant_id","request_id") REFERENCES "public"."fee_payment_requests"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payment_orders" ADD CONSTRAINT "online_payment_orders_student_fk" FOREIGN KEY ("tenant_id","student_id") REFERENCES "public"."students"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payment_orders" ADD CONSTRAINT "online_payment_orders_payment_fk" FOREIGN KEY ("tenant_id","payment_id") REFERENCES "public"."fee_payments"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_gateways" ADD CONSTRAINT "payment_gateways_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_gateways" ADD CONSTRAINT "payment_gateways_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_gateways" ADD CONSTRAINT "payment_gateways_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fee_discount_rules_campus_idx" ON "fee_discount_rules" USING btree ("tenant_id","campus_id");--> statement-breakpoint
CREATE INDEX "online_payment_orders_request_idx" ON "online_payment_orders" USING btree ("tenant_id","request_id");--> statement-breakpoint
CREATE INDEX "online_payment_orders_campus_idx" ON "online_payment_orders" USING btree ("tenant_id","campus_id","created_at");--> statement-breakpoint
ALTER TABLE "fee_adjustments" ADD CONSTRAINT "fee_adjustments_kind_chk" CHECK ("fee_adjustments"."kind" in ('concession', 'waiver', 'discount'));