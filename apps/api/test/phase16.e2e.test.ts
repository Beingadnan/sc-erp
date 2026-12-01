import { deflateSync } from 'node:zlib';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openOwnerPool, prepareDatabase } from '@school-erp/db/testing';
import { financialYearOf } from '@school-erp/validation';
import { todayIn } from '../src/attendance/attendance.service.js';
import { Browser, registerSchool, startApp } from './support.js';
import type { School } from './support.js';

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;
const R = (rupees: number) => rupees * 100;
const shift = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** A real 2×2 PNG, so the PDF code actually embeds it. */
const png = () => {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.from([0, 200, 30, 30, 30, 30, 200, 0, 30, 200, 30, 200, 200, 200]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};
const WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.alloc(4),
  Buffer.from('WEBPVP8 '),
  Buffer.alloc(20),
]);

/** Phase 16: document theme, certificates, ID cards, public verification. */
describe('Phase 16: documents, certificates and ID cards (e2e)', () => {
  let app: INestApplication;
  let A: School;
  let B: School;
  const today = todayIn('Asia/Kolkata');
  const fy = financialYearOf(today);
  const y0 = Number(fy.slice(0, 4));
  const n = String(Date.now()).slice(-8);
  let yearId: string;
  let sec: string;
  const kids: string[] = [];
  let teacher: Browser;
  let accountant: Browser;
  const anon = () => new Browser(app);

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
    const cls = (
      await A.browser.post('/classes', {
        campusId: A.campusId,
        code: '6',
        name: 'Class 6',
        stage: 'middle',
        sortOrder: 16,
      })
    ).body;
    sec = (
      await A.browser.post('/sections', { academicYearId: yearId, gradeLevelId: cls.id, name: 'A' })
    ).body.id;
    for (const [i, [first, gender]] of (
      [
        ['Meera', 'female'],
        ['Rohan', 'male'],
      ] as const
    ).entries()) {
      const st = await A.browser.post('/students', {
        firstName: first,
        lastName: 'Sharma',
        dateOfBirth: '2014-08-15',
        gender,
        sectionId: sec,
        rollNumber: i + 1,
        admissionDate: `${y0}-04-01`,
        bloodGroup: 'B+',
        guardians: [
          {
            fullName: 'Rakesh Sharma',
            phone: `95${i}${n.slice(1)}`,
            relationship: 'father',
            isPrimary: true,
          },
        ],
        privacyNotice: { acknowledged: true, version: '1.0', channel: 'in_person' },
      });
      expect(st.status, JSON.stringify(st.body)).toBe(201);
      kids.push(st.body.id);
    }
    teacher = await member(`86${n}`, 'Teacher One', 'teacher');
    accountant = await member(`87${n}`, 'Accounts One', 'accountant');
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  describe('document theme', () => {
    it('is plain until set; only school admins can change it', async () => {
      const r = await A.browser.get(`/document-theme?campusId=${A.campusId}`);
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ accent: '#1f3a8a', logoUrl: null });
      expect((await teacher.get(`/document-theme?campusId=${A.campusId}`)).status).toBe(403);
      expect((await B.browser.get(`/document-theme?campusId=${A.campusId}`)).status).toBe(404);
      const bad = await A.browser.put(`/document-theme?campusId=${A.campusId}`, {
        accent: 'red',
      });
      expect(bad.status).toBe(422);
      const ok = await A.browser.put(`/document-theme?campusId=${A.campusId}`, {
        accent: '#9A3412',
        headerLine: 'Affiliated to CBSE, New Delhi. Affiliation No. 1730123',
        footerText: 'Station Road, Jaipur. Phone 0141-2222222',
        principalName: 'Dr. Sunita Verma',
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect((await A.browser.get(`/document-theme?campusId=${A.campusId}`)).body.accent).toBe(
        '#9a3412',
      );
    });

    it('takes a PNG logo and signature, and refuses other images', async () => {
      const webp = await A.browser.upload(
        `/document-theme/logo?campusId=${A.campusId}`,
        {},
        { name: 'logo.webp', bytes: WEBP },
      );
      expect(webp.status).toBe(422);
      const bad = await A.browser.upload(
        `/document-theme/stamp?campusId=${A.campusId}`,
        {},
        { name: 'logo.png', bytes: png() },
      );
      expect(bad.status).toBe(422);
      for (const which of ['logo', 'signature']) {
        const r = await A.browser.upload(
          `/document-theme/${which}?campusId=${A.campusId}`,
          {},
          { name: `${which}.png`, bytes: png() },
        );
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      }
      const t = await A.browser.get(`/document-theme?campusId=${A.campusId}`);
      expect(t.body.logoUrl).toBeTruthy();
      expect(t.body.signatureUrl).toBeTruthy();
      // Replacing the signature keeps working; removing it clears it.
      expect(
        (await A.browser.delete(`/document-theme/signature?campusId=${A.campusId}`)).status,
      ).toBe(200);
      expect(
        (await A.browser.get(`/document-theme?campusId=${A.campusId}`)).body.signatureUrl,
      ).toBeNull();
      await A.browser.upload(
        `/document-theme/signature?campusId=${A.campusId}`,
        {},
        { name: 'sig.png', bytes: png() },
      );
    });
  });

  describe('certificates', () => {
    let bonafide: { id: string; serialNo: string };

    it('numbers certificates per kind and year', async () => {
      const r1 = await A.browser.post('/certificates', {
        studentId: kids[0],
        kind: 'bonafide',
        purpose: 'opening a bank account',
      });
      expect(r1.status, JSON.stringify(r1.body)).toBe(201);
      expect(r1.body.serialNo).toBe(`BON/${fy}/0001`);
      bonafide = r1.body;
      const r2 = await A.browser.post('/certificates', { studentId: kids[1], kind: 'bonafide' });
      expect(r2.body.serialNo).toBe(`BON/${fy}/0002`);
      const ch = await A.browser.post('/certificates', {
        studentId: kids[0],
        kind: 'character',
        conduct: 'very_good',
      });
      expect(ch.body.serialNo).toBe(`CHR/${fy}/0001`);
    });

    it('prints the certificate with the theme', async () => {
      const pdf = await A.browser.get(`/certificates/${bonafide.id}/pdf`);
      expect(pdf.status).toBe(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect(pdf.headers['content-disposition']).toContain(`BON-${fy}-0001.pdf`);
    });

    it('keeps teachers and other schools out', async () => {
      expect(
        (await teacher.post('/certificates', { studentId: kids[0], kind: 'bonafide' })).status,
      ).toBe(404);
      expect(
        (await B.browser.post('/certificates', { studentId: kids[0], kind: 'bonafide' })).status,
      ).toBe(404);
      expect((await B.browser.get(`/certificates/${bonafide.id}/pdf`)).status).toBe(404);
      expect((await B.browser.get(`/certificates?campusId=${A.campusId}`)).status).toBe(404);
    });

    it('fee certificates need fees received in that year and the fees permission', async () => {
      const none = await accountant.post('/certificates', {
        studentId: kids[0],
        kind: 'fee',
        financialYear: fy,
      });
      expect(none.status).toBe(409);
      expect(
        (await A.browser.post('/certificates', { studentId: kids[0], kind: 'fee' })).status,
      ).toBe(422);
      // Owner has no fees.collect: the fee certificate is an accounts job.
      expect(
        (
          await A.browser.post('/certificates', {
            studentId: kids[0],
            kind: 'fee',
            financialYear: fy,
          })
        ).status,
      ).toBe(404);

      const tui = (
        await A.browser.post('/fees/heads', {
          code: 'TUI',
          name: 'Tuition fee',
          category: 'tuition',
        })
      ).body.id;
      const structure = (
        await A.browser.post('/fees/structures', {
          campusId: A.campusId,
          academicYearId: yearId,
          name: 'Class 6 fees',
          kind: 'class',
          gradeLevelIds: [
            (await A.browser.get(`/sections?academicYearId=${yearId}`)).body[0].gradeLevelId,
          ],
        })
      ).body;
      await A.browser.put(`/fees/structures/${structure.id}/plan`, {
        installments: [
          { label: 'Q1', dueOn: shift(today, -5), items: [{ feeHeadId: tui, amount: R(4500) }] },
        ],
      });
      await A.browser.post(`/fees/structures/${structure.id}/status`, { status: 'published' });
      await A.browser.post('/fees/demands/generate', { structureId: structure.id });
      const paid = await accountant.post('/fees/payments', {
        studentId: kids[0],
        mode: 'cash',
        amount: R(4500),
        idempotencyKey: `p16-${Date.now()}`,
      });
      expect(paid.status, JSON.stringify(paid.body)).toBe(201);

      const fee = await accountant.post('/certificates', {
        studentId: kids[0],
        kind: 'fee',
        financialYear: fy,
      });
      expect(fee.status, JSON.stringify(fee.body)).toBe(201);
      expect(fee.body.serialNo).toBe(`FEE/${fy}/0001`);
      const list = await accountant.get(`/certificates?campusId=${A.campusId}&kind=fee`);
      expect(list.body.kinds).toContain('fee');
      expect(list.body.canIssue).toEqual(['fee']);
      expect(list.body.items).toHaveLength(1);
      expect((await accountant.get(`/certificates/${fee.body.id}/pdf`)).status).toBe(200);
      // A receipt now prints with the school's logo and colours.
      const receipt = await accountant.get(`/fees/payments/${paid.body.id}/receipt.pdf`);
      expect(receipt.status).toBe(200);
    });

    it('can be checked publicly and cancelled', async () => {
      const list = await A.browser.get(`/certificates?campusId=${A.campusId}&kind=bonafide`);
      expect(list.body.items).toHaveLength(2);
      const tok = await tokenFor(bonafide.id);
      const v = await anon().get(`/public/verify/${tok}`);
      expect(v.status).toBe(200);
      expect(v.body).toMatchObject({
        type: 'certificate',
        valid: true,
        name: 'Meera Sharma',
        number: bonafide.serialNo,
      });
      expect((await anon().get('/public/verify/not-a-token')).status).toBe(404);
      expect((await anon().get('/public/verify/AAAAAAAAAAAAAAAAAAAAAA')).status).toBe(404);
      const c = await A.browser.post(`/certificates/${bonafide.id}/cancel`, {
        reason: 'Issued with the wrong purpose',
      });
      expect(c.status).toBe(200);
      expect(
        (await A.browser.post(`/certificates/${bonafide.id}/cancel`, { reason: 'again' })).status,
      ).toBe(409);
      const v2 = await anon().get(`/public/verify/${tok}`);
      expect(v2.body.valid).toBe(false);
      expect(v2.body.reason).toMatch(/cancelled/);
    });
  });

  describe('ID cards', () => {
    let first: Array<{ cardId: string; verifyUrl: string; name: string }>;

    it('issues cards for a class and reuses them on reprint', async () => {
      const past = await A.browser.post('/id-cards/print', {
        campusId: A.campusId,
        holderKind: 'student',
        sectionId: sec,
        validUntil: shift(today, -1),
      });
      expect(past.status).toBe(422);
      const r = await A.browser.post('/id-cards/print', {
        campusId: A.campusId,
        holderKind: 'student',
        sectionId: sec,
        validUntil: `${y0 + 1}-03-31`,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      first = r.body.cards;
      expect(first).toHaveLength(2);
      expect(r.body.theme.accent).toBe('#9a3412');
      expect(r.body.cards[0]).toMatchObject({ name: 'Meera Sharma', bloodGroup: 'B+' });
      const again = await A.browser.post('/id-cards/print', {
        campusId: A.campusId,
        holderKind: 'student',
        studentIds: [kids[0]],
        validUntil: `${y0 + 1}-03-31`,
      });
      expect(again.body.cards[0].verifyUrl).toBe(first[0]!.verifyUrl);
      expect(
        (
          await teacher.post('/id-cards/print', {
            campusId: A.campusId,
            holderKind: 'student',
            sectionId: sec,
            validUntil: `${y0 + 1}-03-31`,
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await B.browser.post('/id-cards/print', {
            campusId: A.campusId,
            holderKind: 'student',
            sectionId: sec,
            validUntil: `${y0 + 1}-03-31`,
          })
        ).status,
      ).toBe(404);
    });

    it('prints staff cards', async () => {
      const r = await A.browser.post('/id-cards/print', {
        campusId: A.campusId,
        holderKind: 'staff',
        validUntil: `${y0 + 1}-03-31`,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const names = (r.body.cards as Array<{ name: string }>).map((c) => c.name);
      expect(names).toEqual(expect.arrayContaining(['Teacher One', 'Accounts One']));
    });

    it('the QR check shows the card is valid until it is cancelled', async () => {
      const tok = first[0]!.verifyUrl.split('/').pop()!;
      const v = await anon().get(`/public/verify/${tok}`);
      expect(v.body).toMatchObject({ type: 'id_card', valid: true, name: 'Meera Sharma' });
      expect((await A.browser.post(`/id-cards/${first[0]!.cardId}/revoke`, {})).status).toBe(200);
      const v2 = await anon().get(`/public/verify/${tok}`);
      expect(v2.body.valid).toBe(false);
      const reg = await A.browser.get(`/id-cards?campusId=${A.campusId}&holderKind=student`);
      expect(reg.body.items).toHaveLength(2);
      // Printing again gives a new card with a new code.
      const fresh = await A.browser.post('/id-cards/print', {
        campusId: A.campusId,
        holderKind: 'student',
        studentIds: [kids[0]],
        validUntil: `${y0 + 1}-03-31`,
      });
      expect(fresh.body.cards[0].verifyUrl).not.toBe(first[0]!.verifyUrl);
      expect((await B.browser.post(`/id-cards/${first[1]!.cardId}/revoke`, {})).status).toBe(404);
    });
  });

  it('report cards and TCs still print with the theme', async () => {
    const exam = await A.browser.post('/exams', { campusId: A.campusId, name: 'Unit Test 1' });
    expect(exam.status).toBe(201);
    const sub = (await A.browser.post('/subjects', { code: 'ENG', name: 'English' })).body.id;
    const gl = (await A.browser.get(`/sections?academicYearId=${yearId}`)).body[0].gradeLevelId;
    await A.browser.put(`/classes/${gl}/subjects`, { subjects: [{ subjectId: sub }] });
    await A.browser.put(`/exams/${exam.body.id}/papers`, {
      gradeLevelId: gl,
      papers: [{ subjectId: sub, maxMarks: 25, passMarks: 9 }],
    });
    const card = await A.browser.get(`/exams/${exam.body.id}/students/${kids[1]}/report-card.pdf`);
    expect(card.status).toBe(200);
  });

  /** The verify token is only on the printed paper; the test reads it from the database. */
  const tokenFor = async (certificateId: string) => {
    const owner = openOwnerPool();
    const c = await owner.connect();
    try {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [A.tenantId]);
      const r = await c.query<{ t: string }>(
        'select verify_token as t from certificates where id = $1',
        [certificateId],
      );
      return r.rows[0]!.t;
    } finally {
      await c.query('rollback');
      c.release();
      await owner.end();
    }
  };
});
