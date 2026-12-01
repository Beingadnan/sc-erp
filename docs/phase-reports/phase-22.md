# Phase 22: Timetable generator

## What was built
- **Settings per campus**: the days that have lessons (Monday–Saturday, any of them) and the most periods a teacher takes in a day.
- **Periods a week** for each class subject:
  - The weekly count, at most N periods in one day, and "early in the day" (for maths and science).
  - A subject with no weekly count is left out of the generator.
- **Periods a teacher cannot take** (part-time staff, other duties): a tap grid per teacher. Breaks are refused.
- **Generator** (`packages/validation/src/timetable-gen.ts`):
  - Pure and seeded, with no library.
  - It never breaks these rules:
    - One lesson per cell in a section.
    - A teacher is in one place at a time, counting other sections' saved timetables for the same year.
    - It never uses a period a teacher cannot take.
    - It keeps the daily limits per subject and per teacher.
  - It tries to spread each subject across the week, avoid the same subject twice in a row, put morning subjects early, and balance each teacher's days.
  - It makes 40 seeded attempts and keeps the best one. Whatever it cannot place is reported back.
- **Preview, then save**:
  - The preview shows each section's week. "Try another arrangement" changes the seed.
  - Saving runs the generator again with the same seed and saves exactly what was previewed (tested).
  - "Keep the periods already filled in" fills only the empty cells.
  - Otherwise the selected sections' timetables are replaced, after a confirmation that warns substitutions on them go too.
  - A section whose class has no periods set is never emptied.
- **Capacity warnings**: a section or teacher needing more periods than the week holds. The setup screen shows each section's needed periods, subjects without a teacher, cells already filled, and each teacher's weekly load.
- Page: Academics → Timetable generator.

## Security
- Everything needs `timetable.manage` for the campus. Other schools get 404.
- Sections must belong to the campus and to one academic year.
- Saving takes a per-campus advisory lock and is audited (`timetable.generated` with the seed and counts).
- New tables have FORCE RLS and grants. class_subjects has column UPDATE grants for the new fields.

## Files
- DB: `academic.ts` (periods_per_week, max_per_day, prefer_morning) and `classroom.ts` (timetable_settings, teacher_unavailability); migrations 0056 and 0057.
- Validation: `timetable-gen.ts` (+4 unit tests) and `timetable-setup.ts`.
- API: `classroom/timetable-gen.service.ts` and `.controller.ts`.
- Web: `academics/timetable/generator`, nav.
- Tests: `phase22.e2e.test.ts` (3 tests).

## Checks run
- Lint and typecheck: 15/15 passed.
- Production build: passed.
- Tests: api 323, validation 70, db 47, worker 14, shared 11, all passed.
- Browser check (`check_p22.py`) on the demo school, desktop and mobile. No console errors and no overflow.
  - Flow: set LKG periods, generate (26/26 placed), save, then view the timetable page.
- Found during the check and fixed:
  - Every section was selected by default, so saving could have emptied sections with no periods set. Now only sections with periods and no timetable start ticked, and the server never empties a section without periods.
  - The teacher list showed every teacher at 0 periods. It now shows only teachers with periods or blocked periods.

## Notes
- The generator does not handle double periods, rooms or labs yet.
- The local Postgres had restarted on the system cluster after the pause. It was moved back to the project's own data folder; no data was lost.
- Deploy: the owner runs `pnpm db:migrate` on Neon (0056–0057).
