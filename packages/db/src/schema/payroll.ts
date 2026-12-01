import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { ledgerJournals } from './fees.js';
import { campuses, tenantMemberships, tenants, users } from './platform.js';
import { idColumn } from './types.js';

const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' });
const paise = (name: string) => bigint(name, { mode: 'number' });
const byUser = (name: string) => uuid(name).references(() => users.id, { onDelete: 'set null' });

/** One line of a salary structure or payslip. Amounts in paise per month. */
export interface SalaryLine {
  key: string;
  label: string;
  kind: 'earning' | 'deduction';
  amount: number;
}

/**
 * Payroll rules per campus. Statutory rates are the school's own settings (they change by law
 * and by state), never constants in code. Rates are basis points (1200 = 12%).
 */
export const payrollSettings = pgTable(
  'payroll_settings',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    /** working: pay per working day of the school calendar; calendar: per day of the month. */
    lopBasis: text('lop_basis').notNull().default('working'),
    payDay: integer('pay_day').notNull().default(1),
    pfEnabled: boolean('pf_enabled').notNull().default(false),
    pfEmployeeBp: integer('pf_employee_bp').notNull().default(1200),
    pfEmployerBp: integer('pf_employer_bp').notNull().default(1200),
    /** PF is worked out on basic + DA up to this wage (0 = no cap). */
    pfWageCap: paise('pf_wage_cap').notNull().default(1500000),
    esiEnabled: boolean('esi_enabled').notNull().default(false),
    esiEmployeeBp: integer('esi_employee_bp').notNull().default(75),
    esiEmployerBp: integer('esi_employer_bp').notNull().default(325),
    /** ESI applies when monthly gross is at or below this. */
    esiWageLimit: paise('esi_wage_limit').notNull().default(2100000),
    ptEnabled: boolean('pt_enabled').notNull().default(false),
    /** Professional tax per month (a flat amount; slabs differ by state). */
    ptAmount: paise('pt_amount').notNull().default(20000),
    /** Pay per approved overtime day; 0 = record only. */
    overtimePerDay: paise('overtime_per_day').notNull().default(0),
    updatedBy: byUser('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('payroll_settings_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('payroll_settings_campus_uq').on(t.tenantId, t.campusId),
    foreignKey({
      name: 'payroll_settings_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }).onDelete('cascade'),
    check('payroll_settings_basis_chk', sql`${t.lopBasis} in ('working', 'calendar')`),
    check('payroll_settings_payday_chk', sql`${t.payDay} between 1 and 28`),
    check(
      'payroll_settings_rates_chk',
      sql`${t.pfEmployeeBp} between 0 and 5000 and ${t.pfEmployerBp} between 0 and 5000
          and ${t.esiEmployeeBp} between 0 and 2000 and ${t.esiEmployerBp} between 0 and 2000`,
    ),
    check(
      'payroll_settings_amounts_chk',
      sql`${t.pfWageCap} >= 0 and ${t.esiWageLimit} >= 0 and ${t.ptAmount} between 0 and 1000000 and ${t.overtimePerDay} between 0 and 10000000`,
    ),
  ],
);

/** A staff member's monthly salary from a date. A newer structure ends the previous one. */
export const salaryStructures = pgTable(
  'salary_structures',
  {
    id: idColumn(),
    tenantId: tenantId(),
    membershipId: uuid('membership_id').notNull(),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
    lines: jsonb('lines').$type<SalaryLine[]>().notNull(),
    createdBy: byUser('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('salary_structures_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('salary_structures_from_uq').on(t.tenantId, t.membershipId, t.effectiveFrom),
    index('salary_structures_member_idx').on(t.tenantId, t.membershipId, t.effectiveFrom),
    foreignKey({
      name: 'salary_structures_member_fk',
      columns: [t.tenantId, t.membershipId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.id],
    }).onDelete('cascade'),
    check(
      'salary_structures_dates_chk',
      sql`${t.effectiveTo} is null or ${t.effectiveTo} >= ${t.effectiveFrom}`,
    ),
    check(
      'salary_structures_lines_chk',
      sql`jsonb_typeof(${t.lines}) = 'array' and jsonb_array_length(${t.lines}) between 1 and 20`,
    ),
  ],
);

export const staffOvertime = pgTable(
  'staff_overtime',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    onDate: date('on_date').notNull(),
    days: numeric('days', { precision: 2, scale: 1 }).notNull(),
    note: text('note').notNull().default(''),
    /** pending | approved | rejected */
    status: text('status').notNull().default('pending'),
    decidedBy: byUser('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('staff_overtime_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('staff_overtime_day_uq').on(t.tenantId, t.membershipId, t.onDate),
    index('staff_overtime_campus_idx').on(t.tenantId, t.campusId, t.onDate),
    foreignKey({
      name: 'staff_overtime_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }),
    foreignKey({
      name: 'staff_overtime_member_fk',
      columns: [t.tenantId, t.membershipId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.id],
    }).onDelete('cascade'),
    check('staff_overtime_days_chk', sql`${t.days} in (0.5, 1)`),
    check('staff_overtime_status_chk', sql`${t.status} in ('pending', 'approved', 'rejected')`),
    check('staff_overtime_note_chk', sql`char_length(${t.note}) <= 200`),
  ],
);

/**
 * One month's payroll for a campus. Draft (slips can be worked out again and adjusted) →
 * approved (locked; salary expense posted) → paid (net pay posted out of bank or cash).
 */
export const payrollRuns = pgTable(
  'payroll_runs',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    month: text('month').notNull(),
    /** draft | approved | paid */
    status: text('status').notNull().default('draft'),
    gross: paise('gross').notNull().default(0),
    deductions: paise('deductions').notNull().default(0),
    net: paise('net').notNull().default(0),
    employerCost: paise('employer_cost').notNull().default(0),
    createdBy: byUser('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    approvedBy: byUser('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    accrualJournalId: uuid('accrual_journal_id'),
    paidOn: date('paid_on'),
    paidBy: byUser('paid_by'),
    payMode: text('pay_mode'),
    payReference: text('pay_reference').notNull().default(''),
    paymentJournalId: uuid('payment_journal_id'),
  },
  (t) => [
    unique('payroll_runs_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('payroll_runs_month_uq').on(t.tenantId, t.campusId, t.month),
    foreignKey({
      name: 'payroll_runs_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }),
    foreignKey({
      name: 'payroll_runs_accrual_fk',
      columns: [t.tenantId, t.accrualJournalId],
      foreignColumns: [ledgerJournals.tenantId, ledgerJournals.id],
    }),
    foreignKey({
      name: 'payroll_runs_payment_fk',
      columns: [t.tenantId, t.paymentJournalId],
      foreignColumns: [ledgerJournals.tenantId, ledgerJournals.id],
    }),
    check('payroll_runs_month_chk', sql`${t.month} ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'`),
    check('payroll_runs_status_chk', sql`${t.status} in ('draft', 'approved', 'paid')`),
    check(
      'payroll_runs_mode_chk',
      sql`${t.payMode} is null or ${t.payMode} in ('bank_transfer', 'cash', 'cheque')`,
    ),
    check(
      'payroll_runs_shape_chk',
      sql`(${t.status} = 'draft') or (${t.accrualJournalId} is not null and ${t.approvedAt} is not null)`,
    ),
    check(
      'payroll_runs_paid_chk',
      sql`(${t.status} <> 'paid') or (${t.paymentJournalId} is not null and ${t.paidOn} is not null)`,
    ),
  ],
);

export interface PayslipDetail {
  name: string;
  designation: string;
  employeeCode: string | null;
  /** The structure's monthly amounts, before attendance. */
  structure: SalaryLine[];
  earnings: Array<{ key: string; label: string; amount: number }>;
  deductions: Array<{ key: string; label: string; amount: number }>;
  employer: Array<{ key: string; label: string; amount: number }>;
  /** Fraction of the month the structure covered (joining, leaving, a new structure). */
  activeDays: number;
  monthDays: number;
  basisDays: number;
  notes: string[];
}

export const payslips = pgTable(
  'payslips',
  {
    id: idColumn(),
    tenantId: tenantId(),
    runId: uuid('run_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    workingDays: numeric('working_days', { precision: 4, scale: 1 }).notNull(),
    lopDays: numeric('lop_days', { precision: 4, scale: 1 }).notNull(),
    overtimeDays: numeric('overtime_days', { precision: 4, scale: 1 }).notNull().default('0'),
    gross: paise('gross').notNull(),
    deductions: paise('deductions').notNull(),
    net: paise('net').notNull(),
    employerCost: paise('employer_cost').notNull().default(0),
    /** Arrears, bonus or recoveries added by hand in a draft run. */
    adjustments: jsonb('adjustments').$type<SalaryLine[]>().notNull().default([]),
    detail: jsonb('detail').$type<PayslipDetail>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('payslips_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('payslips_run_member_uq').on(t.tenantId, t.runId, t.membershipId),
    index('payslips_member_idx').on(t.tenantId, t.membershipId),
    foreignKey({
      name: 'payslips_run_fk',
      columns: [t.tenantId, t.runId],
      foreignColumns: [payrollRuns.tenantId, payrollRuns.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'payslips_member_fk',
      columns: [t.tenantId, t.membershipId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.id],
    }),
    check('payslips_net_chk', sql`${t.net} >= 0 and ${t.gross} >= 0 and ${t.deductions} >= 0`),
  ],
);
