# Phase 23: Homework marking, syllabus and online classes

## What was built
- **Homework marking**:
  - The teacher marks each student "Done", "Done late" or "Not done", with an "Everyone did it" shortcut.
  - Only the subject teacher, the class teacher, whoever gave it, or the academic office can mark.
  - Parents see their child's mark next to each homework.
- **Syllabus**:
  - The academic office writes each class subject's chapters in order, with a planned month (Academics → Syllabus).
  - Editing keeps the ticks on chapters that stay. Removed chapters lose their ticks, after a confirmation.
  - Subject teachers (and class teachers) tick chapters off for their section on the class page. A future date is refused.
  - "Behind plan" counts chapters planned for a month already reached in the April–March school year.
  - The office gets a progress table of every section and subject.
  - Parents get a Syllabus tab with progress per subject.
- **Online classes**:
  - Teachers schedule a live class (subject, topic, start, length, link) on the class page. Parents get the automatic message "online_class.scheduled".
  - **Only Google Meet, Zoom, Microsoft Teams or Jitsi links over https are accepted.** The check is on the exact host or a subdomain, and refuses user:password and port tricks. This stops the school app being used to send parents to lookalike pages.
  - Parents see upcoming classes under Homework. The link is never in the list. Pressing Join (allowed from 15 minutes before the start until the end) records the join and returns the link.
  - Teachers see "x of y joined" with a per-student list, and can cancel a future class (the person who scheduled it, or the office). A cancelled class stays cancelled (DB trigger).

## Files
- DB:
  - `schema/classwork.ts`: homework_checks, syllabus_topics, syllabus_progress, online_classes, online_class_joins.
  - `messaging.ts`: the new automatic event.
  - Migrations 0058 and 0059: RLS, grants, the forward-only status trigger, and `ON DELETE SET NULL (teacher_id)`.
- Validation: `classwork.ts` (schemas, `onlineClassHostOk` with unit tests).
- API:
  - `classroom/classwork.service.ts` and `.controller.ts`.
  - `NotifyService.onlineClassScheduled`.
  - `PortalService.child` is now public so the parent checks are shared.
- Web: `components/classroom/classwork.tsx`; homework list marks; the class page (online classes and syllabus panels); parent child page (Syllabus tab, online classes, homework marks); `academics/syllabus`; nav.
- Tests: `phase23.e2e.test.ts` (3 tests).

## Checks run
- Lint, typecheck and production build: passed.
- Tests: api 326, validation 71, db 47, shared 11 passed.
  - Worker: 14/14 passed when run on its own. It failed while the local demo worker was running against the same database, which is the same known clash as before.
- Browser check (`check_p23.py`), no console errors and no overflow:
  - The office wrote the Class 8 English syllabus.
  - The class teacher ticked chapter 1, scheduled a Meet class, gave homework and marked everyone done.
  - The parent (mobile) saw the class with Join and the "Done" mark.

## Notes
- An older table, `timetable_entries`, has the same composite foreign key with plain SET NULL. It is not changed here because nothing deletes memberships, but it should be fixed in a later migration.
- Deploy: the owner runs `pnpm db:migrate` on Neon (0058–0059).
