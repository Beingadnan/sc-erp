CREATE TABLE "certificates" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"serial_no" text NOT NULL,
	"issued_on" date NOT NULL,
	"purpose" text DEFAULT '' NOT NULL,
	"details" jsonb NOT NULL,
	"verify_token" text NOT NULL,
	"issued_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	CONSTRAINT "certificates_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "certificates_serial_uq" UNIQUE("tenant_id","serial_no"),
	CONSTRAINT "certificates_token_uq" UNIQUE("verify_token"),
	CONSTRAINT "certificates_kind_chk" CHECK ("certificates"."kind" in ('bonafide', 'character', 'fee')),
	CONSTRAINT "certificates_purpose_chk" CHECK (char_length("certificates"."purpose") <= 200),
	CONSTRAINT "certificates_token_chk" CHECK ("certificates"."verify_token" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "certificates_cancel_chk" CHECK (("certificates"."cancelled_at" is null) = ("certificates"."cancel_reason" is null))
);
--> statement-breakpoint
CREATE TABLE "document_themes" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"accent" text DEFAULT '#1f3a8a' NOT NULL,
	"header_line" text DEFAULT '' NOT NULL,
	"footer_text" text DEFAULT '' NOT NULL,
	"principal_name" text DEFAULT '' NOT NULL,
	"logo_key" text,
	"logo_type" text,
	"signature_key" text,
	"signature_type" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_themes_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "document_themes_campus_uq" UNIQUE("tenant_id","campus_id"),
	CONSTRAINT "document_themes_accent_chk" CHECK ("document_themes"."accent" ~ '^#[0-9a-f]{6}$'),
	CONSTRAINT "document_themes_text_chk" CHECK (char_length("document_themes"."header_line") <= 120 and char_length("document_themes"."footer_text") <= 160 and char_length("document_themes"."principal_name") <= 80),
	CONSTRAINT "document_themes_image_chk" CHECK (("document_themes"."logo_key" is null) = ("document_themes"."logo_type" is null) and ("document_themes"."signature_key" is null) = ("document_themes"."signature_type" is null)
          and coalesce("document_themes"."logo_type", 'image/png') in ('image/png', 'image/jpeg')
          and coalesce("document_themes"."signature_type", 'image/png') in ('image/png', 'image/jpeg'))
);
--> statement-breakpoint
CREATE TABLE "id_cards" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"holder_kind" text NOT NULL,
	"student_id" uuid,
	"membership_id" uuid,
	"verify_token" text NOT NULL,
	"valid_until" date NOT NULL,
	"issued_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	CONSTRAINT "id_cards_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "id_cards_token_uq" UNIQUE("verify_token"),
	CONSTRAINT "id_cards_holder_chk" CHECK (("id_cards"."holder_kind" = 'student' and "id_cards"."student_id" is not null and "id_cards"."membership_id" is null)
          or ("id_cards"."holder_kind" = 'staff' and "id_cards"."membership_id" is not null and "id_cards"."student_id" is null)),
	CONSTRAINT "id_cards_token_chk" CHECK ("id_cards"."verify_token" ~ '^[A-Za-z0-9_-]{22}$')
);
--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_issued_by_users_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_student_fk" FOREIGN KEY ("tenant_id","student_id") REFERENCES "public"."students"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_themes" ADD CONSTRAINT "document_themes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_themes" ADD CONSTRAINT "document_themes_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_themes" ADD CONSTRAINT "document_themes_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "id_cards" ADD CONSTRAINT "id_cards_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "id_cards" ADD CONSTRAINT "id_cards_issued_by_users_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "id_cards" ADD CONSTRAINT "id_cards_revoked_by_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "id_cards" ADD CONSTRAINT "id_cards_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "id_cards" ADD CONSTRAINT "id_cards_student_fk" FOREIGN KEY ("tenant_id","student_id") REFERENCES "public"."students"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "id_cards" ADD CONSTRAINT "id_cards_membership_fk" FOREIGN KEY ("tenant_id","membership_id") REFERENCES "public"."tenant_memberships"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "certificates_student_idx" ON "certificates" USING btree ("tenant_id","student_id");--> statement-breakpoint
CREATE INDEX "certificates_campus_idx" ON "certificates" USING btree ("tenant_id","campus_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "id_cards_student_active_uq" ON "id_cards" USING btree ("tenant_id","student_id") WHERE "id_cards"."student_id" is not null and "id_cards"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "id_cards_staff_active_uq" ON "id_cards" USING btree ("tenant_id","membership_id") WHERE "id_cards"."membership_id" is not null and "id_cards"."revoked_at" is null;