# Phase 24: Transport

## What was built
- **Vehicles**:
  - Registration number (format checked, unique within the school), type, seats, driver, attendant and their mobiles.
  - Insurance, fitness certificate, permit and pollution (PUC) validity dates.
  - The Transport page lists papers that have expired, end within 30 days, or have no date entered.
  - Each vehicle shows how many students ride it and flags it when over its seats.
  - A vehicle a running route still uses cannot be retired.
- **Routes**:
  - Name, vehicle, and stops in order with pick-up and drop times.
  - A route can carry a fare, which is an **optional fee structure** from Fees. A stop can have its own fare (for distance bands).
  - Only someone with `fees.configure` can link or change a fare. The transport manager can still rename stops and change times.
  - A stop that students have used cannot be removed (rename it instead).
  - A route with riders cannot be archived.
- **Students on routes**:
  - Pick a student, stop, direction (both ways, morning only or afternoon only) and a start date.
  - It puts the student on the stop's (or route's) fare: it links an existing fee placement or creates one.
  - Putting a student who already rides on another stop moves them: the old place ends the day before. If the fare changes, they are taken off the old fare.
  - "Take off" ends the place (once only, DB trigger) and, by default, takes them off the fare. Bills already raised stay.
  - Places are history: never deleted or edited.
- **Driver's list** per route (Excel or CSV, formula-safe, audited): stop, times, student, class, admission number, direction and parent contact.
- **Parent app**: a "School bus" card on the child page with route, vehicle number, stop, the pick-up and drop times that apply, and call buttons for the driver and attendant.

## Permissions
- New `transport.manage`: owner, school admin, principal, transport manager. Campus-scoped.
- Parents see only their own child. Other schools get 404.

## Files
- DB: `schema/transport.ts`; migrations 0060 and 0061 (RLS, column grants, the end-once trigger, permission).
- Validation: `transport.ts`.
- API: `transport/transport.service.ts` and `.controller.ts`.
- Web: `transport`, `transport/routes`, the parent child page bus card, nav.
- Tests: `phase24.e2e.test.ts` (4 tests).

## Checks run
- Lint and typecheck: 15/15 passed.
- Production build: passed.
- Tests: api 330, validation 71, db 47, worker 14, shared 11, all passed (demo servers stopped during the run).
- Browser check (`check_p24.py`), desktop and mobile. No console errors and no overflow.
  - Flow: add a bus with a fitness certificate due in 12 days (flagged), add a 3-stop route, put Vivaan Yadav on Gandhi Path. The parent's phone shows the bus card with the driver's call button.

## Not included
- Live GPS tracking. It needs a GPS device or a driver app, and a map provider; this is an owner decision.
- Pick-up and drop attendance on the bus.

## Deploy
- The owner runs `pnpm db:migrate` on Neon (0060–0061).
