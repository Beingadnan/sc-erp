# Phase 12 — Fixes from the 1 December browser audit

First phase of the Schoolites-parity plan (`docs/plan/schoolites-parity.md`).

## What changed

- **Who teaches what** no longer makes the whole page scroll sideways: the grid scrolls inside its
  card and the Teachers panel stays in view. The same fix (`minmax(0,1fr)` columns) is applied to
  every two-column page (leave, concessions, fee heads, structures, counter, payment proofs,
  calendar, payment details).
- **Pages you may not open** show one message — "You don't have access to this page" with a link to
  Today — instead of half-loading with the API's refusal under endless placeholders. The app shell
  decides from the menu's permissions, so every current and future menu page is covered. Staff who
  open the parent app (`/parent`, `/family`) are sent back to Today.
- **Take attendance for class teachers** lists only their own sections ("Class 8 – A · 6 students ·
  register not taken") instead of every class of the school. Opening someone else's register says
  "This register is not one of your classes…" instead of "Section not found".
- **Exam page for teachers** shows only the sections they enter marks for or are class teacher of;
  a marks cell is a link only when they may open it; "Result →" appears only for the office and the
  class teacher. The API now returns `office`, `sections[].canSeeResult` and `progress[].canEnter`.
  Opening a result that is not yours explains why and links back to the exam.
- **Exam rules (new, Exams → Setup → Exam rules)**: class rank for "students who passed every
  subject" (default) or "every student". A student below pass marks in any subject is listed without
  a rank under the default. Changes are audited (`exams.settings_updated`).
- **Custom fields** is now a Settings tab (needs `settings.manage`), with the page title and tabs.
- **Fee reports**: the From/To boxes show the period being reported (today by default).
- **Audit log**: "Exam marks submitted", "Portal invite created" instead of `exam.marks_submitted`;
  details as short readable lines, with the full JSON under "All details". No "Nothing recorded yet"
  under an error.
- **Student profile** for someone outside your classes: "This student is not in your classes, or the
  record no longer exists."

## Found during the work

- The Owner role does not include `fees.collect` (Phase 6 design: owners approve, accountants and
  school admins collect). The counter therefore shows "no access" to owners; that is intended. Add
  "Accountant" to the owner's roles in Staff & access if an owner must collect at the counter.
- Fee reports said "₹29,35,150 received today" on a freshly seeded demo: the seed script dates every
  receipt today. To fix in the demo seed later; not an app bug.

## Database

- `0036_exam_settings` — `exam_settings (tenant_id, campus_id, rank_rule, updated_at)`, one row per
  campus, CHECK on the rule, composite FK to campuses.
- `0037_exam_settings_security` — FORCE RLS, `SELECT, INSERT` + `UPDATE (rank_rule, updated_at)`
  for `erp_app`, no DELETE. **Existing campuses get `everyone`** so published results and report
  cards of current schools do not change; new campuses (no row) use `passed_only`. Checked on a
  database with 49 campuses: 49 rows written, safe to run twice.

## Security

- `GET /exams/settings` needs `academic.view` or `exams.manage` on that campus, `PUT` needs
  `exams.manage`; another school's campus id → 404. Teachers get `canManage: false`.
- The new per-section flags only hide links; the API keeps refusing exactly as before (unchanged
  checks in `sectionResults`, marks entry and attendance registers).

## Tests

- `apps/api/test/phase11.e2e.test.ts`: two new cases — rank rule (default, teacher can read but not
  change, other school 404, invalid value 422, `everyone` → ranks 1/3/2, `passed_only` → 1/–/–,
  audit row) and the exam page flags for office, class teacher and subject teacher. Two Phase 11
  expectations changed with the new default (failed students now `rank: null`).
- Full suite: 245 API + 47 DB + 51 validation + 11 shared + 8 worker = 362, all passing. Lint,
  typecheck, build, Prettier and the RLS check pass.
- Browser (Chromium, demo seed, 1440×900 and 390×844), owner and class teacher: Who teaches what,
  counter (no access), parent app redirect, custom fields, audit log, exam rules, fee reports, take
  attendance, exam page, fees and audit (no access). No page scrolls sideways at either width.

## To apply

`pnpm db:migrate` (adds 0036–0037), then restart the API.
