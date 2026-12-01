import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepareDatabase } from '@school-erp/db/testing';
import { todayIn } from '../src/attendance/attendance.service.js';
import { Browser, registerSchool, startApp } from './support.js';
import type { School } from './support.js';

const tokenOf = (url: string) => new URL(url).searchParams.get('token')!;
type Row = { id: string; [k: string]: unknown };
const R = (r: number) => r * 100;

/** Phase 24: transport. */
describe('Phase 24: transport (e2e)', () => {
  let app: INestApplication;
  let A: School;
  let B: School;
  const today = todayIn('Asia/Kolkata');
  const y0 =
    Number(today.slice(5, 7)) >= 4 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1;
  const n = String(Date.now()).slice(-8);
  const plus = (d: number) =>
    new Date(Date.parse(`${today}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
  let tm: Browser;
  let parent: Browser;
  let year: Row;
  const kids: string[] = [];
  let busId: string;
  let routeId: string;
  let stops: Row[];
  let nearFee: string;
  let farFee: string;

  const optionalFee = async (name: string, amount: number) => {
    const f = (
      await A.browser.post('/fees/structures', {
        campusId: A.campusId,
        academicYearId: year.id,
        name,
        kind: 'optional',
      })
    ).body;
    await A.browser.put(`/fees/structures/${f.id}/plan`, {
      installments: [{ label: 'Term 1', dueOn: plus(20), items: [{ feeHeadId: head, amount }] }],
    });
    await A.browser.post(`/fees/structures/${f.id}/status`, { status: 'published' });
    return f.id as string;
  };
  let head: string;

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
    const gradeId = (
      await A.browser.post('/classes', {
        campusId: A.campusId,
        code: '2',
        name: 'Class 2',
        stage: 'primary',
        sortOrder: 12,
      })
    ).body.id;
    const sectionId = (
      await A.browser.post('/sections', {
        academicYearId: year.id,
        gradeLevelId: gradeId,
        name: 'A',
      })
    ).body.id;
    for (const [i, first] of ['Aarav', 'Diya', 'Ishan'].entries()) {
      const st = await A.browser.post('/students', {
        firstName: first,
        lastName: 'Kumar',
        dateOfBirth: '2018-01-01',
        gender: i === 1 ? 'female' : 'male',
        sectionId,
        rollNumber: i + 1,
        admissionDate: `${y0}-04-01`,
        guardians: [
          {
            fullName: `${first} Parent`,
            phone: `6${i}${n}`,
            relationship: 'mother',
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
      password: 'aarav parent 22',
    });
    const roles = (await A.browser.get('/roles')).body as Array<{ key: string; id: string }>;
    const inv = await A.browser.post('/members/invite', {
      phone: `86${n}`,
      fullName: 'Transport Incharge',
      assignments: [
        { roleId: roles.find((r) => r.key === 'transport_manager')!.id, campusId: A.campusId },
      ],
    });
    tm = new Browser(app);
    await tm.post('/auth/invite/accept', {
      token: tokenOf(inv.body.link.url),
      password: 'transport pass 1',
    });
    head = (
      await A.browser.post('/fees/heads', { code: 'BUS', name: 'Bus fee', category: 'transport' })
    ).body.id;
    nearFee = await optionalFee('Bus up to 5 km', R(3000));
    farFee = await optionalFee('Bus over 5 km', R(4500));
  }, 180_000);

  afterAll(async () => {
    await app?.close();
  });

  it('vehicles: number format, unique, papers that are due show up', async () => {
    expect(
      (await tm.post('/transport/vehicles', { campusId: A.campusId, number: 'x', capacity: 30 }))
        .status,
    ).toBe(422);
    const v = await tm.post('/transport/vehicles', {
      campusId: A.campusId,
      number: 'rj14 pb 1234',
      capacity: 2,
      driverName: 'Ramesh Singh',
      driverPhone: '9829011111',
      insuranceUntil: plus(200),
      fitnessUntil: plus(10),
      permitUntil: plus(-3),
      pucUntil: plus(90),
    });
    expect(v.status, JSON.stringify(v.body)).toBe(201);
    busId = v.body.id;
    expect(
      (
        await tm.post('/transport/vehicles', {
          campusId: A.campusId,
          number: 'RJ14 PB 1234',
          capacity: 30,
        })
      ).status,
    ).toBe(409);
    const o = (await tm.get(`/transport/overview?campusId=${A.campusId}`)).body;
    expect(o.vehicles[0].number).toBe('RJ14 PB 1234');
    expect(o.papers.map((p: Row) => `${p.paper}:${p.expired}`).sort()).toEqual([
      'Fitness certificate:false',
      'Permit:true',
    ]);
    expect((await B.browser.get(`/transport/overview?campusId=${A.campusId}`)).status).toBe(404);
    expect((await parent.get(`/transport/overview?campusId=${A.campusId}`)).status).toBe(404);
  });

  it('routes: only fee people link a fare; stops in order', async () => {
    const body = {
      campusId: A.campusId,
      name: 'Route 1 Vaishali Nagar',
      vehicleId: busId,
      feeStructureId: nearFee,
      stops: [
        { name: 'Amrapali Circle', pickupAt: '07:05', dropAt: '14:10' },
        { name: 'Gandhi Path', pickupAt: '07:15', dropAt: '14:00', feeStructureId: farFee },
      ],
    };
    expect((await tm.post('/transport/routes', body)).status).toBe(403);
    const r = await A.browser.post('/transport/routes', body);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    routeId = r.body.id;
    expect((await A.browser.post('/transport/routes', body)).status).toBe(409);
    const list = (await tm.get(`/transport/routes?campusId=${A.campusId}`)).body.items as Row[];
    stops = list[0]!.stops as Row[];
    expect(stops.map((s) => s.name)).toEqual(['Amrapali Circle', 'Gandhi Path']);
    // The transport manager can rename a stop without touching fares.
    const upd = await tm.patch(`/transport/routes/${routeId}`, {
      name: 'Route 1 Vaishali Nagar',
      vehicleId: busId,
      feeStructureId: nearFee,
      stops: [
        {
          id: stops[0]!.id,
          name: 'Amrapali Circle (petrol pump)',
          pickupAt: '07:05',
          dropAt: '14:10',
          feeStructureId: null,
        },
        {
          id: stops[1]!.id,
          name: 'Gandhi Path',
          pickupAt: '07:15',
          dropAt: '14:00',
          feeStructureId: farFee,
        },
      ],
    });
    expect(upd.status, JSON.stringify(upd.body)).toBe(200);
  });

  it('placing a student puts them on the fare; moving changes the fare; ending takes them off', async () => {
    const a = await tm.post('/transport/assignments', {
      studentId: kids[0],
      stopId: stops[0]!.id,
      startsOn: today,
    });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(a.body.onFee).toBe(true);
    const onFee = async (feeId: string) =>
      ((await A.browser.get(`/fees/structures/${feeId}/students`)).body as Row[]).map(
        (x) => x.studentId,
      );
    expect(await onFee(nearFee)).toContain(kids[0]);
    expect(
      (
        await tm.post('/transport/assignments', {
          studentId: kids[0],
          stopId: stops[0]!.id,
          startsOn: today,
        })
      ).status,
    ).toBe(409);
    // Move to the far stop next week.
    const m = await tm.post('/transport/assignments', {
      studentId: kids[0],
      stopId: stops[1]!.id,
      startsOn: plus(7),
    });
    expect(m.body).toMatchObject({ moved: true, onFee: true });
    expect(await onFee(nearFee)).not.toContain(kids[0]);
    expect(await onFee(farFee)).toContain(kids[0]);
    // Capacity 2: a third rider is allowed but shown on the overview.
    await tm.post('/transport/assignments', {
      studentId: kids[1],
      stopId: stops[0]!.id,
      startsOn: today,
      addFee: false,
    });
    await tm.post('/transport/assignments', {
      studentId: kids[2],
      stopId: stops[0]!.id,
      startsOn: today,
    });
    const o = (await tm.get(`/transport/overview?campusId=${A.campusId}`)).body;
    expect(o.vehicles[0]).toMatchObject({ riders: 3, capacity: 2 });
    const roster = (await tm.get(`/transport/routes/${routeId}/students`)).body.items as Row[];
    expect(roster.map((r) => r.name)).toEqual(['Diya Kumar', 'Ishan Kumar', 'Aarav Kumar']);
    const csv = await tm.get(`/transport/routes/${routeId}/students/sheet?format=csv`);
    expect(csv.text).toContain('Gandhi Path');
    // A stop in use cannot be removed.
    const rm = await tm.patch(`/transport/routes/${routeId}`, {
      name: 'Route 1 Vaishali Nagar',
      vehicleId: busId,
      feeStructureId: nearFee,
      stops: [
        {
          id: stops[1]!.id,
          name: 'Gandhi Path',
          pickupAt: '07:15',
          dropAt: '14:00',
          feeStructureId: farFee,
        },
      ],
    });
    expect(rm.status).toBe(409);
    // End Ishan's place; fee goes too.
    const ishan = roster.find((r) => r.name === 'Ishan Kumar')!;
    expect(
      (await tm.post(`/transport/assignments/${ishan.id}/end`, { endsOn: plus(-1) })).status,
    ).toBe(422);
    expect(
      (await tm.post(`/transport/assignments/${ishan.id}/end`, { endsOn: today })).status,
    ).toBe(200);
    expect(
      (await tm.post(`/transport/assignments/${ishan.id}/end`, { endsOn: today })).status,
    ).toBe(409);
    expect(await onFee(nearFee)).not.toContain(kids[2]);
    // The bus cannot be retired while a route uses it.
    expect(
      (await tm.patch(`/transport/vehicles/${busId}`, { capacity: 2, status: 'retired' })).status,
    ).toBe(409);
  });

  it('parents see the bus, stop and driver; not other children', async () => {
    const c = await parent.get(`/family/children/${kids[0]}/transport`);
    expect(c.body.current).toMatchObject({
      route: 'Route 1 Vaishali Nagar',
      stop: 'Gandhi Path',
      pickupAt: '07:15',
      vehicleNumber: 'RJ14 PB 1234',
      driverPhone: '9829011111',
    });
    expect((await parent.get(`/family/children/${kids[1]}/transport`)).status).toBe(404);
    const hist = (await tm.get(`/transport/students/${kids[0]}`)).body.items as Row[];
    expect(hist).toHaveLength(2);
    expect((await B.browser.get(`/transport/students/${kids[0]}`)).status).toBe(404);
  });
});
