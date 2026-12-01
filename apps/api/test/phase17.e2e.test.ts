import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareDatabase } from '@school-erp/db/testing';
import { checkInStatus, metresBetween } from '@school-erp/validation';
import { todayIn } from '../src/attendance/attendance.service.js';
import { qrCodeFor } from '../src/staff/staff-attendance.service.js';
import { Browser, registerSchool, startApp } from './support.js';
import type { School } from './support.js';

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;
const shift = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** The next Monday on or after a date (a working day on the default calendar). */
const monday = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return shift(iso, (8 - d) % 7 || 7);
};

const SCHOOL = { lat: 26.9124, lng: 75.7873 };

/** Phase 17: staff attendance (office and self check-in), staff leave, staff tasks. */
describe('Phase 17: staff attendance, leave and tasks (e2e)', () => {
  let app: INestApplication;
  let A: School;
  let B: School;
  const today = todayIn('Asia/Kolkata');
  const y0 =
    Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const n = String(Date.now()).slice(-8);
  let teacher: Browser;
  let teacherId: string;
  let clerk: Browser;
  let clerkId: string;
  let ownerId: string;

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
    ({ b: teacher, id: teacherId } = await member(`88${n}`, 'Teacher Two', 'teacher'));
    ({ b: clerk, id: clerkId } = await member(`89${n}`, 'Office Clerk', 'staff'));
    const members = (await A.browser.get('/members')).body as Array<{
      id: string;
      fullName: string;
      assignments: Array<{ roleKey: string }>;
    }>;
    ownerId = members.find((m) => m.assignments.some((x) => x.roleKey === 'owner'))!.id;
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('helpers: distance, late rule, rotating code', () => {
    expect(metresBetween(SCHOOL.lat, SCHOOL.lng, SCHOOL.lat + 0.001, SCHOOL.lng)).toBe(111);
    const rules = { startsAt: '08:00', lateAfterMinutes: 10, halfDayAfter: '10:30' };
    expect(checkInStatus('08:10', rules)).toBe('present');
    expect(checkInStatus('08:11', rules)).toBe('late');
    expect(checkInStatus('10:30', rules)).toBe('half_day');
    expect(qrCodeFor('c2VjcmV0', 'x', 1)).toMatch(/^[A-Z2-7]{8}$/);
    expect(qrCodeFor('c2VjcmV0', 'x', 1)).not.toBe(qrCodeFor('c2VjcmV0', 'x', 2));
  });

  describe('attendance', () => {
    it('the office sets the rules; staff cannot', async () => {
      expect((await teacher.get(`/staff/attendance/settings?campusId=${A.campusId}`)).status).toBe(
        404,
      );
      const s = await A.browser.get(`/staff/attendance/settings?campusId=${A.campusId}`);
      expect(s.body).toMatchObject({ startsAt: '08:00', selfCheckIn: false });
      expect(s.body.secret).toBeUndefined();
      const bad = await A.browser.put(`/staff/attendance/settings?campusId=${A.campusId}`, {
        ...s.body,
        geoRadiusM: 200,
      });
      expect(bad.status).toBe(422);
      const ok = await A.browser.put(`/staff/attendance/settings?campusId=${A.campusId}`, {
        startsAt: '08:00',
        lateAfterMinutes: 10,
        halfDayAfter: null,
        selfCheckIn: true,
        requireQr: true,
        geoLat: SCHOOL.lat,
        geoLng: SCHOOL.lng,
        geoRadiusM: 200,
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(
        (await B.browser.get(`/staff/attendance/settings?campusId=${A.campusId}`)).status,
      ).toBe(404);
    });

    it('staff check in with the reception code, near the school', async () => {
      expect((await teacher.get(`/staff/attendance/qr?campusId=${A.campusId}`)).status).toBe(404);
      const qr = await A.browser.get(`/staff/attendance/qr?campusId=${A.campusId}`);
      expect(qr.status).toBe(200);
      expect(qr.body.url).toContain(`code=${qr.body.code}`);
      const noCode = await teacher.post('/staff/attendance/check-in', {
        campusId: A.campusId,
        ...SCHOOL,
      });
      expect(noCode.status).toBe(422);
      const far = await teacher.post('/staff/attendance/check-in', {
        campusId: A.campusId,
        code: qr.body.code,
        lat: SCHOOL.lat + 0.05,
        lng: SCHOOL.lng,
      });
      expect(far.status).toBe(403);
      expect(far.body.error.message).toMatch(/km from school/);
      const noLoc = await teacher.post('/staff/attendance/check-in', {
        campusId: A.campusId,
        code: qr.body.code,
      });
      expect(noLoc.status).toBe(422);
      const ok = await teacher.post('/staff/attendance/check-in', {
        campusId: A.campusId,
        code: qr.body.code,
        lat: SCHOOL.lat + 0.0005,
        lng: SCHOOL.lng,
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(ok.body.action).toBe('in');
      expect(['present', 'late', 'half_day']).toContain(ok.body.status);
      // A second scan straight away is the same check-in, not a check-out.
      const again = await teacher.post('/staff/attendance/check-in', {
        campusId: A.campusId,
        code: qr.body.code,
        ...SCHOOL,
      });
      expect(again.body.action).toBe('in');
      const me = await teacher.get('/staff/attendance/me');
      expect(me.body.campuses[0].todayRecord.status).toBe(ok.body.status);
      // Another school's staff cannot use this campus.
      expect(
        (
          await B.browser.post('/staff/attendance/check-in', {
            campusId: A.campusId,
            code: qr.body.code,
            ...SCHOOL,
          })
        ).status,
      ).toBe(404);
    });

    it('the office marks the day and sees the month', async () => {
      const day = await A.browser.get(
        `/staff/attendance/day?campusId=${A.campusId}&onDate=${today}`,
      );
      expect(day.status).toBe(200);
      const t = day.body.staff.find((s: { membershipId: string }) => s.membershipId === teacherId);
      expect(t.record.source).toBe('self');
      const future = await A.browser.put('/staff/attendance/day', {
        campusId: A.campusId,
        onDate: shift(today, 1),
        marks: [{ membershipId: clerkId, status: 'absent' }],
      });
      expect(future.status).toBe(422);
      const mark = await A.browser.put('/staff/attendance/day', {
        campusId: A.campusId,
        onDate: today,
        marks: [{ membershipId: clerkId, status: 'absent', note: 'Did not inform' }],
      });
      expect(mark.status, JSON.stringify(mark.body)).toBe(200);
      expect(
        (
          await teacher.put('/staff/attendance/day', {
            campusId: A.campusId,
            onDate: today,
            marks: [{ membershipId: clerkId, status: 'present' }],
          })
        ).status,
      ).toBe(404);
      const m = await A.browser.get(
        `/staff/attendance/month?campusId=${A.campusId}&month=${today.slice(0, 7)}`,
      );
      const clerkRow = m.body.rows.find(
        (r: { membershipId: string }) => r.membershipId === clerkId,
      );
      expect(clerkRow.absent).toBe(1);
      // The clerk arrives late after all and checks in: the absent mark gives way.
      const qr = await A.browser.get(`/staff/attendance/qr?campusId=${A.campusId}`);
      const late = await clerk.post('/staff/attendance/check-in', {
        campusId: A.campusId,
        code: qr.body.code,
        ...SCHOOL,
      });
      expect(late.status).toBe(200);
      expect(late.body.status).not.toBe('absent');
    });
  });

  describe('leave', () => {
    let cl: string;
    let lwp: string;
    const start = monday(shift(today, 14));

    it('types are set up by the leave in-charge', async () => {
      expect((await teacher.post('/staff/leave/types/defaults', {})).status).toBe(403);
      const d = await A.browser.post('/staff/leave/types/defaults', {});
      expect(d.status, JSON.stringify(d.body)).toBe(201);
      expect((await A.browser.post('/staff/leave/types/defaults', {})).status).toBe(409);
      const types = (await teacher.get('/staff/leave/types')).body.items as Array<{
        id: string;
        code: string;
      }>;
      cl = types.find((t) => t.code === 'CL')!.id;
      lwp = types.find((t) => t.code === 'LWP')!.id;
      const dup = await A.browser.post('/staff/leave/types', {
        code: 'cl',
        name: 'Casual again',
        daysPerYear: 5,
      });
      expect(dup.status).toBe(409);
    });

    let requestId: string;
    it('staff apply within their balance; overlaps are refused', async () => {
      const over = await teacher.post('/staff/leave/requests', {
        campusId: A.campusId,
        leaveTypeId: cl,
        fromDate: start,
        toDate: shift(start, 20),
        reason: 'Family wedding',
      });
      expect(over.status).toBe(409);
      expect(over.body.error.message).toMatch(/left/);
      const r = await teacher.post('/staff/leave/requests', {
        campusId: A.campusId,
        leaveTypeId: cl,
        fromDate: start,
        toDate: shift(start, 1),
        reason: 'Family wedding',
      });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.days).toBe(2);
      requestId = r.body.id;
      const clash = await teacher.post('/staff/leave/requests', {
        campusId: A.campusId,
        leaveTypeId: lwp,
        fromDate: shift(start, 1),
        toDate: shift(start, 1),
        reason: 'Overlap',
      });
      expect(clash.status).toBe(409);
      // Leave without pay has no limit.
      const unpaid = await teacher.post('/staff/leave/requests', {
        campusId: A.campusId,
        leaveTypeId: lwp,
        fromDate: shift(start, 7),
        toDate: shift(start, 7),
        halfDay: true,
        reason: 'Personal work',
      });
      expect(unpaid.status).toBe(201);
      expect(unpaid.body.days).toBe(0.5);
      const me = await teacher.get('/staff/leave/me');
      const bal = me.body.campuses[0].balances.find((b: { code: string }) => b.code === 'CL');
      expect(bal).toMatchObject({ allowed: 12, used: 0, pending: 2, available: 12 });
    });

    it('approval marks attendance; nobody approves their own leave', async () => {
      expect(
        (await teacher.post(`/staff/leave/requests/${requestId}/decide`, { decision: 'approved' }))
          .status,
      ).toBe(404);
      const own = await A.browser.post('/staff/leave/requests', {
        campusId: A.campusId,
        leaveTypeId: cl,
        fromDate: shift(start, 14),
        toDate: shift(start, 14),
        reason: 'Own leave',
      });
      expect(own.status).toBe(201);
      expect(
        (
          await A.browser.post(`/staff/leave/requests/${own.body.id}/decide`, {
            decision: 'approved',
          })
        ).status,
      ).toBe(403);
      const ok = await A.browser.post(`/staff/leave/requests/${requestId}/decide`, {
        decision: 'approved',
        note: 'Enjoy',
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(
        (
          await A.browser.post(`/staff/leave/requests/${requestId}/decide`, {
            decision: 'rejected',
          })
        ).status,
      ).toBe(409);
      const day = await A.browser.get(
        `/staff/attendance/day?campusId=${A.campusId}&onDate=${start}`,
      );
      const t = day.body.staff.find((s: { membershipId: string }) => s.membershipId === teacherId);
      expect(t.record).toMatchObject({ status: 'on_leave', source: 'leave' });
      const bal = (await teacher.get('/staff/leave/me')).body.campuses[0].balances.find(
        (b: { code: string }) => b.code === 'CL',
      );
      expect(bal).toMatchObject({ used: 2, available: 10 });
      const list = await A.browser.get(`/staff/leave/requests?campusId=${A.campusId}&status=all`);
      expect(list.body.items.length).toBeGreaterThanOrEqual(3);
      expect((await B.browser.get(`/staff/leave/requests?campusId=${A.campusId}`)).status).toBe(
        404,
      );
    });

    it('cancelling approved future leave clears the days', async () => {
      const c = await teacher.post(`/staff/leave/requests/${requestId}/cancel`, {});
      expect(c.status, JSON.stringify(c.body)).toBe(200);
      const day = await A.browser.get(
        `/staff/attendance/day?campusId=${A.campusId}&onDate=${start}`,
      );
      const t = day.body.staff.find((s: { membershipId: string }) => s.membershipId === teacherId);
      expect(t.record).toBeNull();
      expect((await teacher.post(`/staff/leave/requests/${requestId}/cancel`, {})).status).toBe(
        409,
      );
    });

    it('the in-charge adjusts a balance with a reason', async () => {
      const b = await A.browser.get(`/staff/leave/balances?campusId=${A.campusId}`);
      expect(b.status).toBe(200);
      const adj = await A.browser.put(`/staff/leave/balances?campusId=${A.campusId}`, {
        membershipId: teacherId,
        leaveTypeId: cl,
        academicYearId: b.body.year.id,
        adjusted: 2,
        reason: 'Worked on two holidays',
      });
      expect(adj.status, JSON.stringify(adj.body)).toBe(200);
      const bal = (await teacher.get('/staff/leave/me')).body.campuses[0].balances.find(
        (x: { code: string }) => x.code === 'CL',
      );
      expect(bal.available).toBe(14);
      expect(
        (
          await teacher.put(`/staff/leave/balances?campusId=${A.campusId}`, {
            membershipId: teacherId,
            leaveTypeId: cl,
            academicYearId: b.body.year.id,
            adjusted: 30,
            reason: 'Please',
          })
        ).status,
      ).toBe(404);
    });
  });

  describe('tasks', () => {
    let taskId: string;
    it('the office gives a task; the teacher moves it along', async () => {
      const t = await A.browser.post('/staff/tasks', {
        campusId: A.campusId,
        title: 'Submit Class 6 lesson plans',
        assignedTo: teacherId,
        dueOn: shift(today, 3),
        priority: 'high',
      });
      expect(t.status, JSON.stringify(t.body)).toBe(201);
      taskId = t.body.id;
      const mine = await teacher.get(`/staff/tasks?campusId=${A.campusId}&scope=mine`);
      expect(mine.body.items.map((x: { id: string }) => x.id)).toContain(taskId);
      expect(mine.body.canAssign).toBe(false);
      expect((await teacher.patch(`/staff/tasks/${taskId}`, { title: 'Changed' })).status).toBe(
        403,
      );
      expect((await teacher.patch(`/staff/tasks/${taskId}`, { status: 'cancelled' })).status).toBe(
        403,
      );
      expect(
        (await teacher.patch(`/staff/tasks/${taskId}`, { status: 'in_progress' })).status,
      ).toBe(200);
      expect(
        (await teacher.post(`/staff/tasks/${taskId}/comments`, { body: 'Half done' })).status,
      ).toBe(201);
      expect((await teacher.patch(`/staff/tasks/${taskId}`, { status: 'done' })).status).toBe(200);
      const d = await A.browser.get(`/staff/tasks/${taskId}`);
      expect(d.body.task.status).toBe('done');
      expect(d.body.task.completedAt).toBeTruthy();
      expect(d.body.comments).toHaveLength(1);
    });

    it('staff keep their own to-dos but cannot give tasks to others', async () => {
      const own = await teacher.post('/staff/tasks', {
        campusId: A.campusId,
        title: 'Check answer sheets',
        assignedTo: teacherId,
      });
      expect(own.status).toBe(201);
      expect(
        (
          await teacher.post('/staff/tasks', {
            campusId: A.campusId,
            title: 'Do my work',
            assignedTo: ownerId,
          })
        ).status,
      ).toBe(403);
      expect((await clerk.get(`/staff/tasks/${taskId}`)).status).toBe(404);
      expect((await B.browser.get(`/staff/tasks/${taskId}`)).status).toBe(404);
      expect((await teacher.get(`/staff/tasks?campusId=${A.campusId}&scope=all`)).status).toBe(403);
      const all = await A.browser.get(`/staff/tasks?campusId=${A.campusId}&scope=all&status=all`);
      expect(all.body.items.length).toBeGreaterThanOrEqual(2);
    });
  });
});
