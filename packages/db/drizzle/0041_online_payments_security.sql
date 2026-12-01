-- Phase 14: online payments, settlements, advance-payment discount rules.
SELECT app.enable_tenant_rls('payment_gateways');
--> statement-breakpoint
SELECT app.enable_tenant_rls('online_payment_orders');
--> statement-breakpoint
SELECT app.enable_tenant_rls('gateway_settlements');
--> statement-breakpoint
SELECT app.enable_tenant_rls('fee_discount_rules');
--> statement-breakpoint
REVOKE ALL ON payment_gateways, online_payment_orders, gateway_settlements, fee_discount_rules
  FROM erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON payment_gateways TO erp_app;
--> statement-breakpoint
GRANT UPDATE (provider, key_id, key_secret_enc, webhook_secret_enc, enabled, updated_by, updated_at)
  ON payment_gateways TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON online_payment_orders TO erp_app;
--> statement-breakpoint
GRANT UPDATE (status, provider_payment_id, failure_reason, payment_id, paid_at)
  ON online_payment_orders TO erp_app;
--> statement-breakpoint
-- A settlement is a posted record: never edited or deleted.
GRANT SELECT, INSERT ON gateway_settlements TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON fee_discount_rules TO erp_app;
--> statement-breakpoint
GRANT UPDATE (name, min_installments, percent_bp, max_discount, fee_head_id, active, updated_at)
  ON fee_discount_rules TO erp_app;
--> statement-breakpoint
-- An order is paid once; a failed one may still be paid if the gateway later captures it.
CREATE TRIGGER online_payment_orders_forward BEFORE UPDATE OF status ON online_payment_orders
  FOR EACH ROW EXECUTE FUNCTION app.check_forward_status('created>paid', 'created>failed', 'failed>paid');
--> statement-breakpoint
-- The gateway webhook knows only the gateway id from its URL. This finds the school, so the
-- API can verify the signature with that school's secret and then work under its RLS.
CREATE POLICY payment_gateway_lookup ON payment_gateways FOR SELECT TO CURRENT_USER
  USING (id::text = current_setting('app.payment_gateway_id', true));
--> statement-breakpoint
CREATE FUNCTION app.payment_gateway_lookup(p_gateway_id uuid)
RETURNS TABLE (tenant_id uuid, campus_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_prev text := current_setting('app.payment_gateway_id', true);
BEGIN
  IF p_gateway_id IS NULL THEN RETURN; END IF;
  PERFORM set_config('app.payment_gateway_id', p_gateway_id::text, true);
  RETURN QUERY SELECT g.tenant_id, g.campus_id FROM public.payment_gateways g
    JOIN public.tenants t ON t.id = g.tenant_id AND t.status = 'active'
   WHERE g.id = p_gateway_id AND g.enabled;
  PERFORM set_config('app.payment_gateway_id', coalesce(v_prev, ''), true);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.payment_gateway_lookup(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.payment_gateway_lookup(uuid) TO erp_app;
