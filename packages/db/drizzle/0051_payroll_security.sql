-- Phase 19: payroll. Salary data is sensitive: RLS, column grants, and only payroll staff or
-- the employee themself (checked in the API) can read a slip.
SELECT app.enable_tenant_rls('payroll_settings');
--> statement-breakpoint
SELECT app.enable_tenant_rls('salary_structures');
--> statement-breakpoint
SELECT app.enable_tenant_rls('staff_overtime');
--> statement-breakpoint
SELECT app.enable_tenant_rls('payroll_runs');
--> statement-breakpoint
SELECT app.enable_tenant_rls('payslips');
--> statement-breakpoint
REVOKE ALL ON payroll_settings, salary_structures, staff_overtime, payroll_runs, payslips FROM erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON payroll_settings TO erp_app;
--> statement-breakpoint
GRANT UPDATE (lop_basis, pay_day, pf_enabled, pf_employee_bp, pf_employer_bp, pf_wage_cap, esi_enabled, esi_employee_bp, esi_employer_bp, esi_wage_limit, pt_enabled, pt_amount, overtime_per_day, updated_by, updated_at) ON payroll_settings TO erp_app;
--> statement-breakpoint
-- A structure is never edited in place (slips keep their own copy); a new one ends the old one.
GRANT SELECT, INSERT, DELETE ON salary_structures TO erp_app;
--> statement-breakpoint
GRANT UPDATE (effective_to) ON salary_structures TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON staff_overtime TO erp_app;
--> statement-breakpoint
GRANT UPDATE (status, decided_by, decided_at) ON staff_overtime TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON payroll_runs TO erp_app;
--> statement-breakpoint
GRANT UPDATE (status, gross, deductions, net, employer_cost, approved_by, approved_at, accrual_journal_id, paid_on, paid_by, pay_mode, pay_reference, payment_journal_id) ON payroll_runs TO erp_app;
--> statement-breakpoint
CREATE TRIGGER payroll_runs_forward BEFORE UPDATE OF status ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION app.check_forward_status('draft>approved', 'approved>paid');
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON payslips TO erp_app;
--> statement-breakpoint
GRANT UPDATE (working_days, lop_days, overtime_days, gross, deductions, net, employer_cost, adjustments, detail) ON payslips TO erp_app;
--> statement-breakpoint
-- Slips of an approved run are final, and an approved run cannot be deleted.
CREATE FUNCTION app.payroll_locked() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE v_status text;
BEGIN
  IF TG_TABLE_NAME = 'payroll_runs' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'an approved payroll cannot be deleted' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;
  SELECT status INTO v_status FROM public.payroll_runs WHERE id = OLD.run_id;
  IF v_status IS DISTINCT FROM 'draft' AND v_status IS NOT NULL THEN
    RAISE EXCEPTION 'payslips of an approved payroll are final' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payslips_locked BEFORE UPDATE OR DELETE ON payslips
  FOR EACH ROW EXECUTE FUNCTION app.payroll_locked();
--> statement-breakpoint
CREATE TRIGGER payroll_runs_locked BEFORE DELETE ON payroll_runs
  FOR EACH ROW EXECUTE FUNCTION app.payroll_locked();
--> statement-breakpoint
GRANT UPDATE (left_on, bank_name, bank_account, bank_ifsc, pan) ON staff_profiles TO erp_app;
--> statement-breakpoint
ALTER TABLE staff_profiles ADD CONSTRAINT staff_profiles_bank_chk CHECK (
  bank_account ~ '^[0-9]{0,20}$' AND bank_ifsc ~ '^([A-Z]{4}0[A-Z0-9]{6})?$'
  AND (pan IS NULL OR pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$')
);
--> statement-breakpoint
INSERT INTO permissions (key, module, description, sort_order) VALUES
  ('payroll.manage', 'people', 'Salary structures, overtime, prepare and pay monthly payroll, bank sheets', 26),
  ('payroll.approve', 'people', 'Approve the monthly payroll (locks the slips and posts salaries)', 27);
--> statement-breakpoint
INSERT INTO system_role_template_permissions (role_key, permission_key) VALUES
  ('owner', 'payroll.manage'), ('owner', 'payroll.approve'),
  ('school_admin', 'payroll.manage'), ('school_admin', 'payroll.approve'),
  ('principal', 'payroll.approve'),
  ('hr_manager', 'payroll.manage'), ('accountant', 'payroll.manage');
--> statement-breakpoint
SELECT app.sync_system_role_permissions();
