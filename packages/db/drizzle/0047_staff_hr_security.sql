-- Phase 17: staff attendance, staff leave and staff tasks.
SELECT app.enable_tenant_rls('staff_attendance_settings');
--> statement-breakpoint
SELECT app.enable_tenant_rls('staff_attendance');
--> statement-breakpoint
SELECT app.enable_tenant_rls('leave_types');
--> statement-breakpoint
SELECT app.enable_tenant_rls('leave_allocations');
--> statement-breakpoint
SELECT app.enable_tenant_rls('staff_leave_requests');
--> statement-breakpoint
SELECT app.enable_tenant_rls('staff_tasks');
--> statement-breakpoint
SELECT app.enable_tenant_rls('staff_task_comments');
--> statement-breakpoint
REVOKE ALL ON staff_attendance_settings, staff_attendance, leave_types, leave_allocations,
  staff_leave_requests, staff_tasks, staff_task_comments FROM erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON staff_attendance_settings TO erp_app;
--> statement-breakpoint
GRANT UPDATE (starts_at, late_after_minutes, half_day_after, self_check_in, require_qr, geo_lat, geo_lng, geo_radius_m, updated_by, updated_at) ON staff_attendance_settings TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON staff_attendance TO erp_app;
--> statement-breakpoint
GRANT UPDATE (status, check_in_at, check_out_at, source, note, marked_by, updated_at) ON staff_attendance TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON leave_types TO erp_app;
--> statement-breakpoint
GRANT UPDATE (name, paid, days_per_year, carry_forward_max, active, sort_order) ON leave_types TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON leave_allocations TO erp_app;
--> statement-breakpoint
GRANT UPDATE (carried, adjusted, updated_by, updated_at) ON leave_allocations TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON staff_leave_requests TO erp_app;
--> statement-breakpoint
GRANT UPDATE (status, decided_by, decided_at, decision_note) ON staff_leave_requests TO erp_app;
--> statement-breakpoint
CREATE TRIGGER staff_leave_requests_status BEFORE UPDATE OF status ON staff_leave_requests
  FOR EACH ROW EXECUTE FUNCTION app.check_forward_status('pending>approved', 'pending>rejected', 'pending>cancelled', 'approved>cancelled');
--> statement-breakpoint
GRANT SELECT, INSERT ON staff_tasks TO erp_app;
--> statement-breakpoint
GRANT UPDATE (title, details, assigned_to, due_on, priority, status, completed_at, updated_at) ON staff_tasks TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON staff_task_comments TO erp_app;
--> statement-breakpoint
INSERT INTO permissions (key, module, description, sort_order) VALUES
  ('staff.attendance', 'people', 'Mark and view staff attendance; attendance rules and the reception QR', 23),
  ('staff.leave', 'people', 'Leave types and balances; approve or reject staff leave', 24),
  ('tasks.manage', 'people', 'Give tasks to staff and see everyone''s tasks', 25);
--> statement-breakpoint
INSERT INTO system_role_template_permissions (role_key, permission_key) VALUES
  ('owner', 'staff.attendance'), ('owner', 'staff.leave'), ('owner', 'tasks.manage'),
  ('school_admin', 'staff.attendance'), ('school_admin', 'staff.leave'), ('school_admin', 'tasks.manage'),
  ('principal', 'staff.attendance'), ('principal', 'staff.leave'), ('principal', 'tasks.manage'),
  ('vice_principal', 'staff.attendance'), ('vice_principal', 'staff.leave'), ('vice_principal', 'tasks.manage'),
  ('hr_manager', 'staff.attendance'), ('hr_manager', 'staff.leave'),
  ('academic_coordinator', 'tasks.manage'), ('receptionist', 'staff.attendance');
--> statement-breakpoint
SELECT app.sync_system_role_permissions();
