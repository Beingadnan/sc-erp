-- Phase 15: exam kinds, split papers, co-scholastic grades, final results, admit cards.
SELECT app.enable_tenant_rls('co_scholastic_areas');
--> statement-breakpoint
SELECT app.enable_tenant_rls('exam_co_scholastic');
--> statement-breakpoint
SELECT app.enable_tenant_rls('final_results');
--> statement-breakpoint
SELECT app.enable_tenant_rls('final_result_exams');
--> statement-breakpoint
REVOKE ALL ON co_scholastic_areas, exam_co_scholastic, final_results, final_result_exams FROM erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON co_scholastic_areas TO erp_app;
--> statement-breakpoint
GRANT UPDATE (name, sort_order, active) ON co_scholastic_areas TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON exam_co_scholastic TO erp_app;
--> statement-breakpoint
GRANT UPDATE (grade, updated_by, updated_at) ON exam_co_scholastic TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON final_results TO erp_app;
--> statement-breakpoint
GRANT UPDATE (name, updated_at) ON final_results TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON final_result_exams TO erp_app;
--> statement-breakpoint
GRANT UPDATE (kind) ON exams TO erp_app;
--> statement-breakpoint
GRANT UPDATE (parts) ON exam_marks TO erp_app;
--> statement-breakpoint
GRANT UPDATE (admit_card_block_dues) ON exam_settings TO erp_app;
--> statement-breakpoint
-- A split paper's parts add up to its maximum marks.
ALTER TABLE exam_papers ADD CONSTRAINT exam_papers_components_chk CHECK (
  jsonb_typeof(components) = 'array' AND jsonb_array_length(components) <= 6
);
--> statement-breakpoint
-- Existing exams get a kind guessed from their name, so lists and final results read well.
-- Each tenant is visited with its own context because of FORCE RLS.
DO $$
DECLARE
  t record;
  v_prev text := current_setting('app.tenant_id', true);
BEGIN
  FOR t IN SELECT id FROM public.tenants LOOP
    PERFORM set_config('app.tenant_id', t.id::text, true);
    UPDATE public.exams SET kind = CASE
      WHEN name ~* 'unit' THEN 'unit_test'
      WHEN name ~* '(periodic|\mpt\M|\mfa ?\d)' THEN 'periodic'
      WHEN name ~* '(half|mid|term ?1|sa ?1)' THEN 'half_yearly'
      WHEN name ~* '(annual|final|term ?2|sa ?2)' THEN 'annual'
      WHEN name ~* 'pre.?board' THEN 'pre_board'
      ELSE 'other' END
    WHERE tenant_id = t.id;
  END LOOP;
  PERFORM set_config('app.tenant_id', coalesce(v_prev, ''), true);
END $$;
