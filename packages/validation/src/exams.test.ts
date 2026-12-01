import { describe, expect, it } from 'vitest';
import {
  examPapersSchema,
  finalResultSchema,
  gradeFor,
  marksEntrySchema,
  rankScores,
  weightedPercent,
} from './exams.js';

const id = '0190f6a8-0000-7000-8000-000000000001';

describe('grading', () => {
  it('uses the CBSE eight-point scale', () => {
    expect(gradeFor(100)).toBe('A1');
    expect(gradeFor(91)).toBe('A1');
    expect(gradeFor(90.995)).toBe('A1');
    expect(gradeFor(90.5)).toBe('A2');
    expect(gradeFor(33)).toBe('D');
    expect(gradeFor(32.99)).toBe('E');
    expect(gradeFor(0)).toBe('E');
  });
  it('ranks ties together', () => {
    expect(rankScores([90, 75, 90, null, 60])).toEqual([1, 3, 1, null, 4]);
  });
});

describe('exam inputs', () => {
  it('refuses pass marks above the maximum and duplicate subjects', () => {
    expect(
      examPapersSchema.safeParse({
        gradeLevelId: id,
        papers: [{ subjectId: id, maxMarks: 20, passMarks: 30 }],
      }).success,
    ).toBe(false);
    expect(
      examPapersSchema.safeParse({
        gradeLevelId: id,
        papers: [
          { subjectId: id, maxMarks: 20, passMarks: 7 },
          { subjectId: id, maxMarks: 80, passMarks: 27 },
        ],
      }).success,
    ).toBe(false);
  });
  it('allows half marks; absent students have no marks', () => {
    expect(marksEntrySchema.safeParse({ marks: [{ enrollmentId: id, marks: 17.5 }] }).success).toBe(
      true,
    );
    expect(marksEntrySchema.safeParse({ marks: [{ enrollmentId: id, marks: 17.3 }] }).success).toBe(
      false,
    );
    expect(
      marksEntrySchema.safeParse({ marks: [{ enrollmentId: id, status: 'absent', marks: 4 }] })
        .success,
    ).toBe(false);
    expect(
      marksEntrySchema.safeParse({ marks: [{ enrollmentId: id, status: 'absent' }] }).success,
    ).toBe(true);
  });
});

describe('Phase 15: split papers and final results', () => {
  const paper = (components: Array<{ key: string; label: string; max: number }>, maxMarks = 100) =>
    examPapersSchema.safeParse({
      gradeLevelId: '0190a000-0000-7000-8000-000000000001',
      papers: [
        { subjectId: '0190a000-0000-7000-8000-000000000002', maxMarks, passMarks: 33, components },
      ],
    });

  it('accepts parts that add up to the maximum and rejects the rest', () => {
    expect(
      paper([
        { key: 'theory', label: 'Theory', max: 80 },
        { key: 'internal', label: 'Internal', max: 20 },
      ]).success,
    ).toBe(true);
    expect(paper([]).success).toBe(true);
    expect(
      paper([
        { key: 'theory', label: 'Theory', max: 80 },
        { key: 'internal', label: 'Internal', max: 30 },
      ]).success,
    ).toBe(false);
    expect(paper([{ key: 'theory', label: 'Theory', max: 100 }]).success).toBe(false);
    expect(
      paper([
        { key: 'theory', label: 'Theory', max: 50 },
        { key: 'theory', label: 'Theory again', max: 50 },
      ]).success,
    ).toBe(false);
    expect(
      paper([
        { key: 'Theory!', label: 'Theory', max: 50 },
        { key: 'lab', label: 'Lab', max: 50 },
      ]).success,
    ).toBe(false);
  });

  it('final result weights add up to 100', () => {
    const base = {
      campusId: '0190a000-0000-7000-8000-000000000001',
      academicYearId: '0190a000-0000-7000-8000-000000000002',
      name: 'Final result',
    };
    const e1 = '0190a000-0000-7000-8000-000000000003';
    const e2 = '0190a000-0000-7000-8000-000000000004';
    expect(
      finalResultSchema.safeParse({
        ...base,
        exams: [
          { examId: e1, weight: 40 },
          { examId: e2, weight: 60 },
        ],
      }).success,
    ).toBe(true);
    expect(
      finalResultSchema.safeParse({
        ...base,
        exams: [
          { examId: e1, weight: 40 },
          { examId: e2, weight: 50 },
        ],
      }).success,
    ).toBe(false);
    expect(
      finalResultSchema.safeParse({
        ...base,
        exams: [
          { examId: e1, weight: 50 },
          { examId: e1, weight: 50 },
        ],
      }).success,
    ).toBe(false);
  });

  it('weights the exams a student has results in', () => {
    expect(
      weightedPercent([
        { percent: 86, weight: 40 },
        { percent: 80, weight: 60 },
      ]),
    ).toBe(82.4);
    expect(
      weightedPercent([
        { percent: null, weight: 40 },
        { percent: 80, weight: 60 },
      ]),
    ).toBe(80);
    expect(weightedPercent([{ percent: null, weight: 100 }])).toBeNull();
  });

  it('an absent student has no parts', () => {
    const r = marksEntrySchema.safeParse({
      marks: [
        {
          enrollmentId: '0190a000-0000-7000-8000-000000000001',
          status: 'absent',
          parts: { theory: 10 },
        },
      ],
    });
    expect(r.success).toBe(false);
  });
});
