import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, newId, notFound } from '@school-erp/shared';
import { computePay } from '@school-erp/validation';
import type { PayrollSettingsInput, SalaryStructureInput } from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { assertCampus } from '../academic/campus-check.js';
import { ensureFeeBooks, postJournals } from '../fees/ledger.js';
import type { Table } from '../common/tabular.js';
import { DocumentThemeService } from '../documents/theme.service.js';
import {
  assertStaffOf,
  campusToday,
  isStaffOf,
  staffOf,
  workingDates,
} from '../staff/staff-common.js';
import { renderPayslipPdf } from './payslip-pdf.js';

type SalaryLine = schema.SalaryLine;
type PayslipDetail = schema.PayslipDetail;
const ps = schema.payrollSettings;
const ss = schema.salaryStructures;
const runs = schema.payrollRuns;
const slips = schema.payslips;
const DEFAULTS: PayrollSettingsInput = {
  lopBasis: 'working',
  payDay: 1,
  pfEnabled: false,
  pfEmployeeBp: 1200,
  pfEmployerBp: 1200,
  pfWageCap: 1500000,
  esiEnabled: false,
  esiEmployeeBp: 75,
  esiEmployerBp: 325,
  esiWageLimit: 2100000,
  ptEnabled: false,
  ptAmount: 20000,
  overtimePerDay: 0,
};
const DAY = 86_400_000;
const days = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;
const monthRange = (month: string) => {
  const from = `${month}-01`;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
  return { from, to: last.toISOString().slice(0, 10), monthDays: last.getUTCDate() };
};
const maskAcc = (n: string) => (n ? `••••${n.slice(-4)}` : '');

/**
 * Payroll: salary structures, overtime, and the monthly run. A run is worked out from the
 * structure, staff attendance (absent and half days, leave without pay) and approved overtime.
 * Approving it locks the slips and posts the salary expense; paying it posts the net pay out.
 */
@Injectable()
export class PayrollService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    private readonly audit: AuditService,
    private readonly themes: DocumentThemeService,
  ) {}

  /* -------------------------------------------- settings -------------------------------------------- */

  async rules(tx: Transaction, campusId: string): Promise<PayrollSettingsInput> {
    const [r] = await tx.select().from(ps).where(eq(ps.campusId, campusId));
    if (!r) return DEFAULTS;
    const { id: _i, tenantId: _t, campusId: _c, updatedBy: _u, updatedAt: _a, ...rest } = r;
    return rest as PayrollSettingsInput;
  }

  settings(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, 'payroll.manage');
        return this.rules(tx, campusId);
      },
      { readOnly: true },
    );
  }

  putSettings(access: TenantAccess, campusId: string, input: PayrollSettingsInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, campusId, 'payroll.manage');
      await tx
        .insert(ps)
        .values({ tenantId: access.tenantId, campusId, ...input, updatedBy: access.userId })
        .onConflictDoUpdate({
          target: [ps.tenantId, ps.campusId],
          set: { ...input, updatedBy: access.userId, updatedAt: new Date() },
        });
      await this.audit.record(tx, access, {
        action: 'payroll.settings_updated',
        entity: 'campus',
        entityId: campusId,
        campusId,
        diff: { ...input },
      });
      return input;
    });
  }

  /* ---------------------------------------------- staff ---------------------------------------------- */

  staff(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, 'payroll.manage');
        const people = await staffOf(tx, campusId);
        const today = await campusToday(tx, campusId);
        const out = [];
        for (const p of people) {
          const [cur] = (
            await tx.execute(sql`
              select s.id, s.effective_from::text as "effectiveFrom", s.lines
              from salary_structures s where s.membership_id = ${p.membershipId}
                and s.effective_from <= ${today} and (s.effective_to is null or s.effective_to >= ${today})
              order by s.effective_from desc limit 1`)
          ).rows as Array<{ id: string; effectiveFrom: string; lines: SalaryLine[] }>;
          const [prof] = (
            await tx.execute(sql`
              select joined_on::text as "joinedOn", left_on::text as "leftOn", bank_name as "bankName",
                bank_account as "bankAccount", bank_ifsc as "bankIfsc", pan
              from staff_profiles where membership_id = ${p.membershipId}`)
          ).rows as Array<{
            joinedOn: string | null;
            leftOn: string | null;
            bankName: string;
            bankAccount: string;
            bankIfsc: string;
            pan: string | null;
          }>;
          const gross =
            cur?.lines.filter((l) => l.kind === 'earning').reduce((n, l) => n + l.amount, 0) ??
            null;
          out.push({
            ...p,
            structure: cur ?? null,
            gross,
            joinedOn: prof?.joinedOn ?? null,
            leftOn: prof?.leftOn ?? null,
            bankName: prof?.bankName ?? '',
            bankAccount: maskAcc(prof?.bankAccount ?? ''),
            bankIfsc: prof?.bankIfsc ?? '',
            pan: prof?.pan ?? null,
          });
        }
        return { items: out };
      },
      { readOnly: true },
    );
  }

  saveBank(
    access: TenantAccess,
    campusId: string,
    membershipId: string,
    input: {
      bankName: string;
      bankAccount: string;
      bankIfsc: string;
      pan: string | null;
      joinedOn?: string | null;
      leftOn?: string | null;
    },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, campusId, 'payroll.manage');
      await assertStaffOf(tx, membershipId, campusId);
      const { bankAccount, ...rest } = input;
      const set = { ...rest, ...(bankAccount ? { bankAccount } : {}), updatedAt: new Date() };
      const sp = schema.staffProfiles;
      await tx
        .insert(sp)
        .values({ tenantId: access.tenantId, membershipId, ...rest, bankAccount })
        .onConflictDoUpdate({ target: [sp.tenantId, sp.membershipId], set });
      await this.audit.record(tx, access, {
        action: 'payroll.staff_details_updated',
        entity: 'membership',
        entityId: membershipId,
        campusId,
        diff: { ...rest, ...(bankAccount ? { bankAccount: 'changed' } : {}) },
      });
      return { saved: true };
    });
  }

  structures(access: TenantAccess, campusId: string, membershipId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, 'payroll.manage');
        await assertStaffOf(tx, membershipId, campusId);
        return {
          items: await tx
            .select()
            .from(ss)
            .where(eq(ss.membershipId, membershipId))
            .orderBy(desc(ss.effectiveFrom)),
        };
      },
      { readOnly: true },
    );
  }

  createStructure(access: TenantAccess, campusId: string, input: SalaryStructureInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, campusId, 'payroll.manage');
      await assertStaffOf(tx, input.membershipId, campusId);
      const [later] = (
        await tx.execute(sql`
          select effective_from::text as f from salary_structures
          where membership_id = ${input.membershipId} and effective_from >= ${input.effectiveFrom} limit 1`)
      ).rows as Array<{ f: string }>;
      if (later) throw new AppError('CONFLICT', `There is already a salary from ${later.f}`);
      // A month already in an approved payroll cannot get a different salary.
      const [locked] = (
        await tx.execute(sql`
          select r.month from payslips p join payroll_runs r on r.tenant_id = p.tenant_id and r.id = p.run_id
          where p.membership_id = ${input.membershipId} and r.status <> 'draft'
            and r.month >= ${input.effectiveFrom.slice(0, 7)} limit 1`)
      ).rows as Array<{ month: string }>;
      if (locked)
        throw new AppError('CONFLICT', `The payroll for ${locked.month} is already approved`);
      const dayBefore = new Date(Date.parse(`${input.effectiveFrom}T00:00:00Z`) - DAY)
        .toISOString()
        .slice(0, 10);
      await tx.execute(sql`
        update salary_structures set effective_to = ${dayBefore}
        where membership_id = ${input.membershipId} and effective_to is null`);
      const id = newId();
      await tx.insert(ss).values({
        id,
        tenantId: access.tenantId,
        membershipId: input.membershipId,
        effectiveFrom: input.effectiveFrom,
        lines: input.lines,
        createdBy: access.userId,
      });
      await this.audit.record(tx, access, {
        action: 'payroll.structure_created',
        entity: 'membership',
        entityId: input.membershipId,
        campusId,
        diff: { effectiveFrom: input.effectiveFrom, lines: input.lines.length },
      });
      return { id };
    });
  }

  /* --------------------------------------------- overtime --------------------------------------------- */

  submitOvertime(
    access: TenantAccess,
    input: { campusId: string; onDate: string; days: number; note: string; membershipId?: string },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const who = input.membershipId ?? access.membershipId;
      const office = access.has('payroll.manage', input.campusId);
      if (who !== access.membershipId && !office)
        throw new AppError('FORBIDDEN', 'Only for yourself');
      if (!(await isStaffOf(tx, who, input.campusId))) throw notFound('Staff member');
      if (input.onDate > (await campusToday(tx, input.campusId)))
        throw new AppError('VALIDATION_FAILED', 'The date is in the future');
      const id = newId();
      try {
        await tx.insert(schema.staffOvertime).values({
          id,
          tenantId: access.tenantId,
          campusId: input.campusId,
          membershipId: who,
          onDate: input.onDate,
          days: String(input.days),
          note: input.note,
          ...(office && who !== access.membershipId
            ? { status: 'approved', decidedBy: access.userId, decidedAt: new Date() }
            : {}),
        });
      } catch (e) {
        if (String((e as { cause?: { code?: string } }).cause?.code) === '23505')
          throw new AppError('CONFLICT', 'Overtime for that day is already entered');
        throw e;
      }
      return { id };
    });
  }

  overtime(access: TenantAccess, campusId: string, month: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const office = access.has('payroll.manage', campusId);
        if (!office && !(await isStaffOf(tx, access.membershipId, campusId)))
          throw notFound('Campus');
        const { from, to } = monthRange(month);
        const items = (
          await tx.execute(sql`
            select o.id, o.membership_id as "membershipId", u.full_name as name, o.on_date::text as "onDate",
              o.days, o.note, o.status
            from staff_overtime o join tenant_memberships m on m.tenant_id = o.tenant_id and m.id = o.membership_id
            join users u on u.id = m.user_id
            where o.campus_id = ${campusId} and o.on_date between ${from} and ${to}
              ${office ? sql`` : sql`and o.membership_id = ${access.membershipId}`}
            order by o.on_date desc, u.full_name`)
        ).rows;
        return { items, canDecide: office };
      },
      { readOnly: true },
    );
  }

  decideOvertime(access: TenantAccess, id: string, decision: 'approved' | 'rejected') {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [o] = await tx
        .select()
        .from(schema.staffOvertime)
        .where(eq(schema.staffOvertime.id, id));
      if (!o || !access.has('payroll.manage', o.campusId)) throw notFound('Overtime');
      if (o.membershipId === access.membershipId)
        throw new AppError('FORBIDDEN', 'Someone else must decide your overtime');
      if (o.status !== 'pending') throw new AppError('CONFLICT', 'Already decided');
      await tx
        .update(schema.staffOvertime)
        .set({ status: decision, decidedBy: access.userId, decidedAt: new Date() })
        .where(eq(schema.staffOvertime.id, id));
      return { id, status: decision };
    });
  }

  /* --------------------------------------------- payroll run --------------------------------------------- */

  /** Loss-of-pay days in a month from staff attendance (absent, half day, leave without pay). */
  private async lopDays(tx: Transaction, membershipId: string, from: string, to: string) {
    const [r] = (
      await tx.execute(sql`
        select coalesce(sum(case
          when a.source <> 'leave' and a.status = 'absent' then 1
          when a.source <> 'leave' and a.status = 'half_day' then 0.5
          when a.source = 'leave' and exists (
            select 1 from staff_leave_requests q join leave_types t on t.tenant_id = q.tenant_id and t.id = q.leave_type_id
            where q.membership_id = a.membership_id and q.status = 'approved' and not t.paid
              and a.on_date between q.from_date and q.to_date)
            then case when a.status = 'half_day' then 0.5 else 1 end
          else 0 end), 0) as lop
        from staff_attendance a
        where a.membership_id = ${membershipId} and a.on_date between ${from} and ${to}`)
    ).rows as [{ lop: string }];
    return Number(r.lop);
  }

  private async computeSlip(
    tx: Transaction,
    campusId: string,
    month: string,
    membershipId: string,
    adjustments: SalaryLine[],
    rules: PayrollSettingsInput,
    basisWorking: number,
  ) {
    const { from, to, monthDays } = monthRange(month);
    const [st] = (
      await tx.execute(sql`
        select lines, effective_from::text as f, effective_to::text as t from salary_structures
        where membership_id = ${membershipId} and effective_from <= ${to}
          and (effective_to is null or effective_to >= ${from})
        order by effective_from desc limit 1`)
    ).rows as Array<{ lines: SalaryLine[]; f: string; t: string | null }>;
    if (!st) return null;
    const [prof] = (
      await tx.execute(sql`
        select u.full_name as name, coalesce(nullif(sp.designation, ''), 'Staff') as designation,
          sp.employee_code as code, sp.joined_on::text as joined, sp.left_on::text as "left"
        from tenant_memberships m join users u on u.id = m.user_id
        left join staff_profiles sp on sp.tenant_id = m.tenant_id and sp.membership_id = m.id
        where m.id = ${membershipId}`)
    ).rows as Array<{
      name: string;
      designation: string;
      code: string | null;
      joined: string | null;
      left: string | null;
    }>;
    const start = [from, st.f, prof?.joined ?? from].sort().at(-1)!;
    const end = [to, st.t ?? to, prof?.left ?? to].sort()[0]!;
    const activeDays = end >= start ? days(start, end) : 0;
    if (!activeDays) return null;
    const lop = await this.lopDays(tx, membershipId, from, to);
    const [ot] = (
      await tx.execute(sql`
        select coalesce(sum(days), 0) as d from staff_overtime
        where membership_id = ${membershipId} and status = 'approved' and on_date between ${from} and ${to}`)
    ).rows as [{ d: string }];
    const basisDays = rules.lopBasis === 'working' ? basisWorking : monthDays;
    const pay = computePay({
      lines: st.lines,
      activeDays,
      monthDays,
      basisDays,
      lopDays: lop,
      overtimeDays: Number(ot.d),
      adjustments,
      rules,
    });
    const notes: string[] = [];
    if (activeDays < monthDays)
      notes.push(`Paid for ${activeDays} of ${monthDays} days (joining, leaving or a new salary).`);
    if (lop) notes.push(`${lop} day(s) loss of pay from attendance.`);
    const detail: PayslipDetail = {
      name: prof?.name ?? '',
      designation: prof?.designation ?? 'Staff',
      employeeCode: prof?.code ?? null,
      structure: st.lines,
      earnings: pay.earnings,
      deductions: pay.deductions,
      employer: pay.employer,
      activeDays,
      monthDays,
      basisDays,
      notes,
    };
    return {
      workingDays: String(basisDays),
      lopDays: String(lop),
      overtimeDays: ot.d,
      gross: pay.gross,
      deductions: pay.totalDeductions,
      net: pay.net,
      employerCost: pay.employerCost,
      adjustments,
      detail,
    };
  }

  private async refreshTotals(tx: Transaction, runId: string) {
    await tx.execute(sql`
      update payroll_runs r set gross = t.g, deductions = t.d, net = t.n, employer_cost = t.e
      from (select coalesce(sum(gross), 0) g, coalesce(sum(deductions), 0) d, coalesce(sum(net), 0) n,
              coalesce(sum(employer_cost), 0) e from payslips where run_id = ${runId}) t
      where r.id = ${runId}`);
  }

  /** Works out (or works out again) a draft payroll for a month. Adjustments are kept. */
  generate(access: TenantAccess, campusId: string, month: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, campusId, 'payroll.manage');
      const today = await campusToday(tx, campusId);
      if (`${month}-01` > today)
        throw new AppError('VALIDATION_FAILED', 'That month has not started');
      let [run] = await tx
        .select()
        .from(runs)
        .where(and(eq(runs.campusId, campusId), eq(runs.month, month)));
      if (run && run.status !== 'draft')
        throw new AppError('CONFLICT', 'This month is already approved');
      if (!run) {
        [run] = await tx
          .insert(runs)
          .values({ tenantId: access.tenantId, campusId, month, createdBy: access.userId })
          .returning();
      }
      // Slips keep their ids (and adjustments) when the month is worked out again.
      const kept = new Map(
        (
          await tx
            .select({ id: slips.id, m: slips.membershipId, a: slips.adjustments })
            .from(slips)
            .where(eq(slips.runId, run!.id))
        ).map((r) => [r.m, r]),
      );
      const rules = await this.rules(tx, campusId);
      const { from, to } = monthRange(month);
      const working = (await workingDates(tx, campusId, from, to)).length;
      let made = 0;
      const skipped: string[] = [];
      const done = new Set<string>();
      for (const s of await staffOf(tx, campusId)) {
        const old = kept.get(s.membershipId);
        const slip = await this.computeSlip(
          tx,
          campusId,
          month,
          s.membershipId,
          old?.a ?? [],
          rules,
          working,
        );
        if (!slip) {
          skipped.push(s.name);
          continue;
        }
        if (old) {
          await tx.update(slips).set(slip).where(eq(slips.id, old.id));
          done.add(old.id);
        } else {
          await tx.insert(slips).values({
            tenantId: access.tenantId,
            runId: run!.id,
            membershipId: s.membershipId,
            ...slip,
          });
        }
        made++;
      }
      const stale = [...kept.values()].filter((k) => !done.has(k.id)).map((k) => k.id);
      if (stale.length) await tx.delete(slips).where(inArray(slips.id, stale));
      await this.refreshTotals(tx, run!.id);
      await this.audit.record(tx, access, {
        action: 'payroll.generated',
        entity: 'payroll_run',
        entityId: run!.id,
        campusId,
        diff: { month, slips: made },
      });
      return { id: run!.id, slips: made, skipped };
    });
  }

  runsList(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(
          tx,
          access,
          campusId,
          access.has('payroll.manage', campusId) ? 'payroll.manage' : 'payroll.approve',
        );
        return {
          items: (
            await tx.execute(sql`
              select r.id, r.month, r.status, r.gross, r.deductions, r.net, r.employer_cost as "employerCost",
                (select count(*)::int from payslips p where p.run_id = r.id) as staff, r.paid_on::text as "paidOn"
              from payroll_runs r where r.campus_id = ${campusId} order by r.month desc limit 36`)
          ).rows.map((r) => ({
            ...r,
            gross: Number(r.gross),
            deductions: Number(r.deductions),
            net: Number(r.net),
            employerCost: Number(r.employerCost),
          })),
          canManage: access.has('payroll.manage', campusId),
          canApprove: access.has('payroll.approve', campusId),
        };
      },
      { readOnly: true },
    );
  }

  private async runRow(tx: Transaction, access: TenantAccess, id: string) {
    const [r] = await tx.select().from(runs).where(eq(runs.id, id));
    if (
      !r ||
      (!access.has('payroll.manage', r.campusId) && !access.has('payroll.approve', r.campusId))
    )
      throw notFound('Payroll');
    return r;
  }

  run(access: TenantAccess, id: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const r = await this.runRow(tx, access, id);
        const items = (await tx.select().from(slips).where(eq(slips.runId, id))).sort((a, b) =>
          a.detail.name.localeCompare(b.detail.name),
        );
        return {
          run: r,
          slips: items.map((s) => ({
            id: s.id,
            membershipId: s.membershipId,
            name: s.detail.name,
            designation: s.detail.designation,
            workingDays: Number(s.workingDays),
            lopDays: Number(s.lopDays),
            overtimeDays: Number(s.overtimeDays),
            gross: s.gross,
            deductions: s.deductions,
            net: s.net,
            employerCost: s.employerCost,
            adjustments: s.adjustments,
            notes: s.detail.notes,
          })),
          canManage: access.has('payroll.manage', r.campusId),
          canApprove: access.has('payroll.approve', r.campusId) && r.createdBy !== access.userId,
        };
      },
      { readOnly: true },
    );
  }

  adjust(access: TenantAccess, slipId: string, adjustments: SalaryLine[]) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [s] = await tx.select().from(slips).where(eq(slips.id, slipId));
      if (!s) throw notFound('Payslip');
      const r = await this.runRow(tx, access, s.runId);
      if (!access.has('payroll.manage', r.campusId)) throw notFound('Payslip');
      if (r.status !== 'draft') throw new AppError('CONFLICT', 'This payroll is approved');
      const rules = await this.rules(tx, r.campusId);
      const { from, to } = monthRange(r.month);
      const slip = await this.computeSlip(
        tx,
        r.campusId,
        r.month,
        s.membershipId,
        adjustments,
        rules,
        (await workingDates(tx, r.campusId, from, to)).length,
      );
      if (!slip) throw new AppError('CONFLICT', 'No salary applies this month');
      await tx.update(slips).set(slip).where(eq(slips.id, slipId));
      await this.refreshTotals(tx, r.id);
      await this.audit.record(tx, access, {
        action: 'payroll.slip_adjusted',
        entity: 'payroll_run',
        entityId: r.id,
        campusId: r.campusId,
        diff: { membershipId: s.membershipId, adjustments },
      });
      return { net: slip.net };
    });
  }

  removeDraft(access: TenantAccess, id: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const r = await this.runRow(tx, access, id);
      if (!access.has('payroll.manage', r.campusId)) throw notFound('Payroll');
      if (r.status !== 'draft')
        throw new AppError('CONFLICT', 'An approved payroll cannot be deleted');
      await tx.delete(runs).where(eq(runs.id, id));
      await this.audit.record(tx, access, {
        action: 'payroll.draft_deleted',
        entity: 'payroll_run',
        entityId: id,
        campusId: r.campusId,
        diff: { month: r.month },
      });
      return { id };
    });
  }

  /** Locks the slips and posts: salaries and employer contributions → payable and deductions. */
  approve(access: TenantAccess, id: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const r = await this.runRow(tx, access, id);
      if (!access.has('payroll.approve', r.campusId))
        throw new AppError('FORBIDDEN', 'Only an approver can approve payroll');
      if (r.createdBy === access.userId)
        throw new AppError('FORBIDDEN', 'Someone else must approve the payroll you prepared');
      if (r.status !== 'draft') throw new AppError('CONFLICT', 'Already approved');
      const [t] = (
        await tx.execute(sql`
          select coalesce(sum(gross), 0)::bigint g, coalesce(sum(deductions), 0)::bigint d,
            coalesce(sum(net), 0)::bigint n, coalesce(sum(employer_cost), 0)::bigint e, count(*)::int c
          from payslips where run_id = ${id}`)
      ).rows as Array<{ g: string; d: string; n: string; e: string; c: number }>;
      if (!t || !t.c) throw new AppError('CONFLICT', 'There are no payslips in this payroll');
      const books = await ensureFeeBooks(tx, access.tenantId);
      const g = Number(t.g);
      const e = Number(t.e);
      const entries = [
        { accountId: books.accounts.salaries, debit: g },
        ...(e ? [{ accountId: books.accounts.employer_contributions, debit: e }] : []),
        { accountId: books.accounts.salary_payable, credit: Number(t.n) },
        ...(Number(t.d) + e
          ? [{ accountId: books.accounts.salary_deductions, credit: Number(t.d) + e }]
          : []),
      ].filter((x) => (x.debit ?? x.credit ?? 0) > 0);
      const { to } = monthRange(r.month);
      const today = await campusToday(tx, r.campusId);
      const [journalId] = await postJournals(
        tx,
        { tenantId: access.tenantId, userId: access.userId },
        [
          {
            campusId: r.campusId,
            postedOn: to < today ? to : today,
            sourceType: 'payroll',
            sourceId: id,
            memo: `Salaries for ${r.month}`,
            entries,
          },
        ],
      );
      await tx
        .update(runs)
        .set({
          status: 'approved',
          approvedBy: access.userId,
          approvedAt: new Date(),
          accrualJournalId: journalId,
        })
        .where(eq(runs.id, id));
      await this.audit.record(tx, access, {
        action: 'payroll.approved',
        entity: 'payroll_run',
        entityId: id,
        campusId: r.campusId,
        diff: { month: r.month, net: Number(t.n), staff: t.c },
      });
      return { id, status: 'approved' };
    });
  }

  pay(
    access: TenantAccess,
    id: string,
    input: { mode: 'bank_transfer' | 'cash' | 'cheque'; paidOn: string; reference: string },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const r = await this.runRow(tx, access, id);
      if (!access.has('payroll.manage', r.campusId)) throw notFound('Payroll');
      if (r.status !== 'approved')
        throw new AppError('CONFLICT', r.status === 'draft' ? 'Approve it first' : 'Already paid');
      if (input.paidOn > (await campusToday(tx, r.campusId)))
        throw new AppError('VALIDATION_FAILED', 'The date is in the future');
      const books = await ensureFeeBooks(tx, access.tenantId);
      const [journalId] = await postJournals(
        tx,
        { tenantId: access.tenantId, userId: access.userId },
        [
          {
            campusId: r.campusId,
            postedOn: input.paidOn,
            sourceType: 'payroll_payment',
            sourceId: id,
            memo: `Salaries paid for ${r.month}${input.reference ? `, ref. ${input.reference}` : ''}`.slice(
              0,
              200,
            ),
            entries: [
              { accountId: books.accounts.salary_payable, debit: r.net },
              {
                accountId: input.mode === 'cash' ? books.accounts.cash : books.accounts.bank,
                credit: r.net,
              },
            ],
          },
        ],
      );
      await tx
        .update(runs)
        .set({
          status: 'paid',
          paidOn: input.paidOn,
          paidBy: access.userId,
          payMode: input.mode,
          payReference: input.reference,
          paymentJournalId: journalId,
        })
        .where(eq(runs.id, id));
      await this.audit.record(tx, access, {
        action: 'payroll.paid',
        entity: 'payroll_run',
        entityId: id,
        campusId: r.campusId,
        diff: { month: r.month, mode: input.mode, net: r.net },
      });
      return { id, status: 'paid' };
    });
  }

  /** The bank-transfer sheet: one row per person with their account and net pay. */
  bankSheet(access: TenantAccess, id: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const r = await this.runRow(tx, access, id);
      if (!access.has('payroll.manage', r.campusId)) throw notFound('Payroll');
      if (r.status === 'draft') throw new AppError('CONFLICT', 'Approve the payroll first');
      const rows = (
        await tx.execute(sql`
            select p.detail->>'name' as name, p.detail->>'employeeCode' as code, sp.bank_name as bank,
              sp.bank_account as account, sp.bank_ifsc as ifsc, p.net
            from payslips p left join staff_profiles sp on sp.tenant_id = p.tenant_id and sp.membership_id = p.membership_id
            where p.run_id = ${id} and p.net > 0 order by 1`)
      ).rows as Array<{
        name: string;
        code: string | null;
        bank: string | null;
        account: string | null;
        ifsc: string | null;
        net: string;
      }>;
      await this.audit.record(tx, access, {
        action: 'payroll.bank_sheet_downloaded',
        entity: 'payroll_run',
        entityId: id,
        campusId: r.campusId,
        diff: { month: r.month, rows: rows.length },
      });
      const table: Table = {
        title: `Salaries ${r.month}`,
        columns: [
          { key: 'name', label: 'Name', width: 26 },
          { key: 'code', label: 'Employee code', width: 14 },
          { key: 'bank', label: 'Bank', width: 18 },
          { key: 'account', label: 'Account number', width: 20 },
          { key: 'ifsc', label: 'IFSC', width: 14 },
          { key: 'net', label: 'Amount (Rs.)', money: true },
        ],
        rows: rows.map((x) => ({
          name: x.name,
          code: x.code,
          bank: x.bank ?? '',
          account: x.account || 'MISSING',
          ifsc: x.ifsc || 'MISSING',
          net: Number(x.net),
        })),
        totals: {
          name: 'Total',
          code: '',
          bank: '',
          account: '',
          ifsc: '',
          net: rows.reduce((n, x) => n + Number(x.net), 0),
        },
      };
      return { data: null, table, month: r.month };
    });
  }

  /* ------------------------------------------------ slips ------------------------------------------------ */

  /** My payslips from approved payrolls. */
  mySlips(access: TenantAccess) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => ({
        items: (
          await tx.execute(sql`
            select p.id, r.month, r.status, p.working_days as "workingDays", p.lop_days as "lopDays",
              p.gross, p.deductions, p.net
            from payslips p join payroll_runs r on r.tenant_id = p.tenant_id and r.id = p.run_id
            where p.membership_id = ${access.membershipId} and r.status <> 'draft'
            order by r.month desc limit 36`)
        ).rows.map((r) => ({
          ...r,
          gross: Number(r.gross),
          deductions: Number(r.deductions),
          net: Number(r.net),
        })),
      }),
      { readOnly: true },
    );
  }

  slipPdf(access: TenantAccess, slipId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const [s] = await tx.select().from(slips).where(eq(slips.id, slipId));
        if (!s) throw notFound('Payslip');
        const [r] = await tx.select().from(runs).where(eq(runs.id, s.runId));
        const own = s.membershipId === access.membershipId;
        const office =
          access.has('payroll.manage', r!.campusId) || access.has('payroll.approve', r!.campusId);
        if ((!own || r!.status === 'draft') && !office) throw notFound('Payslip');
        const [meta] = (
          await tx.execute(sql`
            select t.name as school, concat_ws(', ', c.name, c.address) as address,
              sp.bank_name as bank, sp.bank_account as account, sp.pan
            from campuses c join tenants t on t.id = c.tenant_id
            left join staff_profiles sp on sp.tenant_id = c.tenant_id and sp.membership_id = ${s.membershipId}
            where c.id = ${r!.campusId}`)
        ).rows as Array<{
          school: string;
          address: string;
          bank: string | null;
          account: string | null;
          pan: string | null;
        }>;
        const bytes = await renderPayslipPdf(
          {
            school: meta!.school,
            address: meta!.address,
            month: r!.month,
            draft: r!.status === 'draft',
            detail: s.detail,
            workingDays: Number(s.workingDays),
            lopDays: Number(s.lopDays),
            gross: s.gross,
            deductions: s.deductions,
            net: s.net,
            bank: meta!.account
              ? `${meta!.bank ?? ''} ${`XXXX${meta!.account.slice(-4)}`}`.trim()
              : null,
            pan: meta!.pan,
          },
          await this.themes.brandFor(tx, r!.campusId),
        );
        return {
          bytes,
          fileName: `payslip-${r!.month}-${s.detail.name.replace(/[^A-Za-z0-9]+/g, '-')}.pdf`,
        };
      },
      { readOnly: true },
    );
  }

  /** Designation-wise pay for a run, and one person's slips over time. */
  report(access: TenantAccess, campusId: string, membershipId?: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(
          tx,
          access,
          campusId,
          access.has('payroll.manage', campusId) ? 'payroll.manage' : 'payroll.approve',
        );
        const [latest] = (
          await tx.execute(
            sql`select id, month from payroll_runs where campus_id = ${campusId} order by month desc limit 1`,
          )
        ).rows as Array<{ id: string; month: string }>;
        const designations = latest
          ? (
              (
                await tx.execute(sql`
                  select detail->>'designation' as designation, count(*)::int as staff,
                    avg(net)::bigint as avg, min(net)::bigint as min, max(net)::bigint as max, sum(gross)::bigint as gross
                  from payslips where run_id = ${latest.id} group by 1 order by gross desc`)
              ).rows as Array<Record<string, string | number>>
            ).map((r) => ({
              ...r,
              avg: Number(r.avg),
              min: Number(r.min),
              max: Number(r.max),
              gross: Number(r.gross),
            }))
          : [];
        const history = membershipId
          ? (
              (
                await tx.execute(sql`
                  select r.month, p.gross, p.deductions, p.net, p.lop_days as "lopDays"
                  from payslips p join payroll_runs r on r.tenant_id = p.tenant_id and r.id = p.run_id
                  where p.membership_id = ${membershipId} and r.campus_id = ${campusId} order by r.month`)
              ).rows as Array<Record<string, string>>
            ).map((r) => ({
              month: r.month,
              gross: Number(r.gross),
              deductions: Number(r.deductions),
              net: Number(r.net),
              lopDays: Number(r.lopDays),
            }))
          : [];
        return { month: latest?.month ?? null, designations, history };
      },
      { readOnly: true },
    );
  }
}
