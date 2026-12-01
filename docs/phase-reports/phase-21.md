# Phase 21: Admissions CRM

## What was built
- **Inquiry follow-ups**:
  - Each call, visit, message or note is logged with what was said. The history is append-only.
  - Each log can set the next follow-up date (today or later) and update how keen the family is (Very keen, Interested, Not keen).
  - A first call moves a new inquiry to "contacted".
  - Whoever follows up an unassigned family takes it on.
- **Assignment**:
  - An inquiry is assigned to a staff member of its campus. For an inquiry without a campus, any active staff member can be chosen.
  - The assignee is checked on the server.
- **Closing with a reason**: joined another school, fees, distance, no seat, not reachable, not interested, or other.
  - An inquiry can be reopened.
  - Admitting the linked application closes the inquiry as "Took admission here".
- **Follow-ups list**:
  - Shows due today, overdue, and new inquiries nobody has called yet.
  - Very keen families come first. There is an "Only mine" filter.
- **Inquiry page**:
  - Full history, the family's details, linked applications, assignment, next date, and close or reopen.
  - Other inquiries or applications with the same mobile number (likely the same family).
- **Funnel report** for a period (up to 2 years):
  - Inquiries → contacted → applied → admitted → lost, by source.
  - Why families were lost, a breakdown by person following up (with overdue counts), and a monthly trend.
- **Web**:
  - Admissions → Inquiries now shows interest, next follow-up and lost reason, with a Follow up link.
  - New tabs: Follow-ups and Funnel.
  - New page: the inquiry page.
  - The old status drop-down was replaced: closing now needs a reason.

## Permissions
- Reading uses `admissions.view` and changing uses `admissions.manage`. Both are checked against the inquiry's campus.
- An inquiry with no campus needs school-wide access.
- Teachers get 403. Another school gets 404.

## Files
- DB: `schema/cms.ts` (new inquiry columns and the `inquiry_followups` table); migrations `0054_crm.sql` and `0055_crm_security.sql`.
  - 0055 adds RLS, makes follow-ups append-only, and adds column UPDATE grants.
- Fix in an unreleased migration: the composite foreign keys on complaints (0052) and on the inquiry assignee (0054) now use `ON DELETE SET NULL (column)`. Plain SET NULL would also have tried to null `tenant_id`. The local DB was corrected.
- Validation: `crm.ts`.
- API:
  - `admissions/crm.service.ts` and `crm.controller.ts` (`/crm/...`).
  - The inquiry list returns the CRM fields.
  - Admitting an application closes its inquiry with the reason "admitted".
- Web: `admissions/inquiries/[id]`, `admissions/follow-ups`, `admissions/funnel`, the inquiries list, nav.
- Tests: `apps/api/test/phase21.e2e.test.ts` (4 tests).

## Checks run
- Lint and typecheck: 15/15 passed.
- Production build: passed.
- Tests: api 320, validation 66, db 47, worker 14, shared 11, all passed. The worker test was stable with the demo worker stopped.
- Browser check (`check_p21.py`), desktop and mobile:
  - Flow: record 2 walk-in inquiries, log a call, assign, then view follow-ups and the funnel.
  - No console errors and no horizontal overflow.

## Notes
- The funnel's "by month" uses India time. Its date filter compares against the date the server records.
- Deploy: the owner runs `pnpm db:migrate` on Neon (0054–0055).
