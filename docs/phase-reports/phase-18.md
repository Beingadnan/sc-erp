# Phase 18: expenses, Day Book and cash in hand

Branch `phase-18-expenses` (from `phase-17-staff`).

## What was added

| Feature | Where |
|---|---|
| Expense categories (10 usual ones in one click), each with its own expense account in the ledger (codes 6001+) | Expenses → Categories & vendors |
| Vendors/payees with GSTIN/PAN checks; bank account numbers shown masked (••••1234) | Expenses → Categories & vendors |
| Approval limit per campus (0 = every expense); changing it needs approval rights | Expenses → Categories & vendors |
| Add expense: date, category, vendor, amount, description, bill (PDF/JPEG/PNG ≤ 5 MB). At or below the limit it can be paid at once; above it waits for approval | Expenses |
| Approve / reject (not by the person who entered it), pay (cash or bank; posts expense account ← cash/bank), cancel (a paid one is reversed in the ledger) | Expenses |
| Staff claims (RMB-YYYYMM-NNNN) with bill; always need approval; paid back by the office | Staff → Expense claims |
| Yearly budget per category, with spent vs budget | Categories & vendors, Report |
| Report by category, vendor, month and payment mode; Excel/CSV | Expenses → Report |
| Day Book: one day's receipts and paid expenses, cash vs bank, deposits, surplus/deficit; PDF, Excel, CSV | Expenses → Day book |
| Cash in hand (collector wallet): fee cash collected − cash expenses paid ± handovers − bank deposits, per person; record cash received from a colleague; deposit in bank (posts cash → bank) | Expenses → Cash in hand |

## Security and design decisions
- 6 new tables with FORCE RLS, `REVOKE ALL` and column grants.
  - A trigger lets the status only move forward: pending → approved → paid; pending → rejected; pending/approved/paid → cancelled.
  - A second trigger freezes amount, category, date, mode and journal once an expense is paid, rejected or cancelled.
- New permissions:
  - `expenses.manage`: owner, school admin, accountant.
  - `expenses.approve`: owner, school admin, principal.
  - Accountants enter and pay; principals approve; nobody approves their own entry or claim.
- Every payment is a balanced journal in the existing ledger. The tests check that the trial balance still balances after expenses, cancellations and deposits.
- The wallet is computed from receipts, expenses and transfers, so nothing is stored twice and it cannot drift.
  - Handovers are recorded by the receiver; they and deposits are refused if they exceed what the person holds.
- Bills: the file type is detected from the bytes, 5 MB limit, private storage with 5-minute links. Only the office or the claimant can see a bill.
- Exports go through the existing CSV/Excel writer, which guards against spreadsheet formula injection.

## Checks run
- lint and typecheck (15 tasks): passed.
- Tests: api 306 (10 new in `phase18.e2e.test.ts`), validation 60, db 47, worker 14, shared 11. All passed.
- RLS check: passed. Production build: passed.
- Browser check (`check_p18.py`, demo school):
  - accountant: added categories and a vendor;
  - owner: set the limit at ₹5,000;
  - accountant: entered and paid ₹1,200 at once, and saved ₹15,000 for approval;
  - teacher: sent a ₹250 claim from a phone;
  - owner: approved both;
  - accountant: paid them by bank and cash, then looked at cash in hand, the Day Book (PDF too) and the report;
  - desktop and 390 px phone, no overflow, no console errors.
- Note: the demo seed has hundreds of receipts dated today, so the demo Day Book is long; real days are shorter.

## Not done / later
- Bill OCR (needs a provider, which is your decision) and CSV bulk import of expenses.
- Monthly budgets (the API supports a month; the screen sets yearly budgets).
- Day Book income from transport, store, hostel and daycare will appear when those phases add receipts. They post through fees, so they will be included automatically.

## Deploy
The owner runs `pnpm db:migrate` on the Neon dev branch (migrations 0048, 0049).
