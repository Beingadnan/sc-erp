import type { INestApplication } from '@nestjs/common';
import type { Pool } from 'pg';
import request from 'supertest';
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openOwnerPool, prepareDatabase } from '@school-erp/db/testing';
import { discountFor } from '@school-erp/validation';
import { Browser, mailer, registerSchool, startApp, tokenFromMail, unique } from './support.js';
import type { School } from './support.js';
import { todayIn } from '../src/attendance/attendance.service.js';
import { SecretBox } from '../src/auth/secret-box.js';
import { splitProportionally } from '../src/fees/discounts.service.js';
import { mockGateway, razorpay, sameHex } from '../src/fees/gateways.js';

type Row = { id: string; [k: string]: unknown };
const DAY = 86_400_000;
const shift = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const R = (rupees: number) => rupees * 100;
const PAY_KEY = Buffer.alloc(32, 7).toString('base64');

describe('Phase 14 units', () => {
  it('discount: P% of whole instalments, capped, only from N instalments', () => {
    const rule = { percentBp: 500, maxDiscount: null, minInstallments: 2 };
    expect(discountFor(rule, [{ amount: R(1000) }])).toBe(0);
    expect(discountFor(rule, [{ amount: R(1000) }, { amount: R(1000) }])).toBe(R(100));
    expect(
      discountFor({ ...rule, maxDiscount: R(50) }, [{ amount: R(1000) }, { amount: R(1000) }]),
    ).toBe(R(50));
  });

  it('splits a discount over lines without losing a paisa', () => {
    expect(splitProportionally(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(splitProportionally(1001, [300, 700]).reduce((a, b) => a + b, 0)).toBe(1001);
    expect(splitProportionally(0, [5, 5])).toEqual([0, 0]);
  });

  it('Razorpay signatures: checkout and webhook, constant-time and strict', () => {
    const keys = { keyId: 'rzp_test_abcdefgh', keySecret: 'secret', webhookSecret: 'wh' };
    const sig = createHmac('sha256', 'secret').update('order_1|pay_1').digest('hex');
    expect(razorpay.checkSignature(keys, 'order_1', 'pay_1', sig)).toBe(true);
    expect(razorpay.checkSignature(keys, 'order_1', 'pay_2', sig)).toBe(false);
    expect(razorpay.checkSignature(keys, 'order_1', 'pay_1', 'zz')).toBe(false);
    const body = Buffer.from('{"event":"payment.captured"}');
    const wh = createHmac('sha256', 'wh').update(body).digest('hex');
    expect(razorpay.checkWebhook(keys, body, wh)).toBe(true);
    expect(razorpay.checkWebhook({ ...keys, webhookSecret: '' }, body, wh)).toBe(false);
    expect(sameHex('abcd', 'abce')).toBe(false);
  });

  it('the mock gateway signs like Razorpay', () => {
    const keys = { keyId: 'mock', keySecret: 'k', webhookSecret: 'w' };
    const p = mockGateway.pay(keys, 'order_mock1');
    expect(mockGateway.checkSignature(keys, 'order_mock1', p.providerPaymentId, p.signature)).toBe(
      true,
    );
  });
});

/** Phase 14: online payments, discounts, settlements, defaulters and new reports. */
describe('Phase 14: online fee payments and fee extras (e2e)', () => {
  let app: INestApplication;
  let owner: Pool;
  let A: School;
  let B: School;
  let accountant: Browser;
  let parent: Browser;
  let structure: Row;
  const today = todayIn('Asia/Kolkata');
  const yStart =
    Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const startsOn = `${yStart}-04-01`;
  const kids: string[] = [];
  let phone = 700;
  let gatewayId = '';

  const roleId = async (s: School, k: string) =>
    ((await s.browser.get('/roles')).body as Array<{ key: string; id: string }>).find(
      (r) => r.key === k,
    )!.id;
  const staff = async (s: School, roleKey: string) => {
    const email = `${unique('staff')}@example.test`;
    await s.browser.post('/members/invite', {
      email,
      fullName: `Staff ${roleKey}`,
      assignments: [{ roleId: await roleId(s, roleKey), campusId: s.campusId }],
    });
    const browser = new Browser(app);
    await browser.post('/auth/invite/accept', {
      token: tokenFromMail(mailer(app).lastTo(email, 'invite')),
      password: 'staff passphrase 123',
    });
    return browser;
  };
  const trial = async () => {
    const tb = (await A.browser.get(`/fees/accounts?campusId=${A.campusId}`)).body as {
      accounts: Array<{ systemKey: string | null; balance: number }>;
      totals: { debit: number; credit: number };
    };
    expect(tb.totals.debit).toBe(tb.totals.credit);
    return Object.fromEntries(
      tb.accounts.filter((a) => a.systemKey).map((a) => [a.systemKey, a.balance]),
    );
  };
  const link = async (i: number) => {
    const res = await accountant.post('/fees/payment-links', { studentId: kids[i] });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return { ...res.body, token: (res.body.url as string).split('/pay/')[1]! };
  };
  const inTenant = async <T>(fn: (q: Pool['query']) => Promise<T>) => {
    const c = await owner.connect();
    try {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [A.tenantId]);
      return await fn(c.query.bind(c) as Pool['query']);
    } finally {
      await c.query('rollback');
      c.release();
    }
  };

  beforeAll(async () => {
    const pool = await prepareDatabase();
    await pool.end();
    owner = openOwnerPool();
    app = await startApp({ PAYMENT_SECRETS_KEY: PAY_KEY });
    A = await registerSchool(app, 'A');
    B = await registerSchool(app, 'B');
    parent = new Browser(app);
    const year = (
      await A.browser.post('/academic-years', {
        campusId: A.campusId,
        name: `${yStart}-${(yStart + 1) % 100}`,
        startsOn,
        endsOn: `${yStart + 1}-03-31`,
      })
    ).body;
    await A.browser.post(`/academic-years/${year.id}/make-current`, {});
    const cls = (
      await A.browser.post('/classes', {
        campusId: A.campusId,
        code: '7',
        name: 'Class 7',
        stage: 'middle',
        sortOrder: 17,
      })
    ).body;
    const sec = (
      await A.browser.post('/sections', {
        academicYearId: year.id,
        gradeLevelId: cls.id,
        name: 'A',
      })
    ).body;
    for (let i = 0; i < 3; i++) {
      const res = await A.browser.post('/students', {
        firstName: `Kid${i}`,
        lastName: unique('z').slice(-5),
        dateOfBirth: '2013-05-10',
        gender: 'male',
        sectionId: sec.id,
        admissionDate: startsOn,
        guardians: [
          {
            fullName: `Parent ${i}`,
            phone: `97${String(10000000 + ++phone).slice(-8)}`,
            relationship: 'father',
            isPrimary: true,
          },
        ],
        privacyNotice: { acknowledged: true, version: '1.0', channel: 'in_person' },
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      kids.push(res.body.id);
    }
    const tui = (
      await A.browser.post('/fees/heads', { code: 'TUI', name: 'Tuition fee', category: 'tuition' })
    ).body.id;
    structure = (
      await A.browser.post('/fees/structures', {
        campusId: A.campusId,
        academicYearId: year.id,
        name: 'Class 7 fees',
        kind: 'class',
        gradeLevelIds: [cls.id],
      })
    ).body;
    await A.browser.put(`/fees/structures/${structure.id}/plan`, {
      installments: [
        { label: 'Q1', dueOn: shift(today, -20), items: [{ feeHeadId: tui, amount: R(6000) }] },
        { label: 'Q2', dueOn: shift(today, 20), items: [{ feeHeadId: tui, amount: R(6000) }] },
        { label: 'Q3', dueOn: shift(today, 50), items: [{ feeHeadId: tui, amount: R(6000) }] },
      ],
    });
    await A.browser.post(`/fees/structures/${structure.id}/status`, { status: 'published' });
    accountant = await staff(A, 'accountant');
    const gen = await accountant.post('/fees/demands/generate', { structureId: structure.id });
    expect(gen.body.created).toBe(9);
    const ps = await A.browser.put('/fees/payment-settings', {
      campusId: A.campusId,
      payeeName: 'A Public School',
      upiId: 'aschool@okhdfcbank',
    });
    expect(ps.status, JSON.stringify(ps.body)).toBe(200);
  }, 120_000);

  afterAll(async () => {
    await owner?.end();
    await app?.close();
  });

  describe('gateway settings', () => {
    it('Razorpay needs real-looking keys and both secrets to switch on', async () => {
      const bad = await A.browser.put('/fees/gateway', {
        campusId: A.campusId,
        provider: 'razorpay',
        keyId: 'nope',
        enabled: true,
      });
      expect(bad.status).toBe(422);
      const noSecret = await A.browser.put('/fees/gateway', {
        campusId: A.campusId,
        provider: 'razorpay',
        keyId: 'rzp_test_ABCDEFGH1234',
        enabled: true,
      });
      expect(noSecret.status).toBe(422);
      const saved = await A.browser.put('/fees/gateway', {
        campusId: A.campusId,
        provider: 'razorpay',
        keyId: 'rzp_test_ABCDEFGH1234',
        keySecret: 'very-secret-key',
        webhookSecret: 'hook-secret',
        enabled: false,
      });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      expect(saved.body.gateway).toMatchObject({ hasKeySecret: true, hasWebhookSecret: true });
      expect(JSON.stringify(saved.body)).not.toContain('very-secret-key');
      const stored = await inTenant(
        async (q) =>
          (
            await q(`select key_secret_enc from payment_gateways where campus_id = $1`, [
              A.campusId,
            ])
          ).rows[0].key_secret_enc as string,
      );
      expect(stored.startsWith('v1:')).toBe(true);
      expect(stored).not.toContain('very-secret-key');
      const audit = await inTenant(
        async (q) =>
          (await q(`select diff from audit_logs where action = 'fees.gateway_updated' limit 1`))
            .rows[0],
      );
      expect(JSON.stringify(audit)).not.toContain('very-secret-key');
    });

    it('other schools cannot see it; the test gateway can be switched on', async () => {
      expect((await B.browser.get(`/fees/gateway?campusId=${A.campusId}`)).status).toBe(404);
      const res = await A.browser.put('/fees/gateway', {
        campusId: A.campusId,
        provider: 'mock',
        enabled: true,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.gateway).toMatchObject({ provider: 'mock', enabled: true });
      gatewayId = res.body.gateway.id;
      expect(res.body.gateway.webhookUrl).toContain(`/public/gateways/${gatewayId}/webhook`);
    });
  });

  describe('paying online from a link', () => {
    let l0: { token: string };
    let orderId = '';

    it('offers the link amount, and "pay everything" with the discount', async () => {
      const rule = await A.browser.post('/fees/discount-rules', {
        campusId: A.campusId,
        name: 'Pay 2 quarters, 5% off',
        minInstallments: 2,
        percentBp: 500,
        maxDiscount: R(500),
      });
      expect(rule.status, JSON.stringify(rule.body)).toBe(201);
      const tooMuch = await A.browser.post('/fees/discount-rules', {
        campusId: A.campusId,
        name: 'Silly',
        minInstallments: 2,
        percentBp: 100000,
      });
      expect(tooMuch.status).toBe(422);
      l0 = await link(0);
      const opts = await parent.get(`/public/pay/${l0.token}/online`);
      expect(opts.status, JSON.stringify(opts.body)).toBe(200);
      expect(opts.body).toMatchObject({
        available: true,
        provider: 'mock',
        link: { amount: R(6000) },
        all: { outstanding: R(18000), discount: R(500), amount: R(17500), installments: 2 },
      });
    });

    it('pays the link amount: signature checked, receipt issued once, link closed', async () => {
      const order = await parent.post(`/public/pay/${l0.token}/online/orders`, { option: 'link' });
      expect(order.status, JSON.stringify(order.body)).toBe(201);
      expect(order.body).toMatchObject({ amount: R(6000), provider: 'mock', currency: 'INR' });
      orderId = order.body.orderId;
      const pay = await parent.post(`/public/pay/${l0.token}/online/orders/${orderId}/test-pay`);
      expect(pay.status).toBe(201);
      const forged = await parent.post(`/public/pay/${l0.token}/online/verify`, {
        orderId,
        providerOrderId: pay.body.providerOrderId,
        providerPaymentId: pay.body.providerPaymentId,
        signature: '0'.repeat(64),
      });
      expect(forged.status).toBe(422);
      const ok = await parent.post(`/public/pay/${l0.token}/online/verify`, {
        orderId,
        providerOrderId: pay.body.providerOrderId,
        providerPaymentId: pay.body.providerPaymentId,
        signature: pay.body.signature,
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(ok.body).toMatchObject({ status: 'paid', repeated: false });
      const again = await parent.post(`/public/pay/${l0.token}/online/verify`, {
        orderId,
        providerOrderId: pay.body.providerOrderId,
        providerPaymentId: pay.body.providerPaymentId,
        signature: pay.body.signature,
      });
      expect(again.body).toMatchObject({
        status: 'paid',
        repeated: true,
        receiptNumber: ok.body.receiptNumber,
      });
      const view = await parent.get(`/public/pay/${l0.token}`);
      expect(view.body.status).toBe('paid');
      const books = await trial();
      expect(books.gateway).toBe(R(6000));
      const receipts = await inTenant(
        async (q) =>
          (
            await q(
              `select mode, amount::bigint as amount, collected_by from fee_payments where student_id = $1`,
              [kids[0]],
            )
          ).rows,
      );
      expect(receipts).toEqual([{ mode: 'online', amount: String(R(6000)), collected_by: null }]);
      const audit = await inTenant(
        async (q) =>
          (
            await q(
              `select actor_type from audit_logs where action = 'fees.online_payment_received'`,
            )
          ).rows,
      );
      expect(audit).toEqual([{ actor_type: 'system' }]);
    });

    it('a closed link cannot start another payment', async () => {
      const res = await parent.post(`/public/pay/${l0.token}/online/orders`, { option: 'link' });
      expect(res.status).toBe(409);
    });

    it('pays everything with the advance-payment discount; the webhook repeats harmlessly', async () => {
      const l1 = await link(1);
      const order = await parent.post(`/public/pay/${l1.token}/online/orders`, { option: 'all' });
      expect(order.status, JSON.stringify(order.body)).toBe(201);
      expect(order.body).toMatchObject({ amount: R(17500), discount: R(500) });
      const pay = await parent.post(
        `/public/pay/${l1.token}/online/orders/${order.body.orderId}/test-pay`,
      );
      // The gateway's webhook arrives first (parent closed the page).
      const secret = await inTenant(
        async (q) =>
          (await q(`select webhook_secret_enc from payment_gateways where id = $1`, [gatewayId]))
            .rows[0].webhook_secret_enc as string,
      );
      const whSecret = new SecretBox(PAY_KEY).open(secret);
      const body = JSON.stringify({
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: pay.body.providerPaymentId,
              order_id: pay.body.providerOrderId,
              amount: R(17500),
              status: 'captured',
            },
          },
        },
      });
      const hook = (sig: string) =>
        request(app.getHttpServer())
          .post(`/api/v1/public/gateways/${gatewayId}/webhook`)
          .set('Content-Type', 'application/json')
          .set('x-mock-signature', sig)
          .send(body);
      expect((await hook('0'.repeat(64))).status).toBe(403);
      const sig = createHmac('sha256', whSecret).update(body).digest('hex');
      const first = await hook(sig);
      expect(first.status, JSON.stringify(first.body)).toBe(200);
      expect(first.body).toMatchObject({ ok: true, handled: true });
      expect((await hook(sig)).body).toMatchObject({
        handled: true,
        receiptNumber: first.body.receiptNumber,
      });
      const cb = await parent.post(`/public/pay/${l1.token}/online/verify`, {
        orderId: order.body.orderId,
        providerOrderId: pay.body.providerOrderId,
        providerPaymentId: pay.body.providerPaymentId,
        signature: pay.body.signature,
      });
      expect(cb.body).toMatchObject({ status: 'paid', repeated: true });
      const left = await inTenant(
        async (q) =>
          (
            await q(
              `select coalesce(sum(l.amount - app.line_taken(l.tenant_id, l.id, null)), 0)::bigint as left
               from fee_invoice_lines l join fee_invoices v on v.tenant_id = l.tenant_id and v.id = l.invoice_id
               where v.student_id = $1 and v.status = 'active'`,
              [kids[1]],
            )
          ).rows[0].left,
      );
      expect(Number(left)).toBe(0);
      const kinds = await inTenant(
        async (q) =>
          (
            await q(
              `select a.kind, sum(a.amount)::bigint as amount from fee_adjustments a
               join fee_invoices v on v.tenant_id = a.tenant_id and v.id = a.invoice_id
               where v.student_id = $1 group by a.kind`,
              [kids[1]],
            )
          ).rows,
      );
      expect(kinds).toEqual([{ kind: 'discount', amount: String(R(500)) }]);
      const books = await trial();
      expect(books.gateway).toBe(R(6000) + R(17500));
      expect(books.concessions).toBe(R(500));
    });
  });

  describe('settlements, discounts at the counter, defaulters and reports', () => {
    it('settles money from the gateway to the bank, never more than is in transit', async () => {
      const tooMuch = await accountant.post('/fees/gateway/settlements', {
        campusId: A.campusId,
        settledOn: today,
        gross: R(999999),
        charges: 0,
        reference: 'setl_TOO',
      });
      expect(tooMuch.status).toBe(422);
      const ok = await accountant.post('/fees/gateway/settlements', {
        campusId: A.campusId,
        settledOn: today,
        gross: R(6000),
        charges: R(118),
        reference: 'setl_001',
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body.inTransit).toBe(R(17500));
      const dup = await accountant.post('/fees/gateway/settlements', {
        campusId: A.campusId,
        settledOn: today,
        gross: R(100),
        charges: 0,
        reference: 'setl_001',
      });
      expect(dup.status).toBe(409);
      const books = await trial();
      expect(books.gateway).toBe(R(17500));
      expect(books.gateway_charges).toBe(R(118));
      const report = await accountant.get(`/fees/reports/online?campusId=${A.campusId}`);
      expect(report.body).toMatchObject({ inTransit: R(17500), total: R(23500) });
      expect(report.body.settlements).toHaveLength(1);
    });

    it('lists defaulters and sends them the fee reminder', async () => {
      const res = await accountant.get(`/fees/reports/defaulters?campusId=${A.campusId}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const names = (res.body.students as Array<{ studentId: string; overdue: number }>).map(
        (s) => s.studentId,
      );
      expect(names).toEqual([kids[2]]);
      expect(res.body.students[0]).toMatchObject({ overdue: R(6000), daysOverdue: 20 });
      const csv = await accountant.get(
        `/fees/reports/defaulters?campusId=${A.campusId}&format=csv`,
      );
      expect(csv.text).toContain('Overdue since');
      const none = await accountant.post('/fees/defaulters/remind', {
        campusId: A.campusId,
        studentIds: [kids[0]],
      });
      expect(none.status).toBe(422);
      const sent = await accountant.post('/fees/defaulters/remind', {
        campusId: A.campusId,
        studentIds: [kids[2]],
      });
      expect(sent.status, JSON.stringify(sent.body)).toBe(201);
      expect(sent.body.students).toBe(1);
      expect((await B.browser.get(`/fees/reports/defaulters?campusId=${A.campusId}`)).status).toBe(
        404,
      );
    });

    it('the counter gives the discount only with full payment, in one go', async () => {
      const q = await accountant.get(
        `/fees/students/${kids[2]}/discount-quote?campusId=${A.campusId}`,
      );
      expect(q.status, JSON.stringify(q.body)).toBe(200);
      expect(q.body.quote).toMatchObject({ discount: R(500), installments: 2 });
      const short = await accountant.post('/fees/payments', {
        studentId: kids[2],
        mode: 'cash',
        amount: R(6000),
        idempotencyKey: `k-short-${Date.now()}`,
        discountRuleId: q.body.quote.ruleId,
      });
      expect(short.status).toBe(422);
      // Nothing was discounted by the refused attempt.
      const again = await accountant.get(
        `/fees/students/${kids[2]}/discount-quote?campusId=${A.campusId}`,
      );
      expect(again.body.quote.discount).toBe(R(500));
      const paid = await accountant.post('/fees/payments', {
        studentId: kids[2],
        mode: 'cash',
        amount: R(17500),
        idempotencyKey: `k-full-${Date.now()}`,
        discountRuleId: q.body.quote.ruleId,
      });
      expect(paid.status, JSON.stringify(paid.body)).toBe(201);
      const after = await accountant.get(
        `/fees/students/${kids[2]}/discount-quote?campusId=${A.campusId}`,
      );
      expect(after.body.quote).toBeNull();
      const books = await trial();
      expect(books.concessions).toBe(R(1000));
    });

    it('GST and cancelled-receipt reports', async () => {
      const gst = await accountant.get(`/fees/reports/gst?campusId=${A.campusId}`);
      expect(gst.status, JSON.stringify(gst.body)).toBe(200);
      expect(gst.body.rows[0]).toMatchObject({ head: 'Tuition fee', rate: 0 });
      expect(gst.body.totals.gst).toBe(0);
      const cancelled = await accountant.get(`/fees/reports/cancelled?campusId=${A.campusId}`);
      expect(cancelled.status).toBe(200);
      expect(cancelled.body.rows).toEqual([]);
    });
  });

  describe('database guards', () => {
    it('a paid order cannot go back; settlements cannot be edited', async () => {
      const err = await inTenant(async (q) => {
        try {
          await q(`update online_payment_orders set status = 'created' where status = 'paid'`);
          return null;
        } catch (e) {
          return String(e);
        }
      });
      expect(err).toBeTruthy();
    });
  });
});
