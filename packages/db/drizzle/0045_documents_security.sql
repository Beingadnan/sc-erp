-- Phase 16: document themes, certificates, ID cards.
SELECT app.enable_tenant_rls('document_themes');
--> statement-breakpoint
SELECT app.enable_tenant_rls('certificates');
--> statement-breakpoint
SELECT app.enable_tenant_rls('id_cards');
--> statement-breakpoint
REVOKE ALL ON document_themes, certificates, id_cards FROM erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON document_themes TO erp_app;
--> statement-breakpoint
GRANT UPDATE (accent, header_line, footer_text, principal_name, logo_key, logo_type, signature_key, signature_type, updated_by, updated_at) ON document_themes TO erp_app;
--> statement-breakpoint
-- Certificates are never edited or deleted, only cancelled (the register keeps every number).
GRANT SELECT, INSERT ON certificates TO erp_app;
--> statement-breakpoint
GRANT UPDATE (cancelled_at, cancelled_by, cancel_reason) ON certificates TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON id_cards TO erp_app;
--> statement-breakpoint
GRANT UPDATE (revoked_at, revoked_by) ON id_cards TO erp_app;
--> statement-breakpoint
-- A cancelled certificate or revoked card stays that way.
CREATE FUNCTION app.documents_no_undo() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  -- Nested IFs: a record field that the table lacks must not be read at all.
  IF TG_TABLE_NAME = 'certificates' THEN
    IF OLD.cancelled_at IS NOT NULL THEN
      RAISE EXCEPTION 'certificate already cancelled' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'id_cards' THEN
    IF OLD.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'id card already revoked' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER certificates_no_undo BEFORE UPDATE ON certificates
  FOR EACH ROW EXECUTE FUNCTION app.documents_no_undo();
--> statement-breakpoint
CREATE TRIGGER id_cards_no_undo BEFORE UPDATE ON id_cards
  FOR EACH ROW EXECUTE FUNCTION app.documents_no_undo();
--> statement-breakpoint
-- The public verify page knows only the token printed in the QR code. These find the school, so
-- the API can then read the document under that school's RLS.
CREATE POLICY certificates_token_lookup ON certificates FOR SELECT TO CURRENT_USER
  USING (verify_token = current_setting('app.document_token', true));
--> statement-breakpoint
CREATE POLICY id_cards_token_lookup ON id_cards FOR SELECT TO CURRENT_USER
  USING (verify_token = current_setting('app.document_token', true));
--> statement-breakpoint
CREATE FUNCTION app.document_lookup(p_token text)
RETURNS TABLE (tenant_id uuid, doc_kind text, doc_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  v_prev text := current_setting('app.document_token', true);
BEGIN
  IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{22}$' THEN RETURN; END IF;
  PERFORM set_config('app.document_token', p_token, true);
  RETURN QUERY
    SELECT c.tenant_id, 'certificate'::text, c.id FROM public.certificates c
      JOIN public.tenants t ON t.id = c.tenant_id AND t.status = 'active'
     WHERE c.verify_token = p_token
    UNION ALL
    SELECT i.tenant_id, 'id_card'::text, i.id FROM public.id_cards i
      JOIN public.tenants t ON t.id = i.tenant_id AND t.status = 'active'
     WHERE i.verify_token = p_token;
  PERFORM set_config('app.document_token', coalesce(v_prev, ''), true);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.document_lookup(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.document_lookup(text) TO erp_app;
