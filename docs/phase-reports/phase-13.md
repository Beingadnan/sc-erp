# Phase 13 — Messaging and automatic notifications

Second phase of the Schoolites-parity plan (`docs/plan/schoolites-parity.md`).

## What changed

- **Messages (School → Messages):** compose, sent list, message detail with per-person delivery
  status. Setup menu: Messaging settings, Automatic messages, Templates.
  - **Compose:** parents of chosen classes or sections, all parents, all staff, or everyone.
  - **Channels:** App (bell, free), SMS, WhatsApp, Email. Channels switched off in settings are greyed with the reason.
  - **Placeholders** are filled per person: `{name}`, `{student_name}`, `{class_name}`, `{school_name}`.
  - **"Who gets it?"** previews counts (with the app, with a mobile, with an email) and names before sending; Send asks for confirmation.
  - **Delivery detail:** phone numbers and emails are partly hidden. A person with no app login shows "Skipped — No app login" instead of failing silently.
- **Automatic messages** (on/off per school, channels per event): student absent, payment received, cheque bounced, notice published, homework given, results published, leave approved or rejected. Built-in text is used until a school saves its own.
- **Templates:** a school's own text per event and channel.
- **Bell** in the staff header and the parent app: unread count, list, mark all read. On phones the panel now spans the screen width. Before, it was cut off on the left in the parent app, because the bell there is not at the right edge.
- **Worker:**
  - It relays outbox events to BullMQ. On `message.queued` it delivers through the configured provider (`dev` logs only; `msg91` is behind env keys).
  - Every minute it sweeps deliveries stuck in "queued" for more than 5 minutes.
- Teachers do not have `messages.send`. Opening Compose shows "You don't have access to this page".

## Dependency added (approved by the owner)

- `ioredis@6.1.0` in `apps/worker`. BullMQ 6 treats it as an optional peer. Without it the worker printed "ready" and then crashed on the first Redis connection. Now confirmed starting against a local Redis.

## Database

- `0038_messaging`: `messages`, `message_deliveries`, `message_templates`, `messaging_settings`, `notification_rules`, `user_notifications`.
- `0039_messaging_security`: FORCE RLS on all six tables, grants for `erp_app`, no DELETE on messages or deliveries (an audit trail).

## Security

- Sending needs `messages.send`; settings, templates and rules need `messages.configure`. Both are checked in the API, not only hidden in the menu.
- Parents and staff read only their own notifications (RLS + user filter).
- Placeholder rendering is a fixed whitelist of names: no expressions, no HTML.
- Provider keys come from env only and never reach the browser. Delivery addresses are masked in API responses.

## Checks run

- `pnpm lint` — 10/10 tasks passed.
- `pnpm typecheck` — 10/10 passed. A stale `.next/` from the site branch first gave false errors; it was removed.
- `pnpm test` — shared 11, validation 56, db 47, api 251, worker 14. All passed.
- `pnpm build` — 7/7 passed.
- Migrations and the RLS check run on the local Postgres.
- Browser (`check_p13.py`, Sunrise demo school seeded fresh with `scripts/seed-demo.mjs`):
  - owner compose / detail / sent / settings / automatic / templates at 1440 px
  - parent bell at 390 px
  - teacher compose (blocked) and bell at 390 px
  - no sideways scroll on any page
  - The message to Class 8 parents reached Sanjay Yadav's bell within about 3 s through the worker.

## Unresolved

- Message detail shows "Written by staff" rather than the sender's name. Cosmetic.
- SMS, WhatsApp and Email stay off until the owner chooses providers (DLT sender ID for SMS, a WhatsApp BSP).

## Deploy steps

1. `pnpm install`, so the worker gets `ioredis`.
2. The owner runs `pnpm db:migrate` on the Neon dev branch, then `pnpm db:check-rls`.
3. The worker needs `REDIS_URL`. `MESSAGING_PROVIDER=dev` is the default.
