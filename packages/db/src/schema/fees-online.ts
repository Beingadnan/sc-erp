import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { campuses, tenants, users } from './platform.js';
import { students } from './students.js';
import { feeHeads, feePaymentRequests, feePayments, ledgerJournals } from './fees.js';
import { idColumn, timestamps } from './types.js';

/* ------------------------------------------------------------------------------------
 * Phase 14 — online fee payments (payment gateway), settlements and advance-payment
 * discount rules. Money is whole paise.
 * ---------------------------------------------------------------------------------- */

const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' });
const paise = (name: string) => bigint(name, { mode: 'number' });
const byUser = (name: string) => uuid(name).references(() => users.id, { onDelete: 'set null' });

export const GATEWAY_PROVIDERS = ['razorpay', 'mock'] as const;

/**
 * A campus's payment gateway account. Secrets are sealed (AES-256-GCM) by the API and never
 * returned to the browser. `mock` exists only for development and is refused in production.
 */
export const paymentGateways = pgTable(
  'payment_gateways',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    provider: text('provider').notNull(),
    keyId: text('key_id').notNull().default(''),
    keySecretEnc: text('key_secret_enc').notNull().default(''),
    webhookSecretEnc: text('webhook_secret_enc').notNull().default(''),
    enabled: boolean('enabled').notNull().default(false),
    updatedBy: byUser('updated_by'),
    ...timestamps,
  },
  (t) => [
    unique('payment_gateways_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('payment_gateways_campus_uq').on(t.tenantId, t.campusId),
    foreignKey({
      name: 'payment_gateways_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }),
    check('payment_gateways_provider_chk', sql`${t.provider} in ('razorpay', 'mock')`),
  ],
);

/**
 * One checkout attempt from a payment link. Paid exactly once: the receipt is keyed on the
 * gateway payment id, so the browser callback and the webhook cannot both issue a receipt.
 */
export const onlinePaymentOrders = pgTable(
  'online_payment_orders',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    gatewayId: uuid('gateway_id').notNull(),
    requestId: uuid('request_id').notNull(),
    studentId: uuid('student_id').notNull(),
    provider: text('provider').notNull(),
    /** What the parent pays. */
    amount: paise('amount').notNull(),
    /** Advance-payment discount taken with this payment (0 when none). */
    discount: paise('discount').notNull().default(0),
    /** The rule behind `discount`, when one applied. */
    discountRuleId: uuid('discount_rule_id'),
    providerOrderId: text('provider_order_id').notNull(),
    providerPaymentId: text('provider_payment_id'),
    /** created | paid | failed */
    status: text('status').notNull().default('created'),
    failureReason: text('failure_reason').notNull().default(''),
    paymentId: uuid('payment_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
  },
  (t) => [
    unique('online_payment_orders_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('online_payment_orders_order_uq').on(t.tenantId, t.provider, t.providerOrderId),
    unique('online_payment_orders_payment_uq').on(t.tenantId, t.provider, t.providerPaymentId),
    index('online_payment_orders_request_idx').on(t.tenantId, t.requestId),
    index('online_payment_orders_campus_idx').on(t.tenantId, t.campusId, t.createdAt),
    foreignKey({
      name: 'online_payment_orders_gateway_fk',
      columns: [t.tenantId, t.gatewayId],
      foreignColumns: [paymentGateways.tenantId, paymentGateways.id],
    }),
    foreignKey({
      name: 'online_payment_orders_request_fk',
      columns: [t.tenantId, t.requestId],
      foreignColumns: [feePaymentRequests.tenantId, feePaymentRequests.id],
    }),
    foreignKey({
      name: 'online_payment_orders_student_fk',
      columns: [t.tenantId, t.studentId],
      foreignColumns: [students.tenantId, students.id],
    }),
    foreignKey({
      name: 'online_payment_orders_payment_fk',
      columns: [t.tenantId, t.paymentId],
      foreignColumns: [feePayments.tenantId, feePayments.id],
    }),
    check('online_payment_orders_status_chk', sql`${t.status} in ('created', 'paid', 'failed')`),
    check('online_payment_orders_amount_chk', sql`${t.amount} >= 100`),
    check('online_payment_orders_discount_chk', sql`${t.discount} >= 0`),
  ],
);

/**
 * Money the gateway paid out to the school's bank: moves it from "Online payments in
 * transit" to Bank, with the gateway's charges as an expense.
 */
export const gatewaySettlements = pgTable(
  'gateway_settlements',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    settledOn: date('settled_on').notNull(),
    gross: paise('gross').notNull(),
    charges: paise('charges').notNull(),
    reference: text('reference').notNull(),
    note: text('note').notNull().default(''),
    journalId: uuid('journal_id').notNull(),
    createdBy: byUser('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('gateway_settlements_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('gateway_settlements_reference_uq').on(t.tenantId, t.campusId, t.reference),
    foreignKey({
      name: 'gateway_settlements_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }),
    foreignKey({
      name: 'gateway_settlements_journal_fk',
      columns: [t.tenantId, t.journalId],
      foreignColumns: [ledgerJournals.tenantId, ledgerJournals.id],
    }),
    check('gateway_settlements_gross_chk', sql`${t.gross} > 0`),
    check('gateway_settlements_charges_chk', sql`${t.charges} >= 0 and ${t.charges} < ${t.gross}`),
  ],
);

/**
 * "Pay N instalments together, get P% off": applies when a payment settles at least
 * `minInstallments` not-yet-due instalments in full. Percent is in basis points (500 = 5%).
 */
export const feeDiscountRules = pgTable(
  'fee_discount_rules',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    name: text('name').notNull(),
    minInstallments: smallint('min_installments').notNull(),
    percentBp: integer('percent_bp').notNull(),
    /** Cap per payment; null = no cap. */
    maxDiscount: paise('max_discount'),
    /** Only this fee head; null = every head except late fees. */
    feeHeadId: uuid('fee_head_id'),
    active: boolean('active').notNull().default(true),
    createdBy: byUser('created_by'),
    ...timestamps,
  },
  (t) => [
    unique('fee_discount_rules_tenant_id_id_uq').on(t.tenantId, t.id),
    index('fee_discount_rules_campus_idx').on(t.tenantId, t.campusId),
    foreignKey({
      name: 'fee_discount_rules_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }),
    foreignKey({
      name: 'fee_discount_rules_head_fk',
      columns: [t.tenantId, t.feeHeadId],
      foreignColumns: [feeHeads.tenantId, feeHeads.id],
    }),
    check('fee_discount_rules_min_chk', sql`${t.minInstallments} between 2 and 24`),
    check('fee_discount_rules_percent_chk', sql`${t.percentBp} between 1 and 5000`),
    check('fee_discount_rules_cap_chk', sql`${t.maxDiscount} is null or ${t.maxDiscount} > 0`),
  ],
);
