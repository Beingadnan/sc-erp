import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareDatabase } from '@school-erp/db/testing';
import { todayIn } from '../src/attendance/attendance.service.js';
import { Browser, registerSchool, startApp } from './support.js';
import type { School } from './support.js';

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;
type Row = { id: string; [k: string]: unknown };

/** Phase 21: admissions CRM — follow-ups, assignment, lost reasons, the funnel. */
describe('Phase 21: admissions CRM (e2e)', () => {
  let app: INestApplication;
  let A: School;
  let B: School;
  const today = todayIn('Asia/Kolkata');
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);
  const y0 =
    Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const n = String(Date.now()).slice(-8);
  let counsellor: Browser;
  let counsellorId: string;
  let teacher: Browser;
  let year: Row;
  let class1: Row;
  let section: Row;
  const inq: Row[] = [];

  const inquiry = (name: string, phone: string, source = 'walk_in') =>
    A.browser.post('/inquiries', {
      campusId: A.campusId,
      parentName: name,
      phone,
      studentName: `${name.split(' ')[0]} child`,
      classSought: 'Class 1',
      source,
      consent: true,
    });

  beforeAll(async () => {
    const pool = await prepareDatabase();
    await pool.end();
    app = await startApp();
    A = await registerSchool(app, 'A');
    B = await registerSchool(app, 'B');
    year = (
      await A.browser.post('/academic-years', {
        campusId: A.campusId,
        name: `${y0}-${(y0 + 1) % 100}`,
        startsOn: `${y0}-04-01`,
        endsOn: `${y0 + 1}-03-31`,
      })
    ).body;
    await A.browser.post(`/academic-years/${year.id}/make-current`, {});
    class1 = (
      await A.browser.post('/classes', {
        campusId: A.campusId,
        code: '1',
        name: 'Class 1',
        stage: 'primary',
        sortOrder: 11,
      })
    ).body;
    section = (
      await A.browser.post('/sections', {
        academicYearId: year.id,
        gradeLevelId: class1.id,
        name: 'A',
      })
    ).body;
    const roles = (await A.browser.get('/roles')).body as Array<{ key: string; id: string }>;
    for (const [phone, name, key] of [
      [`69${n}`, 'Admission Counsellor', 'admission_officer'],
      [`70${n}`, 'Some Teacher', 'teacher'],
    ] as const) {
      const r = await A.browser.post('/members/invite', {
        phone,
        fullName: name,
        assignments: [{ roleId: roles.find((x) => x.key === key)!.id, campusId: A.campusId }],
      });
      const b = new Browser(app);
      await b.post('/auth/invite/accept', {
        token: tokenOf(r.body.link.url),
        password: `${name} pass 1`,
      });
      if (key === 'admission_officer') {
        counsellor = b;
        counsellorId = r.body.id;
      } else teacher = b;
    }
    for (const [name, phone, source] of [
      ['Anita Rao', `98${n}`, 'walk_in'],
      ['Bhavesh Jain', `97${n}`, 'phone'],
      ['Chitra Nair', `96${n}`, 'referral'],
    ] as const) {
      const r = await inquiry(name, phone, source);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      inq.push(r.body);
    }
    // Same family asks again.
    expect((await inquiry('Anita Rao', `98${n}`, 'phone')).status).toBe(201);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('new inquiries nobody has called show up as follow-ups', async () => {
    const f = await counsellor.get(`/crm/follow-ups?campusId=${A.campusId}`);
    expect(f.status, JSON.stringify(f.body)).toBe(200);
    expect(f.body.items).toHaveLength(4);
    expect(f.body.items.every((x: Row) => x.due === 'untouched')).toBe(true);
    expect((await teacher.get('/crm/follow-ups')).status).toBe(403);
    expect((await B.browser.get(`/crm/inquiries/${inq[0]!.id}`)).status).toBe(404);
  });

  it('a call is logged; the caller takes the family on; next follow-up must not be past', async () => {
    const id = inq[0]!.id;
    expect(
      (
        await counsellor.post(`/crm/inquiries/${id}/follow-ups`, {
          kind: 'call',
          outcome: 'Wants a school visit',
          nextFollowUpOn: yesterday,
        })
      ).status,
    ).toBe(422);
    const ok = await counsellor.post(`/crm/inquiries/${id}/follow-ups`, {
      kind: 'call',
      outcome: 'Wants a school visit on Saturday',
      nextFollowUpOn: today,
      interest: 'hot',
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const d = (await counsellor.get(`/crm/inquiries/${id}`)).body;
    expect(d.inquiry).toMatchObject({
      status: 'contacted',
      interest: 'hot',
      nextFollowUpOn: today,
      assignedTo: counsellorId,
      assignedName: 'Admission Counsellor',
    });
    expect(d.history).toHaveLength(1);
    expect(d.sameFamily).toHaveLength(1);
    const mine = await counsellor.get(`/crm/follow-ups?mine=true`);
    expect(mine.body.items.map((x: Row) => x.id)).toEqual([id]);
    expect(mine.body.items[0]).toMatchObject({
      due: 'today',
      lastOutcome: 'Wants a school visit on Saturday',
    });
    // Pushing it to tomorrow takes it off today's list.
    await counsellor.patch(`/crm/inquiries/${id}`, { nextFollowUpOn: tomorrow });
    expect((await counsellor.get(`/crm/follow-ups?mine=true`)).body.items).toHaveLength(0);
  });

  it('assigning checks the person is staff of the campus; closing needs a reason and stops follow-ups', async () => {
    const id = inq[1]!.id;
    const bMember = (await B.browser.get('/auth/me')).body.memberships?.[0]?.id ?? inq[2]!.id;
    expect((await A.browser.patch(`/crm/inquiries/${id}`, { assignedTo: bMember })).status).toBe(
      404,
    );
    expect(
      (await A.browser.patch(`/crm/inquiries/${id}`, { assignedTo: counsellorId })).status,
    ).toBe(200);
    expect((await A.browser.patch(`/crm/inquiries/${id}`, { close: 'fees' })).status).toBe(200);
    expect(
      (
        await counsellor.post(`/crm/inquiries/${id}/follow-ups`, {
          kind: 'call',
          outcome: 'x again',
        })
      ).status,
    ).toBe(409);
    expect(
      (await counsellor.get('/crm/follow-ups')).body.items.map((x: Row) => x.id),
    ).not.toContain(id);
    // Reopen.
    expect((await A.browser.patch(`/crm/inquiries/${id}`, { close: null })).status).toBe(200);
    expect((await counsellor.get(`/crm/inquiries/${id}`)).body.inquiry).toMatchObject({
      status: 'contacted',
      lostReason: null,
    });
    await A.browser.patch(`/crm/inquiries/${id}`, { close: 'distance' });
    expect((await teacher.patch(`/crm/inquiries/${id}`, { close: null })).status).toBe(403);
  });

  it('the funnel follows an inquiry to admission', async () => {
    const id = inq[2]!.id;
    const ap = await A.browser.post('/applications', {
      campusId: A.campusId,
      academicYearId: year.id,
      gradeLevelId: class1.id,
      inquiryId: id,
      firstName: 'Chitra',
      lastName: 'Child',
      dateOfBirth: '2020-02-02',
      gender: 'female',
      guardianName: 'Chitra Nair',
      guardianPhone: `96${n}`,
      guardianRelationship: 'mother',
    });
    expect(ap.status, JSON.stringify(ap.body)).toBe(201);
    for (const status of ['under_review', 'approved'])
      await A.browser.post(`/applications/${ap.body.id}/status`, { status });
    const adm = await A.browser.post(`/applications/${ap.body.id}/admit`, {
      sectionId: section.id,
      privacyNotice: { acknowledged: true, version: '1.0', channel: 'in_person' },
    });
    expect(adm.status, JSON.stringify(adm.body)).toBe(200);
    expect((await A.browser.get(`/crm/inquiries/${id}`)).body.inquiry).toMatchObject({
      status: 'closed',
      lostReason: 'admitted',
    });
    const f = await A.browser.get(
      `/crm/funnel?campusId=${A.campusId}&from=${yesterday}&to=${today}`,
    );
    expect(f.status, JSON.stringify(f.body)).toBe(200);
    expect(f.body.total).toMatchObject({
      inquiries: 4,
      contacted: 3,
      applied: 1,
      admitted: 1,
      lost: 1,
    });
    expect(f.body.lostReasons).toEqual(
      expect.arrayContaining([expect.objectContaining({ reason: 'distance', n: 1 })]),
    );
    expect((await A.browser.get(`/crm/funnel?from=${today}&to=${yesterday}`)).status).toBe(422);
  });
});
