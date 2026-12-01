/**
 * Weekly timetable generator. Pure and deterministic for a given seed, so the server can show a
 * preview and later save exactly what was previewed by running it again with the same input.
 *
 * Hard rules: a section has one lesson per cell; a teacher is in one place per cell (including
 * cells already used by timetables that are not being generated); a teacher is never placed in
 * a cell marked unavailable; a subject has at most `maxPerDay` periods a day in a section; a
 * teacher has at most `teacherMaxPerDay` periods a day.
 * Soft goals: spread each subject across the week, keep heavy subjects early in the day, and
 * balance each teacher's days. Several seeded attempts run and the best one is kept.
 */

export interface GenLesson {
  subjectId: string;
  teacherId: string | null;
  periods: number;
  maxPerDay: number;
  /** Prefer the first half of the day (maths, science). */
  morning?: boolean;
}

export interface GenSection {
  id: string;
  lessons: GenLesson[];
  /** Cells already fixed in this section (kept as they are). */
  fixed?: Array<{ day: number; slot: string; subjectId: string; teacherId: string | null }>;
}

export interface GenInput {
  days: number[];
  /** Teaching periods in day order (breaks left out). */
  slots: string[];
  sections: GenSection[];
  /** Teacher cells taken elsewhere (other sections' timetables, unavailability). */
  teacherBusy: Array<{ teacherId: string; day: number; slot: string }>;
  teacherMaxPerDay: number;
  seed?: number;
  attempts?: number;
}

export interface GenCell {
  sectionId: string;
  day: number;
  slot: string;
  subjectId: string;
  teacherId: string | null;
}

export interface GenResult {
  cells: GenCell[];
  unplaced: Array<{
    sectionId: string;
    subjectId: string;
    teacherId: string | null;
    missing: number;
  }>;
  placed: number;
  wanted: number;
  score: number;
  seed: number;
}

/** Small, fast seeded PRNG (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const key = (a: string | number, b: string | number) => `${a}|${b}`;

function attempt(input: GenInput, seed: number): GenResult {
  const rand = rng(seed);
  const { days, slots } = input;
  const slotIndex = new Map(slots.map((s, i) => [s, i]));
  const half = Math.ceil(slots.length / 2);

  const sectionCell = new Map<string, Map<string, string>>(); // section -> "day|slot" -> subject
  const teacherCell = new Set<string>(); // "teacher|day|slot"
  const teacherDay = new Map<string, number>(); // "teacher|day" -> count
  const subjectDay = new Map<string, number>(); // "section|subject|day" -> count
  const cells: GenCell[] = [];

  for (const b of input.teacherBusy) teacherCell.add(`${b.teacherId}|${key(b.day, b.slot)}`);
  for (const s of input.sections) {
    const m = new Map<string, string>();
    sectionCell.set(s.id, m);
    for (const f of s.fixed ?? []) {
      m.set(key(f.day, f.slot), f.subjectId);
      subjectDay.set(
        `${s.id}|${f.subjectId}|${f.day}`,
        (subjectDay.get(`${s.id}|${f.subjectId}|${f.day}`) ?? 0) + 1,
      );
      if (f.teacherId) {
        teacherCell.add(`${f.teacherId}|${key(f.day, f.slot)}`);
        teacherDay.set(key(f.teacherId, f.day), (teacherDay.get(key(f.teacherId, f.day)) ?? 0) + 1);
      }
    }
  }
  for (const b of input.teacherBusy)
    teacherDay.set(key(b.teacherId, b.day), (teacherDay.get(key(b.teacherId, b.day)) ?? 0) + 1);

  // Each period to place, hardest first: busy teachers and big subjects, then a little noise.
  const teacherLoad = new Map<string, number>();
  for (const s of input.sections)
    for (const l of s.lessons)
      if (l.teacherId)
        teacherLoad.set(l.teacherId, (teacherLoad.get(l.teacherId) ?? 0) + l.periods);
  type Unit = { s: GenSection; l: GenLesson; w: number };
  const units: Unit[] = [];
  for (const s of input.sections)
    for (const l of s.lessons) {
      const fixedAlready = (s.fixed ?? []).filter((f) => f.subjectId === l.subjectId).length;
      for (let n = 0; n < l.periods - fixedAlready; n++)
        units.push({
          s,
          l,
          w:
            (l.teacherId ? (teacherLoad.get(l.teacherId) ?? 0) : 0) * 2 +
            l.periods * 3 -
            n +
            rand() * 4,
        });
    }
  units.sort((a, b) => b.w - a.w);

  const missing = new Map<
    string,
    { sectionId: string; subjectId: string; teacherId: string | null; missing: number }
  >();
  let score = 0;
  for (const u of units) {
    const mine = sectionCell.get(u.s.id)!;
    let best: { day: number; slot: string; v: number } | null = null;
    for (const day of days) {
      const sd = subjectDay.get(`${u.s.id}|${u.l.subjectId}|${day}`) ?? 0;
      if (sd >= u.l.maxPerDay) continue;
      const td = u.l.teacherId ? (teacherDay.get(key(u.l.teacherId, day)) ?? 0) : 0;
      if (u.l.teacherId && td >= input.teacherMaxPerDay) continue;
      for (const slot of slots) {
        if (mine.has(key(day, slot))) continue;
        if (u.l.teacherId && teacherCell.has(`${u.l.teacherId}|${key(day, slot)}`)) continue;
        const i = slotIndex.get(slot)!;
        let v = 0;
        v -= sd * 10; // spread across the week
        v -= td * 2; // balance the teacher's days
        if (u.l.morning) v += i < half ? 3 : -2;
        // Avoid the same subject in back-to-back periods unless it is a double.
        const prev = slots[i - 1];
        const next = slots[i + 1];
        if (
          (prev && mine.get(key(day, prev)) === u.l.subjectId) ||
          (next && mine.get(key(day, next)) === u.l.subjectId)
        )
          v -= 4;
        v += rand() * 1.5;
        if (!best || v > best.v) best = { day, slot, v };
      }
    }
    if (!best) {
      const k = `${u.s.id}|${u.l.subjectId}`;
      const m = missing.get(k) ?? {
        sectionId: u.s.id,
        subjectId: u.l.subjectId,
        teacherId: u.l.teacherId,
        missing: 0,
      };
      m.missing++;
      missing.set(k, m);
      continue;
    }
    score += best.v;
    mine.set(key(best.day, best.slot), u.l.subjectId);
    const sk = `${u.s.id}|${u.l.subjectId}|${best.day}`;
    subjectDay.set(sk, (subjectDay.get(sk) ?? 0) + 1);
    if (u.l.teacherId) {
      teacherCell.add(`${u.l.teacherId}|${key(best.day, best.slot)}`);
      teacherDay.set(
        key(u.l.teacherId, best.day),
        (teacherDay.get(key(u.l.teacherId, best.day)) ?? 0) + 1,
      );
    }
    cells.push({
      sectionId: u.s.id,
      day: best.day,
      slot: best.slot,
      subjectId: u.l.subjectId,
      teacherId: u.l.teacherId,
    });
  }
  const unplaced = [...missing.values()];
  const wanted = units.length;
  return { cells, unplaced, placed: cells.length, wanted, score, seed };
}

export function generateTimetable(input: GenInput): GenResult {
  const base = input.seed ?? 1;
  const tries = Math.max(1, Math.min(input.attempts ?? 40, 200));
  let best: GenResult | null = null;
  for (let t = 0; t < tries; t++) {
    const r = attempt(input, base + t * 7919);
    if (!best || r.placed > best.placed || (r.placed === best.placed && r.score > best.score))
      best = r;
    if (best.placed === best.wanted && t >= 4) break;
  }
  return best!;
}

/** Quick capacity check before generating: does each section and teacher have room? */
export function timetableCapacity(input: GenInput) {
  const perSection = input.days.length * input.slots.length;
  const sections = input.sections.map((s) => ({
    sectionId: s.id,
    needed: s.lessons.reduce((n, l) => n + l.periods, 0),
    available: perSection,
  }));
  const teachers = new Map<string, number>();
  for (const s of input.sections)
    for (const l of s.lessons)
      if (l.teacherId) teachers.set(l.teacherId, (teachers.get(l.teacherId) ?? 0) + l.periods);
  const busy = new Map<string, number>();
  for (const b of input.teacherBusy) busy.set(b.teacherId, (busy.get(b.teacherId) ?? 0) + 1);
  const teacherRoom = input.days.length * Math.min(input.teacherMaxPerDay, input.slots.length);
  return {
    sections,
    teachers: [...teachers.entries()].map(([teacherId, needed]) => ({
      teacherId,
      needed,
      available: Math.max(0, teacherRoom - (busy.get(teacherId) ?? 0)),
    })),
  };
}
