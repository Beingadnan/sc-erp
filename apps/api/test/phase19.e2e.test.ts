import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareDatabase } from '@school-erp/db/testing';
import { todayIn } from '../src/attendance/attendance.service.js';
import { Browser, registerSchool, startApp } from './support.js';
import type { School } from './support.js';

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;
const R = (r: number) => r * 100;

/** Phase 19: payroll from structures, attendance, leave and overtime; approval; ledger; slips. */
describe('Phase 19: payroll (e2e)', () => {
  let app: INestApplication;
  let A: School;
  let B: School;
  const today = todayIn('Asia/Kolkata');
  // Payroll is run for last month, which is complete.
  const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  const month = d.toISOString().slice(0, 7);
  const y0 =
    Number(month.slice(5, 7)) >= 4 ? Number(month.slice(0, 4)) : Number(month.slice(0, 4)) - 1;
  const n = String(Date.now()).slice(-8);
  let hr: Browser;
  let teacher: Browser;
  let teacherId: string;
  let clerk: Browser;
  let clerkId: string;
  let runId: string;
  let slipId: string;

  /** A Monday in the payroll month (a working day on the default calendar). */
  const mondayIn = () => {
    const x = new Date(`${month}-08T00:00:00Z`);
    while (x.getUTCDay() !== 1) x.setUTCDate(x.getUTCDate() + 1);
    return x.toISOString().slice(0, 10);
  };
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
  const balances = async () => {
    const tb = (await A.browser.get(`/fees/accounts?campusId=${A.campusId}`)).body as {
      accounts: Array<{ code: string; balance: number }>;
      totals: { debit: number; credit: number };
    };
    expect(tb.totals.debit).toBe(tb.totals.credit);
    return Object.fromEntries(tb.accounts.map((a) => [a.code, a.balance]));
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
    ({ b: hr } = await member(`66${n}`, 'HR Person', 'hr_manager'));
    ({ b: teacher, id: teacherId } = await member(`65${n}`, 'Payroll Teacher', 'teacher'));
    ({ b: clerk, id: clerkId } = await member(`64${n}`, 'Payroll Clerk', 'staff'));
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('settings and staff details are for payroll staff only', async () => {
    expect((await teacher.get(`/payroll/settings?campusId=${A.campusId}`)).status).toBe(404);
    const s = await hr.put(`/payroll/settings?campusId=${A.campusId}`, {
      lopBasis: 'working',
      payDay: 1,
      pfEnabled: true,
      pfEmployeeBp: 1200,
      pfEmployerBp: 1200,
      pfWageCap: R(15000),
      esiEnabled: false,
      esiEmployeeBp: 75,
      esiEmployerBp: 325,
      esiWageLimit: R(21000),
      ptEnabled: true,
      ptAmount: R(200),
      overtimePerDay: R(800),
    });
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    const bank = await hr.put(`/payroll/staff/${teacherId}?campusId=${A.campusId}`, {
      bankName: 'SBI',
      bankAccount: '30012345678',
      bankIfsc: 'sbin0001234',
      pan: 'abcde1234f',
    });
    expect(bank.status, JSON.stringify(bank.body)).toBe(200);
    const list = await hr.get(`/payroll/staff?campusId=${A.campusId}`);
    const t = list.body.items.find((x: { membershipId: string }) => x.membershipId === teacherId);
    expect(t).toMatchObject({
      bankAccount: '••••5678',
      bankIfsc: 'SBIN0001234',
      pan: 'ABCDE1234F',
    });
    expect((await B.browser.get(`/payroll/staff?campusId=${A.campusId}`)).status).toBe(404);
  });

  it('a salary starts on the 1st of a month; a later one ends the earlier', async () => {
    const lines = [
      { key: 'basic', label: 'Basic pay', kind: 'earning', amount: R(20000) },
      { key: 'da', label: 'Dearness allowance', kind: 'earning', amount: R(5000) },
      { key: 'hra', label: 'House rent allowance', kind: 'earning', amount: R(5000) },
    ];
    const mid = await hr.post(`/payroll/structures?campusId=${A.campusId}`, {
      membershipId: teacherId,
      effectiveFrom: `${month}-15`,
      lines,
    });
    expect(mid.status).toBe(422);
    const old = await hr.post(`/payroll/structures?campusId=${A.campusId}`, {
      membershipId: teacherId,
      effectiveFrom: `${y0}-04-01`,
      lines: lines.map((l) => ({ ...l, amount: l.amount - R(1000) })),
    });
    expect(old.status, JSON.stringify(old.body)).toBe(201);
    const s = await hr.post(`/payroll/structures?campusId=${A.campusId}`, {
      membershipId: teacherId,
      effectiveFrom: `${month}-01`,
      lines,
    });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    expect(
      (
        await hr.post(`/payroll/structures?campusId=${A.campusId}`, {
          membershipId: teacherId,
          effectiveFrom: `${month}-01`,
          lines,
        })
      ).status,
    ).toBe(409);
    const hist = await hr.get(`/payroll/staff/${teacherId}/structures?campusId=${A.campusId}`);
    expect(hist.body.items).toHaveLength(2);
    expect(hist.body.items[1].effectiveTo).not.toBeNull();
    // The clerk has a small salary.
    await hr.post(`/payroll/structures?campusId=${A.campusId}`, {
      membershipId: clerkId,
      effectiveFrom: `${month}-01`,
      lines: [{ key: 'basic', label: 'Basic pay', kind: 'earning', amount: R(12000) }],
    });
  });

  it('attendance and overtime feed the payroll; adjustments are kept', async () => {
    const absent = await A.browser.put('/staff/attendance/day', {
      campusId: A.campusId,
      onDate: mondayIn(),
      marks: [{ membershipId: teacherId, status: 'absent' }],
    });
    expect(absent.status, JSON.stringify(absent.body)).toBe(200);
    const ot = await teacher.post('/payroll/overtime', {
      campusId: A.campusId,
      onDate: mondayIn(),
      days: 1,
      note: 'Annual day rehearsal',
    });
    expect(ot.status, JSON.stringify(ot.body)).toBe(201);
    expect(
      (await teacher.post(`/payroll/overtime/${ot.body.id}/decide`, { decision: 'approved' }))
        .status,
    ).toBe(404);
    expect(
      (await hr.post(`/payroll/overtime/${ot.body.id}/decide`, { decision: 'approved' })).status,
    ).toBe(200);

    const g = await hr.post('/payroll/runs', { campusId: A.campusId, month });
    expect(g.status, JSON.stringify(g.body)).toBe(200);
    expect(g.body.slips).toBe(2);
    runId = g.body.id;
    const r = await hr.get(`/payroll/runs/${runId}`);
    const t = r.body.slips.find((s: { membershipId: string }) => s.membershipId === teacherId);
    slipId = t.id;
    expect(t.lopDays).toBe(1);
    expect(t.overtimeDays).toBe(1);
    // One day of loss of pay out of the month's working days, plus ₹800 overtime.
    const working = t.workingDays as number;
    const expectEarn = (amt: number) => Math.round((amt * (1 - 1 / working)) / 100) * 100;
    expect(t.gross).toBe(expectEarn(R(20000)) + expectEarn(R(5000)) + expectEarn(R(5000)) + R(800));
    const adj = await hr.put(`/payroll/slips/${slipId}/adjustments`, {
      adjustments: [{ key: 'arrears', label: 'Arrears', kind: 'earning', amount: R(500) }],
    });
    expect(adj.status, JSON.stringify(adj.body)).toBe(200);
    expect(adj.body.net).toBeGreaterThan(t.net);
    // Working it out again keeps the arrears.
    await hr.post('/payroll/runs', { campusId: A.campusId, month });
    const again = await hr.get(`/payroll/runs/${runId}`);
    expect(
      again.body.slips.find((s: { membershipId: string }) => s.membershipId === teacherId).net,
    ).toBe(adj.body.net);
    expect((await hr.get(`/payroll/runs/${runId}/bank-sheet`)).status).toBe(409);
    // A draft slip is not shown to the staff member yet.
    expect((await teacher.get('/payroll/slips/mine')).body.items).toHaveLength(0);
    expect((await teacher.get(`/payroll/slips/${slipId}/pdf`)).status).toBe(404);
  });

  it('approval: by someone else, locks the slips and posts salaries', async () => {
    expect((await hr.post(`/payroll/runs/${runId}/approve`, {})).status).toBe(403);
    const before = await balances();
    const ok = await A.browser.post(`/payroll/runs/${runId}/approve`, {});
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const run = (await hr.get(`/payroll/runs/${runId}`)).body.run;
    const after = await balances();
    expect((after['5300'] ?? 0) - (before['5300'] ?? 0)).toBe(run.gross);
    expect(Math.abs(after['2400'] ?? 0)).toBe(run.net);
    expect((await hr.post('/payroll/runs', { campusId: A.campusId, month })).status).toBe(409);
    expect((await hr.put(`/payroll/slips/${slipId}/adjustments`, { adjustments: [] })).status).toBe(
      409,
    );
    expect((await hr.delete(`/payroll/runs/${runId}`)).status).toBe(409);
    const sheet = await hr.get(`/payroll/runs/${runId}/bank-sheet?format=csv`);
    expect(sheet.status).toBe(200);
    expect(sheet.text).toContain('30012345678');
    expect(sheet.text).toContain('MISSING');
  });

  it('staff see their own slips only', async () => {
    const mine = await teacher.get('/payroll/slips/mine');
    expect(mine.body.items).toHaveLength(1);
    const pdf = await teacher.get(`/payroll/slips/${slipId}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect((await clerk.get(`/payroll/slips/${slipId}/pdf`)).status).toBe(404);
    expect((await B.browser.get(`/payroll/slips/${slipId}/pdf`)).status).toBe(404);
  });

  it('paying the payroll clears salaries payable', async () => {
    const p = await hr.post(`/payroll/runs/${runId}/pay`, {
      mode: 'bank_transfer',
      paidOn: today,
      reference: 'NEFT batch 9',
    });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    const after = await balances();
    expect(after['2400'] ?? 0).toBe(0);
    expect(
      (await hr.post(`/payroll/runs/${runId}/pay`, { mode: 'cash', paidOn: today })).status,
    ).toBe(409);
    const rep = await hr.get(`/payroll/report?campusId=${A.campusId}&membershipId=${teacherId}`);
    expect(rep.body.history).toHaveLength(1);
    expect(rep.body.designations.length).toBeGreaterThan(0);
  });
});
