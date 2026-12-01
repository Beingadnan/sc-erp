-- Phase 13: messaging, automatic notifications and the in-app bell.
SELECT app.enable_tenant_rls('messaging_settings');
--> statement-breakpoint
SELECT app.enable_tenant_rls('message_templates');
--> statement-breakpoint
SELECT app.enable_tenant_rls('messages');
--> statement-breakpoint
SELECT app.enable_tenant_rls('message_deliveries');
--> statement-breakpoint
SELECT app.enable_tenant_rls('notification_rules');
--> statement-breakpoint
SELECT app.enable_tenant_rls('user_notifications');
--> statement-breakpoint
REVOKE ALL ON messaging_settings, message_templates, messages, message_deliveries,
  notification_rules, user_notifications FROM erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON messaging_settings TO erp_app;
--> statement-breakpoint
GRANT UPDATE (sms_enabled, whatsapp_enabled, email_enabled, monthly_sms_limit, updated_at)
  ON messaging_settings TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON message_templates TO erp_app;
--> statement-breakpoint
GRANT UPDATE (name, body, sms_template_id, whatsapp_template, status, updated_at)
  ON message_templates TO erp_app;
--> statement-breakpoint
-- A sent message is a record: never edited or deleted by the application.
GRANT SELECT, INSERT ON messages TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON message_deliveries TO erp_app;
--> statement-breakpoint
GRANT UPDATE (status, provider_ref, error, attempts, sent_at, updated_at)
  ON message_deliveries TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON notification_rules TO erp_app;
--> statement-breakpoint
GRANT UPDATE (enabled, channels, template_id, updated_at) ON notification_rules TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON user_notifications TO erp_app;
--> statement-breakpoint
GRANT UPDATE (read_at) ON user_notifications TO erp_app;
--> statement-breakpoint
CREATE TRIGGER message_templates_forward BEFORE UPDATE OF status ON message_templates
  FOR EACH ROW EXECUTE FUNCTION app.check_forward_status('active>archived', 'archived>active');
--> statement-breakpoint
CREATE TRIGGER message_deliveries_forward BEFORE UPDATE OF status ON message_deliveries
  FOR EACH ROW EXECUTE FUNCTION app.check_forward_status(
    'queued>sent', 'queued>failed', 'queued>skipped', 'sent>delivered', 'sent>failed',
    'failed>queued');
--> statement-breakpoint
-- For the worker's recovery sweep: schools with deliveries still queued after p_minutes (their
-- queue job was lost or gave up). Returns tenant ids only; the worker then works inside each
-- tenant's own context. Visits each tenant with its context because of FORCE RLS.
CREATE FUNCTION app.messages_stuck_tenants(p_minutes integer, p_limit integer) RETURNS SETOF uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  t record;
  v_prev text := current_setting('app.tenant_id', true);
  v_found integer := 0;
BEGIN
  FOR t IN SELECT id FROM public.tenants WHERE status = 'active' ORDER BY id LOOP
    PERFORM set_config('app.tenant_id', t.id::text, true);
    IF EXISTS (SELECT 1 FROM public.message_deliveries
                WHERE status = 'queued'
                  AND created_at < now() - make_interval(mins => greatest(p_minutes, 1))) THEN
      v_found := v_found + 1;
      RETURN NEXT t.id;
      EXIT WHEN v_found >= least(greatest(p_limit, 1), 500);
    END IF;
  END LOOP;
  PERFORM set_config('app.tenant_id', coalesce(v_prev, ''), true);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.messages_stuck_tenants(integer, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.messages_stuck_tenants(integer, integer) TO erp_app;
--> statement-breakpoint
INSERT INTO permissions (key, module, description, sort_order) VALUES
  ('messages.send', 'communication', 'Send messages by app, SMS, WhatsApp and email; see sent messages', 141),
  ('messages.configure', 'communication', 'Messaging settings, templates and automatic messages', 142);
--> statement-breakpoint
INSERT INTO system_role_template_permissions (role_key, permission_key) VALUES
  ('owner', 'messages.send'), ('owner', 'messages.configure'),
  ('school_admin', 'messages.send'), ('school_admin', 'messages.configure'),
  ('principal', 'messages.send'), ('principal', 'messages.configure'),
  ('vice_principal', 'messages.send'), ('receptionist', 'messages.send'),
  ('admission_officer', 'messages.send');
--> statement-breakpoint
SELECT app.sync_system_role_permissions();
