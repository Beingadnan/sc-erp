import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, newId, notFound } from '@school-erp/shared';
import { DEFAULT_LEAVE_TYPES } from '@school-erp/validation';
import type { StaffLeaveApplyInput } from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { assertCampus } from '../academic/campus-check.js';
import {
  assertStaffOf,
  campusToday,
  isStaffOf,
  myCampuses,
  staffOf,
  workingDates,
  yearOn,
} from './staff-common.js';

const lt = schema.leaveTypes;
const rq = schema.staffLeaveRequests;
const unique = (e: unknown) =>
  String((e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code) ===
  '23505';
const num = (v: unknown) => Number(v ?? 0);

export interface Balance {
  leaveTypeId: string;
  code: string;
  name: string;
  paid: boolean;
  /** null: no limit. */
  allowed: number | null;
  carried: number;
  adjusted: number;
  used: number;
  pending: number;
  available: number | null;
}

/**
 * Staff leave: types with a yearly allowance, balances per academic year (with carry-forward
 * and adjustments), applications, and approval, which marks the days on staff attendance.
 */
@Injectable()
export class StaffLeaveService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    private readonly audit: AuditService,
  ) {}

  /* ---------------------------------------------- types ---------------------------------------------- */

  types(access: TenantAccess) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => ({
        items: (await tx.select().from(lt).orderBy(lt.sortOrder, lt.name)).map((t) => ({
          ...t,
          daysPerYear: num(t.daysPerYear),
          carryForwardMax: num(t.carryForwardMax),
        })),
        canManage: access.has('staff.leave'),
      }),
      { readOnly: true },
    );
  }

  private manageAnywhere(access: TenantAccess) {
    if (!access.has('staff.leave'))
      throw new AppError('FORBIDDEN', 'Only the leave in-charge can change leave types');
  }

  createType(
    access: TenantAccess,
    input: {
      code: string;
      name: string;
      paid: boolean;
      daysPerYear: number;
      carryForwardMax: number;
      sortOrder: number;
    },
  ) {
    this.manageAnywhere(access);
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const id = newId();
      try {
        await tx.insert(lt).values({
          id,
          tenantId: access.tenantId,
          ...input,
          daysPerYear: String(input.daysPerYear),
          carryForwardMax: String(input.carryForwardMax),
        });
      } catch (e) {
        if (unique(e)) throw new AppError('CONFLICT', `${input.code} is already a leave type`);
        throw e;
      }
      await this.audit.record(tx, access, {
        action: 'staff.leave_type_created',
        entity: 'leave_type',
        entityId: id,
        diff: input,
      });
      return { id };
    });
  }

  addDefaultTypes(access: TenantAccess) {
    this.manageAnywhere(access);
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [{ n }] = (await tx.execute(sql`select count(*)::int as n from leave_types`)).rows as [
        { n: number },
      ];
      if (n) throw new AppError('CONFLICT', 'Leave types are already set up');
      for (const [i, t] of DEFAULT_LEAVE_TYPES.entries()) {
        await tx.insert(lt).values({
          id: newId(),
          tenantId: access.tenantId,
          code: t.code,
          name: t.name,
          paid: t.paid,
          daysPerYear: String(t.daysPerYear),
          carryForwardMax: String(t.carryForwardMax),
          sortOrder: i,
        });
      }
      await this.audit.record(tx, access, {
        action: 'staff.leave_types_defaults_added',
        entity: 'tenant',
        entityId: access.tenantId,
        diff: { types: DEFAULT_LEAVE_TYPES.length },
      });
      return { added: DEFAULT_LEAVE_TYPES.length };
    });
  }

  updateType(
    access: TenantAccess,
    id: string,
    input: Partial<{
      name: string;
      paid: boolean;
      daysPerYear: number;
      carryForwardMax: number;
      sortOrder: number;
      active: boolean;
    }>,
  ) {
    this.manageAnywhere(access);
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [t] = await tx.select({ id: lt.id }).from(lt).where(eq(lt.id, id));
      if (!t) throw notFound('Leave type');
      const { daysPerYear, carryForwardMax, ...rest } = input;
      await tx
        .update(lt)
        .set({
          ...rest,
          ...(daysPerYear !== undefined ? { daysPerYear: String(daysPerYear) } : {}),
          ...(carryForwardMax !== undefined ? { carryForwardMax: String(carryForwardMax) } : {}),
        })
        .where(eq(lt.id, id));
      await this.audit.record(tx, access, {
        action: 'staff.leave_type_updated',
        entity: 'leave_type',
        entityId: id,
        diff: input,
      });
      return { id };
    });
  }

  /* --------------------------------------------- balances --------------------------------------------- */

  async balancesFor(tx: Transaction, membershipId: string, yearId: string): Promise<Balance[]> {
    const rows = (
      await tx.execute(sql`
        select t.id as "leaveTypeId", t.code, t.name, t.paid, t.days_per_year as allowed,
          coalesce(a.carried, 0) as carried, coalesce(a.adjusted, 0) as adjusted,
          coalesce((select sum(r.days) from staff_leave_requests r where r.membership_id = ${membershipId}
             and r.leave_type_id = t.id and r.academic_year_id = ${yearId} and r.status = 'approved'), 0) as used,
          coalesce((select sum(r.days) from staff_leave_requests r where r.membership_id = ${membershipId}
             and r.leave_type_id = t.id and r.academic_year_id = ${yearId} and r.status = 'pending'), 0) as pending
        from leave_types t
        left join leave_allocations a on a.tenant_id = t.tenant_id and a.leave_type_id = t.id
          and a.membership_id = ${membershipId} and a.academic_year_id = ${yearId}
        where t.active
        order by t.sort_order, t.name`)
    ).rows as Array<Record<string, unknown>>;
    return rows.map((r) => {
      const allowed = num(r.allowed);
      const total = allowed + num(r.carried) + num(r.adjusted);
      return {
        leaveTypeId: r.leaveTypeId as string,
        code: r.code as string,
        name: r.name as string,
        paid: r.paid as boolean,
        allowed: allowed === 0 ? null : allowed,
        carried: num(r.carried),
        adjusted: num(r.adjusted),
        used: num(r.used),
        pending: num(r.pending),
        available: allowed === 0 ? null : total - num(r.used),
      };
    });
  }

  /** My balances on each campus I work at, for the current year. */
  mine(access: TenantAccess) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const campuses = await myCampuses(tx, access.membershipId);
        const out = [];
        for (const c of campuses) {
          const today = await campusToday(tx, c.id);
          const year = await yearOn(tx, c.id, today).catch(() => null);
          out.push({
            campusId: c.id,
            campusName: c.name,
            year,
            balances: year ? await this.balancesFor(tx, access.membershipId, year.id) : [],
          });
        }
        const requests = (
          await tx.execute(sql`
            select r.id, r.from_date::text as "fromDate", r.to_date::text as "toDate", r.half_day as "halfDay",
              r.days, r.reason, r.status, r.decision_note as "decisionNote", t.name as "typeName",
              r.created_at as "createdAt"
            from staff_leave_requests r join leave_types t on t.tenant_id = r.tenant_id and t.id = r.leave_type_id
            where r.membership_id = ${access.membershipId}
            order by r.from_date desc limit 50`)
        ).rows;
        return { campuses: out, requests };
      },
      { readOnly: true },
    );
  }

  /** Everyone's balances on a campus for the year (leave in-charge). */
  campusBalances(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, 'staff.leave');
        const year = await yearOn(tx, campusId, await campusToday(tx, campusId));
        const staff = await staffOf(tx, campusId);
        const rows = [];
        for (const s of staff) {
          rows.push({ ...s, balances: await this.balancesFor(tx, s.membershipId, year.id) });
        }
        return { year, rows };
      },
      { readOnly: true },
    );
  }

  adjust(
    access: TenantAccess,
    campusId: string,
    input: {
      membershipId: string;
      leaveTypeId: string;
      academicYearId: string;
      adjusted: number;
      reason: string;
    },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, campusId, 'staff.leave');
      await assertStaffOf(tx, input.membershipId, campusId);
      const [y] = await tx
        .select({ campusId: schema.academicYears.campusId })
        .from(schema.academicYears)
        .where(eq(schema.academicYears.id, input.academicYearId));
      const [t] = await tx.select({ id: lt.id }).from(lt).where(eq(lt.id, input.leaveTypeId));
      if (!y || y.campusId !== campusId || !t) throw notFound('Leave balance');
      await tx.execute(sql`
        insert into leave_allocations (id, tenant_id, membership_id, leave_type_id, academic_year_id, adjusted, updated_by)
        values (${newId()}, ${access.tenantId}, ${input.membershipId}, ${input.leaveTypeId},
          ${input.academicYearId}, ${input.adjusted}, ${access.userId})
        on conflict (tenant_id, membership_id, leave_type_id, academic_year_id) do update
          set adjusted = excluded.adjusted, updated_by = excluded.updated_by, updated_at = now()`);
      await this.audit.record(tx, access, {
        action: 'staff.leave_adjusted',
        entity: 'membership',
        entityId: input.membershipId,
        campusId,
        diff: {
          leaveTypeId: input.leaveTypeId,
          adjusted: input.adjusted,
          reason: input.reason,
        },
      });
      return { saved: true };
    });
  }

  /** Moves unused days (up to each type's limit) from one year to the next, for everyone. */
  carryForward(access: TenantAccess, campusId: string, fromYearId: string, toYearId: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, campusId, 'staff.leave');
      const years = (
        await tx.execute(sql`
          select id, starts_on::text as "startsOn" from academic_years
          where campus_id = ${campusId} and id in (${fromYearId}, ${toYearId})`)
      ).rows as Array<{ id: string; startsOn: string }>;
      const from = years.find((y) => y.id === fromYearId);
      const to = years.find((y) => y.id === toYearId);
      if (!from || !to) throw notFound('Academic year');
      if (to.startsOn <= from.startsOn)
        throw new AppError('VALIDATION_FAILED', 'Carry forward goes to a later year');
      const caps = new Map(
        (await tx.select({ id: lt.id, max: lt.carryForwardMax }).from(lt)).map((t) => [
          t.id,
          num(t.max),
        ]),
      );
      let moved = 0;
      for (const s of await staffOf(tx, campusId)) {
        for (const b of await this.balancesFor(tx, s.membershipId, fromYearId)) {
          const cap = caps.get(b.leaveTypeId) ?? 0;
          if (!cap || b.available === null) continue;
          const carried = Math.max(0, Math.min(cap, b.available));
          await tx.execute(sql`
            insert into leave_allocations (id, tenant_id, membership_id, leave_type_id, academic_year_id, carried, updated_by)
            values (${newId()}, ${access.tenantId}, ${s.membershipId}, ${b.leaveTypeId}, ${toYearId}, ${carried}, ${access.userId})
            on conflict (tenant_id, membership_id, leave_type_id, academic_year_id) do update
              set carried = excluded.carried, updated_by = excluded.updated_by, updated_at = now()`);
          if (carried) moved++;
        }
      }
      await this.audit.record(tx, access, {
        action: 'staff.leave_carried_forward',
        entity: 'campus',
        entityId: campusId,
        campusId,
        diff: { fromYearId, toYearId, balances: moved },
      });
      return { moved };
    });
  }

  /* -------------------------------------------- requests -------------------------------------------- */

  apply(access: TenantAccess, input: StaffLeaveApplyInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const who = input.membershipId ?? access.membershipId;
      if (who !== access.membershipId) {
        // The office can record leave for someone (e.g. after a phone call).
        await assertCampus(tx, access, input.campusId, 'staff.leave');
      }
      if (!(await isStaffOf(tx, who, input.campusId))) throw notFound('Staff member');
      const [type] = await tx.select().from(lt).where(eq(lt.id, input.leaveTypeId));
      if (!type || !type.active) throw notFound('Leave type');
      const year = await yearOn(tx, input.campusId, input.fromDate);
      if (input.toDate > year.endsOn) {
        throw new AppError('VALIDATION_FAILED', `Apply separately for days after ${year.endsOn}`, {
          fields: { toDate: 'In the next academic year' },
        });
      }
      const dates = await workingDates(tx, input.campusId, input.fromDate, input.toDate);
      if (!dates.length) {
        throw new AppError('VALIDATION_FAILED', 'These are all holidays or weekly offs', {
          fields: { fromDate: 'No working days' },
        });
      }
      const days = input.halfDay ? 0.5 : dates.length;
      const [clash] = (
        await tx.execute(sql`
          select from_date::text as f, to_date::text as t from staff_leave_requests
          where membership_id = ${who} and status in ('pending', 'approved')
            and from_date <= ${input.toDate} and to_date >= ${input.fromDate} limit 1`)
      ).rows as Array<{ f: string; t: string }>;
      if (clash) {
        throw new AppError('CONFLICT', `There is already leave from ${clash.f} to ${clash.t}`);
      }
      const bal = (await this.balancesFor(tx, who, year.id)).find((b) => b.leaveTypeId === type.id);
      if (bal && bal.available !== null && bal.available - bal.pending < days) {
        throw new AppError(
          'CONFLICT',
          `Only ${Math.max(0, bal.available - bal.pending)} day(s) of ${type.name} left (including requests waiting for approval)`,
        );
      }
      const id = newId();
      await tx.insert(rq).values({
        id,
        tenantId: access.tenantId,
        campusId: input.campusId,
        membershipId: who,
        leaveTypeId: type.id,
        academicYearId: year.id,
        fromDate: input.fromDate,
        toDate: input.toDate,
        halfDay: input.halfDay,
        days: String(days),
        reason: input.reason,
      });
      await this.audit.record(tx, access, {
        action: 'staff.leave_applied',
        entity: 'staff_leave_request',
        entityId: id,
        campusId: input.campusId,
        diff: { type: type.code, from: input.fromDate, to: input.toDate, days, for: who },
      });
      return { id, days };
    });
  }

  list(access: TenantAccess, campusId: string, status: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, 'staff.leave');
        const items = (
          await tx.execute(sql`
            select r.id, r.membership_id as "membershipId", u.full_name as name,
              r.from_date::text as "fromDate", r.to_date::text as "toDate", r.half_day as "halfDay",
              r.days, r.reason, r.status, r.decision_note as "decisionNote", t.name as "typeName", t.code,
              r.created_at as "createdAt", d.full_name as "decidedBy"
            from staff_leave_requests r
            join leave_types t on t.tenant_id = r.tenant_id and t.id = r.leave_type_id
            join tenant_memberships m on m.tenant_id = r.tenant_id and m.id = r.membership_id
            join users u on u.id = m.user_id
            left join users d on d.id = r.decided_by
            where r.campus_id = ${campusId}
              ${status === 'all' ? sql`` : sql`and r.status = ${status}`}
            order by (r.status = 'pending') desc, r.from_date desc limit 200`)
        ).rows;
        return { items };
      },
      { readOnly: true },
    );
  }

  private async request(tx: Transaction, id: string) {
    const [r] = await tx.select().from(rq).where(eq(rq.id, id));
    if (!r) throw notFound('Leave request');
    return r;
  }

  decide(access: TenantAccess, id: string, decision: 'approved' | 'rejected', note: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const r = await this.request(tx, id);
      if (!access.has('staff.leave', r.campusId)) throw notFound('Leave request');
      if (r.membershipId === access.membershipId) {
        throw new AppError('FORBIDDEN', 'Someone else must decide your own leave');
      }
      if (r.status !== 'pending')
        throw new AppError('CONFLICT', 'This request was already decided');
      if (decision === 'approved') {
        const bal = (await this.balancesFor(tx, r.membershipId, r.academicYearId)).find(
          (b) => b.leaveTypeId === r.leaveTypeId,
        );
        if (bal && bal.available !== null && bal.available < num(r.days)) {
          throw new AppError('CONFLICT', `Only ${bal.available} day(s) of this leave are left`);
        }
        const dates = await workingDates(tx, r.campusId, r.fromDate, r.toDate);
        for (const d of dates) {
          await tx.execute(sql`
            insert into staff_attendance (id, tenant_id, campus_id, membership_id, on_date, status, source, note, marked_by)
            values (${newId()}, ${access.tenantId}, ${r.campusId}, ${r.membershipId}, ${d},
              ${r.halfDay ? 'half_day' : 'on_leave'}, 'leave', 'Approved leave', ${access.userId})
            on conflict (tenant_id, membership_id, on_date) do update
              set status = excluded.status, source = 'leave', note = excluded.note,
                  marked_by = excluded.marked_by, updated_at = now()`);
        }
      }
      await tx
        .update(rq)
        .set({
          status: decision,
          decidedBy: access.userId,
          decidedAt: new Date(),
          decisionNote: note,
        })
        .where(eq(rq.id, id));
      await this.audit.record(tx, access, {
        action: `staff.leave_${decision}`,
        entity: 'staff_leave_request',
        entityId: id,
        campusId: r.campusId,
        diff: { note },
      });
      return { id, status: decision };
    });
  }

  cancel(access: TenantAccess, id: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const r = await this.request(tx, id);
      const own = r.membershipId === access.membershipId;
      const manager = access.has('staff.leave', r.campusId);
      if (!own && !manager) throw notFound('Leave request');
      if (r.status !== 'pending' && r.status !== 'approved')
        throw new AppError('CONFLICT', 'This request is already closed');
      if (
        r.status === 'approved' &&
        !manager &&
        r.fromDate <= (await campusToday(tx, r.campusId))
      ) {
        throw new AppError(
          'CONFLICT',
          'Leave that has started can only be cancelled by the office',
        );
      }
      if (r.status === 'approved') {
        await tx.execute(sql`
          delete from staff_attendance where membership_id = ${r.membershipId} and source = 'leave'
            and on_date between ${r.fromDate} and ${r.toDate}`);
      }
      await tx
        .update(rq)
        .set({ status: 'cancelled', decidedBy: access.userId, decidedAt: new Date() })
        .where(eq(rq.id, id));
      await this.audit.record(tx, access, {
        action: 'staff.leave_cancelled',
        entity: 'staff_leave_request',
        entityId: id,
        campusId: r.campusId,
        diff: { was: r.status },
      });
      return { id, status: 'cancelled' };
    });
  }
}
