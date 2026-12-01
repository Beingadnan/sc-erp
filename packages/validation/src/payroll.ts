import { z } from 'zod';

const paise = z.number().int().min(0).max(100_000_000_00);
export const salaryLineSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{0,23}$/),
  label: z.string().trim().min(2).max(40),
  kind: z.enum(['earning', 'deduction']),
  amount: paise,
});
export type SalaryLineInput = z.infer<typeof salaryLineSchema>;

/** The usual earnings; basic and DA are what PF is worked out on. */
export const STANDARD_EARNINGS = [
  { key: 'basic', label: 'Basic pay' },
  { key: 'da', label: 'Dearness allowance' },
  { key: 'hra', label: 'House rent allowance' },
  { key: 'ta', label: 'Travel allowance' },
] as const;

export const salaryStructureSchema = z
  .object({
    membershipId: z.uuid(),
    effectiveFrom: z.iso.date(),
    lines: z.array(salaryLineSchema).min(1).max(20),
  })
  .refine((s) => s.lines.some((l) => l.key === 'basic' && l.kind === 'earning' && l.amount > 0), {
    message: 'Add the basic pay',
    path: ['lines'],
  })
  .refine((s) => s.effectiveFrom.endsWith('-01'), {
    message: 'A salary changes from the 1st of a month (add a part-month raise as arrears)',
    path: ['effectiveFrom'],
  })
  .refine((s) => new Set(s.lines.map((l) => l.key)).size === s.lines.length, {
    message: 'Two lines have the same name',
    path: ['lines'],
  })
  .refine(
    (s) =>
      s.lines.filter((l) => l.kind === 'deduction').reduce((n, l) => n + l.amount, 0) <=
      s.lines.filter((l) => l.kind === 'earning').reduce((n, l) => n + l.amount, 0),
    { message: 'Deductions are more than the pay', path: ['lines'] },
  );
export type SalaryStructureInput = z.infer<typeof salaryStructureSchema>;

export const payrollSettingsSchema = z.object({
  lopBasis: z.enum(['working', 'calendar']),
  payDay: z.number().int().min(1).max(28),
  pfEnabled: z.boolean(),
  pfEmployeeBp: z.number().int().min(0).max(5000),
  pfEmployerBp: z.number().int().min(0).max(5000),
  pfWageCap: paise,
  esiEnabled: z.boolean(),
  esiEmployeeBp: z.number().int().min(0).max(2000),
  esiEmployerBp: z.number().int().min(0).max(2000),
  esiWageLimit: paise,
  ptEnabled: z.boolean(),
  ptAmount: z.number().int().min(0).max(1_000_000),
  overtimePerDay: z.number().int().min(0).max(10_000_000),
});
export type PayrollSettingsInput = z.infer<typeof payrollSettingsSchema>;

export const staffBankSchema = z.object({
  bankName: z.string().trim().max(60).default(''),
  bankAccount: z
    .string()
    .trim()
    .regex(/^[0-9]{0,20}$/, 'Digits only')
    .default(''),
  bankIfsc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{4}0[A-Z0-9]{6})?$/, 'Like SBIN0001234')
    .default(''),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Like ABCDE1234F')
    .nullable()
    .default(null),
  joinedOn: z.iso.date().nullable().optional(),
  leftOn: z.iso.date().nullable().optional(),
});

export const overtimeSchema = z.object({
  campusId: z.uuid(),
  onDate: z.iso.date(),
  days: z.union([z.literal(0.5), z.literal(1)]),
  note: z.string().trim().max(200).default(''),
  membershipId: z.uuid().optional(),
});

export const payrollMonthSchema = z.object({
  campusId: z.uuid(),
  month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/),
});
export const payslipAdjustSchema = z.object({
  adjustments: z.array(salaryLineSchema).max(10),
});
export const payrollPaySchema = z.object({
  mode: z.enum(['bank_transfer', 'cash', 'cheque']),
  paidOn: z.iso.date(),
  reference: z.string().trim().max(60).default(''),
});

/* ----------------------------------------- calculation ----------------------------------------- */

export interface PayInput {
  /** Monthly structure lines (paise). */
  lines: SalaryLineInput[];
  /** Days of the month the structure applied (joining, leaving, a new structure). */
  activeDays: number;
  monthDays: number;
  /** Days pay is counted over: working days of the month, or calendar days. */
  basisDays: number;
  lopDays: number;
  overtimeDays: number;
  adjustments: SalaryLineInput[];
  rules: Omit<PayrollSettingsInput, 'lopBasis' | 'payDay'>;
}

const rupee = (p: number) => Math.round(p / 100) * 100;

/**
 * One payslip, worked out the same way every time. Earnings are cut for the part of the month
 * not covered and for days of loss of pay, rounded to whole rupees. PF is on basic + DA (up to
 * the cap), ESI on the whole gross when it is at or below the limit, professional tax is a flat
 * monthly amount. Deductions in the structure (TDS, advance recovery) are taken in full.
 */
export function computePay(i: PayInput) {
  const coverage = Math.max(0, Math.min(1, i.activeDays / i.monthDays));
  const lopShare = i.basisDays > 0 ? Math.min(1, i.lopDays / i.basisDays) : 0;
  const factor = Math.max(0, coverage - lopShare * coverage);
  const earnings = i.lines
    .filter((l) => l.kind === 'earning')
    .map((l) => ({ key: l.key, label: l.label, amount: rupee(l.amount * factor) }));
  if (i.overtimeDays > 0 && i.rules.overtimePerDay > 0) {
    earnings.push({
      key: 'overtime',
      label: `Overtime (${i.overtimeDays} day${i.overtimeDays === 1 ? '' : 's'})`,
      amount: rupee(i.overtimeDays * i.rules.overtimePerDay),
    });
  }
  for (const a of i.adjustments.filter((x) => x.kind === 'earning'))
    earnings.push({ key: a.key, label: a.label, amount: a.amount });
  const gross = earnings.reduce((n, e) => n + e.amount, 0);
  const pfBase = earnings
    .filter((e) => e.key === 'basic' || e.key === 'da')
    .reduce((n, e) => n + e.amount, 0);
  const pfWage = i.rules.pfWageCap > 0 ? Math.min(pfBase, i.rules.pfWageCap) : pfBase;
  const deductions: Array<{ key: string; label: string; amount: number }> = [];
  const employer: Array<{ key: string; label: string; amount: number }> = [];
  if (i.rules.pfEnabled && pfWage > 0) {
    deductions.push({
      key: 'pf',
      label: 'Provident fund',
      amount: rupee((pfWage * i.rules.pfEmployeeBp) / 10000),
    });
    employer.push({
      key: 'pf_employer',
      label: 'Employer PF',
      amount: rupee((pfWage * i.rules.pfEmployerBp) / 10000),
    });
  }
  if (i.rules.esiEnabled && gross > 0 && gross <= i.rules.esiWageLimit) {
    // ESI is rounded up to the next rupee.
    deductions.push({
      key: 'esi',
      label: 'ESI',
      amount: Math.ceil((gross * i.rules.esiEmployeeBp) / 10000 / 100) * 100,
    });
    employer.push({
      key: 'esi_employer',
      label: 'Employer ESI',
      amount: Math.ceil((gross * i.rules.esiEmployerBp) / 10000 / 100) * 100,
    });
  }
  if (i.rules.ptEnabled && gross > 0 && i.rules.ptAmount > 0)
    deductions.push({ key: 'pt', label: 'Professional tax', amount: i.rules.ptAmount });
  for (const l of [...i.lines, ...i.adjustments].filter((x) => x.kind === 'deduction'))
    deductions.push({ key: l.key, label: l.label, amount: l.amount });
  // Never take more than was earned.
  let room = gross;
  const capped = deductions.map((d) => {
    const amount = Math.min(d.amount, room);
    room -= amount;
    return { ...d, amount };
  });
  const totalDeductions = capped.reduce((n, d) => n + d.amount, 0);
  return {
    earnings,
    deductions: capped,
    employer,
    gross,
    totalDeductions,
    net: gross - totalDeductions,
    employerCost: employer.reduce((n, e) => n + e.amount, 0),
  };
}
