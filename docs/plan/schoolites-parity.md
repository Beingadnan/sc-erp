# Plan — features Schoolites has that we don't (Phases 12–30)

Status: draft for approval · Written 2026-12-01 · Baseline: Phase 11 on `main` (1e8f572), all
checks green (lint, typecheck, build, 360 tests, RLS check).

## 1. Where we are

Built (Phases 2–11): tenants, campuses, custom roles, audit log, outbox · academic years, classes,
sections, subjects, calendar, grading · public website + inquiries · students, guardians, documents,
admissions, TC, promotion, import · attendance (daily, leave, low attendance) · fees (heads,
structures, concessions, demands, ledger, counter, receipts, day closing, reports, refunds, pay to
school account with proof) · parent portal · teachers / who teaches what · timetable, substitutions,
homework, notices · exams, marks, report cards.

What Schoolites has that we lack was taken from a walk through its admin account on 2026-12-01
(31 modules). This plan covers every one of those gaps, grouped into phases that each ship on their
own.

## 2. Rules every phase follows (unchanged from Phases 2–11)

1. Every new table: `tenant_id`, `(tenant_id, id)` unique, composite FKs, CHECK constraints,
   `select app.enable_tenant_rls('t')`, column-level grants to `erp_app` (no blanket UPDATE),
   forward-only status triggers where a status exists.
2. Two migrations per phase: `00NN_<name>.sql` (tables) and `00NN_<name>_security.sql` (RLS,
   grants, permissions, role templates, `app.sync_system_role_permissions()`).
3. Permissions checked server-side with campus scope (`access.has(perm, campusId)`); the web only
   hides what the API already refuses.
4. Money: `Money` (paise, bigint) and `numeric(14,2)`; anything that moves money posts balanced
   journal entries to the existing ledger. Nothing financial is edited or deleted — it is reversed.
5. Personal data: Aadhaar and similar stay in the PII vault; no personal data in logs or job payloads.
6. External services (SMS, WhatsApp, payment gateway, Google/Teams) sit behind an adapter with a
   development implementation that logs to `.dev-mail/` like the mailer, so everything runs and is
   tested without accounts. Real keys are added later through environment variables.
7. Every write is audited; every slow or external action goes through the outbox → worker.
8. Done means: lint, typecheck, build, all tests (old + new), RLS check, a phase report in
   `docs/phase-reports/`, demo data in `scripts/seed-demo.mjs`, and a browser check of every new
   screen at desktop and phone width.

## 3. Phases, in build order

Order follows what schools pay for and use daily first, and what later phases depend on
(messaging before reminders; expenses before payroll postings; inventory before hostel/transport
charges).

| #   | Phase                                          | Size | Depends on |
| --- | ---------------------------------------------- | ---- | ---------- |
| 12  | Fixes from the 1 Dec browser audit             | S    | —          |
| 13  | Messaging & automated notifications            | L    | —          |
| 14  | Online fee payments & fee extras               | L    | 13         |
| 15  | Exams extras                                   | M    | —          |
| 16  | Documents, ID cards & certificates             | M    | 15         |
| 17  | Staff attendance, staff leave, tasks           | M    | 13         |
| 18  | Expenses & Day Book                            | M    | —          |
| 19  | Payroll                                        | L    | 17, 18     |
| 20  | Front office                                   | M    | 13         |
| 21  | CRM / leads & admissions extras                | M    | 13, 14     |
| 22  | Timetable extras & auto-generator              | L    | —          |
| 23  | Homework submissions, syllabus, online classes | M    | 13         |
| 24  | Transport                                      | L    | 14         |
| 25  | Library                                        | M    | —          |
| 26  | Inventory & school store                       | L    | 18         |
| 27  | Hostel                                         | M    | 20, 26     |
| 28  | Daycare, daily activities, gallery             | M    | 13         |
| 29  | LMS: quizzes, forums, learning paths           | L    | 23         |
| 30  | Installable app (PWA) & push                   | M    | 13         |

S ≈ half a session · M ≈ one session · L ≈ two sessions.

---

### Phase 12 — Fixes from the browser audit

- Who teaches what: no horizontal page scroll; the grid scrolls inside its card, Teachers panel stays visible.
- Teachers: Take attendance and exam results list only their own sections; a forbidden section says
  "You don't have access to this class" with a way back.
- Pages without permission show one clear message, no endless skeletons, no "Nothing recorded yet" under an error.
- Custom fields page inside the Settings shell (title, tabs, nav highlight) and linked from Settings.
- Fees: "Counter" tab; reports date boxes match the period shown.
- Exam rank rule as a setting: "rank everyone" (today) or "rank only students who passed all subjects".
- Audit log: readable summaries instead of raw JSON (JSON kept behind "Details").

### Phase 13 — Messaging & automated notifications

Schoolites: Communication (compose, inbox, sent, logs, automated notifications, templates,
messaging configuration), notification bell.

- Tables: `message_templates`, `messages` (one send), `message_recipients` (per person, per channel,
  delivery status), `notification_rules` (event → channels → audience), `user_notifications` (bell/inbox),
  `messaging_settings` (provider per channel, DLT sender id/template ids, quiet hours).
- Channels: in-app (bell + inbox), email, SMS (DLT-compliant templates), WhatsApp (BSP templates).
  Adapters: `ConsoleProvider` (dev), MSG91/Gupshup-style HTTP adapters behind env keys.
- Compose to: whole school, classes/sections, parents of selected students, staff, single person.
  Variables `{student_name}`, `{due_amount}`, … filled per recipient.
- Automated rules (on/off per school): fee due in N days, fee overdue, student absent today,
  notice published, homework given, results published, leave approved/rejected.
- Delivery log with status (queued, sent, delivered, failed) and cost count; retries via worker.
- Permissions: `messages.send`, `messages.configure`. Parents/staff see their own inbox only.

### Phase 14 — Online fee payments & fee extras

Schoolites: payment gateways, recent payments (approve), defaulters list with reminders, bulk fees
discount, audit & tax reports, deleted payments log, daycare fees (Phase 28).

- Payment gateway (Razorpay first, adapter interface for others): order per payment request,
  signed webhook + client verify, idempotent on gateway payment id, receipt issued automatically,
  "online payments in transit" ledger account until settlement; settlement report.
- Parent app and pay links: "Pay online" next to "Pay to school account".
- Defaulters list: by class/section/fee head/days overdue, one-click reminder via Phase 13, CSV/Excel.
- Advance-payment discount rules ("pay 3 instalments, get 5% off tuition"), applied as a concession
  line at the counter and online, ledger-posted.
- GST / audit report: instalment-wise and head-wise breakdown with GST rate per head.
- Cancelled & reversed receipts log (we never delete — this is the audit view of cancellations).
- Permissions: `fees.gateway.configure`; existing fee permissions otherwise.

### Phase 15 — Exams extras

Schoolites: exam types, mark categories, co-scholastic, final result, results overview, admit cards.

- Exam types (PT, Half-yearly, Annual, Pre-board …) with default weightage.
- Assessment components per paper (e.g. Theory 80 + Internal 20; or PT/Notebook/Subject enrichment)
  — marks entry per component, totals computed.
- Co-scholastic areas (Work education, Art, Health & PE, Discipline) with grade scales; entry by
  class teacher; printed on report cards.
- Final / consolidated result across exams with weightage (CBSE Term-1/Term-2 style) and
  promotion status.
- Results overview: class/subject averages, pass %, toppers, distribution charts, subject-teacher comparison.
- Admit cards: PDF per student/section with photo, roll, date sheet, instructions; block for
  outstanding dues (setting).

### Phase 16 — Documents, ID cards & certificates

Schoolites: document themes, ID cards (User tools), certificates.

- Document theme per school: logo, colours, header/footer, signatures, applied to receipts, TC,
  report cards, admit cards, slips.
- ID cards for students and staff (front/back, photo, QR with verify link), print sheets A4.
- Certificates: bonafide, character, fee certificate (for tax), with numbering and issue register.

### Phase 17 — Staff attendance, staff leave & tasks

Schoolites: employee attendance, leave management (types, balances, policies, apply, approve),
attendance settings (QR, geo-fencing, late rules), employee tasks.

- Staff daily attendance: marked by office, or self check-in from the staff app with optional
  geo-fence radius and/or rotating QR shown at reception; late/half-day rules.
- Leave types (CL, SL, EL, LWP…), yearly allocation policies, carry-forward, balances,
  apply → approve/reject, calendar, my leave/balance, substitutes suggested from Phase 10.
- Employee tasks: assign, due date, priority, status, comments, report.

### Phase 18 — Expenses & Day Book

Schoolites: expense management (add, scan bill, categories, vendors, approvals, budgets,
reimbursements, reports) and Day Book.

- Expense categories (mapped to ledger expense accounts), vendors/payees, expense entry with bill
  upload, paid from cash/bank, approval workflow above a limit, budgets per category with usage,
  staff reimbursement claims.
- Day Book: one day's fees received, expenses paid, net, cash vs bank — PDF/CSV/Excel.
- All postings to the existing ledger (double entry); trial balance now includes expenses.
- Bill OCR is **not** planned (see §4); bills are attached as images/PDFs.

### Phase 19 — Payroll

Schoolites: payroll, salary structures, overtime, salary slips, reports.

- Salary components (basic, DA, HRA, allowances, PF, ESI, professional tax, TDS as manual),
  structure per employee, effective dates.
- Monthly payroll run: pulls attendance/leave (LWP) from Phase 17, overtime, arrears; review →
  approve → lock; payslip PDFs; bank transfer sheet; ledger posting (salary expense / payable /
  paid). Staff see their own slips.
- Reports: monthly cost, designation-wise, employee history.

### Phase 20 — Front office

Schoolites: visitor/outing pass, phone call log, follow-ups, postal receive/dispatch, complaints,
enquiry purposes, complaint types/sources, reports.

- Visitor register with gate pass (printable, number series), check-in/out, photo optional.
- Student outing / early-leave pass with parent notified (Phase 13).
- Phone call log and follow-ups (due today / overdue).
- Postal receive and dispatch registers.
- Complaints with type, source, assignee, comment trail, status, parent-raised from the app.

### Phase 21 — CRM / leads & admissions extras

Schoolites: CRM leads (pipeline, statuses, report, notifications), admission parent/public links,
admission payments, admission report.

- Lead pipeline on top of admission inquiries: stages (custom L1/L2/L3), owner, next follow-up,
  source, campaign; board and list views; conversion to application.
- Public admission form link and private per-parent links (expiring token), documents upload.
- Registration / admission fee collected online with the application (Phase 14).
- Admission report: class-wise counts, source-wise conversion.
- Facebook/WhatsApp lead ads import is **later** (needs Meta app review).

### Phase 22 — Timetable extras & auto-generator

Schoolites: Genie single class / whole school, teacher preferences, subject conditions, import,
school overview, print, version history.

- Teacher preferences (max periods/day, free periods, unavailable slots), subject rules
  (not in period 1, double periods, max per day), class weekly load from who-teaches-what.
- Generator: constraint solver (deterministic, runs in the worker, conflict report when infeasible)
  for one class or whole school; preview before replacing.
- School overview: all classes, teacher workload, clashes. Print teacher-wise and class-wise PDFs.
- Version snapshots on every publish with restore. Excel import of a filled weekly grid.

### Phase 23 — Homework submissions, syllabus & online classes

Schoolites: homework (submissions, history, settings), LMS syllabus plans, daily log, delay
dashboard, teacher assignments, online classes.

- Homework submissions from the parent/student app (photo/PDF), teacher checks with
  remarks/grade, history.
- Syllabus plan per class-subject (chapters/topics with planned weeks), daily log of coverage,
  delay dashboard for principal.
- Online classes: schedule with Google Meet / Microsoft Teams / custom link, reminders, calendar,
  attendance by join click. Google/Teams auto-create via OAuth is optional.

### Phase 24 — Transport

Schoolites: vehicles, routes, stops & fees, students, fee coverage, trip scheduler, live tracking,
reports, vendors.

- Vehicles (registration, capacity, fitness/insurance/permit expiry alerts), drivers/attendants.
- Routes and stops with pickup/drop times and stop-wise fees; student assignment; transport fee
  demands raised through the existing optional-fee structures.
- Trips (morning/evening), boarding attendance by attendant.
- Live tracking from the attendant's phone (PWA geolocation) — **after** Phase 30; GPS hardware
  stays out of scope.

### Phase 25 — Library

Schoolites: catalogue, copies, issue/return/renew, fines, categories, publishers, vendors, bulk
upload, analytics, settings.

- Catalogue (ISBN, title, authors, publisher, category), copies with accession numbers and barcode.
- Issue / return / renew to students and staff with limits; overdue fines that post to the
  student's fee account; lost-book charge.
- Bulk upload (Excel), reports (issue register, overdue, fines), member cards (Phase 16).

### Phase 26 — Inventory & school store

Schoolites: products (books, uniforms), book sets, class book sets, sales/issue, returns,
categories, suppliers, stores, POs, stock in/out, transfers, reports.

- Items with sizes/variants, stores, stock ledger (in, out, transfer, adjustment), suppliers,
  purchase orders with approval and goods receipt.
- Book sets per class; sale to student (cash at counter or charged to fee account) or issue to
  department; returns; GST invoices.
- Reports: stock, sales, collections, low stock.

### Phase 27 — Hostel

Schoolites: buildings & floors, rooms & beds, allocations, mess, visitor/outing pass, complaints,
reports, settings.

- Buildings, floors, rooms, beds; allocation, transfer, vacate; hostel and mess fees as optional
  fee structures; weekly mess menu; hostel visitor and outing passes and complaints reuse Phase 20.

### Phase 28 — Daycare, daily activities & gallery

Schoolites: daycare fees, daily activities (meals, nap, play) with bulk log, gallery.

- Daycare enrolment with daily/weekly/fortnightly billing from daycare attendance.
- Daily activity types, per-child and bulk class logging, parent timeline, reports.
- Gallery: albums by event/class, visible to parents of those classes, images via Vercel Blob.

### Phase 29 — LMS: quizzes, forums, learning paths

- Quizzes (MCQ/short answer, auto-marked MCQ, time limit), discussion boards per class,
  learning paths (ordered lessons with files/links), completion certificates (Phase 16).

### Phase 30 — Installable app (PWA) & push

- Parent and staff PWA (install prompt, offline shell, mobile-first layouts), web push for the
  Phase 13 in-app channel; "Mobile app users" report (who installed / last active).

## 4. Deliberately not planned

| Schoolites feature               | Why not                                                                |
| -------------------------------- | ---------------------------------------------------------------------- |
| Biometric device integration     | PRD: no biometric data collection. QR/geo-fence check-in covers staff. |
| Live GPS hardware tracking       | PRD out of scope; phone-based tracking after Phase 30.                 |
| OCR of Aadhaar/TC on admission   | Aadhaar storage rules; OCR quality. Manual entry + document upload.    |
| Bill OCR on expenses             | Low value vs effort; bills are attached.                               |
| "Genie" AI assistant             | Revisit after Phase 30; the timetable solver is deterministic.         |
| Showing full Aadhaar on profiles | We keep it masked and encrypted.                                       |

## 5. How each phase is delivered

1. Branch `phase-NN-<name>` from the previous phase.
2. Migrations, schema, validation, API, worker jobs, web screens, nav, seed data, tests, report.
3. Full checks (§2.8) against a local Postgres that mirrors Neon's roles.
4. Hand-over: the branch as a git bundle in `tmpstage/`, merged into the local repo; `pnpm db:migrate`
   on the Neon dev branch is run by the owner (never against production by the assistant).

## 6. Open questions

1. Order — start at Phase 12 as listed?
2. SMS/WhatsApp provider (MSG91, Gupshup, Interakt, …) and payment gateway (Razorpay assumed) —
   built against adapters with a development provider until keys are available.
3. Exam rank rule default for new schools (Phase 12).
