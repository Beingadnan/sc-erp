import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, newId, notFound } from '@school-erp/shared';
import type {
  RouteInput,
  RouteUpdate,
  TransportAssignInput,
  VehicleInput,
  VehicleUpdate,
} from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { assertCampus } from '../academic/campus-check.js';
import { PortalService } from '../portal/portal.service.js';
import { todayIn } from '../attendance/attendance.service.js';
import type { Table } from '../common/tabular.js';
import { pgErrorOf } from '../common/pg-errors.js';

const P = 'transport.manage';
const tv = schema.transportVehicles;
const tr = schema.transportRoutes;
const ts = schema.transportStops;
const ta = schema.transportAssignments;
const fa = schema.feeAssignments;
type Rows = Array<Record<string, unknown>>;

const dayBefore = (d: string) =>
  new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const pgUnique = (e: unknown, name: string) => {
  const p = pgErrorOf(e);
  return p?.code === '23505' && p.constraint === name;
};

/**
 * School transport: vehicles and their papers, routes with ordered stops and times, and which
 * student rides which route. A student's place is ended, never deleted. A route or stop can carry
 * an optional fee structure; placing a student can put them on that fee, and ending can take them off
 * (future bills only — bills already raised stay).
 */
@Injectable()
export class TransportService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    private readonly audit: AuditService,
    private readonly portal: PortalService,
  ) {}

  private async today(tx: Transaction, campusId: string) {
    const [c] = (await tx.execute(sql`select timezone from campuses where id = ${campusId}`))
      .rows as Array<{
      timezone: string;
    }>;
    return todayIn(c?.timezone ?? 'Asia/Kolkata');
  }

  /* ------------------------------------------- overview ------------------------------------------- */

  overview(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, P);
        const today = await this.today(tx, campusId);
        const vehicles = (
          await tx.execute(sql`
            select v.id, v.number, v.kind, v.capacity, v.driver_name as "driverName", v.driver_phone as "driverPhone",
              v.attendant_name as "attendantName", v.attendant_phone as "attendantPhone",
              v.insurance_until::text as "insuranceUntil", v.fitness_until::text as "fitnessUntil",
              v.permit_until::text as "permitUntil", v.puc_until::text as "pucUntil", v.status,
              (select string_agg(r.name, ', ' order by r.name) from transport_routes r
                 where r.vehicle_id = v.id and r.status = 'active') as routes,
              (select count(*)::int from transport_assignments a join transport_routes r on r.tenant_id = a.tenant_id and r.id = a.route_id
                 where r.vehicle_id = v.id and r.status = 'active' and a.ends_on is null) as riders
            from transport_vehicles v where v.campus_id = ${campusId}
            order by v.status, v.number`)
        ).rows as Rows;
        const soon = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86_400_000)
          .toISOString()
          .slice(0, 10);
        const papers: Array<{
          vehicle: string;
          paper: string;
          until: string | null;
          expired: boolean;
        }> = [];
        for (const v of vehicles) {
          if (v.status !== 'active') continue;
          for (const [k, label] of [
            ['insuranceUntil', 'Insurance'],
            ['fitnessUntil', 'Fitness certificate'],
            ['permitUntil', 'Permit'],
            ['pucUntil', 'Pollution (PUC)'],
          ] as const) {
            const until = v[k] as string | null;
            if (!until || until <= soon)
              papers.push({
                vehicle: v.number as string,
                paper: label,
                until,
                expired: !!until && until < today,
              });
          }
        }
        const [counts] = (
          await tx.execute(sql`
            select (select count(*)::int from transport_routes where campus_id = ${campusId} and status = 'active') as routes,
              (select count(*)::int from transport_assignments a join transport_routes r on r.tenant_id = a.tenant_id and r.id = a.route_id
                 where r.campus_id = ${campusId} and a.ends_on is null) as riders`)
        ).rows as Array<{ routes: number; riders: number }>;
        return { today, vehicles, papers, ...counts };
      },
      { readOnly: true },
    );
  }

  /* ------------------------------------------- vehicles ------------------------------------------- */

  addVehicle(access: TenantAccess, input: VehicleInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, P);
      const id = newId();
      try {
        await tx.insert(tv).values({ id, tenantId: access.tenantId, ...input });
      } catch (e) {
        if (pgUnique(e, 'transport_vehicles_number_uq'))
          throw new AppError('CONFLICT', 'A vehicle with this number is already added');
        throw e;
      }
      return { id };
    });
  }

  updateVehicle(access: TenantAccess, id: string, input: VehicleUpdate) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [v] = await tx.select().from(tv).where(eq(tv.id, id));
      if (!v || !access.has(P, v.campusId)) throw notFound('Vehicle');
      if (input.status === 'retired' && v.status === 'active') {
        const [busy] = await tx
          .select({ name: tr.name })
          .from(tr)
          .where(and(eq(tr.vehicleId, id), eq(tr.status, 'active')));
        if (busy)
          throw new AppError(
            'CONFLICT',
            `${busy.name} still uses this vehicle; change the route first`,
          );
      }
      await tx
        .update(tv)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(tv.id, id));
      return { id };
    });
  }

  /* -------------------------------------------- routes -------------------------------------------- */

  /** A fare structure must be an optional fee of this campus, not archived, set by someone who configures fees. */
  private async checkFee(
    tx: Transaction,
    access: TenantAccess,
    campusId: string,
    id: string | null,
  ) {
    if (!id) return;
    if (!access.has('fees.configure', campusId))
      throw new AppError('FORBIDDEN', 'Only someone who sets up fees can link a transport fee');
    const [s] = await tx.select().from(schema.feeStructures).where(eq(schema.feeStructures.id, id));
    if (!s || s.campusId !== campusId) throw notFound('Fee structure');
    if (s.kind !== 'optional')
      throw new AppError(
        'VALIDATION_FAILED',
        'Use an optional fee (one students are put on), not a class fee',
      );
    if (s.status === 'archived') throw new AppError('CONFLICT', 'That fee structure is archived');
  }

  private async checkVehicle(tx: Transaction, campusId: string, id: string | null) {
    if (!id) return;
    const [v] = await tx.select().from(tv).where(eq(tv.id, id));
    if (!v || v.campusId !== campusId) throw notFound('Vehicle');
    if (v.status !== 'active') throw new AppError('CONFLICT', 'That vehicle is retired');
  }

  routes(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, P);
        const items = (
          await tx.execute(sql`
            select r.id, r.name, r.status, r.vehicle_id as "vehicleId", v.number as "vehicleNumber", v.capacity,
              v.driver_name as "driverName", v.driver_phone as "driverPhone",
              r.fee_structure_id as "feeStructureId", fs.name as "feeName",
              coalesce((select json_agg(json_build_object('id', s.id, 'seq', s.seq, 'name', s.name,
                  'pickupAt', to_char(s.pickup_at, 'HH24:MI'), 'dropAt', to_char(s.drop_at, 'HH24:MI'),
                  'feeStructureId', s.fee_structure_id,
                  'riders', (select count(*) from transport_assignments a where a.stop_id = s.id and a.ends_on is null))
                order by s.seq) from transport_stops s where s.route_id = r.id), '[]') as stops,
              (select count(*)::int from transport_assignments a where a.route_id = r.id and a.ends_on is null) as riders
            from transport_routes r
            left join transport_vehicles v on v.tenant_id = r.tenant_id and v.id = r.vehicle_id
            left join fee_structures fs on fs.tenant_id = r.tenant_id and fs.id = r.fee_structure_id
            where r.campus_id = ${campusId}
            order by r.status, r.name`)
        ).rows;
        const fees =
          access.has('fees.view', campusId) || access.has('fees.configure', campusId)
            ? (
                await tx.execute(sql`
                select f.id, f.name, y.name as year from fee_structures f
                join academic_years y on y.tenant_id = f.tenant_id and y.id = f.academic_year_id
                where f.campus_id = ${campusId} and f.kind = 'optional' and f.status <> 'archived'
                order by y.starts_on desc, f.name`)
              ).rows
            : [];
        return { items, fees, canLinkFees: access.has('fees.configure', campusId) };
      },
      { readOnly: true },
    );
  }

  private async saveStops(
    tx: Transaction,
    access: TenantAccess,
    campusId: string,
    routeId: string,
    stops: RouteInput['stops'],
  ) {
    const existing = await tx.select({ id: ts.id }).from(ts).where(eq(ts.routeId, routeId));
    const have = new Set(existing.map((s) => s.id));
    const keep = new Set(stops.filter((s) => s.id).map((s) => s.id!));
    for (const id of keep) if (!have.has(id)) throw notFound('Stop');
    const gone = [...have].filter((id) => !keep.has(id));
    for (const id of gone) {
      const [used] = await tx.select({ id: ta.id }).from(ta).where(eq(ta.stopId, id)).limit(1);
      if (used)
        throw new AppError(
          'CONFLICT',
          'A stop that students have used cannot be removed; rename it instead',
        );
      await tx.delete(ts).where(eq(ts.id, id));
    }
    for (const s of stops) await this.checkFee(tx, access, campusId, s.feeStructureId);
    for (const [i, s] of stops.entries()) {
      const v = {
        seq: i + 1,
        name: s.name,
        pickupAt: s.pickupAt,
        dropAt: s.dropAt,
        feeStructureId: s.feeStructureId,
      };
      if (s.id) await tx.update(ts).set(v).where(eq(ts.id, s.id));
      else await tx.insert(ts).values({ tenantId: access.tenantId, routeId, ...v });
    }
  }

  addRoute(access: TenantAccess, input: RouteInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, P);
      await this.checkVehicle(tx, input.campusId, input.vehicleId);
      await this.checkFee(tx, access, input.campusId, input.feeStructureId);
      if (input.stops.some((s) => s.id))
        throw new AppError('VALIDATION_FAILED', 'New stops have no id');
      const id = newId();
      try {
        await tx.insert(tr).values({
          id,
          tenantId: access.tenantId,
          campusId: input.campusId,
          name: input.name,
          vehicleId: input.vehicleId,
          feeStructureId: input.feeStructureId,
        });
      } catch (e) {
        if (pgUnique(e, 'transport_routes_name_uq'))
          throw new AppError('CONFLICT', 'A route with this name exists');
        throw e;
      }
      await this.saveStops(tx, access, input.campusId, id, input.stops);
      return { id };
    });
  }

  updateRoute(access: TenantAccess, id: string, input: RouteUpdate) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [r] = await tx.select().from(tr).where(eq(tr.id, id));
      if (!r || !access.has(P, r.campusId)) throw notFound('Route');
      await this.checkVehicle(tx, r.campusId, input.vehicleId);
      if (input.feeStructureId !== r.feeStructureId)
        await this.checkFee(tx, access, r.campusId, input.feeStructureId);
      if (input.status === 'archived' && r.status === 'active') {
        const [riders] = (
          await tx.execute(
            sql`select count(*)::int as n from transport_assignments where route_id = ${id} and ends_on is null`,
          )
        ).rows as Array<{ n: number }>;
        if (riders!.n)
          throw new AppError('CONFLICT', `${riders!.n} students still ride this route`);
      }
      // Stop fares that are unchanged need no fee permission.
      const before = new Map(
        (
          await tx.select({ id: ts.id, f: ts.feeStructureId }).from(ts).where(eq(ts.routeId, id))
        ).map((s) => [s.id, s.f]),
      );
      const stops = input.stops.map((s) =>
        s.id && before.get(s.id) === s.feeStructureId
          ? { ...s, feeStructureId: null, keepFee: true }
          : s,
      );
      try {
        await tx
          .update(tr)
          .set({
            name: input.name,
            vehicleId: input.vehicleId,
            feeStructureId: input.feeStructureId,
            status: input.status,
            updatedAt: new Date(),
          })
          .where(eq(tr.id, id));
      } catch (e) {
        if (pgUnique(e, 'transport_routes_name_uq'))
          throw new AppError('CONFLICT', 'A route with this name exists');
        throw e;
      }
      await this.saveStops(tx, access, r.campusId, id, stops);
      // Put back the unchanged stop fares that were skipped above.
      for (const s of stops)
        if ('keepFee' in s && s.id)
          await tx
            .update(ts)
            .set({ feeStructureId: before.get(s.id) ?? null })
            .where(eq(ts.id, s.id));
      await this.audit.record(tx, access, {
        action: 'transport.route_updated',
        entity: 'transport_route',
        entityId: id,
        campusId: r.campusId,
        diff: { name: input.name, stops: input.stops.length, status: input.status },
      });
      return { id };
    });
  }

  /* ------------------------------------------ assignments ------------------------------------------ */

  private async takeOffFee(tx: Transaction, access: TenantAccess, feeAssignmentId: string | null) {
    if (!feeAssignmentId) return;
    await tx
      .update(fa)
      .set({ removedAt: new Date(), removedBy: access.userId })
      .where(and(eq(fa.id, feeAssignmentId), isNull(fa.removedAt)));
  }

  /** Puts a student on a stop. If they already ride, the old place ends the day before. */
  assign(access: TenantAccess, input: TransportAssignInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [stop] = (
        await tx.execute(sql`
          select s.id, s.name, s.fee_structure_id as "stopFee", r.id as "routeId", r.name as "routeName",
            r.campus_id as "campusId", r.status, r.fee_structure_id as "routeFee"
          from transport_stops s join transport_routes r on r.tenant_id = s.tenant_id and r.id = s.route_id
          where s.id = ${input.stopId}`)
      ).rows as Array<{
        id: string;
        name: string;
        stopFee: string | null;
        routeId: string;
        routeName: string;
        campusId: string;
        status: string;
        routeFee: string | null;
      }>;
      if (!stop || !access.has(P, stop.campusId)) throw notFound('Stop');
      if (stop.status !== 'active') throw new AppError('CONFLICT', 'This route is archived');
      const [st] = await tx
        .select({
          campusId: schema.students.campusId,
          status: schema.students.status,
          firstName: schema.students.firstName,
        })
        .from(schema.students)
        .where(eq(schema.students.id, input.studentId));
      if (!st || st.campusId !== stop.campusId) throw notFound('Student');
      if (st.status !== 'active') throw new AppError('CONFLICT', 'The student is not active');
      const today = await this.today(tx, stop.campusId);
      const yearAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 366 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      if (input.startsOn < yearAgo)
        throw new AppError('VALIDATION_FAILED', 'The start date is too far back');

      const [old] = await tx
        .select()
        .from(ta)
        .where(and(eq(ta.studentId, input.studentId), isNull(ta.endsOn)));
      const fareId = stop.stopFee ?? stop.routeFee;
      let feeAssignmentId: string | null = null;
      if (old) {
        if (old.stopId === input.stopId && old.direction === input.direction)
          throw new AppError('CONFLICT', 'The student already rides from this stop');
        if (input.startsOn <= old.startsOn)
          throw new AppError(
            'VALIDATION_FAILED',
            `Start after ${old.startsOn}, when the current place began`,
          );
        await tx
          .update(ta)
          .set({ endsOn: dayBefore(input.startsOn), endedBy: access.userId })
          .where(eq(ta.id, old.id));
        // Same fare: keep the same fee placement; different fare: take them off the old one.
        if (old.feeAssignmentId) {
          const [oldFee] = await tx.select().from(fa).where(eq(fa.id, old.feeAssignmentId));
          if (oldFee && !oldFee.removedAt && oldFee.structureId === fareId && input.addFee)
            feeAssignmentId = oldFee.id;
          else await this.takeOffFee(tx, access, old.feeAssignmentId);
        }
      }
      let feeNote: string | null = null;
      if (input.addFee && fareId && !feeAssignmentId) {
        const [s] = await tx
          .select()
          .from(schema.feeStructures)
          .where(eq(schema.feeStructures.id, fareId));
        const [en] = s
          ? await tx
              .select({ id: schema.studentEnrollments.id })
              .from(schema.studentEnrollments)
              .where(
                and(
                  eq(schema.studentEnrollments.studentId, input.studentId),
                  eq(schema.studentEnrollments.academicYearId, s.academicYearId),
                  eq(schema.studentEnrollments.status, 'active'),
                ),
              )
          : [];
        if (!s || s.status === 'archived' || !en)
          feeNote = "Not put on the transport fee: no active fee for this student's year";
        else {
          const [have] = await tx
            .select({ id: fa.id })
            .from(fa)
            .where(and(eq(fa.structureId, s.id), eq(fa.enrollmentId, en.id), isNull(fa.removedAt)));
          if (have) feeAssignmentId = have.id;
          else {
            feeAssignmentId = newId();
            await tx.insert(fa).values({
              id: feeAssignmentId,
              tenantId: access.tenantId,
              structureId: s.id,
              enrollmentId: en.id,
              studentId: input.studentId,
              assignedBy: access.userId,
            });
          }
        }
      }
      const id = newId();
      await tx.insert(ta).values({
        id,
        tenantId: access.tenantId,
        studentId: input.studentId,
        routeId: stop.routeId,
        stopId: stop.id,
        direction: input.direction,
        startsOn: input.startsOn,
        feeAssignmentId,
        assignedBy: access.userId,
      });
      await this.audit.record(tx, access, {
        action: 'transport.assigned',
        entity: 'student',
        entityId: input.studentId,
        campusId: stop.campusId,
        diff: {
          route: stop.routeName,
          stop: stop.name,
          startsOn: input.startsOn,
          fee: !!feeAssignmentId,
        },
      });
      return { id, onFee: !!feeAssignmentId, feeNote, moved: !!old };
    });
  }

  end(access: TenantAccess, id: string, input: { endsOn: string; removeFee: boolean }) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [a] = (
        await tx.execute(sql`
          select r.campus_id as "campusId", a.ends_on::text as "endsOn", a.starts_on::text as "startsOn",
            a.fee_assignment_id as "feeAssignmentId", a.student_id as "studentId"
          from transport_assignments a
          join transport_routes r on r.tenant_id = a.tenant_id and r.id = a.route_id where a.id = ${id}`)
      ).rows as Array<{
        campusId: string;
        endsOn: string | null;
        startsOn: string;
        feeAssignmentId: string | null;
        studentId: string;
      }>;
      if (!a || !access.has(P, a.campusId)) throw notFound('Placement');
      if (a.endsOn) throw new AppError('CONFLICT', 'Already ended');
      if (input.endsOn < a.startsOn)
        throw new AppError('VALIDATION_FAILED', 'Ends before it started');
      await tx
        .update(ta)
        .set({ endsOn: input.endsOn, endedBy: access.userId })
        .where(eq(ta.id, id));
      if (input.removeFee) await this.takeOffFee(tx, access, a.feeAssignmentId);
      await this.audit.record(tx, access, {
        action: 'transport.ended',
        entity: 'student',
        entityId: a.studentId,
        campusId: a.campusId,
        diff: { endsOn: input.endsOn, removeFee: input.removeFee },
      });
      return { id };
    });
  }

  private rosterRows(tx: Transaction, routeId: string) {
    return tx.execute(sql`
      select a.id, a.student_id as "studentId", trim(st.first_name || ' ' || st.last_name) as name,
        st.admission_number as "admissionNumber", s.name as stop, s.seq, to_char(s.pickup_at, 'HH24:MI') as "pickupAt",
        to_char(s.drop_at, 'HH24:MI') as "dropAt", a.direction, a.starts_on::text as "startsOn",
        a.fee_assignment_id is not null as "onFee",
        (select gl.name || ' ' || sec.name from student_enrollments e
           join sections sec on sec.tenant_id = e.tenant_id and sec.id = e.section_id
           join grade_levels gl on gl.tenant_id = sec.tenant_id and gl.id = sec.grade_level_id
           join academic_years y on y.tenant_id = e.tenant_id and y.id = e.academic_year_id
           where e.tenant_id = st.tenant_id and e.student_id = st.id order by y.starts_on desc limit 1) as class,
        (select g.full_name || ', ' || g.phone from student_guardians sg join guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
           where sg.tenant_id = st.tenant_id and sg.student_id = st.id order by sg.is_primary desc limit 1) as parent
      from transport_assignments a
      join students st on st.tenant_id = a.tenant_id and st.id = a.student_id
      join transport_stops s on s.tenant_id = a.tenant_id and s.id = a.stop_id
      where a.route_id = ${routeId} and a.ends_on is null
      order by s.seq, st.first_name`);
  }

  roster(access: TenantAccess, routeId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const [r] = await tx.select().from(tr).where(eq(tr.id, routeId));
        if (!r || !access.has(P, r.campusId)) throw notFound('Route');
        return {
          route: { id: r.id, name: r.name },
          items: (await this.rosterRows(tx, routeId)).rows,
        };
      },
      { readOnly: true },
    );
  }

  rosterSheet(access: TenantAccess, routeId: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [r] = await tx.select().from(tr).where(eq(tr.id, routeId));
      if (!r || !access.has(P, r.campusId)) throw notFound('Route');
      const rows = (await this.rosterRows(tx, routeId)).rows as Array<
        Record<string, string | number | null>
      >;
      await this.audit.record(tx, access, {
        action: 'transport.roster_exported',
        entity: 'transport_route',
        entityId: routeId,
        campusId: r.campusId,
        diff: { rows: rows.length },
      });
      const table: Table = {
        title: `${r.name} students`,
        columns: [
          { key: 'stop', label: 'Stop' },
          { key: 'pickupAt', label: 'Pick-up' },
          { key: 'dropAt', label: 'Drop' },
          { key: 'name', label: 'Student' },
          { key: 'class', label: 'Class' },
          { key: 'admissionNumber', label: 'Adm. no.' },
          { key: 'direction', label: 'Rides' },
          { key: 'parent', label: 'Parent' },
        ],
        rows,
      };
      return { name: r.name, table };
    });
  }

  /** Current and past placements of one student (office). */
  student(access: TenantAccess, studentId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const [st] = await tx
          .select({ campusId: schema.students.campusId })
          .from(schema.students)
          .where(eq(schema.students.id, studentId));
        if (!st || !access.has(P, st.campusId)) throw notFound('Student');
        return { items: (await this.placements(tx, studentId, false)).rows };
      },
      { readOnly: true },
    );
  }

  private placements(tx: Transaction, studentId: string, currentOnly: boolean) {
    return tx.execute(sql`
      select a.id, r.name as route, s.name as stop, to_char(s.pickup_at, 'HH24:MI') as "pickupAt",
        to_char(s.drop_at, 'HH24:MI') as "dropAt", a.direction, a.starts_on::text as "startsOn", a.ends_on::text as "endsOn",
        v.number as "vehicleNumber", v.driver_name as "driverName", v.driver_phone as "driverPhone",
        v.attendant_name as "attendantName", v.attendant_phone as "attendantPhone"
      from transport_assignments a
      join transport_routes r on r.tenant_id = a.tenant_id and r.id = a.route_id
      join transport_stops s on s.tenant_id = a.tenant_id and s.id = a.stop_id
      left join transport_vehicles v on v.tenant_id = r.tenant_id and v.id = r.vehicle_id
      where a.student_id = ${studentId} ${currentOnly ? sql`and a.ends_on is null` : sql``}
      order by a.starts_on desc limit 20`);
  }

  /** The parent app: the child's bus, stop, times and who to call. */
  child(access: TenantAccess, studentId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await this.portal.child(tx, access, studentId);
        const [cur] = (await this.placements(tx, studentId, true)).rows;
        return { current: cur ?? null };
      },
      { readOnly: true },
    );
  }
}
