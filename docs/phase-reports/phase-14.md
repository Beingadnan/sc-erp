# Phase 14 — Online fee payments and fee extras

Third phase of the Schoolites-parity plan (`docs/plan/schoolites-parity.md`).

## What changed

- **Online payments (Fees → Online payments):**
  - Parents pay from the payment link by UPI, card or net banking through **Razorpay**. The receipt is issued at once; nobody checks a screenshot.
  - Two choices on the link:
    - the amount on the link;
    - "pay all fees of the year", with any advance-payment discount shown as "save ₹X".
  - The server works out every amount; the browser never sends one.
  - **The receipt is issued exactly once.** The checkout callback and the gateway webhook both lead to it:
    - The checkout signature is checked (HMAC-SHA256, compared in constant time).
    - For Razorpay, the API also asks Razorpay for the payment and checks the order id, the amount and the `captured` status.
    - The webhook is verified against the exact bytes received.
    - The receipt is keyed on the gateway payment id. A repeat callback or webhook returns the same receipt.
  - Online receipts post to **Online payments in transit**, an existing ledger account.
  - **Settlements:** "Record settlement" moves money from in transit to Bank and posts the gateway's charges to a new expense account, **Payment gateway charges**. A settlement can never exceed what is in transit, and the same settlement reference cannot be recorded twice.
  - The page lists every checkout (started / paid / failed), the receipt numbers, the amount in transit, past settlements and an Excel download.
- **Gateway settings** (same page; school administrators and accountants):
  - Razorpay Key Id, Key Secret and webhook secret, plus the webhook address to paste into Razorpay.
  - Secrets are sealed with AES-256-GCM using the new `PAYMENT_SECRETS_KEY`. They are never sent back to the browser and never written to the audit log.
  - A **test gateway** (no real money) is available outside production, for demos and the browser check.
- **Advance-payment discounts** ("pay N instalments together, get P% off"):
  - Rule fields: name, minimum instalments (2–24), percent (at most 50%), optional cap per payment, optional single fee head.
  - An instalment counts only if it is not yet due and nothing on it has been paid or reduced.
  - Online: applied to "pay everything".
  - At the counter: "Collect ₹X with discount" fills in the amount. **The discount is posted only together with a payment that settles everything due**, in the same transaction, so it can never be given without the money.
  - Posted as `discount` adjustments (Concessions ← Fees receivable), in the concession report like waivers.
- **Fee reports**, three new tabs:
  - **Defaulters:**
    - Each student with overdue fees, with the primary parent and phone, overdue since, days overdue and all outstanding.
    - Filter: overdue for at least N days.
    - CSV/Excel export.
    - Tick students → **Send reminder**: the new automatic message "Fee reminder". Each parent sees their own child's amount, and the channels follow Messages → Automatic messages.
  - **GST:** collection by fee head with the GST rate already on fee heads; taxable value and GST worked out from inclusive amounts.
  - **Cancelled receipts:** cancelled and bounced receipts with reason, who received and who cancelled. Receipts are never deleted.
- The pay-link page sends Razorpay's checkout script only to Razorpay's hosts, and `Permissions-Policy: payment` is opened for Razorpay on `/pay/*` only.

## Deliberately left for later

- **Automatic daily overdue reminders from the worker.** Schools can send them from Defaulters today. A scheduled job with a per-instalment send cap is backlog for Phase 30, together with push.
- **Collector cash wallet**, from the Schoolites survey: moved to Phase 18 (Day Book).
- **Cashfree / PhonePe:** the adapter interface (`apps/api/src/fees/gateways.ts`) takes another provider without changes to the service.

## Database

- `0040_online_payments`:
  - New tables: `payment_gateways`, `online_payment_orders`, `gateway_settlements`, `fee_discount_rules`.
  - `fee_adjustments.kind` now also allows `discount`.
- `0041_online_payments_security`:
  - FORCE RLS on all four tables, with column-limited UPDATE grants. Settlements cannot be updated or deleted.
  - A forward-only status trigger on orders (created→paid, created→failed, failed→paid).
  - `app.payment_gateway_lookup(uuid)`: the webhook finds the school from the gateway id through a lookup policy, the same pattern as payment links. Only enabled gateways of active schools are found.

## Security

- **Permissions:**
  - Gateway: `fees.configure` or `settings.manage`.
  - Settlements and discount rules: `fees.configure`.
  - Counter discount: `fees.collect`, and only with full payment.
  - Reports: any fees permission.
  - Reminders: `fees.collect` or `fees.configure`.
- **Cross-school access:** every campus id is checked against the school's own campuses under RLS. During the tests a school-wide grant would otherwise have let school B read school A's gateway settings; this is now covered by a test.
- **Gateway callbacks** act as a `SystemAccess` actor that may only collect fees at that campus. Audit rows show `system`, and `collected_by` is empty.
- **Rate limits:** public online endpoints (view, order, verify) per IP; the webhook per gateway.
- **Outbound calls:** only `https://api.razorpay.com/v1` (fixed host, 10 s timeout). No URL comes from input.

## Checks run

- `pnpm lint` — 9/9 tasks passed.
- `pnpm typecheck` — 9/9 tasks passed.
- `pnpm build` — 6/6 tasks passed.
- Prettier check: clean.
- `pnpm test` — shared 11, validation 56, db 47, **api 266** (15 new in `phase14.e2e.test.ts`), worker 14. All passed.
  - Unit tests: discount maths, splitting a discount without losing a paisa, Razorpay checkout and webhook signatures, mock gateway signing.
  - End-to-end tests:
    - Key validation, sealed secrets and a secret-free audit log; other schools get 404.
    - Link payment: a forged signature is refused, the receipt is issued once, the link closes.
    - Pay-all with discount: the webhook comes first and repeats harmlessly, and the callback afterwards returns the same receipt.
    - Ledger: trial balance stays balanced; in transit and concessions move as expected.
    - Settlements: more than in transit is refused, and a duplicate reference is refused.
    - Counter: a short payment with a discount is refused and leaves no discount behind; a full payment applies it.
    - Defaulters, CSV export and the reminder; GST and cancelled-receipt reports.
    - Database guard: a paid order cannot go back.
- **Browser** (`check_p14.py`, Sunrise demo school):
  - Owner: gateway and discount rule setup.
  - Accountant: the Defaulters, GST and Cancelled tabs, and the counter.
  - Parent on a phone (390 px): pay online with the test gateway; the receipt number is shown.
  - Accountant: online payments list and a settlement of ₹1,000 with ₹23.60 charges.
  - No sideways scroll on any page.

## Fixed during the check

- After paying, the link page replaced the receipt message with the generic "Thank you". The receipt number now stays on screen.

## Deploy steps

1. Set `PAYMENT_SECRETS_KEY` (`openssl rand -base64 32`) and `API_PUBLIC_URL` on the API. Without the key, the Online payments page says the server is not set up and nothing else changes.
2. The owner runs `pnpm db:migrate` on the Neon dev branch, then `pnpm db:check-rls`.
3. For each school, in Razorpay:
   - create API keys;
   - add the webhook address shown on the page, with the events `payment.captured` and `payment.failed` and a secret;
   - enter the keys and the secret on the page.
