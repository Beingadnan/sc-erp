/** Shared payroll labels and helpers for the payroll screens. */

export type RunStatus = 'draft' | 'approved' | 'paid';

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  draft: 'Draft',
  approved: 'Approved, to pay',
  paid: 'Paid',
};

export const RUN_STATUS_TONE: Record<RunStatus, 'amber' | 'blue' | 'green'> = {
  draft: 'amber',
  approved: 'blue',
  paid: 'green',
};

export interface SalaryLine {
  key: string;
  label: string;
  kind: 'earning' | 'deduction';
  amount: number;
}

/** "2026-11" → "November 2026". */
export function monthLabel(month: string) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** The month before the given date, as YYYY-MM. */
export function lastMonth(today: string) {
  const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}

/** Turns a label into a line key ("Special allowance" → "special_allowance"). */
export const lineKey = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z]+|_$/g, '')
    .slice(0, 24) || 'other';
