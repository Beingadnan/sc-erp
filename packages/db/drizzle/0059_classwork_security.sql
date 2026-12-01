-- Phase 23: homework checking, syllabus and progress, online classes.
SELECT app.enable_tenant_rls('homework_checks');
--> statement-breakpoint
SELECT app.enable_tenant_rls('syllabus_topics');
--> statement-breakpoint
SELECT app.enable_tenant_rls('syllabus_progress');
--> statement-breakpoint
SELECT app.enable_tenant_rls('online_classes');
--> statement-breakpoint
SELECT app.enable_tenant_rls('online_class_joins');
--> statement-breakpoint
REVOKE ALL ON homework_checks, syllabus_topics, syllabus_progress, online_classes, online_class_joins FROM erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON homework_checks TO erp_app;
--> statement-breakpoint
GRANT UPDATE (status, checked_by, checked_at) ON homework_checks TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON syllabus_topics TO erp_app;
--> statement-breakpoint
GRANT UPDATE (seq, title, planned_month, updated_by, updated_at) ON syllabus_topics TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON syllabus_progress TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON online_classes TO erp_app;
--> statement-breakpoint
GRANT UPDATE (status) ON online_classes TO erp_app;
--> statement-breakpoint
-- A cancelled class stays cancelled.
CREATE TRIGGER online_classes_forward BEFORE UPDATE OF status ON online_classes
  FOR EACH ROW EXECUTE FUNCTION app.check_forward_status('scheduled>cancelled');
--> statement-breakpoint
GRANT SELECT, INSERT ON online_class_joins TO erp_app;
