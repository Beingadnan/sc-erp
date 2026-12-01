-- Phase 12: exam rules per campus (rank rule).
SELECT app.enable_tenant_rls('exam_settings');
--> statement-breakpoint
REVOKE ALL ON exam_settings FROM erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON exam_settings TO erp_app;
--> statement-breakpoint
GRANT UPDATE (rank_rule, updated_at) ON exam_settings TO erp_app;
--> statement-breakpoint
-- Campuses that already exist keep ranking everyone, as before Phase 12. New campuses get the
-- default (only students who passed every subject are ranked). Each tenant is visited with its
-- own context so the forced RLS on campuses lets the rows through.
DO $$
DECLARE
  t record;
  v_prev text := current_setting('app.tenant_id', true);
BEGIN
  FOR t IN SELECT id FROM public.tenants LOOP
    PERFORM set_config('app.tenant_id', t.id::text, true);
    INSERT INTO public.exam_settings (tenant_id, campus_id, rank_rule)
      SELECT c.tenant_id, c.id, 'everyone' FROM public.campuses c WHERE c.tenant_id = t.id
      ON CONFLICT (tenant_id, campus_id) DO NOTHING;
  END LOOP;
  PERFORM set_config('app.tenant_id', coalesce(v_prev, ''), true);
END $$;
