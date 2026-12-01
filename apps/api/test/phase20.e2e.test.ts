import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareDatabase } from '@school-erp/db/testing';
import { todayIn } from '../src/attendance/attendance.service.js';
import { Browser, registerSchool, startApp } from './support.js';
import type { School } from './support.js';

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;

/** Phase 20: front office — visitors, gate passes, calls and post, complaints. */
describe('Phase 20: front office (e2e)', () => {
  let app: INestApplication;
  let A: School;
  let B: School;
  const today = todayIn('Asia/Kolkata');
  const y0 =
    Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const n = String(Date.now()).slice(-8);
  let desk: Browser;
  let teacher: Browser;
  let teacherId: string;
  let parent: Browser;
  let kid: string;
  let other: string;

  const roleId = async (k: string) =>
    ((await A.browser.get('/roles')).body as Array<{ key: string; id: string }>).find(
      (r) => r.key === k,
    )!.id;
  const member = async (phone: string, name: string, role: string) => {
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
    const gradeId = (
      await A.browser.post('/classes', {
        campusId: A.campusId,
        code: '4',
        name: 'Class 4',
        stage: 'primary',
        sortOrder: 14,
      })
    ).body.id;
    const sectionId = (
      await A.browser.post('/sections', {
        academicYearId: year.id,
        gradeLevelId: gradeId,
        name: 'A',
      })
    ).body.id;
    const ids: string[] = [];
    for (const [i, first] of ['Riya', 'Dev'].entries()) {
      const st = await A.browser.post('/students', {
        firstName: first,
        lastName: 'Shah',
        dateOfBirth: '2016-05-05',
        gender: i ? 'male' : 'female',
        sectionId,
        rollNumber: i + 1,
        admissionDate: `${y0}-04-01`,
        guardians: [
          {
            fullName: `${first} Parent`,
            phone: `9${i}${n}`,
            relationship: 'mother',
            isPrimary: true,
          },
        ],
        privacyNotice: { acknowledged: true, version: '1.0', channel: 'in_person' },
      });
      expect(st.status, JSON.stringify(st.body)).toBe(201);
      ids.push(st.body.id);
    }
    [kid, other] = ids as [string, string];
    const g = (await A.browser.get(`/students/${kid}/portal-access`)).body.guardians[0];
    const link = await A.browser.post('/portal/invites', { guardianId: g.id });
    parent = new Browser(app);
    await parent.post('/portal/activate', {
      token: tokenOf(link.body.url),
      password: 'riya parent 22',
    });
    ({ b: desk } = await member(`67${n}`, 'Front Desk', 'receptionist'));
    ({ b: teacher, id: teacherId } = await member(`68${n}`, 'Class Teacher', 'teacher'));
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('visitor book: numbered passes, check out once, export; desk staff only', async () => {
    const v1 = await desk.post('/front-office/visitors', {
      campusId: A.campusId,
      name: 'Suresh Kumar',
      phone: '9876543210',
      purpose: 'admission',
      toMeet: 'Admission office',
      people: 2,
    });
    expect(v1.status, JSON.stringify(v1.body)).toBe(201);
    const v2 = await desk.post('/front-office/visitors', {
      campusId: A.campusId,
      name: '=HYPERLINK("x")',
      purpose: 'vendor',
    });
    expect(v2.body.passNo).toBe(v1.body.passNo + 1);
    expect(
      (
        await desk.post('/front-office/visitors', {
          campusId: A.campusId,
          name: 'X',
          purpose: 'fees',
        })
      ).status,
    ).toBe(422);
    const list = await desk.get(`/front-office/visitors?campusId=${A.campusId}`);
    expect(list.body.items).toHaveLength(2);
    expect(list.body.insideNow).toBe(2);
    expect((await desk.post(`/front-office/visitors/${v1.body.id}/out`, {})).status).toBe(201);
    expect((await desk.post(`/front-office/visitors/${v1.body.id}/out`, {})).status).toBe(409);
    expect(
      (await desk.get(`/front-office/visitors?campusId=${A.campusId}&inside=true`)).body.items,
    ).toHaveLength(1);
    const csv = await desk.get(
      `/front-office/visitors/book?campusId=${A.campusId}&from=${today}&to=${today}&format=csv`,
    );
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('Suresh Kumar');
    expect(csv.text).toContain(`'=HYPERLINK`);
    expect((await teacher.get(`/front-office/visitors?campusId=${A.campusId}`)).status).toBe(404);
    expect((await B.browser.get(`/front-office/visitors?campusId=${A.campusId}`)).status).toBe(404);
    expect((await B.browser.post(`/front-office/visitors/${v2.body.id}/out`, {})).status).toBe(404);
  });

  it('gate pass: issued for a student of the campus, tells the parent, cancel once', async () => {
    const p = await desk.post('/front-office/gate-passes', {
      campusId: A.campusId,
      studentId: kid,
      reason: 'Fever, sent home',
      pickedBy: 'Riya Parent',
      relation: 'Mother',
      phone: '9812345678',
    });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    const bell = (await parent.get('/notifications')).body;
    expect(JSON.stringify(bell)).toContain('left school at');
    const list = await desk.get(`/front-office/gate-passes?campusId=${A.campusId}`);
    expect(list.body.items[0]).toMatchObject({ studentName: 'Riya Shah', className: 'Class 4 A' });
    expect((await desk.post(`/front-office/gate-passes/${p.body.id}/cancel`, {})).status).toBe(201);
    expect((await desk.post(`/front-office/gate-passes/${p.body.id}/cancel`, {})).status).toBe(409);
    // Another school's student id is not found.
    const bKid = await B.browser.post('/front-office/gate-passes', {
      campusId: B.campusId,
      studentId: kid,
      reason: 'Fever',
      pickedBy: 'Someone',
      relation: 'Uncle',
    });
    expect(bKid.status).toBe(404);
  });

  it('calls and post with follow-ups; only the author deletes an entry', async () => {
    const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000)
      .toISOString()
      .slice(0, 10);
    const l = await desk.post('/front-office/logs', {
      campusId: A.campusId,
      kind: 'call_in',
      onDate: yesterday,
      party: 'Mr. Verma',
      phone: '9800000001',
      subject: 'Asked about Class 1 admission',
      followUpOn: today,
    });
    expect(l.status, JSON.stringify(l.body)).toBe(201);
    await desk.post('/front-office/logs', {
      campusId: A.campusId,
      kind: 'post_in',
      onDate: today,
      party: 'CBSE regional office',
      subject: 'Circular on board exam dates',
      reference: 'SPEED POST EE123',
    });
    const due = await desk.get(`/front-office/logs?campusId=${A.campusId}&followUps=true`);
    expect(due.body.items).toHaveLength(1);
    expect(due.body.followUpsDue).toBe(1);
    expect((await desk.patch(`/front-office/logs/${l.body.id}`, { done: true })).status).toBe(200);
    expect(
      (await desk.get(`/front-office/logs?campusId=${A.campusId}&followUps=true`)).body.items,
    ).toHaveLength(0);
    expect((await A.browser.delete(`/front-office/logs/${l.body.id}`)).status).toBe(403);
    expect((await desk.delete(`/front-office/logs/${l.body.id}`)).status).toBe(200);
    const future = await desk.post('/front-office/logs', {
      campusId: A.campusId,
      kind: 'call_out',
      onDate: '2099-01-01',
      party: 'Someone',
      subject: 'Future call',
    });
    expect(future.status).toBe(422);
  });

  it('complaints: parent raises, office assigns, assignee resolves, parent is told', async () => {
    expect(
      (
        await parent.post('/front-office/my-complaints', {
          studentId: other,
          category: 'transport',
          description: 'The bus was late three days this week.',
        })
      ).status,
    ).toBe(404);
    const c = await parent.post('/front-office/my-complaints', {
      studentId: kid,
      category: 'transport',
      description: 'The bus was late three days this week.',
    });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    const d = await desk.post('/front-office/complaints', {
      campusId: A.campusId,
      fromName: 'Walk-in parent',
      category: 'facilities',
      description: 'Drinking water cooler on floor 2 is not working.',
    });
    expect(d.body.number).toBe(c.body.number + 1);

    // The teacher sees nothing until assigned, and cannot change it.
    expect(
      (await teacher.get(`/front-office/complaints?campusId=${A.campusId}`)).body.items,
    ).toHaveLength(0);
    expect(
      (await teacher.patch(`/front-office/complaints/${c.body.id}`, { status: 'in_progress' }))
        .status,
    ).toBe(404);
    // The receptionist can take complaints but not assign them.
    expect(
      (await desk.patch(`/front-office/complaints/${c.body.id}`, { assignedTo: teacherId })).status,
    ).toBe(404);
    const as = await A.browser.patch(`/front-office/complaints/${c.body.id}`, {
      assignedTo: teacherId,
    });
    expect(as.body.status).toBe('in_progress');
    const mine = await teacher.get(`/front-office/complaints?campusId=${A.campusId}`);
    expect(mine.body.items).toHaveLength(1);
    expect(
      (await teacher.patch(`/front-office/complaints/${c.body.id}`, { assignedTo: null })).status,
    ).toBe(403);
    expect(
      (await teacher.patch(`/front-office/complaints/${c.body.id}`, { status: 'resolved' })).status,
    ).toBe(422);
    const r = await teacher.patch(`/front-office/complaints/${c.body.id}`, {
      status: 'resolved',
      resolution: 'Spoke to the transport in-charge; route timing changed.',
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const pm = (await parent.get('/front-office/my-complaints')).body.items;
    expect(pm[0]).toMatchObject({ status: 'resolved', studentName: 'Riya Shah' });
    expect(JSON.stringify((await parent.get('/notifications')).body)).toContain('is resolved');
    // Parents never see the office list.
    expect((await parent.get(`/front-office/complaints?campusId=${A.campusId}`)).status).toBe(404);
    expect(
      (await B.browser.patch(`/front-office/complaints/${c.body.id}`, { status: 'in_progress' }))
        .status,
    ).toBe(404);
    const t = await desk.get(`/front-office/today?campusId=${A.campusId}`);
    expect(t.body).toMatchObject({ visitors: 2, inside: 1, complaints: 1 });
  });
});
