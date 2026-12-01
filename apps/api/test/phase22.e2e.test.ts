import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareDatabase } from '@school-erp/db/testing';
import { todayIn } from '../src/attendance/attendance.service.js';
import { Browser, registerSchool, startApp } from './support.js';
import type { School } from './support.js';

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;
type Row = { id: string; [k: string]: unknown };

/** Phase 22: timetable generator. */
describe('Phase 22: timetable generator (e2e)', () => {
  let app: INestApplication;
  let A: School;
  let B: School;
  const today = todayIn('Asia/Kolkata');
  const y0 =
    Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const n = String(Date.now()).slice(-8);
  const subj: Record<string, string> = {};
  const sec: Record<string, string> = {};
  const t: Record<string, { b: Browser; id: string }> = {};
  let gradeId: string;
  let slots: Row[];

  beforeAll(async () => {
    const pool = await prepareDatabase();
    await pool.end();
    app = await startApp();
    A = await registerSchool(app, 'A');
    B = await registerSchool(app, 'B');
    const year = (
      await A.browser.post('/academic-years', {
        campusId: A.campusId,
        name: `${y0}-${(y0 + 1) % 100}`,
        startsOn: `${y0}-04-01`,
        endsOn: `${y0 + 1}-03-31`,
      })
    ).body;
    await A.browser.post(`/academic-years/${year.id}/make-current`, {});
    for (const [code, name] of [
      ['P22ENG', 'English'],
      ['P22MAT', 'Maths'],
      ['P22SCI', 'Science'],
      ['P22ART', 'Art'],
    ] as const)
      subj[name] = (await A.browser.post('/subjects', { code, name })).body.id;
    gradeId = (
      await A.browser.post('/classes', {
        campusId: A.campusId,
        code: '5',
        name: 'Class 5',
        stage: 'primary',
        sortOrder: 15,
      })
    ).body.id;
    await A.browser.put(`/classes/${gradeId}/subjects`, {
      subjects: Object.values(subj).map((subjectId) => ({ subjectId })),
    });
    for (const s of ['A', 'B'])
      sec[s] = (
        await A.browser.post('/sections', {
          academicYearId: year.id,
          gradeLevelId: gradeId,
          name: s,
        })
      ).body.id;
    const roles = (await A.browser.get('/roles')).body as Array<{ key: string; id: string }>;
    for (const [k, phone] of [
      ['eng', `81${n}`],
      ['mat', `82${n}`],
      ['sci', `83${n}`],
    ] as const) {
      const inv = await A.browser.post('/members/invite', {
        phone,
        fullName: `${k} teacher`,
        assignments: [{ roleId: roles.find((r) => r.key === 'teacher')!.id, campusId: A.campusId }],
      });
      const b = new Browser(app);
      await b.post('/auth/invite/accept', {
        token: tokenOf(inv.body.link.url),
        password: `${k} teacher pw1`,
      });
      t[k] = { b, id: inv.body.id };
    }
    // One maths and one science teacher for both sections; English per section is the same person.
    for (const s of ['A', 'B'])
      for (const [k, name] of [
        ['eng', 'English'],
        ['mat', 'Maths'],
        ['sci', 'Science'],
      ] as const)
        await A.browser.put('/teaching/cell', {
          sectionId: sec[s],
          subjectId: subj[name],
          membershipIds: [t[k]!.id],
        });
    slots = (
      await A.browser.put('/timetable/slots', {
        campusId: A.campusId,
        slots: [
          { label: 'P1', startsAt: '08:00', endsAt: '08:40' },
          { label: 'P2', startsAt: '08:40', endsAt: '09:20' },
          { label: 'P3', startsAt: '09:20', endsAt: '10:00' },
          { label: 'Break', startsAt: '10:00', endsAt: '10:20', isBreak: true },
          { label: 'P4', startsAt: '10:20', endsAt: '11:00' },
          { label: 'P5', startsAt: '11:00', endsAt: '11:40' },
        ],
      })
    ).body.slots;
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('settings and periods a week; only timetable managers', async () => {
    expect((await t.eng!.b.get(`/timetable/setup?campusId=${A.campusId}`)).status).toBe(403);
    expect((await B.browser.get(`/timetable/setup?campusId=${A.campusId}`)).status).toBe(404);
    const s = await A.browser.put(`/timetable/settings?campusId=${A.campusId}`, {
      days: [5, 1, 2, 3, 4],
      teacherMaxPerDay: 4,
    });
    expect(s.body.days).toEqual([1, 2, 3, 4, 5]);
    expect(
      (
        await A.browser.put(`/timetable/settings?campusId=${A.campusId}`, {
          days: [7],
          teacherMaxPerDay: 4,
        })
      ).status,
    ).toBe(422);
    const p = await A.browser.put('/timetable/class-periods', {
      gradeLevelId: gradeId,
      subjects: [
        { subjectId: subj.English, periodsPerWeek: 6, maxPerDay: 2, preferMorning: false },
        { subjectId: subj.Maths, periodsPerWeek: 7, maxPerDay: 2, preferMorning: true },
        { subjectId: subj.Science, periodsPerWeek: 5, maxPerDay: 1, preferMorning: true },
        { subjectId: subj.Art, periodsPerWeek: 2, maxPerDay: 1, preferMorning: false },
      ],
    });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    // The science teacher cannot take P1 on Monday.
    const u = await A.browser.put('/timetable/unavailability', {
      campusId: A.campusId,
      membershipId: t.sci!.id,
      cells: [{ weekday: 1, slotId: slots[0]!.id }],
    });
    expect(u.status, JSON.stringify(u.body)).toBe(200);
    expect(
      (
        await A.browser.put('/timetable/unavailability', {
          campusId: A.campusId,
          membershipId: t.sci!.id,
          cells: [{ weekday: 1, slotId: slots[3]!.id }],
        })
      ).status,
    ).toBe(404); // a break
    const setup = (await A.browser.get(`/timetable/setup?campusId=${A.campusId}`)).body;
    expect(setup.capacity).toEqual({ perSection: 25, perTeacher: 20 });
    expect(setup.sections.find((x: Row) => x.id === sec.A)).toMatchObject({
      needed: 20,
      noTeacher: 1,
    });
    expect(setup.teachers.find((x: Row) => x.membershipId === t.mat!.id)).toMatchObject({
      load: 14,
    });
  });

  it('previews, then saves exactly what was previewed; no clashes', async () => {
    const body = { campusId: A.campusId, sectionIds: [sec.A, sec.B], seed: 7 };
    const pv = await A.browser.post('/timetable/generate', body);
    expect(pv.status, JSON.stringify(pv.body)).toBe(200);
    expect(pv.body.placed).toBe(40);
    expect(pv.body.unplaced).toEqual([]);
    const cells = pv.body.cells as Array<
      Row & { day: number; slot: string; teacherId: string | null }
    >;
    expect(cells.every((c) => c.day >= 1 && c.day <= 5)).toBe(true);
    expect(
      cells.some((c) => c.teacherId === t.sci!.id && c.day === 1 && c.slot === slots[0]!.id),
    ).toBe(false);
    const teacherCells = cells
      .filter((c) => c.teacherId)
      .map((c) => `${c.teacherId}|${c.day}|${c.slot}`);
    expect(new Set(teacherCells).size).toBe(teacherCells.length);
    // Nothing is saved yet.
    expect((await A.browser.get(`/timetable/sections/${sec.A}`)).body.entries).toHaveLength(0);
    const ap = await A.browser.post('/timetable/generate/apply', body);
    expect(ap.body).toMatchObject({ placed: 40, wanted: 40 });
    const saved = (await A.browser.get(`/timetable/sections/${sec.A}`)).body.entries as Row[];
    expect(saved).toHaveLength(20);
    const previewA = cells
      .filter((c) => c.sectionId === sec.A)
      .map((c) => `${c.day}|${c.slot}|${c.subjectId}`)
      .sort();
    expect(saved.map((e) => `${e.weekday}|${e.slotId}|${e.subjectId}`).sort()).toEqual(previewA);
    // The teacher sees the new timetable.
    expect((await t.mat!.b.get(`/timetable/sections/${sec.A}`)).status).toBe(200);
  });

  it('keeping existing cells fills only the rest; other sections block the teacher', async () => {
    // Clear one cell in A, regenerate B only with a different seed while keeping A.
    const a = (await A.browser.get(`/timetable/sections/${sec.A}`)).body.entries as Row[];
    const one = a[0]!;
    await A.browser.put(`/timetable/sections/${sec.A}/cell`, {
      weekday: one.weekday,
      slotId: one.slotId,
      subjectId: null,
    });
    const r = await A.browser.post('/timetable/generate/apply', {
      campusId: A.campusId,
      sectionIds: [sec.A],
      keepExisting: true,
      seed: 3,
    });
    expect(r.body).toMatchObject({ placed: 1, wanted: 1 });
    const after = (await A.browser.get(`/timetable/sections/${sec.A}`)).body.entries as Row[];
    expect(after).toHaveLength(20);
    // Regenerate B alone: it must work around A's teachers.
    const b = await A.browser.post('/timetable/generate', {
      campusId: A.campusId,
      sectionIds: [sec.B],
      seed: 11,
    });
    const aBusy = new Set(
      after.filter((e) => e.membershipId).map((e) => `${e.membershipId}|${e.weekday}|${e.slotId}`),
    );
    for (const c of b.body.cells as Array<{ teacherId: string | null; day: number; slot: string }>)
      if (c.teacherId) expect(aBusy.has(`${c.teacherId}|${c.day}|${c.slot}`)).toBe(false);
    expect(
      (await A.browser.post('/timetable/generate', { campusId: B.campusId, sectionIds: [sec.A] }))
        .status,
    ).toBe(404);
  });
});
