import type { ExamKind, ExamStatus, MarkStatus } from '@/lib/api';

export const EXAM_STATUS: Record<ExamStatus, { label: string; tone: 'amber' | 'blue' | 'green' }> =
  {
    draft: { label: 'Preparing', tone: 'amber' },
    open: { label: 'Marks entry', tone: 'blue' },
    published: { label: 'Results out', tone: 'green' },
  };

export const MARK_SHORT: Record<Exclude<MarkStatus, 'present'>, string> = {
  absent: 'AB',
  medical: 'ML',
  exempt: 'EX',
};

export const fmtMarks = (m: number | null) =>
  m === null ? '' : Number.isInteger(m) ? String(m) : m.toFixed(1);

export const EXAM_KIND: Record<ExamKind, string> = {
  unit_test: 'Unit test',
  periodic: 'Periodic test',
  half_yearly: 'Half-yearly',
  annual: 'Annual',
  pre_board: 'Pre-board',
  other: 'Other',
};

/** A best guess from the name, used to pre-fill the kind when creating an exam. */
export const kindFromName = (name: string): ExamKind =>
  /unit/i.test(name)
    ? 'unit_test'
    : /(periodic|\bpt\b|\bfa ?\d)/i.test(name)
      ? 'periodic'
      : /(half|mid|term ?1|sa ?1)/i.test(name)
        ? 'half_yearly'
        : /(annual|final|term ?2|sa ?2)/i.test(name)
          ? 'annual'
          : /pre.?board/i.test(name)
            ? 'pre_board'
            : 'other';

/** "Theory" → "theory", "Practical / Lab" → "practical_lab" (the key stored with marks). */
export const partKey = (label: string, i: number) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'p$1')
    .slice(0, 24) || `part${i + 1}`;
