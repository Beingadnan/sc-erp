-- Phase 22: timetable generator — settings, teacher unavailability, periods per week.
SELECT app.enable_tenant_rls('timetable_settings');
--> statement-breakpoint
SELECT app.enable_tenant_rls('teacher_unavailability');
--> statement-breakpoint
REVOKE ALL ON timetable_settings, teacher_unavailability FROM erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON timetable_settings TO erp_app;
--> statement-breakpoint
GRANT UPDATE (days, teacher_max_per_day, updated_by, updated_at) ON timetable_settings TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON teacher_unavailability TO erp_app;
--> statement-breakpoint
GRANT UPDATE (periods_per_week, max_per_day, prefer_morning) ON class_subjects TO erp_app;
