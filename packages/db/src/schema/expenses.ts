import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { academicYears } from './academic.js';
import { ledgerAccounts, ledgerJournals } from './fees.js';
import { campuses, tenantMemberships, tenants, users } from './platform.js';
import { idColumn } from './types.js';

const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' });
const paise = (name: string) => bigint(name, { mode: 'number' });
const byUser = (name: string) => uuid(name).references(() => users.id, { onDelete: 'set null' });

/** What money is spent on; each category posts to its own expense account in the ledger. */
export const expenseCategories = pgTable(
  'expense_categories',
  {
    id: idColumn(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    accountId: uuid('account_id').notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('expense_categories_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('expense_categories_name_uq').on(t.tenantId, t.name),
    foreignKey({
      name: 'expense_categories_account_fk',
      columns: [t.tenantId, t.accountId],
      foreignColumns: [ledgerAccounts.tenantId, ledgerAccounts.id],
    }),
    check('expense_categories_name_chk', sql`char_length(${t.name}) between 2 and 60`),
    check('expense_categories_desc_chk', sql`char_length(${t.description}) <= 200`),
  ],
);

export const vendors = pgTable(
  'vendors',
  {
    id: idColumn(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    contactPerson: text('contact_person').notNull().default(''),
    phone: text('phone').notNull().default(''),
    email: text('email').notNull().default(''),
    address: text('address').notNull().default(''),
    gstin: text('gstin'),
    pan: text('pan'),
    upiId: text('upi_id').notNull().default(''),
    bankName: text('bank_name').notNull().default(''),
    accountNumber: text('account_number').notNull().default(''),
    ifsc: text('ifsc').notNull().default(''),
    notes: text('notes').notNull().default(''),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('vendors_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('vendors_name_uq').on(t.tenantId, t.name),
    check('vendors_name_chk', sql`char_length(${t.name}) between 2 and 100`),
    check(
      'vendors_gstin_chk',
      sql`${t.gstin} is null or ${t.gstin} ~ '^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$'`,
    ),
    check('vendors_pan_chk', sql`${t.pan} is null or ${t.pan} ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'`),
    check(
      'vendors_text_chk',
      sql`char_length(${t.address}) <= 300 and char_length(${t.notes}) <= 500 and char_length(${t.accountNumber}) <= 20`,
    ),
  ],
);

/** Per campus: expenses above this amount wait for someone else's approval. */
export const expenseSettings = pgTable(
  'expense_settings',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    approvalAbove: paise('approval_above').notNull().default(0),
    updatedBy: byUser('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('expense_settings_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('expense_settings_campus_uq').on(t.tenantId, t.campusId),
    foreignKey({
      name: 'expense_settings_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }).onDelete('cascade'),
    check('expense_settings_limit_chk', sql`${t.approvalAbove} between 0 and 100000000000`),
  ],
);

/**
 * An expense, or a staff member's claim for money they spent (kind = claim). Pending →
 * approved → paid; paying posts the journal (expense account ← cash or bank). A paid expense is
 * never edited; cancelling it reverses the journal.
 */
export const expenses = pgTable(
  'expenses',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    /** expense | claim */
    kind: text('kind').notNull().default('expense'),
    number: text('number').notNull(),
    spentOn: date('spent_on').notNull(),
    categoryId: uuid('category_id').notNull(),
    vendorId: uuid('vendor_id'),
    /** For a claim: who spent the money and is paid back. */
    claimantId: uuid('claimant_id'),
    amount: paise('amount').notNull(),
    description: text('description').notNull(),
    /** pending | approved | paid | rejected | cancelled */
    status: text('status').notNull().default('pending'),
    /** How it was paid: cash | bank_transfer | upi | cheque | card */
    mode: text('mode'),
    reference: text('reference').notNull().default(''),
    paidOn: date('paid_on'),
    paidBy: byUser('paid_by'),
    journalId: uuid('journal_id'),
    billKey: text('bill_key'),
    billType: text('bill_type'),
    billName: text('bill_name'),
    createdBy: byUser('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    decidedBy: byUser('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    note: text('note').notNull().default(''),
  },
  (t) => [
    unique('expenses_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('expenses_number_uq').on(t.tenantId, t.number),
    index('expenses_campus_idx').on(t.tenantId, t.campusId, t.spentOn),
    index('expenses_status_idx').on(t.tenantId, t.campusId, t.status),
    index('expenses_paid_idx').on(t.tenantId, t.campusId, t.paidOn),
    foreignKey({
      name: 'expenses_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }),
    foreignKey({
      name: 'expenses_category_fk',
      columns: [t.tenantId, t.categoryId],
      foreignColumns: [expenseCategories.tenantId, expenseCategories.id],
    }),
    foreignKey({
      name: 'expenses_vendor_fk',
      columns: [t.tenantId, t.vendorId],
      foreignColumns: [vendors.tenantId, vendors.id],
    }),
    foreignKey({
      name: 'expenses_claimant_fk',
      columns: [t.tenantId, t.claimantId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.id],
    }),
    foreignKey({
      name: 'expenses_journal_fk',
      columns: [t.tenantId, t.journalId],
      foreignColumns: [ledgerJournals.tenantId, ledgerJournals.id],
    }),
    check('expenses_kind_chk', sql`${t.kind} in ('expense', 'claim')`),
    check('expenses_claim_chk', sql`(${t.kind} = 'claim') = (${t.claimantId} is not null)`),
    check(
      'expenses_status_chk',
      sql`${t.status} in ('pending', 'approved', 'paid', 'rejected', 'cancelled')`,
    ),
    check(
      'expenses_mode_chk',
      sql`${t.mode} is null or ${t.mode} in ('cash', 'bank_transfer', 'upi', 'cheque', 'card')`,
    ),
    check('expenses_amount_chk', sql`${t.amount} > 0 and ${t.amount} <= 10000000000`),
    check(
      'expenses_paid_chk',
      sql`(${t.status} <> 'paid') or (${t.mode} is not null and ${t.paidOn} is not null and ${t.journalId} is not null)`,
    ),
    check('expenses_desc_chk', sql`char_length(${t.description}) between 3 and 500`),
    check(
      'expenses_bill_chk',
      sql`(${t.billKey} is null) = (${t.billType} is null) and coalesce(${t.billType}, 'application/pdf') in ('application/pdf', 'image/jpeg', 'image/png')`,
    ),
  ],
);

/** A budget for a category in an academic year (month null) or one month of it (YYYY-MM). */
export const expenseBudgets = pgTable(
  'expense_budgets',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    categoryId: uuid('category_id').notNull(),
    academicYearId: uuid('academic_year_id').notNull(),
    month: text('month'),
    amount: paise('amount').notNull(),
    updatedBy: byUser('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('expense_budgets_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('expense_budgets_uq')
      .on(t.tenantId, t.campusId, t.categoryId, t.academicYearId, t.month)
      .nullsNotDistinct(),
    foreignKey({
      name: 'expense_budgets_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'expense_budgets_category_fk',
      columns: [t.tenantId, t.categoryId],
      foreignColumns: [expenseCategories.tenantId, expenseCategories.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'expense_budgets_year_fk',
      columns: [t.tenantId, t.academicYearId],
      foreignColumns: [academicYears.tenantId, academicYears.id],
    }).onDelete('cascade'),
    check(
      'expense_budgets_month_chk',
      sql`${t.month} is null or ${t.month} ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'`,
    ),
    check('expense_budgets_amount_chk', sql`${t.amount} >= 0 and ${t.amount} <= 100000000000`),
  ],
);

/**
 * Cash moving out of a collector's hands: handed to another staff member (the receiver records
 * it), or deposited in the bank (posts cash → bank in the ledger).
 */
export const cashTransfers = pgTable(
  'cash_transfers',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    /** handover | deposit */
    kind: text('kind').notNull(),
    fromUser: uuid('from_user')
      .notNull()
      .references(() => users.id),
    toUser: uuid('to_user').references(() => users.id),
    amount: paise('amount').notNull(),
    onDate: date('on_date').notNull(),
    reference: text('reference').notNull().default(''),
    note: text('note').notNull().default(''),
    journalId: uuid('journal_id'),
    recordedBy: byUser('recorded_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('cash_transfers_tenant_id_id_uq').on(t.tenantId, t.id),
    index('cash_transfers_campus_idx').on(t.tenantId, t.campusId, t.onDate),
    foreignKey({
      name: 'cash_transfers_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }),
    foreignKey({
      name: 'cash_transfers_journal_fk',
      columns: [t.tenantId, t.journalId],
      foreignColumns: [ledgerJournals.tenantId, ledgerJournals.id],
    }),
    check('cash_transfers_kind_chk', sql`${t.kind} in ('handover', 'deposit')`),
    check(
      'cash_transfers_shape_chk',
      sql`(${t.kind} = 'handover' and ${t.toUser} is not null and ${t.toUser} <> ${t.fromUser} and ${t.journalId} is null)
          or (${t.kind} = 'deposit' and ${t.toUser} is null and ${t.journalId} is not null)`,
    ),
    check('cash_transfers_amount_chk', sql`${t.amount} > 0 and ${t.amount} <= 10000000000`),
  ],
);
