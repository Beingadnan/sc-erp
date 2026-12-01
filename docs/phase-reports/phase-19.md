# Phase 19: Payroll

## What was built
- **Salary structures** per staff member, starting on the 1st of a month. A new structure closes the previous one, so earlier months keep their old salary. A new structure is refused if a later one already exists or if the month is in an approved payroll.
- **Bank details and PAN** on staff profiles. The account number is masked everywhere except the bank sheet, and leaving the field empty keeps the stored number.
- **Payroll settings** per campus:
  - Loss of pay counted against working days or calendar days.
  - PF (employee and employer share, wage cap on basic + DA).
  - ESI (both shares, gross limit).
  - Flat professional tax.
  - Overtime pay per day.
- **Overtime**:
  - Staff enter their own (full or half day) and the office approves it. Nobody can approve their own.
  - The office can also enter overtime for someone directly, which counts as approved.
- **Monthly payroll run**:
  - The draft is worked out from structure coverage (joining and leaving dates), staff attendance (absent counts 1, half day 0.5) and approved unpaid-leave days, plus approved overtime.
  - Arrears and one-off deductions are added per slip.
  - Working the month out again keeps slip ids and adjustments.
  - Approval must come from a different user who has `payroll.approve`. It locks the slips (DB trigger) and posts the accrual journal: Dr Salaries / Dr Employer contributions, Cr Salaries payable / Cr Salary deductions payable.
  - Recording the payment posts Dr Salaries payable, Cr Bank or Cash.
  - Bank sheet in Excel or CSV (audited; CSV is formula-safe).
  - A draft can be deleted; an approved payroll cannot.
- **Payslip PDF** carries the school brand, earnings next to deductions, net pay in words, employer contributions and the signature. Staff see only their own slips, and only once the payroll is approved.
- **Report**: a designation-wise summary of the latest run and each employee's history.
- **Web pages**:
  - Payroll → Payrolls, run detail, Salaries & bank details, Payroll settings (setup).
  - Staff → My payslips, Overtime.

## Files
- DB: `schema/payroll.ts`, `schema/staff.ts` (bank/PAN/left_on), migrations `0050_payroll.sql`, `0051_payroll_security.sql`
- Validation: `payroll.ts` (`computePay` + schemas) and `payroll.test.ts`
- API: `src/payroll/*`, ledger accounts 5300/5310/2400/2410
- Web: `app/(app)/payroll/**`, `app/(app)/staff/{payslips,overtime}`, `components/payroll/labels.ts`, nav
- Tests: `apps/api/test/phase19.e2e.test.ts`

## Security
- FORCE RLS on every new table. Column-level UPDATE grants.
- A forward-only status trigger on payroll runs, plus a lock trigger for payslips of approved runs.
- Permissions are checked on the server: `payroll.manage` (owner, admin, HR, accountant) and `payroll.approve` (owner, admin, principal).
- Maker-checker: the person who prepared a payroll cannot approve it.
- Another school's ids return 404.
- Bank numbers are masked in lists and PDFs. Changes to bank details are audited without the number itself.

## Checks run
- Lint and typecheck: 15/15 tasks passed.
- Tests: api 312, validation 66, db 47, worker 14, shared 11, all passing.
- Production build: passed.
- Browser check (`check_p19.py`, desktop and mobile):
  - Flow: settings → salaries → bank → overtime (teacher submits, office approves) → work out the month → arrears → approval by the owner → payment by the accountant → bank sheet → payslip PDF.
  - No console errors and no horizontal overflow.
  - Fixed during the check: the masked account in the PDF showed "????"; it now prints XXXX1234.

## Risks / notes
- PF, ESI and PT rules vary by state and over time. The defaults are editable, and the school should confirm them with its accountant.
- TDS is entered as a fixed deduction in the structure; there is no tax computation.
- Deploy: the owner runs `pnpm db:migrate` (0050–0051) on Neon.
