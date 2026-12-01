# Phase 15: exams extras

Branch `phase-15-exams` (from `phase-14-fees`).

## What was added

| Feature | Where |
|---|---|
| Exam kind (unit test, periodic, half-yearly, annual, pre-board, other), guessed from the name | New exam form, exam list, exam page |
| Split papers: up to 6 parts (e.g. Theory 64 + Internal assessment 16) that must add up to the maximum | Date sheet ("Split into parts") |
| Marks entered part by part; the paper's marks are the sum; hand-in needs every part; the split is locked once marks exist | Marks sheet (Enter moves down the same part) |
| Co-scholastic areas (the four CBSE areas in one click, or your own), graded A–E by the class teacher or office | Exam rules; Exam → Marks & results → Co-scholastic |
| Co-scholastic grades and paper parts on the report card PDF and in the parent app | Report card, parent child page |
| Results overview for the office: each class's pass count, average and top scorer; each subject's pass rate, average and highest, weakest first; grade spread | Exam → Overview tab |
| Final results: exams combined by weight (must total 100); missing exams are left out and the other weights scaled up; rank; provisional until all exams are published | Exams → Final results |
| Admit cards PDF (two per A4 page, with the class's date sheet); optional rule to hold back students with overdue fees | Exam → Date sheet → Admit cards; Exam rules |

## Security and design decisions
- 4 new tables, all with FORCE RLS, `REVOKE ALL` and column-level UPDATE grants (migration 0043). `pnpm db:check-rls` passed.
- Co-scholastic grades: only the class teacher or exam office can give them, and only while results are not published. Area ids from another campus or school are refused.
- Final results and overview: office only (class teachers can open the final result of their own class). Creating a final result checks every exam belongs to the same campus and year under RLS.
- Admit cards are office only, because with the dues rule on they reveal who has overdue fees. The preview lists names only, never amounts.
- Final results are computed from marks each time; nothing is copied, so corrections flow through.
- The data migration that guesses existing exams' kinds visits each tenant under its own RLS context.

## Bug found and fixed during the browser check
- The exam office was shown links to marks sheets but the page was blocked for anyone without `attendance.mark`. `/marks` now also opens for `exams.manage`.
- The marks sheet could drop marks typed while a save was in flight; it now keeps them for the next save.

## Checks run
- lint and typecheck (turbo, 15 tasks): passed.
- Tests: api 274 (8 new in `phase15.e2e.test.ts`), validation 60 (4 new), db 47, worker 14, shared 11. All passed.
- Production build of all apps: passed.
- Browser check (`check_p15.py`, demo school):
  - kind guessed for "Unit Test 1";
  - Science split and part marks saved (55 + 12 = 67);
  - over-limit parts blocked;
  - overview, exam rules, co-scholastic grades, admit cards (students with overdue fees were left out), final result 30/70 and report cards rendered;
  - phone width 390 px with no horizontal overflow;
  - no console errors.

## Not done / later
- The results page does not yet show part-wise marks (the report card and marks sheet do).
- Per-class final-result PDF (the page prints from the browser).

## Deploy
The owner runs `pnpm db:migrate` on the Neon dev branch (migrations 0042, 0043).
