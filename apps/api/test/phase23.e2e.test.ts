import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareDatabase } from '@school-erp/db/testing';
import { todayIn } from '../src/attendance/attendance.service.js';
import { Browser, registerSchool, startApp } from './support.js';
import type { School } from './support.js';

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;
type Row = { id: string; [k: string]: unknown };

/** Phase 23: homework checking, syllabus progress, online classes. */
describe('Phase 23: classwork (e2e)', () => {
  let app: INestApplication;
  let A: School;
  let B: School;
  const today = todayIn('Asia/Kolkata');
  const y0 =
    Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const n = String(Date.now()).slice(-8);
  const subj: Record<string, string> = {};
  const sec: Record<string, string> = {};
  let gradeId: string;
  let maths: { b: Browser; id: string };
  let english: { b: Browser; id: string };
  let parent: Browser;
  const kids: string[] = [];
  let hwId: string;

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
      ['P23MAT', 'Maths'],
      ['P23ENG', 'English'],
    ] as const)
      subj[name] = (await A.browser.post('/subjects', { code, name })).body.id;
    gradeId = (
      await A.browser.post('/classes', {
        campusId: A.campusId,
        code: '6',
        name: 'Class 6',
        stage: 'middle',
        sortOrder: 16,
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
    const member = async (phone: string, name: string) => {
      const inv = await A.browser.post('/members/invite', {
        phone,
        fullName: name,
        assignments: [{ roleId: roles.find((r) => r.key === 'teacher')!.id, campusId: A.campusId }],
      });
      const b = new Browser(app);
      await b.post('/auth/invite/accept', {
        token: tokenOf(inv.body.link.url),
        password: `${name} pass 9`,
      });
      return { b, id: inv.body.id as string };
    };
    maths = await member(`84${n}`, 'Maths Teacher');
    english = await member(`85${n}`, 'English Teacher');
    await A.browser.put('/teaching/cell', {
      sectionId: sec.A,
      subjectId: subj.Maths,
      membershipIds: [maths.id],
    });
    await A.browser.put('/teaching/cell', {
      sectionId: sec.A,
      subjectId: subj.English,
      membershipIds: [english.id],
    });
    for (const [i, first] of ['Kabir', 'Meher'].entries()) {
      const st = await A.browser.post('/students', {
        firstName: first,
        lastName: 'Das',
        dateOfBirth: '2014-03-03',
        gender: i ? 'female' : 'male',
        sectionId: sec.A,
        rollNumber: i + 1,
        admissionDate: `${y0}-04-01`,
        guardians: [
          {
            fullName: `${first} Parent`,
            phone: `7${i}${n}`,
            relationship: 'father',
            isPrimary: true,
          },
        ],
        privacyNotice: { acknowledged: true, version: '1.0', channel: 'in_person' },
      });
      kids.push(st.body.id);
    }
    const g = (await A.browser.get(`/students/${kids[0]}/portal-access`)).body.guardians[0];
    const link = await A.browser.post('/portal/invites', { guardianId: g.id });
    parent = new Browser(app);
    await parent.post('/portal/activate', {
      token: tokenOf(link.body.url),
      password: 'kabir parent 22',
    });
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('homework is marked per student; the parent sees their child only', async () => {
    const fd = {
      sectionId: sec.A!,
      subjectId: subj.Maths!,
      title: 'Exercise 3.1, all sums',
      details: '',
    };
    const h = await maths.b.upload('/homework', fd, null);
    expect(h.status, JSON.stringify(h.body)).toBe(201);
    hwId = h.body.id;
    expect((await english.b.get(`/homework/${hwId}/checks`)).status).toBe(404);
    const c = await maths.b.get(`/homework/${hwId}/checks`);
    expect(c.body.students).toHaveLength(2);
    const save = await maths.b.put(`/homework/${hwId}/checks`, {
      marks: [
        { studentId: kids[0], status: 'done' },
        { studentId: kids[1], status: 'not_done' },
      ],
    });
    expect(save.status, JSON.stringify(save.body)).toBe(200);
    await maths.b.put(`/homework/${hwId}/checks`, {
      marks: [{ studentId: kids[0], status: 'late' }],
    });
    const mine = (await parent.get(`/family/children/${kids[0]}/homework-checks`)).body.items;
    expect(mine).toEqual([{ id: hwId, status: 'late' }]);
    expect((await parent.get(`/family/children/${kids[1]}/homework-checks`)).status).toBe(404);
    expect(
      (
        await B.browser.put(`/homework/${hwId}/checks`, {
          marks: [{ studentId: kids[0], status: 'done' }],
        })
      ).status,
    ).toBe(404);
  });

  it('syllabus: office sets it, the subject teacher marks progress, parents see it', async () => {
    expect(
      (
        await maths.b.put('/syllabus', {
          gradeLevelId: gradeId,
          subjectId: subj.Maths,
          topics: [{ title: 'Knowing our numbers', plannedMonth: 4 }],
        })
      ).status,
    ).toBe(403); // only the academic office edits the syllabus
    const month = Number(today.slice(5, 7));
    const prev = month === 4 ? 4 : ((month + 10) % 12) + 1; // a month already reached in the school year
    const s = await A.browser.put('/syllabus', {
      gradeLevelId: gradeId,
      subjectId: subj.Maths,
      topics: [
        { title: 'Knowing our numbers', plannedMonth: prev },
        { title: 'Whole numbers', plannedMonth: prev },
        { title: 'Playing with numbers', plannedMonth: null },
      ],
    });
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    const topics = (
      await A.browser.get(`/syllabus?gradeLevelId=${gradeId}&subjectId=${subj.Maths}`)
    ).body.topics as Row[];
    expect(topics.map((t) => t.title)).toEqual([
      'Knowing our numbers',
      'Whole numbers',
      'Playing with numbers',
    ]);
    const cover = await maths.b.put(`/syllabus/sections/${sec.A}/topics/${topics[0]!.id}`, {
      covered: true,
    });
    expect(cover.status, JSON.stringify(cover.body)).toBe(200);
    expect(
      (
        await english.b.put(`/syllabus/sections/${sec.A}/topics/${topics[1]!.id}`, {
          covered: true,
        })
      ).status,
    ).toBe(403);
    expect(
      (await maths.b.put(`/syllabus/sections/${sec.B}/topics/${topics[1]!.id}`, { covered: true }))
        .status,
    ).toBe(403);
    // Editing the syllabus keeps progress on kept topics.
    await A.browser.put('/syllabus', {
      gradeLevelId: gradeId,
      subjectId: subj.Maths,
      topics: [
        { id: topics[0]!.id, title: 'Knowing our numbers (revised)', plannedMonth: prev },
        { id: topics[1]!.id, title: 'Whole numbers', plannedMonth: prev },
      ],
    });
    const ss = (await maths.b.get(`/syllabus/sections/${sec.A}`)).body.subjects as Array<
      Row & { total: number; covered: number; behind: number; canMark: boolean }
    >;
    const m = ss.find((x) => x.subjectId === subj.Maths)!;
    expect(m).toMatchObject({ total: 2, covered: 1, canMark: true });
    expect(m.behind).toBe(month === 4 ? 0 : 1);
    const rep = await A.browser.get(`/syllabus/progress?campusId=${A.campusId}`);
    expect(rep.body.items[0].subjects[0]).toMatchObject({ total: 2, covered: 1 });
    const p = (await parent.get(`/family/children/${kids[0]}/syllabus`)).body.subjects;
    expect(p[0].topics[0]).toMatchObject({ title: 'Knowing our numbers (revised)' });
    expect(p[0].topics[0].coveredOn).toBe(today);
  });

  it('online classes: allowed hosts only; parents join in the window; joins are recorded', async () => {
    const soon = new Date(Date.now() + 5 * 60_000).toISOString();
    const later = new Date(Date.now() + 3 * 3600_000).toISOString();
    const bad = await maths.b.post('/online-classes', {
      sectionId: sec.A,
      subjectId: subj.Maths,
      title: 'Fractions',
      startsAt: soon,
      minutes: 40,
      link: 'https://meet.google.com.evil.example/x',
    });
    expect(bad.status).toBe(422);
    expect(
      (
        await maths.b.post('/online-classes', {
          sectionId: sec.A,
          subjectId: subj.English,
          title: 'Grammar',
          startsAt: soon,
          minutes: 40,
          link: 'https://meet.google.com/abc-defg-hij',
        })
      ).status,
    ).toBe(403);
    const now = await maths.b.post('/online-classes', {
      sectionId: sec.A,
      subjectId: subj.Maths,
      title: 'Fractions revision',
      startsAt: soon,
      minutes: 40,
      link: 'https://meet.google.com/abc-defg-hij',
    });
    expect(now.status, JSON.stringify(now.body)).toBe(201);
    const next = await maths.b.post('/online-classes', {
      sectionId: sec.A,
      subjectId: subj.Maths,
      title: 'Decimals',
      startsAt: later,
      minutes: 40,
      link: 'https://us02web.zoom.us/j/123456789',
    });
    const list = (await parent.get(`/family/children/${kids[0]}/online-classes`)).body
      .items as Row[];
    expect(list.map((x) => x.title)).toEqual(['Fractions revision', 'Decimals']);
    expect(list[0]).toMatchObject({ canJoin: true });
    expect(list[0]).not.toHaveProperty('link');
    expect(JSON.stringify((await parent.get('/notifications')).body)).toContain(
      'Online Maths class',
    );
    const j = await parent.post(
      `/family/children/${kids[0]}/online-classes/${now.body.id}/join`,
      {},
    );
    expect(j.body).toEqual({ link: 'https://meet.google.com/abc-defg-hij' });
    expect(
      (await parent.post(`/family/children/${kids[0]}/online-classes/${next.body.id}/join`, {}))
        .status,
    ).toBe(409);
    const joins = (await maths.b.get(`/online-classes/${now.body.id}/joins`)).body
      .students as Row[];
    expect(joins.find((s) => s.id === kids[0])!.joinedAt).toBeTruthy();
    expect(joins.find((s) => s.id === kids[1])!.joinedAt).toBeNull();
    expect((await english.b.post(`/online-classes/${next.body.id}/cancel`, {})).status).toBe(404);
    expect((await maths.b.post(`/online-classes/${next.body.id}/cancel`, {})).status).toBe(200);
    expect(
      (await parent.post(`/family/children/${kids[0]}/online-classes/${next.body.id}/join`, {}))
        .status,
    ).toBe(409);
    expect((await B.browser.get(`/online-classes/sections/${sec.A}`)).status).toBe(404);
  });
});
