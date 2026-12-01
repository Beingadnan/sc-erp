# Phase 16: documents, ID cards and certificates

Branch `phase-16-documents` (from `phase-15-exams`).

## What was added

| Feature | Where |
|---|---|
| Document design per campus: colour, logo, a line under the address (affiliation no.), footer, principal's name and signature | Settings → Document design |
| The design is applied to fee receipts, TCs, report cards, admit cards and the new certificates | All PDFs |
| Certificates: bonafide, character (conduct level), fee certificate for a financial year (fees received less refunds, with amount in words) | Students → Certificates |
| Certificate register: numbered per kind and year (BON/2026-27/0001), print, cancel with reason (number kept) | Students → Certificates |
| ID cards for students (by class) and staff: card size 85.6 × 54 mm, eight per A4, photo (from the student's uploaded photo), blood group, phone, QR code | Students → ID cards |
| ID card register: one active card per person; reprint reuses it; cancel a lost card (its QR then says "not valid") | Students → ID cards |
| Public check page `/verify/<code>`: shows valid / not valid (cancelled, expired, left the school) and only what is printed on the paper | QR on cards, link on certificates |

## Security and design decisions
- 3 new tables with FORCE RLS.
  - `REVOKE ALL` then column grants.
  - Certificates and cards are never deleted or edited, only cancelled.
  - A trigger stops un-cancelling.
- Public verification:
  - Uses a 128-bit random code and a `SECURITY DEFINER` lookup (same pattern as payment gateways).
  - Rate-limited to 30 checks per minute per IP.
  - Returns name, school, class/admission no., number and date only.
- Permissions:
  - Bonafide and character certificates: `students.manage`.
  - Fee certificates: `fees.collect` (viewing them needs `fees.view`).
  - Student cards: `students.manage`. Staff cards: `members.manage`.
  - Document design: `settings.manage`.
- Logo and signature uploads:
  - The file type is detected from the bytes; only PNG/JPEG are accepted (PDFs cannot embed WebP); 1 MB limit.
  - Images are stored privately and cached by key; keys are never reused.
  - A damaged image never stops a PDF from printing.
- ID cards are laid out in the browser and printed from there. The QR codes are drawn with the `qrcode` library the web app already uses.
- I did not add `qrcode` to the API, because you asked me to check before adding libraries. So certificates print the check link as text instead of a QR code. If you approve adding `qrcode` 1.5.4 (already used in the web app) to the API, certificates can carry a QR code too.
- The app's side menu and top bar no longer print, so browser printing of results, final results and ID cards gives clean pages.

## Checks run
- lint and typecheck (15 tasks): passed.
- Tests: api 285 (11 new in `phase16.e2e.test.ts`), validation 60, db 47, worker 14, shared 11. All passed.
- RLS check: passed. Production build: passed.
- Browser check (`check_p16.py`, demo school, desktop and 390 px phone):
  - set the design and uploaded a test logo and signature;
  - issued a bonafide certificate;
  - made the Class 8 A ID card sheet and checked its print layout;
  - opened the card QR link (valid) and a wrong code (not found);
  - looked at the themed certificate, report card, admit card and receipt PDFs;
  - no horizontal overflow and no console errors.
- The demo school now has a test logo and signature that I drew. Replace or remove them in Document design.

## Bug found and fixed during testing
- The "no undo" trigger first read a column the other table does not have; this is fixed with nested checks (migration 0045 is unreleased, so it was corrected in place).

## Not done / later
- QR code on PDF certificates (needs your OK for the API dependency, see above).
- Double-sided cards and several layouts per document (the survey notes Schoolites has many templates). For now there is one layout with the school's colour and logo.
- Experience letters and salary slips use this design when Phases 17 to 19 add them.

## Deploy
The owner runs `pnpm db:migrate` on the Neon dev branch (migrations 0044, 0045).
