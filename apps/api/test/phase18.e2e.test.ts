import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareDatabase } from '@school-erp/db/testing';
import { todayIn } from '../src/attendance/attendance.service.js';
import { Browser, registerSchool, startApp } from './support.js';
import type { School } from './support.js';

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;
const R = (rupees: number) => rupees * 100;
const shift = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

/** Phase 18: expenses, staff claims, approvals, budgets, cash wallet, day book. */
describe('Phase 18: expenses, cash and the day book (e2e)', () => {
  let app: INestApplication;
  let A: School;
  let B: School;
  const today = todayIn('Asia/Kolkata');
  const y0 =
    Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const n = String(Date.now()).slice(-8);
  let yearId: string;
  let accountant: Browser;
  let accountantUser: string;
  let teacher: Browser;
  let cat: Record<string, string> = {};
  let kid: string;
  const ownerUser = () => A.browser;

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
    return b;
  };
  const accountBalance = async (code: string) => {
    const tb = (await A.browser.get(`/fees/accounts?campusId=${A.campusId}`)).body as {
      accounts: Array<{ code: string; balance: number }>;
      totals: { debit: number; credit: number };
    };
    // The books always balance, expenses included.
    expect(tb.totals.debit).toBe(tb.totals.credit);
    return tb.accounts.find((x) => x.code === code)?.balance ?? 0;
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
    accountant = await member(`77${n}`, 'Accounts Two', 'accountant');
    teacher = await member(`76${n}`, 'Teacher Three', 'teacher');
    accountantUser = (await accountant.get('/auth/me')).body.user.id;
    const cls = (
      await A.browser.post('/classes', {
        campusId: A.campusId,
        code: '4',
        name: 'Class 4',
        stage: 'primary',
        sortOrder: 14,
      })
    ).body;
    const sec = (
      await A.browser.post('/sections', { academicYearId: yearId, gradeLevelId: cls.id, name: 'A' })
    ).body;
    kid = (
      await A.browser.post('/students', {
        firstName: 'Kavya',
        lastName: 'Jain',
        dateOfBirth: '2016-02-02',
        gender: 'female',
        sectionId: sec.id,
        admissionDate: `${y0}-04-01`,
        guardians: [
          { fullName: 'Amit Jain', phone: `75${n}`, relationship: 'father', isPrimary: true },
        ],
        privacyNotice: { acknowledged: true, version: '1.0', channel: 'in_person' },
      })
    ).body.id;
    const tui = (
      await A.browser.post('/fees/heads', { code: 'TUI', name: 'Tuition fee', category: 'tuition' })
    ).body.id;
    const st = (
      await A.browser.post('/fees/structures', {
        campusId: A.campusId,
        academicYearId: yearId,
        name: 'Class 4 fees',
        kind: 'class',
        gradeLevelIds: [cls.id],
      })
    ).body;
    await A.browser.put(`/fees/structures/${st.id}/plan`, {
      installments: [
        { label: 'Q1', dueOn: shift(today, 5), items: [{ feeHeadId: tui, amount: R(4500) }] },
      ],
    });
    await A.browser.post(`/fees/structures/${st.id}/status`, { status: 'published' });
    await A.browser.post('/fees/demands/generate', { structureId: st.id });
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('categories: the usual ones in one click, each with a ledger account', async () => {
    expect((await teacher.post('/expense-categories/defaults', {})).status).toBe(403);
    const d = await accountant.post('/expense-categories/defaults', {});
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    expect((await accountant.post('/expense-categories/defaults', {})).status).toBe(409);
    const items = (await teacher.get('/expense-categories')).body.items as Array<{
      id: string;
      name: string;
    }>;
    cat = Object.fromEntries(items.map((c) => [c.name, c.id]));
    expect(cat['Electricity and water']).toBeTruthy();
    const c = await accountant.post('/expense-categories', { name: 'Electricity and water' });
    expect(c.status).toBe(409);
  });

  it('vendors keep bank details private in lists', async () => {
    const bad = await accountant.post('/vendors', { name: 'JVVNL', gstin: 'nope' });
    expect(bad.status).toBe(422);
    const v = await accountant.post('/vendors', {
      name: 'Sharma Stationers',
      gstin: '08ABCDE1234F1Z5',
      accountNumber: '123456789012',
      ifsc: 'sbin0001234',
    });
    expect(v.status, JSON.stringify(v.body)).toBe(201);
    const list = (await accountant.get('/vendors')).body.items;
    expect(list[0].accountNumber).toBe('••••9012');
    expect(list[0].ifsc).toBe('SBIN0001234');
    expect((await teacher.get('/vendors')).status).toBe(403);
  });

  it('the approval limit is set by someone who can approve', async () => {
    expect(
      (
        await accountant.put(`/expenses/settings?campusId=${A.campusId}`, {
          approvalAbove: R(100000),
        })
      ).status,
    ).toBe(404);
    const s = await ownerUser().put(`/expenses/settings?campusId=${A.campusId}`, {
      approvalAbove: R(5000),
    });
    expect(s.status, JSON.stringify(s.body)).toBe(200);
  });

  let small: string;
  let big: string;
  it('small expenses are paid at once; big ones wait for approval', async () => {
    const cashBefore = await accountBalance('1000');
    const s = await accountant.post('/expenses', {
      campusId: A.campusId,
      spentOn: today,
      categoryId: cat['Electricity and water'],
      amount: R(2000),
      description: 'Electricity bill for the office',
      paid: { mode: 'cash', reference: '' },
    });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    expect(s.body.status).toBe('paid');
    expect(s.body.number).toMatch(/^EXP\/20\d{2}-\d{2}\/0001$/);
    small = s.body.id;
    expect(await accountBalance('1000')).toBe(cashBefore - R(2000));

    const tooBig = await accountant.post('/expenses', {
      campusId: A.campusId,
      spentOn: today,
      categoryId: cat['Repairs and maintenance'],
      amount: R(8000),
      description: 'Roof repair',
      paid: { mode: 'cash', reference: '' },
    });
    expect(tooBig.status).toBe(409);
    const b = await accountant.post('/expenses', {
      campusId: A.campusId,
      spentOn: today,
      categoryId: cat['Repairs and maintenance'],
      amount: R(8000),
      description: 'Roof repair',
    });
    expect(b.body.status).toBe('pending');
    big = b.body.id;
    expect(
      (await accountant.post(`/expenses/${big}/pay`, { mode: 'bank_transfer', paidOn: today }))
        .status,
    ).toBe(409);
    expect(
      (await accountant.post(`/expenses/${big}/decide`, { decision: 'approved' })).status,
    ).toBe(404);
    const ok = await ownerUser().post(`/expenses/${big}/decide`, { decision: 'approved' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const paid = await accountant.post(`/expenses/${big}/pay`, {
      mode: 'bank_transfer',
      reference: 'NEFT123',
      paidOn: today,
    });
    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect((await accountant.patch(`/expenses/${big}`, { amount: R(9000) })).status).toBe(409);
  });

  it('the owner cannot approve what they entered themselves', async () => {
    const own = await ownerUser().post('/expenses', {
      campusId: A.campusId,
      spentOn: today,
      categoryId: cat['Events and activities'],
      amount: R(6000),
      description: 'Annual day decoration',
    });
    expect(own.status).toBe(201);
    expect(
      (await ownerUser().post(`/expenses/${own.body.id}/decide`, { decision: 'approved' })).status,
    ).toBe(403);
  });

  let claimId: string;
  it('staff claim money back; approval and payment by the office', async () => {
    const c = await teacher.post('/expenses/claims', {
      campusId: A.campusId,
      spentOn: today,
      categoryId: cat['Stationery and printing'],
      amount: R(300),
      description: 'Chart paper for the science project',
    });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect(c.body.number).toMatch(/^RMB-\d{6}-0001$/);
    claimId = c.body.id;
    const bill = await teacher.upload(
      `/expenses/${claimId}/bill`,
      {},
      { name: 'bill.pdf', bytes: PDF },
    );
    expect(bill.status, JSON.stringify(bill.body)).toBe(201);
    expect((await teacher.get(`/expenses/${claimId}/bill`)).body.url).toBeTruthy();
    const mine = await teacher.get(`/expenses?campusId=${A.campusId}`);
    expect(mine.body.items).toHaveLength(1);
    expect(mine.body.totals).toBeNull();
    expect((await teacher.get(`/expenses/${small}/bill`)).status).toBe(404);
    expect(
      (await teacher.post(`/expenses/${claimId}/pay`, { mode: 'cash', paidOn: today })).status,
    ).toBe(404);
    expect(
      (await ownerUser().post(`/expenses/${claimId}/decide`, { decision: 'approved' })).status,
    ).toBe(200);
    const p = await accountant.post(`/expenses/${claimId}/pay`, { mode: 'cash', paidOn: today });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    const all = await accountant.get(`/expenses?campusId=${A.campusId}&kind=claim`);
    expect(all.body.items[0]).toMatchObject({ status: 'paid', claimant: 'Teacher Three' });
  });

  it('cancelling a paid expense reverses it in the ledger', async () => {
    const before = await accountBalance('1000');
    const c = await accountant.post(`/expenses/${small}/cancel`, { note: 'Entered twice' });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    expect(await accountBalance('1000')).toBe(before + R(2000));
    expect((await accountant.post(`/expenses/${small}/cancel`, { note: 'again' })).status).toBe(
      409,
    );
  });

  it('budgets and the spending report', async () => {
    const b = await accountant.put('/expenses/budgets', {
      campusId: A.campusId,
      categoryId: cat['Repairs and maintenance'],
      academicYearId: yearId,
      amount: R(50000),
    });
    expect(b.status, JSON.stringify(b.body)).toBe(200);
    const r = await accountant.get(
      `/expenses/report?campusId=${A.campusId}&from=${shift(today, -30)}&to=${today}`,
    );
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(R(8300));
    expect(r.body.budgets[0]).toMatchObject({
      category: 'Repairs and maintenance',
      budget: R(50000),
      spent: R(8000),
    });
    const csv = await accountant.get(
      `/expenses/report?campusId=${A.campusId}&from=${shift(today, -30)}&to=${today}&format=csv`,
    );
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(
      (await teacher.get(`/expenses/report?campusId=${A.campusId}&from=${today}&to=${today}`))
        .status,
    ).toBe(404);
  });

  it('the cash wallet follows collectors; handovers and deposits', async () => {
    const pay = await accountant.post('/fees/payments', {
      studentId: kid,
      mode: 'cash',
      amount: R(4500),
      idempotencyKey: `p18-${Date.now()}`,
    });
    expect(pay.status, JSON.stringify(pay.body)).toBe(201);
    // 4500 collected − 300 claim paid in cash (the cancelled 2000 no longer counts).
    const w = await accountant.get(`/cash/wallet?campusId=${A.campusId}`);
    expect(w.body.mine).toBe(R(4200));
    const tooMuch = await ownerUser().post('/cash/handovers', {
      campusId: A.campusId,
      fromUserId: accountantUser,
      amount: R(5000),
      onDate: today,
    });
    expect(tooMuch.status).toBe(409);
    const h = await ownerUser().post('/cash/handovers', {
      campusId: A.campusId,
      fromUserId: accountantUser,
      amount: R(1000),
      onDate: today,
    });
    expect(h.status, JSON.stringify(h.body)).toBe(201);
    expect((await accountant.get(`/cash/wallet?campusId=${A.campusId}`)).body.mine).toBe(R(3200));
    const bankBefore = await accountBalance('1010');
    const d = await ownerUser().post('/cash/deposits', {
      campusId: A.campusId,
      amount: R(1000),
      onDate: today,
      reference: 'SBI slip 4411',
    });
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    expect(await accountBalance('1010')).toBe(bankBefore + R(1000));
    expect(
      (
        await ownerUser().post('/cash/deposits', {
          campusId: A.campusId,
          amount: R(1),
          onDate: today,
          reference: 'x1',
        })
      ).status,
    ).toBe(409);
    const office = await ownerUser().get(`/cash/wallet?campusId=${A.campusId}`);
    expect(office.body.people.map((p: { name: string }) => p.name)).toContain('Accounts Two');
    expect((await teacher.get(`/cash/wallet?campusId=${A.campusId}`)).status).toBe(404);
    expect((await B.browser.get(`/cash/wallet?campusId=${A.campusId}`)).status).toBe(404);
  });

  it('the day book shows the day in and out', async () => {
    const d = await accountant.get(`/day-book?campusId=${A.campusId}&date=${today}`);
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    expect(d.body.totals).toMatchObject({
      income: R(4500),
      expense: R(8300),
      net: R(4500 - 8300),
      cashIn: R(4500),
      cashOut: R(300),
      deposited: R(1000),
    });
    const pdf = await accountant.get(`/day-book?campusId=${A.campusId}&date=${today}&format=pdf`);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    const x = await accountant.get(`/day-book?campusId=${A.campusId}&date=${today}&format=xlsx`);
    expect(x.status).toBe(200);
    expect((await teacher.get(`/day-book?campusId=${A.campusId}&date=${today}`)).status).toBe(404);
  });
});
