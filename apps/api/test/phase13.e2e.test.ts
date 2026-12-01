import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareDatabase } from '@school-erp/db/testing';
import { todayIn } from '../src/attendance/attendance.service.js';
import { Browser, registerSchool, startApp } from './support.js';
import type { School } from './support.js';

type Row = { [k: string]: unknown };
const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;

/** Phase 13: messages, automatic notifications, the bell. */
describe('Phase 13: messaging (e2e)', () => {
  let app: INestApplication;
  let A: School;
  let B: School;
  const today = todayIn('Asia/Kolkata');
  const y0 =
    Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const n = String(Date.now()).slice(-8);
  let sectionId: string;
  let teacher: Browser;
  let parent: Browser;
  const kids: string[] = [];
  const toSection = { kind: 'parents', sectionIds: [] as string[] };

  const compose = (extra: Row = {}) => ({
    campusId: A.campusId,
    title: 'PTM on Saturday',
    body: 'Dear {name}, PTM for {student_name} is on Saturday. — {school_name}',
    channels: ['in_app'],
    audience: toSection,
    ...extra,
  });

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
        code: '6',
        name: 'Class 6',
        stage: 'middle',
        sortOrder: 16,
      })
    ).body.id;
    sectionId = (
      await A.browser.post('/sections', {
        academicYearId: year.id,
        gradeLevelId: gradeId,
        name: 'A',
      })
    ).body.id;
    toSection.sectionIds = [sectionId];

    const roles = (await A.browser.get('/roles')).body as Array<{ key: string; id: string }>;
    const inv = await A.browser.post('/members/invite', {
      phone: `83${n}`,
      fullName: 'Class Teacher',
      assignments: [{ roleId: roles.find((r) => r.key === 'teacher')!.id, campusId: A.campusId }],
    });
    teacher = new Browser(app);
    await teacher.post('/auth/invite/accept', {
      token: tokenOf(inv.body.link.url),
      password: 'class teacher pass 1',
    });
    await A.browser.patch(`/sections/${sectionId}`, { classTeacherMembershipId: inv.body.id });

    for (const [i, first] of ['Ira', 'Kabir'].entries()) {
      const st = await A.browser.post('/students', {
        firstName: first,
        lastName: 'Mehta',
        dateOfBirth: '2014-05-05',
        gender: i ? 'male' : 'female',
        sectionId,
        rollNumber: i + 1,
        admissionDate: `${y0}-04-01`,
        guardians: [
          {
            fullName: `${first} Parent`,
            phone: `9${i}${n}`,
            relationship: 'father',
            isPrimary: true,
          },
        ],
        privacyNotice: { acknowledged: true, version: '1.0', channel: 'in_person' },
      });
      expect(st.status, JSON.stringify(st.body)).toBe(201);
      kids.push(st.body.id);
    }
    // Ira's parent has the app; Kabir's does not.
    const g = (await A.browser.get(`/students/${kids[0]}/portal-access`)).body.guardians[0];
    const link = await A.browser.post('/portal/invites', { guardianId: g.id });
    parent = new Browser(app);
    await parent.post('/portal/activate', {
      token: tokenOf(link.body.url),
      password: 'ira parent 22',
    });
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('settings start with paid channels off; only configurers may change them', async () => {
    const s = (await A.browser.get('/messages/settings')).body;
    expect(s).toMatchObject({
      smsEnabled: false,
      whatsappEnabled: false,
      emailEnabled: false,
      monthlySmsLimit: 2000,
      usedThisMonth: 0,
      provider: 'dev',
      needsTemplates: false,
      canConfigure: true,
    });
    expect((await teacher.get('/messages/settings')).status).toBe(403);
    expect(
      (
        await teacher.put('/messages/settings', {
          smsEnabled: true,
          whatsappEnabled: false,
          emailEnabled: false,
          monthlySmsLimit: 10,
        })
      ).status,
    ).toBe(403);
    // SMS while it is switched off: refused, nothing written.
    const off = await A.browser.post('/messages', compose({ channels: ['in_app', 'sms'] }));
    expect(off.status).toBe(422);
    expect(off.body.error.message).toMatch(/SMS is switched off/);
  });

  it('previews and sends to the parents of a section on app and SMS', async () => {
    const put = await A.browser.put('/messages/settings', {
      smsEnabled: true,
      whatsappEnabled: false,
      emailEnabled: false,
      monthlySmsLimit: 3,
    });
    expect(put.status).toBe(200);
    const pv = await A.browser.post('/messages/preview', compose({ channels: ['in_app', 'sms'] }));
    expect(pv.body).toMatchObject({ recipients: 2, withApp: 1, withMobile: 2 });

    const sent = await A.browser.post('/messages', compose({ channels: ['in_app', 'sms'] }));
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect(sent.body).toMatchObject({ recipients: 2, queued: 2, skipped: 1 });

    const d = (await A.browser.get(`/messages/${sent.body.id}`)).body;
    const byKey = Object.fromEntries(
      (d.deliveries as Row[]).map((x) => [`${x.recipientName}:${x.channel}`, x]),
    );
    expect(byKey['Ira Parent:in_app']).toMatchObject({ status: 'sent' });
    expect(byKey['Kabir Parent:in_app']).toMatchObject({
      status: 'skipped',
      error: 'No app login',
    });
    expect(byKey['Ira Parent:sms']).toMatchObject({ status: 'queued' });
    // Phone numbers are masked in the log.
    expect(byKey['Kabir Parent:sms']!.address).toBe(`••••••${n.slice(-4)}`);

    // The parent sees it in the bell, with placeholders filled in.
    const inbox = (await parent.get('/notifications')).body;
    expect(inbox.unread).toBe(1);
    expect(inbox.items[0]).toMatchObject({
      title: 'PTM on Saturday',
      body: 'Dear Ira Parent, PTM for Ira Mehta is on Saturday. — A Public School',
    });
    expect((await parent.post(`/notifications/${inbox.items[0].id}/read`, {})).status).toBe(201);
    expect((await parent.get('/notifications')).body.unread).toBe(0);
  });

  it('stops at the monthly SMS limit and audits sends', async () => {
    // 2 of 3 used; 2 more would go over.
    const over = await A.browser.post('/messages', compose({ channels: ['sms'] }));
    expect(over.status).toBe(422);
    expect(over.body.error.message).toMatch(/only 1 are left this month/);
    expect((await A.browser.get('/messages/settings')).body.usedThisMonth).toBe(2);
    const audit = await A.browser.get('/audit-logs?limit=10');
    expect((audit.body.data as Row[]).map((x) => x.action)).toContain('message.sent');
  });

  it('staff messages reach the bell; teachers cannot send or read the log; schools stay apart', async () => {
    const r = await A.browser.post(
      '/messages',
      compose({ audience: { kind: 'staff' }, body: 'Staff meeting at 2:15, {name}.' }),
    );
    expect(r.status).toBe(201);
    const inbox = (await teacher.get('/notifications')).body;
    expect(inbox.items[0].body).toBe('Staff meeting at 2:15, Class Teacher.');
    expect((await teacher.post('/notifications/read-all', {})).status).toBe(201);
    expect((await teacher.get('/notifications')).body.unread).toBe(0);
    // A parent's inbox does not contain staff messages.
    expect(
      ((await parent.get('/notifications')).body.items as Row[]).some((x) =>
        String(x.body).includes('Staff meeting'),
      ),
    ).toBe(false);

    expect((await teacher.post('/messages', compose())).status).toBe(403);
    expect((await teacher.get(`/messages/${r.body.id}`)).status).toBe(403);
    expect((await B.browser.get(`/messages/${r.body.id}`)).status).toBe(404);
    expect((await B.browser.get(`/messages?campusId=${A.campusId}`)).status).toBe(404);
    expect((await B.browser.post('/messages', compose())).status).toBe(404);
    // Marking someone else's notification read does nothing.
    const mine = (await parent.get('/notifications')).body.items[0];
    await teacher.post(`/notifications/${mine.id}/read`, {});
    expect((await parent.get('/notifications')).body.items[0].readAt).toBe(mine.readAt);
  });

  it('templates: validated ids, configurers only', async () => {
    expect(
      (
        await A.browser.post('/messages/templates', {
          name: 'Absent alert',
          body: 'Dear {name}, {student_name} was absent on {date}.',
          smsTemplateId: 'bad id;',
        })
      ).status,
    ).toBe(422);
    const t = await A.browser.post('/messages/templates', {
      name: 'Absent alert',
      body: 'Dear {name}, {student_name} was absent on {date}.',
      smsTemplateId: '64f1a2b3c4d5',
      whatsappTemplate: 'absent_alert',
    });
    expect(t.status).toBe(201);
    expect((await teacher.post('/messages/templates', { name: 'X1', body: 'x' })).status).toBe(403);
    const arch = await A.browser.put(`/messages/templates/${t.body.id}`, {
      name: 'Absent alert',
      body: t.body.body,
      smsTemplateId: '64f1a2b3c4d5',
      whatsappTemplate: 'absent_alert',
      status: 'archived',
    });
    expect(arch.body.status).toBe('archived');
    expect((await A.browser.post('/messages', compose({ templateId: t.body.id }))).status).toBe(
      404,
    );
  });

  it('automatic messages follow the school rules: absence today reaches the parent', async () => {
    const rules = (await A.browser.get('/messages/rules')).body as Row[];
    expect(rules.find((r) => r.event === 'attendance.absent')).toMatchObject({
      enabled: true,
      channels: ['in_app', 'sms'],
      isDefault: true,
    });
    expect(
      (await A.browser.put('/messages/rules/nonsense', { enabled: true, channels: ['in_app'] }))
        .status,
    ).toBe(404);
    expect(
      (
        await teacher.put('/messages/rules/attendance.absent', {
          enabled: false,
          channels: ['in_app'],
        })
      ).status,
    ).toBe(403);

    const reg = await teacher.get(
      `/attendance/sections/${sectionId}/register?date=${today}&period=0`,
    );
    expect(reg.status, JSON.stringify(reg.body)).toBe(200);
    const students = reg.body.students as Array<{ enrollmentId: string; firstName?: string }>;
    const mark = await teacher.put(
      `/attendance/sections/${sectionId}/register?date=${today}&period=0`,
      {
        records: students.map((s, i) => ({
          enrollmentId: s.enrollmentId,
          status: i === 0 ? 'absent' : 'present',
        })),
      },
    );
    expect(mark.status, JSON.stringify(mark.body)).toBe(200);

    const auto = (await A.browser.get(`/messages?campusId=${A.campusId}&kind=automatic`))
      .body as Row[];
    const absent = auto.find((m) => m.event === 'attendance.absent')!;
    expect(absent).toMatchObject({ recipients: 1, title: 'Marked absent' });
    const inbox = (await parent.get('/notifications')).body;
    expect(inbox.items[0].body).toMatch(/^Ira Mehta \(Class 6 A\) is marked absent today/);

    // Switched off: marking again (another student absent) sends nothing new.
    expect(
      (
        await A.browser.put('/messages/rules/attendance.absent', {
          enabled: false,
          channels: ['in_app'],
        })
      ).status,
    ).toBe(200);
    await teacher.put(`/attendance/sections/${sectionId}/register?date=${today}&period=0`, {
      records: students.map((s) => ({ enrollmentId: s.enrollmentId, status: 'absent' })),
    });
    const after = (await A.browser.get(`/messages?campusId=${A.campusId}&kind=automatic`))
      .body as Row[];
    expect(after.filter((m) => m.event === 'attendance.absent')).toHaveLength(1);
  });
});
