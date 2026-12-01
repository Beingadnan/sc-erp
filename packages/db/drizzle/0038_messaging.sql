CREATE TABLE "message_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"user_id" uuid,
	"recipient_name" text NOT NULL,
	"channel" text NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"body" text NOT NULL,
	"vars" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"provider_ref" text,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_deliveries_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "message_deliveries_channel_chk" CHECK ("message_deliveries"."channel" in ('in_app', 'sms', 'whatsapp', 'email')),
	CONSTRAINT "message_deliveries_status_chk" CHECK ("message_deliveries"."status" in ('queued', 'sent', 'delivered', 'failed', 'skipped')),
	CONSTRAINT "message_deliveries_attempts_chk" CHECK ("message_deliveries"."attempts" between 0 and 20)
);
--> statement-breakpoint
CREATE TABLE "message_templates" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"body" text NOT NULL,
	"sms_template_id" text,
	"whatsapp_template" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_templates_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "message_templates_name_uq" UNIQUE("tenant_id","name"),
	CONSTRAINT "message_templates_status_chk" CHECK ("message_templates"."status" in ('active', 'archived')),
	CONSTRAINT "message_templates_name_chk" CHECK (length("message_templates"."name") between 2 and 80),
	CONSTRAINT "message_templates_body_chk" CHECK (length("message_templates"."body") between 1 and 1000),
	CONSTRAINT "message_templates_ids_chk" CHECK (("message_templates"."sms_template_id" is null or "message_templates"."sms_template_id" ~ '^[A-Za-z0-9_-]{4,64}$')
        and ("message_templates"."whatsapp_template" is null or ("message_templates"."whatsapp_template" ~ '^[a-z0-9_]+$'
          and length("message_templates"."whatsapp_template") <= 512)))
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid,
	"kind" text DEFAULT 'manual' NOT NULL,
	"event" text,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"channels" text[] NOT NULL,
	"audience" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"template_id" uuid,
	"link" text,
	"recipients" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "messages_kind_chk" CHECK ("messages"."kind" in ('manual', 'automatic')),
	CONSTRAINT "messages_event_chk" CHECK (("messages"."kind" = 'manual') = ("messages"."event" is null)),
	CONSTRAINT "messages_title_chk" CHECK (length("messages"."title") between 1 and 200),
	CONSTRAINT "messages_body_chk" CHECK (length("messages"."body") between 1 and 1000),
	CONSTRAINT "messages_channels_chk" CHECK ("messages"."channels" <@ array['in_app', 'sms', 'whatsapp', 'email']::text[] and cardinality("messages"."channels") >= 1),
	CONSTRAINT "messages_link_chk" CHECK ("messages"."link" is null or "messages"."link" ~ '^/[A-Za-z0-9/_?=&.-]*$')
);
--> statement-breakpoint
CREATE TABLE "messaging_settings" (
	"tenant_id" uuid NOT NULL,
	"sms_enabled" boolean DEFAULT false NOT NULL,
	"whatsapp_enabled" boolean DEFAULT false NOT NULL,
	"email_enabled" boolean DEFAULT false NOT NULL,
	"monthly_sms_limit" integer DEFAULT 2000 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_settings_tenant_uq" UNIQUE("tenant_id"),
	CONSTRAINT "messaging_settings_limit_chk" CHECK ("messaging_settings"."monthly_sms_limit" between 0 and 1000000)
);
--> statement-breakpoint
CREATE TABLE "notification_rules" (
	"tenant_id" uuid NOT NULL,
	"event" text NOT NULL,
	"enabled" boolean NOT NULL,
	"channels" text[] NOT NULL,
	"template_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_rules_event_uq" UNIQUE("tenant_id","event"),
	CONSTRAINT "notification_rules_event_chk" CHECK ("notification_rules"."event" in ('attendance.absent', 'fees.payment_received', 'fees.cheque_bounced',
        'notice.published', 'homework.given', 'exam.results_published', 'leave.decided')),
	CONSTRAINT "notification_rules_channels_chk" CHECK ("notification_rules"."channels" <@ array['in_app', 'sms', 'whatsapp', 'email']::text[] and cardinality("notification_rules"."channels") >= 1)
);
--> statement-breakpoint
CREATE TABLE "user_notifications" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"message_id" uuid,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"link" text,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_notifications_tenant_id_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "message_deliveries" ADD CONSTRAINT "message_deliveries_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_deliveries" ADD CONSTRAINT "message_deliveries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_deliveries" ADD CONSTRAINT "message_deliveries_message_fk" FOREIGN KEY ("tenant_id","message_id") REFERENCES "public"."messages"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_templates" ADD CONSTRAINT "message_templates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_templates" ADD CONSTRAINT "message_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_template_fk" FOREIGN KEY ("tenant_id","template_id") REFERENCES "public"."message_templates"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_settings" ADD CONSTRAINT "messaging_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_rules" ADD CONSTRAINT "notification_rules_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_rules" ADD CONSTRAINT "notification_rules_template_fk" FOREIGN KEY ("tenant_id","template_id") REFERENCES "public"."message_templates"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_message_fk" FOREIGN KEY ("tenant_id","message_id") REFERENCES "public"."messages"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_deliveries_message_idx" ON "message_deliveries" USING btree ("tenant_id","message_id");--> statement-breakpoint
CREATE INDEX "message_deliveries_queued_idx" ON "message_deliveries" USING btree ("tenant_id","created_at") WHERE "message_deliveries"."status" = 'queued';--> statement-breakpoint
CREATE INDEX "messages_created_idx" ON "messages" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "user_notifications_user_idx" ON "user_notifications" USING btree ("tenant_id","user_id","created_at");