CREATE TABLE "transport_assignments" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"route_id" uuid NOT NULL,
	"stop_id" uuid NOT NULL,
	"direction" text DEFAULT 'both' NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"fee_assignment_id" uuid,
	"assigned_by" uuid,
	"ended_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transport_assignments_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "transport_assignments_direction_chk" CHECK ("transport_assignments"."direction" in ('both', 'pickup', 'drop')),
	CONSTRAINT "transport_assignments_dates_chk" CHECK ("transport_assignments"."ends_on" is null or "transport_assignments"."ends_on" >= "transport_assignments"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "transport_routes" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"name" text NOT NULL,
	"vehicle_id" uuid,
	"fee_structure_id" uuid,
	"status" text DEFAULT 'active' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transport_routes_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "transport_routes_name_uq" UNIQUE("tenant_id","campus_id","name"),
	CONSTRAINT "transport_routes_name_chk" CHECK (char_length("transport_routes"."name") between 2 and 60),
	CONSTRAINT "transport_routes_status_chk" CHECK ("transport_routes"."status" in ('active', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "transport_stops" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"route_id" uuid NOT NULL,
	"seq" smallint NOT NULL,
	"name" text NOT NULL,
	"pickup_at" time,
	"drop_at" time,
	"fee_structure_id" uuid,
	CONSTRAINT "transport_stops_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "transport_stops_name_chk" CHECK (char_length("transport_stops"."name") between 2 and 80),
	CONSTRAINT "transport_stops_seq_chk" CHECK ("transport_stops"."seq" between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "transport_vehicles" (
	"id" uuid PRIMARY KEY DEFAULT app.uuid_v7() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"campus_id" uuid NOT NULL,
	"number" text NOT NULL,
	"kind" text DEFAULT 'bus' NOT NULL,
	"capacity" smallint NOT NULL,
	"driver_name" text DEFAULT '' NOT NULL,
	"driver_phone" text DEFAULT '' NOT NULL,
	"attendant_name" text DEFAULT '' NOT NULL,
	"attendant_phone" text DEFAULT '' NOT NULL,
	"insurance_until" date,
	"fitness_until" date,
	"permit_until" date,
	"puc_until" date,
	"status" text DEFAULT 'active' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transport_vehicles_tenant_id_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "transport_vehicles_number_uq" UNIQUE("tenant_id","number"),
	CONSTRAINT "transport_vehicles_number_chk" CHECK ("transport_vehicles"."number" ~ '^[A-Z0-9 -]{4,15}$'),
	CONSTRAINT "transport_vehicles_kind_chk" CHECK ("transport_vehicles"."kind" in ('bus', 'van', 'auto', 'other')),
	CONSTRAINT "transport_vehicles_capacity_chk" CHECK ("transport_vehicles"."capacity" between 1 and 100),
	CONSTRAINT "transport_vehicles_driver_phone_chk" CHECK ("transport_vehicles"."driver_phone" ~ '^([0-9]{10})?$'),
	CONSTRAINT "transport_vehicles_attendant_phone_chk" CHECK ("transport_vehicles"."attendant_phone" ~ '^([0-9]{10})?$'),
	CONSTRAINT "transport_vehicles_names_chk" CHECK (char_length("transport_vehicles"."driver_name") <= 80 and char_length("transport_vehicles"."attendant_name") <= 80),
	CONSTRAINT "transport_vehicles_status_chk" CHECK ("transport_vehicles"."status" in ('active', 'retired'))
);
--> statement-breakpoint
ALTER TABLE "transport_assignments" ADD CONSTRAINT "transport_assignments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_assignments" ADD CONSTRAINT "transport_assignments_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_assignments" ADD CONSTRAINT "transport_assignments_ended_by_users_id_fk" FOREIGN KEY ("ended_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_assignments" ADD CONSTRAINT "transport_assignments_student_fk" FOREIGN KEY ("tenant_id","student_id") REFERENCES "public"."students"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_assignments" ADD CONSTRAINT "transport_assignments_route_fk" FOREIGN KEY ("tenant_id","route_id") REFERENCES "public"."transport_routes"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_assignments" ADD CONSTRAINT "transport_assignments_stop_fk" FOREIGN KEY ("tenant_id","stop_id") REFERENCES "public"."transport_stops"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_assignments" ADD CONSTRAINT "transport_assignments_fee_fk" FOREIGN KEY ("tenant_id","fee_assignment_id") REFERENCES "public"."fee_assignments"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_routes" ADD CONSTRAINT "transport_routes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_routes" ADD CONSTRAINT "transport_routes_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_routes" ADD CONSTRAINT "transport_routes_vehicle_fk" FOREIGN KEY ("tenant_id","vehicle_id") REFERENCES "public"."transport_vehicles"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_routes" ADD CONSTRAINT "transport_routes_fee_fk" FOREIGN KEY ("tenant_id","fee_structure_id") REFERENCES "public"."fee_structures"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_stops" ADD CONSTRAINT "transport_stops_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_stops" ADD CONSTRAINT "transport_stops_route_fk" FOREIGN KEY ("tenant_id","route_id") REFERENCES "public"."transport_routes"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_stops" ADD CONSTRAINT "transport_stops_fee_fk" FOREIGN KEY ("tenant_id","fee_structure_id") REFERENCES "public"."fee_structures"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_vehicles" ADD CONSTRAINT "transport_vehicles_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transport_vehicles" ADD CONSTRAINT "transport_vehicles_campus_fk" FOREIGN KEY ("tenant_id","campus_id") REFERENCES "public"."campuses"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "transport_assignments_active_uq" ON "transport_assignments" USING btree ("tenant_id","student_id") WHERE "transport_assignments"."ends_on" is null;--> statement-breakpoint
CREATE INDEX "transport_assignments_route_idx" ON "transport_assignments" USING btree ("tenant_id","route_id");--> statement-breakpoint
CREATE INDEX "transport_stops_route_idx" ON "transport_stops" USING btree ("tenant_id","route_id","seq");