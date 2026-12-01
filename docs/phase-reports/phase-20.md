# Phase 20: Front office

## What was built
- **Visitor book**:
  - Numbered visitor passes per campus.
  - Each entry records name, mobile, purpose, whom they are meeting, number of people and a note.
  - Check in and check out; a check-out happens once (DB trigger).
  - A "still inside" view and daily counts.
  - The visitor book can be downloaded for a date range (up to a year) in Excel or CSV. CSV is formula-safe, and each download is audited.
- **Gate passes**:
  - Record a student leaving early: reason, who took them, their relation and mobile.
  - Numbered per campus.
  - Parents get an automatic message, "student.gate_pass", in the app and by SMS. The school can switch it off under Automatic messages.
  - A pass is cancelled rather than deleted, and only once.
- **Calls & post**:
  - Calls in and out, and post in and out with a tracking number.
  - A follow-up date with a "Follow-ups due" list.
  - Only the author can delete an entry.
- **Complaints**:
  - The desk takes them, and parents raise them from the app about their own child (at most 5 open at once).
  - Someone with `complaints.manage` assigns them to a staff member.
  - The assignee or a manager resolves it with a note. Resolving needs that note, and a resolved complaint can be reopened.
  - The parent sees the school's reply and gets the "complaint.updated" message.
- **Pages**:
  - Front office → Visitors, Gate passes, Calls & post, Complaints.
  - Staff → Complaints to resolve.
  - Parent app → Complaints, linked from the parent home.

## Permissions
- `frontoffice.manage`: owner, school admin, principal, vice principal, receptionist.
- `complaints.manage`: owner, school admin, principal, vice principal.
- Other staff see only complaints assigned to them, and cannot reassign or recategorise them.
- Parents see only their own complaints.
- Another school's ids return 404.

## Files
- DB: `schema/front-office.ts`; `messaging.ts` (two new automatic events); migrations `0052_front_office.sql`, `0053_front_office_security.sql`.
  - 0053 adds RLS, column grants, the complaint status trigger and the once-only check-out/cancel trigger.
  - Running numbers use an advisory lock.
- Validation: `front-office.ts`; `messaging.ts` (RULE_EVENTS).
- API: `src/front-office/*`; `NotifyService.gatePass` and `NotifyService.complaintResolved`.
- Web: `app/(app)/front-office/**`, `staff/complaints`, `parent/complaints`, `components/front-office/*`, nav.
- Tests: `apps/api/test/phase20.e2e.test.ts` (4 tests).

## Checks run
- Lint and typecheck: 15/15 passed.
- Production build: passed.
- Tests: api 316, validation 66, db 47, shared 11 passed. In one full run the worker outbox test failed once because the local demo worker was running against the same database. Run on its own it passed 14/14.
- Browser check (`check_p20.py`): owner, teacher and parent; desktop and mobile. No console errors and no horizontal overflow.

## Notes
- Complaint messages go to the parent who raised it only if they are the primary guardian. Otherwise they still see the reply in the app.
- Deploy: the owner runs `pnpm db:migrate` on Neon (0052–0053).
