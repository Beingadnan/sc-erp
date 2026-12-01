import { describe, expect, it } from 'vitest';
import { generateTimetable, timetableCapacity } from './timetable-gen.js';
import type { GenInput } from './timetable-gen.js';

const slots = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
const days = [1, 2, 3, 4, 5, 6];

/** Two sections sharing teachers, 44 periods each over 48 cells. */
function school(): GenInput {
  const lessons = (tag: string) => [
    { subjectId: 'eng', teacherId: `t-eng-${tag}`, periods: 7, maxPerDay: 2 },
    { subjectId: 'math', teacherId: 't-math', periods: 8, maxPerDay: 2, morning: true },
    { subjectId: 'sci', teacherId: 't-sci', periods: 7, maxPerDay: 2, morning: true },
    { subjectId: 'sst', teacherId: `t-sst-${tag}`, periods: 6, maxPerDay: 2 },
    { subjectId: 'hin', teacherId: 't-hin', periods: 6, maxPerDay: 2 },
    { subjectId: 'comp', teacherId: 't-comp', periods: 3, maxPerDay: 1 },
    { subjectId: 'pe', teacherId: 't-pe', periods: 4, maxPerDay: 1 },
    { subjectId: 'art', teacherId: null, periods: 3, maxPerDay: 1 },
  ];
  return {
    days,
    slots,
    sections: [
      { id: 'A', lessons: lessons('a') },
      { id: 'B', lessons: lessons('b') },
    ],
    teacherBusy: [{ teacherId: 't-math', day: 1, slot: 'p1' }],
    teacherMaxPerDay: 6,
    seed: 42,
  };
}

describe('generateTimetable', () => {
  it('places every period with no clashes and keeps the per-day limits', () => {
    const input = school();
    const r = generateTimetable(input);
    expect(r.unplaced).toEqual([]);
    expect(r.placed).toBe(r.wanted);
    const sectionCells = new Set<string>();
    const teacherCells = new Set(['t-math|1|p1']);
    const perDay = new Map<string, number>();
    const teacherDay = new Map<string, number>();
    for (const c of r.cells) {
      const sk = `${c.sectionId}|${c.day}|${c.slot}`;
      expect(sectionCells.has(sk)).toBe(false);
      sectionCells.add(sk);
      if (c.teacherId) {
        const tk = `${c.teacherId}|${c.day}|${c.slot}`;
        expect(teacherCells.has(tk)).toBe(false);
        teacherCells.add(tk);
        teacherDay.set(
          `${c.teacherId}|${c.day}`,
          (teacherDay.get(`${c.teacherId}|${c.day}`) ?? 0) + 1,
        );
      }
      const dk = `${c.sectionId}|${c.subjectId}|${c.day}`;
      perDay.set(dk, (perDay.get(dk) ?? 0) + 1);
    }
    for (const [k, n] of perDay) {
      const subject = k.split('|')[1]!;
      const max = input.sections[0]!.lessons.find((l) => l.subjectId === subject)!.maxPerDay;
      expect(n).toBeLessThanOrEqual(max);
    }
    for (const n of teacherDay.values()) expect(n).toBeLessThanOrEqual(6);
  });

  it('is deterministic for a seed', () => {
    expect(generateTimetable(school())).toEqual(generateTimetable(school()));
  });

  it('keeps fixed cells and reports what cannot fit', () => {
    const input = school();
    input.sections[0]!.fixed = [{ day: 2, slot: 'p1', subjectId: 'pe', teacherId: 't-pe' }];
    // Too much for one section: 48 cells, ask for 52.
    input.sections[1]!.lessons.push({
      subjectId: 'music',
      teacherId: null,
      periods: 8,
      maxPerDay: 2,
    });
    const r = generateTimetable(input);
    expect(r.cells.some((c) => c.sectionId === 'A' && c.day === 2 && c.slot === 'p1')).toBe(false);
    expect(r.cells.filter((c) => c.sectionId === 'A' && c.subjectId === 'pe')).toHaveLength(3);
    expect(r.unplaced.reduce((n, u) => n + u.missing, 0)).toBe(4);
    expect(r.unplaced.every((u) => u.sectionId === 'B')).toBe(true);
  });

  it('capacity shows sections and teachers that are over', () => {
    const input = school();
    input.sections[1]!.lessons.push({
      subjectId: 'music',
      teacherId: null,
      periods: 8,
      maxPerDay: 2,
    });
    const c = timetableCapacity(input);
    expect(c.sections.find((s) => s.sectionId === 'B')).toMatchObject({
      needed: 52,
      available: 48,
    });
    expect(c.teachers.find((t) => t.teacherId === 't-math')).toMatchObject({
      needed: 16,
      available: 35,
    });
  });
});
