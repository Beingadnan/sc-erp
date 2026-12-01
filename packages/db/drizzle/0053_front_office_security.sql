-- Phase 20: front office — visitor book, gate passes, call and post log, complaints.
SELECT app.enable_tenant_rls('visitors');
--> statement-breakpoint
SELECT app.enable_tenant_rls('gate_passes');
--> statement-breakpoint
SELECT app.enable_tenant_rls('desk_logs');
--> statement-breakpoint
SELECT app.enable_tenant_rls('complaints');
--> statement-breakpoint
REVOKE ALL ON visitors, gate_passes, desk_logs, complaints FROM erp_app;
--> statement-breakpoint
-- The visitor book and gate passes are records: never deleted, only checked out or cancelled.
GRANT SELECT, INSERT ON visitors TO erp_app;
--> statement-breakpoint
GRANT UPDATE (out_at, checked_out_by, note) ON visitors TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON gate_passes TO erp_app;
--> statement-breakpoint
GRANT UPDATE (cancelled_at, cancelled_by) ON gate_passes TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON desk_logs TO erp_app;
--> statement-breakpoint
GRANT UPDATE (reference, note, follow_up_on, done) ON desk_logs TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON complaints TO erp_app;
--> statement-breakpoint
GRANT UPDATE (category, status, assigned_to, resolution, resolved_at, updated_at) ON complaints TO erp_app;
--> statement-breakpoint
CREATE TRIGGER complaints_forward BEFORE UPDATE OF status ON complaints
  FOR EACH ROW EXECUTE FUNCTION app.check_forward_status('open>in_progress', 'open>resolved', 'in_progress>resolved', 'resolved>in_progress');
--> statement-breakpoint
-- A check-out or a cancellation, once written, stays.
CREATE FUNCTION app.front_office_once() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_TABLE_NAME = 'visitors' THEN
    IF OLD.out_at IS NOT NULL AND NEW.out_at IS DISTINCT FROM OLD.out_at THEN
      RAISE EXCEPTION 'the visitor is already checked out' USING ERRCODE = '23514';
    END IF;
  ELSIF OLD.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'the gate pass is already cancelled' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER visitors_once BEFORE UPDATE ON visitors
  FOR EACH ROW EXECUTE FUNCTION app.front_office_once();
--> statement-breakpoint
CREATE TRIGGER gate_passes_once BEFORE UPDATE ON gate_passes
  FOR EACH ROW EXECUTE FUNCTION app.front_office_once();
--> statement-breakpoint
INSERT INTO permissions (key, module, description, sort_order) VALUES
  ('frontoffice.manage', 'school', 'Front desk: visitor book, gate passes, calls and post, taking complaints', 110),
  ('complaints.manage', 'school', 'See all complaints, assign and resolve them', 111);
--> statement-breakpoint
INSERT INTO system_role_template_permissions (role_key, permission_key) VALUES
  ('owner', 'frontoffice.manage'), ('owner', 'complaints.manage'),
  ('school_admin', 'frontoffice.manage'), ('school_admin', 'complaints.manage'),
  ('principal', 'frontoffice.manage'), ('principal', 'complaints.manage'),
  ('vice_principal', 'frontoffice.manage'), ('vice_principal', 'complaints.manage'),
  ('receptionist', 'frontoffice.manage');
--> statement-breakpoint
SELECT app.sync_system_role_permissions();
