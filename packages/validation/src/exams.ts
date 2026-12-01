import { z } from 'zod';

const isoDate = z.iso.date();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time like 10:00');

export const EXAM_STATUSES = ['draft', 'open', 'published'] as const;
export const MARK_STATUSES = ['present', 'absent', 'medical', 'exempt'] as const;
export type MarkStatus = (typeof MARK_STATUSES)[number];

/** What kind of exam it is (for date sheets, lists and final results). */
export const EXAM_KINDS = [
  'unit_test',
  'periodic',
  'half_yearly',
  'annual',
  'pre_board',
  'other',
] as const;
export type ExamKind = (typeof EXAM_KINDS)[number];
export const EXAM_KIND_LABEL: Record<ExamKind, string> = {
  unit_test: 'Unit test',
  periodic: 'Periodic test',
  half_yearly: 'Half-yearly',
  annual: 'Annual',
  pre_board: 'Pre-board',
  other: 'Other',
};

export const examCreateSchema = z
  .object({
    campusId: z.uuid(),
    name: z.string().trim().min(2).max(60),
    kind: z.enum(EXAM_KINDS).default('other'),
    termId: z.uuid().nullable().default(null),
    startsOn: isoDate.nullable().default(null),
    endsOn: isoDate.nullable().default(null),
  })
  .refine((e) => !e.startsOn || !e.endsOn || e.endsOn >= e.startsOn, {
    message: 'Ends before it starts',
    path: ['endsOn'],
  });
export type ExamCreateInput = z.infer<typeof examCreateSchema>;

export const examUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    kind: z.enum(EXAM_KINDS).optional(),
    termId: z.uuid().nullable().optional(),
    startsOn: isoDate.nullable().optional(),
    endsOn: isoDate.nullable().optional(),
  })
  .refine((e) => !e.startsOn || !e.endsOn || e.endsOn >= e.startsOn, {
    message: 'Ends before it starts',
    path: ['endsOn'],
  });
export type ExamUpdateInput = z.infer<typeof examUpdateSchema>;

export const examStatusSchema = z.object({ status: z.enum(EXAM_STATUSES) });

/** Exam rules per campus. */
export const RANK_RULES = ['passed_only', 'everyone'] as const;
export const examSettingsSchema = z.object({
  rankRule: z.enum(RANK_RULES),
  /** Do not print admit cards for students with overdue fees. */
  admitCardBlockDues: z.boolean().optional(),
});
export type ExamSettingsInput = z.infer<typeof examSettingsSchema>;

/** One part of a split paper: "Theory" of 80, "Internal assessment" of 20. */
export const paperComponentSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{0,23}$/, 'Lower-case letters, digits and _'),
  label: z.string().trim().min(2).max(30),
  max: z.number().int().min(1).max(1000),
});
export type PaperComponentInput = z.infer<typeof paperComponentSchema>;

/** The whole date sheet for one class in an exam; subjects left out are removed. */
export const examPapersSchema = z.object({
  gradeLevelId: z.uuid(),
  papers: z
    .array(
      z
        .object({
          subjectId: z.uuid(),
          examDate: isoDate.nullable().default(null),
          startsAt: hhmm.nullable().default(null),
          maxMarks: z.number().int().min(1).max(1000),
          passMarks: z.number().int().min(0).max(1000),
          /** Optional split, e.g. Theory 80 + Internal 20; the parts add up to maxMarks. */
          components: z.array(paperComponentSchema).max(6).default([]),
        })
        .refine((p) => p.passMarks <= p.maxMarks, {
          message: 'Pass marks are more than the maximum',
          path: ['passMarks'],
        })
        .refine(
          (p) => !p.components.length || p.components.reduce((n, c) => n + c.max, 0) === p.maxMarks,
          { message: 'The parts must add up to the maximum marks', path: ['components'] },
        )
        .refine((p) => new Set(p.components.map((c) => c.key)).size === p.components.length, {
          message: 'Two parts have the same name',
          path: ['components'],
        })
        .refine((p) => p.components.length !== 1, {
          message: 'A split needs at least two parts',
          path: ['components'],
        }),
    )
    .max(30)
    .refine(
      (ps) => new Set(ps.map((p) => p.subjectId)).size === ps.length,
      'A subject is listed twice',
    ),
});
export type ExamPapersInput = z.infer<typeof examPapersSchema>;

export const marksEntrySchema = z.object({
  marks: z
    .array(
      z
        .object({
          enrollmentId: z.uuid(),
          status: z.enum(MARK_STATUSES).default('present'),
          /** Leave null to clear a student's marks while entering. */
          marks: z.number().min(0).max(1000).multipleOf(0.5).nullable().default(null),
          /** For a split paper: marks per part (the total is their sum). */
          parts: z
            .record(z.string().max(24), z.number().min(0).max(1000).multipleOf(0.5))
            .nullable()
            .default(null),
        })
        .refine((m) => m.status === 'present' || m.marks === null, {
          message: 'An absent student has no marks',
          path: ['marks'],
        })
        .refine((m) => m.status === 'present' || m.parts === null, {
          message: 'An absent student has no marks',
          path: ['parts'],
        }),
    )
    .max(200),
});
export type MarksEntryInput = z.infer<typeof marksEntrySchema>;

export const examRemarkSchema = z.object({
  remarks: z
    .array(z.object({ enrollmentId: z.uuid(), remark: z.string().trim().max(400) }))
    .max(200),
});

/* ------------------------------------------ grading ------------------------------------------ */

export interface GradeBand {
  label: string;
  minPercent: number;
  maxPercent: number;
  remark?: string;
}

/** CBSE eight-point scale (used when a class has no scale of its own). */
export const CBSE_BANDS: GradeBand[] = [
  { label: 'A1', minPercent: 91, maxPercent: 100, remark: 'Outstanding' },
  { label: 'A2', minPercent: 81, maxPercent: 90.99, remark: 'Excellent' },
  { label: 'B1', minPercent: 71, maxPercent: 80.99, remark: 'Very good' },
  { label: 'B2', minPercent: 61, maxPercent: 70.99, remark: 'Good' },
  { label: 'C1', minPercent: 51, maxPercent: 60.99, remark: 'Above average' },
  { label: 'C2', minPercent: 41, maxPercent: 50.99, remark: 'Average' },
  { label: 'D', minPercent: 33, maxPercent: 40.99, remark: 'Pass' },
  { label: 'E', minPercent: 0, maxPercent: 32.99, remark: 'Needs improvement' },
];

/** Grade for a percentage; percentages are rounded to 2 places before matching bands. */
export function gradeFor(percent: number, bands: GradeBand[] = CBSE_BANDS): string {
  const p = Math.round(percent * 100) / 100;
  const sorted = [...bands].sort((a, b) => b.minPercent - a.minPercent);
  return (
    sorted.find((b) => p >= b.minPercent && p <= b.maxPercent)?.label ??
    sorted.find((b) => p >= b.minPercent)?.label ??
    sorted.at(-1)?.label ??
    ''
  );
}

/** Rank with ties sharing a place: 1, 2, 2, 4. Items without a score get null. */
export function rankScores(scores: Array<number | null>): Array<number | null> {
  return scores.map((s) =>
    s === null ? null : 1 + scores.filter((o) => o !== null && o > s).length,
  );
}

/* ------------------------------------- co-scholastic ------------------------------------- */

export const CO_GRADES = ['A', 'B', 'C', 'D', 'E'] as const;
export const coAreaSchema = z.object({
  campusId: z.uuid(),
  name: z.string().trim().min(2).max(60),
  sortOrder: z.number().int().min(0).max(100).default(0),
});
export const coAreaUpdateSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  sortOrder: z.number().int().min(0).max(100).optional(),
  active: z.boolean().optional(),
});
export const coGradesSchema = z.object({
  grades: z
    .array(
      z.object({
        enrollmentId: z.uuid(),
        areaId: z.uuid(),
        grade: z.enum(CO_GRADES).nullable(),
      }),
    )
    .max(2000),
});
export type CoGradesInput = z.infer<typeof coGradesSchema>;

/** The CBSE defaults offered when a campus has no areas yet. */
export const DEFAULT_CO_AREAS = [
  'Work education',
  'Art education',
  'Health and physical education',
  'Discipline',
] as const;

/* -------------------------------------- final results -------------------------------------- */

export const finalResultSchema = z
  .object({
    campusId: z.uuid(),
    academicYearId: z.uuid(),
    name: z.string().trim().min(2).max(80),
    exams: z
      .array(z.object({ examId: z.uuid(), weight: z.number().int().min(1).max(100) }))
      .min(1)
      .max(8),
  })
  .refine((f) => f.exams.reduce((n, e) => n + e.weight, 0) === 100, {
    message: 'The weights must add up to 100',
    path: ['exams'],
  })
  .refine((f) => new Set(f.exams.map((e) => e.examId)).size === f.exams.length, {
    message: 'An exam is listed twice',
    path: ['exams'],
  });
export type FinalResultInput = z.infer<typeof finalResultSchema>;

/**
 * Weighted percentage of several exam percentages. Exams where the student has no result are
 * left out and the remaining weights are scaled up, so a missed unit test does not count as 0.
 */
export const weightedPercent = (
  parts: Array<{ percent: number | null; weight: number }>,
): number | null => {
  const have = parts.filter((p) => p.percent !== null);
  const w = have.reduce((n, p) => n + p.weight, 0);
  if (!w) return null;
  return (
    Math.round((have.reduce((n, p) => n + (p.percent as number) * p.weight, 0) / w) * 100) / 100
  );
};
