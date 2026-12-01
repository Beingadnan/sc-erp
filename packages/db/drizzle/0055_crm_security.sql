-- Phase 21: admissions CRM — inquiry follow-ups, assignment, interest and lost reasons.
SELECT app.enable_tenant_rls('inquiry_followups');
--> statement-breakpoint
REVOKE ALL ON inquiry_followups FROM erp_app;
--> statement-breakpoint
-- The follow-up history is append-only.
GRANT SELECT, INSERT ON inquiry_followups TO erp_app;
--> statement-breakpoint
GRANT UPDATE (assigned_to, interest, next_follow_up_on, lost_reason) ON admission_inquiries TO erp_app;
