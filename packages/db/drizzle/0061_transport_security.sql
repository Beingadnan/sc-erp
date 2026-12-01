-- Phase 24: transport — vehicles, routes, stops, students on routes.
SELECT app.enable_tenant_rls('transport_vehicles');
--> statement-breakpoint
SELECT app.enable_tenant_rls('transport_routes');
--> statement-breakpoint
SELECT app.enable_tenant_rls('transport_stops');
--> statement-breakpoint
SELECT app.enable_tenant_rls('transport_assignments');
--> statement-breakpoint
REVOKE ALL ON transport_vehicles, transport_routes, transport_stops, transport_assignments FROM erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON transport_vehicles TO erp_app;
--> statement-breakpoint
GRANT UPDATE (kind, capacity, driver_name, driver_phone, attendant_name, attendant_phone, insurance_until, fitness_until, permit_until, puc_until, status, updated_at) ON transport_vehicles TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON transport_routes TO erp_app;
--> statement-breakpoint
GRANT UPDATE (name, vehicle_id, fee_structure_id, status, updated_at) ON transport_routes TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON transport_stops TO erp_app;
--> statement-breakpoint
GRANT UPDATE (seq, name, pickup_at, drop_at, fee_structure_id) ON transport_stops TO erp_app;
--> statement-breakpoint
-- Placements are history: ended, never deleted or moved.
GRANT SELECT, INSERT ON transport_assignments TO erp_app;
--> statement-breakpoint
GRANT UPDATE (ends_on, ended_by) ON transport_assignments TO erp_app;
--> statement-breakpoint
CREATE FUNCTION app.transport_end_once() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF OLD.ends_on IS NOT NULL THEN
    RAISE EXCEPTION 'this placement has already ended' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER transport_assignments_end_once BEFORE UPDATE ON transport_assignments
  FOR EACH ROW EXECUTE FUNCTION app.transport_end_once();
--> statement-breakpoint
INSERT INTO permissions (key, module, description, sort_order) VALUES
  ('transport.manage', 'school', 'Transport: vehicles, routes, stops and students on routes', 112);
--> statement-breakpoint
INSERT INTO system_role_template_permissions (role_key, permission_key) VALUES
  ('owner', 'transport.manage'), ('school_admin', 'transport.manage'),
  ('principal', 'transport.manage'), ('transport_manager', 'transport.manage');
--> statement-breakpoint
SELECT app.sync_system_role_permissions();
