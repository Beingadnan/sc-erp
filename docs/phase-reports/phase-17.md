# Phase 17: staff attendance, staff leave and tasks

Branch `phase-17-staff` (from `phase-16-documents`).

## What was added

| Feature | Where |
|---|---|
| Staff day register: P / L / H / A per person, "mark the rest present", holiday notice, past dates only | Staff → Staff attendance → Day |
| Month summary per person (present, late, half day, absent, on leave, not marked), ready for salary in Phase 19 | Staff → Staff attendance → Month |
| Rules per campus: start time, late after N minutes, half day after a time; self check-in on/off | Staff → Staff attendance → Rules |
| Self check-in options: by scanning a reception QR that changes every 30 s, and/or only within N metres of school (location checked, never stored); a second scan later checks out | Reception QR page, `/check-in` link, My day |
| Leave types (CL 12, SL 10, EL 15 with 5 carried forward, LWP unlimited as one-click defaults; add your own) | Staff → Staff leave → Leave types |
| Apply for leave (working days counted from the school calendar, half days, balance and overlap checks); the office can apply for someone | Staff → My day & leave |
| Approve/reject with a note; approval marks the days "on leave" in staff attendance; cancelling clears them; nobody approves their own leave | Staff → Staff leave |
| Balances per person and year; adjust with a reason (audit log); carry forward to the next year (API) | Staff → Staff leave → Balances |
| Tasks: give a task (due date, priority), the assignee starts/finishes it, comments; everyone can keep their own to-dos | Staff → Tasks |

## Security and design decisions
- 7 new tables with FORCE RLS, `REVOKE ALL` and column grants. Leave status can only move forward (pending → approved/rejected/cancelled, approved → cancelled), enforced by a trigger.
- New permissions: `staff.attendance`, `staff.leave`, `tasks.manage`. They are given to owner, school admin, principal and vice principal; HR manager gets attendance and leave; the receptionist gets attendance; the academic coordinator gets tasks.
- "Staff" means an active membership with any role other than parent/student on that campus. A check also confirms the campus is in the caller's school, a gap the tests caught.
- The reception code:
  - It is an HMAC of the campus and a 30-second window, with a per-campus secret that never leaves the server.
  - The current and previous windows are accepted.
  - Check-ins are rate-limited per user.
- The phone's location is used only to compute the distance and is never stored. The browser may ask for location only on the check-in, My day and Staff attendance pages; everywhere else it is still blocked.
- An approved leave "owns" those days: the office register cannot overwrite them until the leave is cancelled.
- If the office marked someone absent and they then check in, the check-in status replaces "absent".
- Tasks: the assignee can only move the status (not cancel); the giver or a task manager edits or reassigns; others get 404.

## Checks run
- lint and typecheck (15 tasks): passed.
- Tests: api 296 (11 new in `phase17.e2e.test.ts`), validation 60, db 47, worker 14, shared 11. All passed.
- RLS check: passed. Production build: passed.
- Browser check (`check_p17.py`, demo school):
  - owner: added the usual leave types and turned on self check-in with the reception QR;
  - teacher Neelam Joshi checked in on a phone by opening the QR link (marked Late at the real time);
  - owner: marked the rest present and saw the month;
  - teacher applied for 1 day of CL, and the owner approved it and saw the balances;
  - owner gave a task, and the teacher started it and commented;
  - desktop and 390 px phone, no overflow, no console errors.

## Not done / later
- Notifications (app message/SMS) when leave is applied for or decided, and when a task is given. These need staff recipients in the messaging worker; they are planned for Phase 30 together with push.
- A screen for carry-forward (it is available in the API as `POST /staff/leave/carry-forward`).
- Supporting documents on leave (e.g. a medical certificate) and "max applications per month" rules from the Schoolites survey.

## Deploy
The owner runs `pnpm db:migrate` on the Neon dev branch (migrations 0046, 0047).
