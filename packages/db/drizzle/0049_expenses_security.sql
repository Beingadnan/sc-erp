-- Phase 18: expenses, staff claims, budgets, vendors, cash handovers and deposits.
SELECT app.enable_tenant_rls('expense_categories');
--> statement-breakpoint
SELECT app.enable_tenant_rls('vendors');
--> statement-breakpoint
SELECT app.enable_tenant_rls('expense_settings');
--> statement-breakpoint
SELECT app.enable_tenant_rls('expenses');
--> statement-breakpoint
SELECT app.enable_tenant_rls('expense_budgets');
--> statement-breakpoint
SELECT app.enable_tenant_rls('cash_transfers');
--> statement-breakpoint
REVOKE ALL ON expense_categories, vendors, expense_settings, expenses, expense_budgets, cash_transfers FROM erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON expense_categories TO erp_app;
--> statement-breakpoint
GRANT UPDATE (name, description, active) ON expense_categories TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON vendors TO erp_app;
--> statement-breakpoint
GRANT UPDATE (name, contact_person, phone, email, address, gstin, pan, upi_id, bank_name, account_number, ifsc, notes, active) ON vendors TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON expense_settings TO erp_app;
--> statement-breakpoint
GRANT UPDATE (approval_above, updated_by, updated_at) ON expense_settings TO erp_app;
--> statement-breakpoint
-- Expenses are never deleted; amount and category change only while not yet paid (checked below).
GRANT SELECT, INSERT ON expenses TO erp_app;
--> statement-breakpoint
GRANT UPDATE (spent_on, category_id, vendor_id, amount, description, status, mode, reference, paid_on, paid_by, journal_id, bill_key, bill_type, bill_name, decided_by, decided_at, note) ON expenses TO erp_app;
--> statement-breakpoint
CREATE TRIGGER expenses_forward BEFORE UPDATE OF status ON expenses
  FOR EACH ROW EXECUTE FUNCTION app.check_forward_status('pending>approved', 'pending>rejected', 'pending>cancelled', 'approved>paid', 'approved>cancelled', 'paid>cancelled');
--> statement-breakpoint
-- What was paid stays as it was paid.
CREATE FUNCTION app.expenses_paid_frozen() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF OLD.status IN ('paid', 'cancelled', 'rejected') AND (
       NEW.amount IS DISTINCT FROM OLD.amount OR NEW.category_id IS DISTINCT FROM OLD.category_id
    OR NEW.spent_on IS DISTINCT FROM OLD.spent_on OR NEW.mode IS DISTINCT FROM OLD.mode
    OR NEW.paid_on IS DISTINCT FROM OLD.paid_on OR NEW.journal_id IS DISTINCT FROM OLD.journal_id) THEN
    RAISE EXCEPTION 'a closed expense cannot be changed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER expenses_paid_frozen BEFORE UPDATE ON expenses
  FOR EACH ROW EXECUTE FUNCTION app.expenses_paid_frozen();
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON expense_budgets TO erp_app;
--> statement-breakpoint
GRANT UPDATE (amount, updated_by, updated_at) ON expense_budgets TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON cash_transfers TO erp_app;
--> statement-breakpoint
INSERT INTO permissions (key, module, description, sort_order) VALUES
  ('expenses.manage', 'fees', 'Record and pay expenses and staff claims; categories, vendors, budgets; bank deposits', 96),
  ('expenses.approve', 'fees', 'Approve or reject expenses and staff claims above the limit', 97);
--> statement-breakpoint
INSERT INTO system_role_template_permissions (role_key, permission_key) VALUES
  ('owner', 'expenses.manage'), ('owner', 'expenses.approve'),
  ('school_admin', 'expenses.manage'), ('school_admin', 'expenses.approve'),
  ('principal', 'expenses.approve'),
  ('accountant', 'expenses.manage');
--> statement-breakpoint
SELECT app.sync_system_role_permissions();
