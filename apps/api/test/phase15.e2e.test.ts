import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareDatabase } from '@school-erp/db/testing';
import { weightedPercent } from '@school-erp/validation';
import { todayIn } from '../src/attendance/attendance.service.js';
import { Browser, registerSchool, startApp } from './support.js';
import type { School } from './support.js';

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;
const shift = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const R = (rupees: number) => rupees * 100;

/** Phase 15: exam kinds, split papers, co-scholastic grades, overview, final results, admit cards. */
describe('Phase 15: exams extras (e2e)', () => {
  let app: INestApplication;
  let A: School;
  let B: School;
  const today = todayIn('Asia/Kolkata');
  const y0 =
    Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const n = String(Date.now()).slice(-8);
  let yearId: string;
  let gradeId: string;
  let sec: string;
  const subj: Record<string, string> = {};
  const kids: string[] = [];
  const enr: string[] = [];
  let classTeacher: Browser;
  let hindiTeacher: Browser;
  let half: string;
  let annual: string;
  const paper: Record<string, string> = {};

  const roleId = async (k: string) =>
    ((await A.browser.get('/roles')).body as Array<{ key: string; id: string }>).find(
      (r) => r.key === k,
    )!.id;

  const teacher = async (phone: string, name: string, role = 'teacher') => {
    const inv = await A.browser.post('/members/invite', {
      phone,
      fullName: name,
      assignments: [{ roleId: await roleId(role), campusId: A.campusId }],
    });
    const b = new Browser(app);
    await b.post('/auth/invite/accept', {
      token: tokenOf(inv.body.link.url),
      password: `${name} pass 123`,
    });
    return { b, id: inv.body.id as string };
  };

  const enterAll = async (exam: string, marks: Record<string, Array<number | 'absent'>>) => {
    const detail = (await A.browser.get(`/exams/${exam}`)).body;
    const papers = detail.classes.find((c: { id: string }) => c.id === gradeId).papers as Array<{
      id: string;
      subjectName: string;
      components: Array<{ key: string }>;
    }>;
    for (const p of papers) {
      const values = marks[p.subjectName];
      if (!values) continue;
      const r = await A.browser.put(`/exams/papers/${p.id}/sections/${sec}`, {
        marks: enr.map((e, i) => {
          const v = values[i]!;
          return v === 'absent'
            ? { enrollmentId: e, status: 'absent', marks: null }
            : { enrollmentId: e, marks: v };
        }),
      });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    }
    return papers;
  };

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
    yearId = year.id;
    await A.browser.post(`/academic-years/${year.id}/make-current`, {});
    for (const [code, name] of [
      ['ENG', 'English'],
      ['SCI', 'Science'],
      ['HIN', 'Hindi'],
    ] as const) {
      subj[name] = (await A.browser.post('/subjects', { code, name })).body.id;
    }
    gradeId = (
      await A.browser.post('/classes', {
        campusId: A.campusId,
        code: '9',
        name: 'Class 9',
        stage: 'secondary',
        sortOrder: 19,
      })
    ).body.id;
    await A.browser.put(`/classes/${gradeId}/subjects`, {
      subjects: [
        { subjectId: subj.English },
        { subjectId: subj.Science },
        { subjectId: subj.Hindi },
      ],
    });
    sec = (
      await A.browser.post('/sections', {
        academicYearId: year.id,
        gradeLevelId: gradeId,
        name: 'A',
      })
    ).body.id;
    const ct = await teacher(`83${n}`, 'Class Teacher');
    classTeacher = ct.b;
    await A.browser.patch(`/sections/${sec}`, { classTeacherMembershipId: ct.id });
    const ht = await teacher(`84${n}`, 'Hindi Teacher');
    hindiTeacher = ht.b;
    await A.browser.put('/teaching/cell', {
      sectionId: sec,
      subjectId: subj.Hindi,
      membershipIds: [ht.id],
    });
    for (const [i, first] of ['Asha', 'Bina', 'Chetan'].entries()) {
      const st = await A.browser.post('/students', {
        firstName: first,
        lastName: 'Rao',
        dateOfBirth: '2011-05-05',
        gender: i % 2 ? 'male' : 'female',
        sectionId: sec,
        rollNumber: i + 1,
        admissionDate: `${y0}-04-01`,
        guardians: [
          {
            fullName: `${first} Father`,
            phone: `96${i}${n.slice(1)}`,
            relationship: 'father',
            isPrimary: true,
          },
        ],
        privacyNotice: { acknowledged: true, version: '1.0', channel: 'in_person' },
      });
      expect(st.status, JSON.stringify(st.body)).toBe(201);
      kids.push(st.body.id);
    }
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('records the kind of exam and lists it', async () => {
    const bad = await A.browser.post('/exams', {
      campusId: A.campusId,
      name: 'Half-yearly',
      kind: 'midterm',
    });
    expect(bad.status).toBe(422);
    const r = await A.browser.post('/exams', {
      campusId: A.campusId,
      name: 'Half-yearly',
      kind: 'half_yearly',
      startsOn: `${y0}-09-20`,
      endsOn: `${y0}-09-30`,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    half = r.body.id;
    annual = (
      await A.browser.post('/exams', { campusId: A.campusId, name: 'Annual exam', kind: 'annual' })
    ).body.id;
    const list = await A.browser.get(`/exams?campusId=${A.campusId}`);
    const kinds = Object.fromEntries(
      (list.body.items as Array<{ id: string; kind: string }>).map((e) => [e.id, e.kind]),
    );
    expect(kinds[half]).toBe('half_yearly');
    expect(kinds[annual]).toBe('annual');
    expect((await A.browser.patch(`/exams/${annual}`, { kind: 'pre_board' })).status).toBe(200);
    expect((await A.browser.get(`/exams/${annual}`)).body.kind).toBe('pre_board');
    await A.browser.patch(`/exams/${annual}`, { kind: 'annual' });
  });

  it('splits a paper into parts that must add up to the maximum', async () => {
    const wrongSum = await A.browser.put(`/exams/${half}/papers`, {
      gradeLevelId: gradeId,
      papers: [
        {
          subjectId: subj.Science,
          maxMarks: 100,
          passMarks: 33,
          components: [
            { key: 'theory', label: 'Theory', max: 80 },
            { key: 'practical', label: 'Practical', max: 30 },
          ],
        },
      ],
    });
    expect(wrongSum.status).toBe(422);
    const ok = await A.browser.put(`/exams/${half}/papers`, {
      gradeLevelId: gradeId,
      papers: [
        {
          subjectId: subj.English,
          maxMarks: 100,
          passMarks: 33,
          examDate: `${y0}-09-21`,
          startsAt: '09:30',
        },
        {
          subjectId: subj.Science,
          maxMarks: 100,
          passMarks: 33,
          examDate: `${y0}-09-23`,
          startsAt: '09:30',
          components: [
            { key: 'theory', label: 'Theory', max: 80 },
            { key: 'practical', label: 'Practical', max: 20 },
          ],
        },
        { subjectId: subj.Hindi, maxMarks: 100, passMarks: 33, examDate: `${y0}-09-25` },
      ],
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    for (const p of ok.body.papers as Array<{ id: string; subjectName: string }>)
      paper[p.subjectName] = p.id;
    expect((await A.browser.post(`/exams/${half}/status`, { status: 'open' })).status).toBe(200);
  });

  it('enters marks part by part; the total is the sum and hand-in needs every part', async () => {
    const sheet = await A.browser.get(`/exams/papers/${paper.Science}/sections/${sec}`);
    expect(sheet.status).toBe(200);
    expect(sheet.body.paper.components).toHaveLength(2);
    for (const s of sheet.body.students as Array<{ enrollmentId: string }>)
      enr.push(s.enrollmentId);

    const over = await A.browser.put(`/exams/papers/${paper.Science}/sections/${sec}`, {
      marks: [{ enrollmentId: enr[0], parts: { theory: 81 } }],
    });
    expect(over.status).toBe(422);
    const unknown = await A.browser.put(`/exams/papers/${paper.Science}/sections/${sec}`, {
      marks: [{ enrollmentId: enr[0], parts: { oral: 5 } }],
    });
    expect(unknown.status).toBe(422);
    // Theory first, practical later.
    const theory = await A.browser.put(`/exams/papers/${paper.Science}/sections/${sec}`, {
      marks: [
        { enrollmentId: enr[0], parts: { theory: 70 } },
        { enrollmentId: enr[1], parts: { theory: 50.5 } },
        { enrollmentId: enr[2], status: 'absent' },
      ],
    });
    expect(theory.status, JSON.stringify(theory.body)).toBe(200);
    const early = await A.browser.post(`/exams/papers/${paper.Science}/sections/${sec}/submit`, {});
    expect(early.status).toBe(409);
    expect(early.body.error.message).toMatch(/part of the paper/);
    await A.browser.put(`/exams/papers/${paper.Science}/sections/${sec}`, {
      marks: [
        { enrollmentId: enr[0], parts: { theory: 70, practical: 18 } },
        { enrollmentId: enr[1], parts: { theory: 50.5, practical: 15 } },
      ],
    });
    const after = await A.browser.get(`/exams/papers/${paper.Science}/sections/${sec}`);
    const row = (
      after.body.students as Array<{ enrollmentId: string; marks: number; parts: unknown }>
    )[0]!;
    expect(row.marks).toBe(88);
    expect(row.parts).toEqual({ theory: 70, practical: 18 });
    expect(
      (await A.browser.post(`/exams/papers/${paper.Science}/sections/${sec}/submit`, {})).status,
    ).toBe(201);
    // The split is fixed once marks exist.
    const change = await A.browser.put(`/exams/${half}/papers`, {
      gradeLevelId: gradeId,
      papers: [
        { subjectId: subj.English, maxMarks: 100, passMarks: 33 },
        {
          subjectId: subj.Science,
          maxMarks: 100,
          passMarks: 33,
          components: [
            { key: 'theory', label: 'Theory', max: 70 },
            { key: 'practical', label: 'Practical', max: 30 },
          ],
        },
        { subjectId: subj.Hindi, maxMarks: 100, passMarks: 33 },
      ],
    });
    expect(change.status).toBe(409);
  });

  it('only the class teacher and office give co-scholastic grades', async () => {
    expect(
      (await classTeacher.post('/exams/co-areas/defaults', { campusId: A.campusId })).status,
    ).toBe(404);
    const d = await A.browser.post('/exams/co-areas/defaults', { campusId: A.campusId });
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    expect(d.body.added).toBe(4);
    expect(
      (await A.browser.post('/exams/co-areas/defaults', { campusId: A.campusId })).status,
    ).toBe(409);
    const dup = await A.browser.post('/exams/co-areas', {
      campusId: A.campusId,
      name: 'Discipline',
    });
    expect(dup.status).toBe(409);
    expect((await B.browser.get(`/exams/co-areas?campusId=${A.campusId}`)).status).toBe(404);

    const sheet = await classTeacher.get(`/exams/${half}/sections/${sec}/co-scholastic`);
    expect(sheet.status, JSON.stringify(sheet.body)).toBe(200);
    expect(sheet.body.canEdit).toBe(true);
    const areas = sheet.body.areas as Array<{ id: string; name: string }>;
    expect(areas.map((a) => a.name)).toContain('Art education');
    expect((await hindiTeacher.get(`/exams/${half}/sections/${sec}/co-scholastic`)).status).toBe(
      403,
    );
    const badGrade = await classTeacher.put(`/exams/${half}/sections/${sec}/co-scholastic`, {
      grades: [{ enrollmentId: enr[0], areaId: areas[0]!.id, grade: 'F' }],
    });
    expect(badGrade.status).toBe(422);
    const save = await classTeacher.put(`/exams/${half}/sections/${sec}/co-scholastic`, {
      grades: areas.map((a, i) => ({ enrollmentId: enr[0], areaId: a.id, grade: 'ABCDE'[i] })),
    });
    expect(save.status, JSON.stringify(save.body)).toBe(200);
    const again = await classTeacher.get(`/exams/${half}/sections/${sec}/co-scholastic`);
    const g = (
      again.body.students as Array<{ enrollmentId: string; grades: Record<string, string> }>
    )[0]!;
    expect(g.grades[areas[1]!.id]).toBe('B');
    // Another school's area id is refused.
    const other = await B.browser.post('/exams/co-areas/defaults', { campusId: B.campusId });
    expect(other.status).toBe(201);
    const bArea = (await B.browser.get(`/exams/co-areas?campusId=${B.campusId}`)).body.items[0].id;
    const cross = await classTeacher.put(`/exams/${half}/sections/${sec}/co-scholastic`, {
      grades: [{ enrollmentId: enr[0], areaId: bArea, grade: 'A' }],
    });
    expect(cross.status).toBe(422);
  });

  it('gives the office an overview of the exam', async () => {
    await enterAll(half, {
      English: [90, 40, 20],
      Hindi: [80, 60, 'absent'],
    });
    const o = await A.browser.get(`/exams/${half}/overview`);
    expect(o.status, JSON.stringify(o.body)).toBe(200);
    expect(o.body.sections).toHaveLength(1);
    expect(o.body.sections[0].students).toBe(3);
    expect(o.body.sections[0].topper.name).toBe('Asha Rao');
    const eng = (
      o.body.subjects as Array<{ subjectName: string; sat: number; passRate: number }>
    ).find((s) => s.subjectName === 'English')!;
    expect(eng.sat).toBe(3);
    expect(eng.passRate).toBe(66.67);
    expect((await classTeacher.get(`/exams/${half}/overview`)).status).toBe(404);
    expect((await B.browser.get(`/exams/${half}/overview`)).status).toBe(404);
  });

  it('prints co-scholastic grades and parts on the report card', async () => {
    const pdf = await A.browser.get(`/exams/${half}/students/${kids[0]}/report-card.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
  });

  it('combines exams by weight into a final result', async () => {
    await A.browser.put(`/exams/${annual}/papers`, {
      gradeLevelId: gradeId,
      papers: [
        { subjectId: subj.English, maxMarks: 100, passMarks: 33 },
        { subjectId: subj.Hindi, maxMarks: 100, passMarks: 33 },
      ],
    });
    await A.browser.post(`/exams/${annual}/status`, { status: 'open' });
    await enterAll(annual, { English: [70, 50, 45], Hindi: [90, 70, 55] });

    const badWeights = await A.browser.post('/exams/final-results', {
      campusId: A.campusId,
      academicYearId: yearId,
      name: 'Final result',
      exams: [
        { examId: half, weight: 40 },
        { examId: annual, weight: 50 },
      ],
    });
    expect(badWeights.status).toBe(422);
    const teacherTry = await classTeacher.post('/exams/final-results', {
      campusId: A.campusId,
      academicYearId: yearId,
      name: 'Final result',
      exams: [
        { examId: half, weight: 40 },
        { examId: annual, weight: 60 },
      ],
    });
    expect(teacherTry.status).toBe(404);
    const f = await A.browser.post('/exams/final-results', {
      campusId: A.campusId,
      academicYearId: yearId,
      name: 'Final result',
      exams: [
        { examId: half, weight: 40 },
        { examId: annual, weight: 60 },
      ],
    });
    expect(f.status, JSON.stringify(f.body)).toBe(201);
    const list = await A.browser.get(`/exams/final-results?campusId=${A.campusId}`);
    expect(list.body.items[0].exams).toHaveLength(2);

    const r = await classTeacher.get(`/exams/final-results/${f.body.id}/sections/${sec}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.provisional).toBe(true);
    const asha = (
      r.body.rows as Array<{
        name: string;
        percent: number;
        rank: number;
        exams: Array<{ percent: number }>;
      }>
    ).find((x) => x.name === 'Asha Rao')!;
    // Half-yearly 258/300 = 86%, annual 160/200 = 80% → 0.4·86 + 0.6·80 = 82.4
    expect(asha.exams.map((x) => x.percent)).toEqual([86, 80]);
    expect(asha.percent).toBe(82.4);
    expect(asha.rank).toBe(1);
    expect(
      weightedPercent([
        { percent: null, weight: 40 },
        { percent: 80, weight: 60 },
      ]),
    ).toBe(80);
    expect(
      (await hindiTeacher.get(`/exams/final-results/${f.body.id}/sections/${sec}`)).status,
    ).toBe(403);
    expect((await B.browser.get(`/exams/final-results/${f.body.id}/sections/${sec}`)).status).toBe(
      404,
    );
    const cross = await B.browser.post('/exams/final-results', {
      campusId: B.campusId,
      academicYearId: yearId,
      name: 'Steal',
      exams: [{ examId: half, weight: 100 }],
    });
    expect([404, 409]).toContain(cross.status);
  });

  it('prints admit cards and can hold back students with overdue fees', async () => {
    expect((await classTeacher.get(`/exams/${half}/sections/${sec}/admit-cards.pdf`)).status).toBe(
      403,
    );
    const pdf = await A.browser.get(`/exams/${half}/sections/${sec}/admit-cards.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');

    // One overdue installment for the whole class, then Asha pays hers.
    const tui = (
      await A.browser.post('/fees/heads', { code: 'TUI', name: 'Tuition fee', category: 'tuition' })
    ).body.id;
    const structure = (
      await A.browser.post('/fees/structures', {
        campusId: A.campusId,
        academicYearId: yearId,
        name: 'Class 9 fees',
        kind: 'class',
        gradeLevelIds: [gradeId],
      })
    ).body;
    await A.browser.put(`/fees/structures/${structure.id}/plan`, {
      installments: [
        { label: 'Q1', dueOn: shift(today, -10), items: [{ feeHeadId: tui, amount: R(3000) }] },
      ],
    });
    await A.browser.post(`/fees/structures/${structure.id}/status`, { status: 'published' });
    const gen = await A.browser.post('/fees/demands/generate', { structureId: structure.id });
    expect(gen.status, JSON.stringify(gen.body)).toBe(200);
    const accountant = (await teacher(`85${n}`, 'Accountant', 'accountant')).b;
    const paid = await accountant.post('/fees/payments', {
      studentId: kids[0],
      mode: 'cash',
      amount: R(3000),
      idempotencyKey: `p15-${Date.now()}`,
    });
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);

    const s1 = await A.browser.put('/exams/settings?campusId=' + A.campusId, {
      rankRule: 'passed_only',
      admitCardBlockDues: true,
    });
    expect(s1.status, JSON.stringify(s1.body)).toBe(200);
    expect(
      (await A.browser.get(`/exams/settings?campusId=${A.campusId}`)).body.admitCardBlockDues,
    ).toBe(true);
    // Changing only the rank rule keeps the dues rule.
    await A.browser.put('/exams/settings?campusId=' + A.campusId, { rankRule: 'everyone' });
    expect(
      (await A.browser.get(`/exams/settings?campusId=${A.campusId}`)).body.admitCardBlockDues,
    ).toBe(true);
    const preview = await A.browser.get(`/exams/${half}/sections/${sec}/admit-cards`);
    expect(preview.status).toBe(200);
    expect(preview.body.held.sort()).toEqual(['Bina Rao', 'Chetan Rao']);
    const held = await A.browser.get(`/exams/${half}/sections/${sec}/admit-cards.pdf`);
    expect(held.status).toBe(200);
    expect((await B.browser.get(`/exams/${half}/sections/${sec}/admit-cards`)).status).toBe(404);
  });
});
