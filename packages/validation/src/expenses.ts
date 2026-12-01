import { z } from 'zod';

/** Amounts are paise (integers), as everywhere in fees. */
const paiseAmount = z.number().int().min(1).max(10_000_000_000);

export const EXPENSE_MODES = ['cash', 'bank_transfer', 'upi', 'cheque', 'card'] as const;
export type ExpenseMode = (typeof EXPENSE_MODES)[number];
export const EXPENSE_MODE_LABEL: Record<ExpenseMode, string> = {
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  upi: 'UPI',
  cheque: 'Cheque',
  card: 'Card',
};
export const EXPENSE_STATUSES = ['pending', 'approved', 'paid', 'rejected', 'cancelled'] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

/** The usual categories, offered when a school has none. */
export const DEFAULT_EXPENSE_CATEGORIES = [
  'Electricity and water',
  'Repairs and maintenance',
  'Stationery and printing',
  'Events and activities',
  'Transport and fuel',
  'Books and library',
  'Computers and software',
  'Cleaning and housekeeping',
  'Staff welfare',
  'Miscellaneous',
] as const;

export const expenseCategorySchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(200).default(''),
});
export const expenseCategoryUpdateSchema = expenseCategorySchema
  .partial()
  .extend({ active: z.boolean().optional() });

const opt = (max: number) => z.string().trim().max(max).default('');
export const vendorSchema = z.object({
  name: z.string().trim().min(2).max(100),
  contactPerson: opt(80),
  phone: opt(20),
  email: z.union([z.literal(''), z.email()]).default(''),
  address: opt(300),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$/, '15 characters, like 08ABCDE1234F1Z5')
    .nullable()
    .default(null),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Like ABCDE1234F')
    .nullable()
    .default(null),
  upiId: opt(60),
  bankName: opt(60),
  accountNumber: z
    .string()
    .trim()
    .regex(/^[0-9]{0,20}$/, 'Digits only')
    .default(''),
  ifsc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{4}0[A-Z0-9]{6})?$/, 'Like SBIN0001234')
    .default(''),
  notes: opt(500),
});
export const vendorUpdateSchema = vendorSchema.partial().extend({ active: z.boolean().optional() });

export const expenseCreateSchema = z.object({
  campusId: z.uuid(),
  spentOn: z.iso.date(),
  categoryId: z.uuid(),
  vendorId: z.uuid().nullable().default(null),
  amount: paiseAmount,
  description: z.string().trim().min(3).max(500),
  /** Paid already (e.g. cash from the counter): record and pay in one step. */
  paid: z
    .object({
      mode: z.enum(EXPENSE_MODES),
      reference: z.string().trim().max(60).default(''),
    })
    .nullable()
    .default(null),
});
export type ExpenseCreateInput = z.infer<typeof expenseCreateSchema>;

export const expenseUpdateSchema = z.object({
  spentOn: z.iso.date().optional(),
  categoryId: z.uuid().optional(),
  vendorId: z.uuid().nullable().optional(),
  amount: paiseAmount.optional(),
  description: z.string().trim().min(3).max(500).optional(),
});

export const claimCreateSchema = z.object({
  campusId: z.uuid(),
  spentOn: z.iso.date(),
  categoryId: z.uuid(),
  amount: paiseAmount,
  description: z.string().trim().min(3).max(500),
});
export type ClaimCreateInput = z.infer<typeof claimCreateSchema>;

export const expenseDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  note: z.string().trim().max(300).default(''),
});
export const expensePaySchema = z.object({
  mode: z.enum(EXPENSE_MODES),
  reference: z.string().trim().max(60).default(''),
  paidOn: z.iso.date(),
});
export const expenseCancelSchema = z.object({ note: z.string().trim().min(3).max(300) });

export const expensesQuerySchema = z.object({
  campusId: z.uuid(),
  kind: z.enum(['expense', 'claim', 'all']).default('all'),
  status: z.enum([...EXPENSE_STATUSES, 'all', 'open']).default('all'),
  categoryId: z.uuid().optional(),
  vendorId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  mine: z.coerce.boolean().default(false),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const expenseSettingsSchema = z.object({
  /** Expenses above this (paise) need another person's approval; 0 = every expense. */
  approvalAbove: z.number().int().min(0).max(100_000_000_000),
});

export const budgetSchema = z.object({
  campusId: z.uuid(),
  categoryId: z.uuid(),
  academicYearId: z.uuid(),
  month: z
    .string()
    .regex(/^20\d{2}-(0[1-9]|1[0-2])$/)
    .nullable()
    .default(null),
  /** 0 removes the budget. */
  amount: z.number().int().min(0).max(100_000_000_000),
});

export const expenseReportQuerySchema = z.object({
  campusId: z.uuid(),
  from: z.iso.date(),
  to: z.iso.date(),
});

/* ------------------------------------------ cash ------------------------------------------ */

export const cashHandoverSchema = z.object({
  campusId: z.uuid(),
  /** The collector who handed the cash over (the receiver records it). */
  fromUserId: z.uuid(),
  amount: paiseAmount,
  onDate: z.iso.date(),
  note: z.string().trim().max(200).default(''),
});
export const cashDepositSchema = z.object({
  campusId: z.uuid(),
  amount: paiseAmount,
  onDate: z.iso.date(),
  reference: z.string().trim().min(2).max(60),
  note: z.string().trim().max(200).default(''),
});

export const dayBookQuerySchema = z.object({
  campusId: z.uuid(),
  date: z.iso.date(),
  format: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json'),
});
