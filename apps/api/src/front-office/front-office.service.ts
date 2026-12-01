import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, newId, notFound } from '@school-erp/shared';
import {
  COMPLAINT_STATUS_LABEL,
  DESK_LOG_LABEL,
  VISITOR_PURPOSE_LABEL,
} from '@school-erp/validation';
import type {
  ComplaintCategory,
  ComplaintUpdateInput,
  DeskLogInput,
  GatePassInput,
  VisitorInput,
} from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { assertCampus } from '../academic/campus-check.js';
import { NotifyService } from '../messaging/notify.service.js';
import type { Table } from '../common/tabular.js';
import { campusToday, campusTz, isStaffOf, staffOf } from '../staff/staff-common.js';

const FO = 'frontoffice.manage';
const CM = 'complaints.manage';
const visitors = schema.visitors;
const passes = schema.gatePasses;
const logs = schema.deskLogs;
const complaints = schema.complaints;

const timeIn = (tz: string, d: Date) =>
  d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: tz });

/**
 * The front desk: visitor book, gate passes for students leaving early, the call and post log,
 * and complaints. Visitor and gate-pass records are kept for good (only checked out or
 * cancelled). Complaints come from the desk or from parents in the app, and are resolved by
 * someone with `complaints.manage` or the staff member they are assigned to.
 */
@Injectable()
export class FrontOfficeService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
  ) {}

  /** Next running number for a campus; the advisory lock keeps two desks from taking the same. */
  private async next(
    tx: Transaction,
    table: 'visitors' | 'gate_passes' | 'complaints',
    campusId: string,
  ) {
    const col = table === 'complaints' ? sql.raw('number') : sql.raw('pass_no');
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${table}:${campusId}`}))`);
    const [r] = (
      await tx.execute(
        sql`select coalesce(max(${col}), 0)::int + 1 as n from ${sql.raw(table)} where campus_id = ${campusId}`,
      )
    ).rows as Array<{ n: number }>;
    return r!.n;
  }

  /** The campus's local day as [start, end) timestamps. */
  private dayWhere(col: SQL, tz: string, from: string, to: string) {
    return sql`(${col} at time zone ${tz})::date between ${from}::date and ${to}::date`;
  }

  /* ------------------------------------------- visitors ------------------------------------------- */

  addVisitor(access: TenantAccess, input: VisitorInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, FO);
      const passNo = await this.next(tx, 'visitors', input.campusId);
      const id = newId();
      await tx.insert(visitors).values({
        id,
        tenantId: access.tenantId,
        ...input,
        passNo,
        createdBy: access.userId,
      });
      return { id, passNo };
    });
  }

  checkOut(access: TenantAccess, id: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [v] = await tx.select().from(visitors).where(eq(visitors.id, id));
      if (!v || !access.has(FO, v.campusId)) throw notFound('Visitor');
      if (v.outAt) throw new AppError('CONFLICT', 'Already checked out');
      await tx
        .update(visitors)
        .set({ outAt: new Date(), checkedOutBy: access.userId })
        .where(eq(visitors.id, id));
      return { id };
    });
  }

  visitorRows(
    tx: Transaction,
    campusId: string,
    tz: string,
    from: string,
    to: string,
    inside: boolean,
  ) {
    return tx.execute(sql`
      select v.id, v.pass_no as "passNo", v.name, v.phone, v.purpose, v.to_meet as "toMeet", v.people,
        v.note, v.in_at as "inAt", v.out_at as "outAt", u.full_name as "enteredBy"
      from visitors v left join users u on u.id = v.created_by
      where v.campus_id = ${campusId}
        and ${inside ? sql`v.out_at is null` : this.dayWhere(sql`v.in_at`, tz, from, to)}
      order by v.in_at desc limit 1000`);
  }

  visitorsList(
    access: TenantAccess,
    q: { campusId: string; from?: string; to?: string; inside?: boolean },
  ) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, q.campusId, FO);
        const tz = await campusTz(tx, q.campusId);
        const today = await campusToday(tx, q.campusId);
        const from = q.from ?? today;
        const to = q.to ?? from;
        const rows = (await this.visitorRows(tx, q.campusId, tz, from, to, Boolean(q.inside))).rows;
        const [inside] = (
          await tx.execute(
            sql`select count(*)::int as n from visitors where campus_id = ${q.campusId} and out_at is null`,
          )
        ).rows as Array<{ n: number }>;
        return { items: rows, insideNow: inside!.n, from, to, timezone: tz };
      },
      { readOnly: true },
    );
  }

  visitorBook(access: TenantAccess, q: { campusId: string; from: string; to: string }) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, q.campusId, FO);
      const tz = await campusTz(tx, q.campusId);
      const rows = (await this.visitorRows(tx, q.campusId, tz, q.from, q.to, false)).rows as Array<{
        passNo: number;
        name: string;
        phone: string;
        purpose: keyof typeof VISITOR_PURPOSE_LABEL;
        toMeet: string;
        people: number;
        inAt: string;
        outAt: string | null;
        note: string;
      }>;
      await this.audit.record(tx, access, {
        action: 'frontoffice.visitor_book_exported',
        entity: 'campus',
        entityId: q.campusId,
        campusId: q.campusId,
        diff: { from: q.from, to: q.to, rows: rows.length },
      });
      const stamp = (s: string | null) =>
        s
          ? new Date(s).toLocaleString('en-IN', {
              dateStyle: 'medium',
              timeStyle: 'short',
              timeZone: tz,
            })
          : '';
      const table: Table = {
        title: `Visitor book ${q.from} to ${q.to}`,
        columns: [
          { key: 'passNo', label: 'Pass no.' },
          { key: 'name', label: 'Visitor' },
          { key: 'phone', label: 'Mobile' },
          { key: 'people', label: 'People' },
          { key: 'purpose', label: 'Purpose' },
          { key: 'toMeet', label: 'To meet' },
          { key: 'inAt', label: 'In' },
          { key: 'outAt', label: 'Out' },
          { key: 'note', label: 'Note' },
        ],
        rows: rows.map((r) => ({
          ...r,
          purpose: VISITOR_PURPOSE_LABEL[r.purpose] ?? r.purpose,
          inAt: stamp(r.inAt),
          outAt: stamp(r.outAt),
        })),
      };
      return table;
    });
  }

  /* ------------------------------------------ gate passes ------------------------------------------ */

  issuePass(access: TenantAccess, input: GatePassInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, FO);
      const [st] = await tx
        .select({ campusId: schema.students.campusId, status: schema.students.status })
        .from(schema.students)
        .where(eq(schema.students.id, input.studentId));
      if (!st || st.campusId !== input.campusId) throw notFound('Student');
      if (st.status !== 'active') throw new AppError('CONFLICT', 'The student is not active');
      const passNo = await this.next(tx, 'gate_passes', input.campusId);
      const id = newId();
      const now = new Date();
      await tx.insert(passes).values({
        id,
        tenantId: access.tenantId,
        ...input,
        passNo,
        outAt: now,
        issuedBy: access.userId,
      });
      await this.audit.record(tx, access, {
        action: 'frontoffice.gate_pass_issued',
        entity: 'student',
        entityId: input.studentId,
        campusId: input.campusId,
        diff: { passNo, pickedBy: input.pickedBy, relation: input.relation },
      });
      await this.notify.gatePass(
        tx,
        { tenantId: access.tenantId, requestId: access.requestId, userId: access.userId },
        {
          studentId: input.studentId,
          pickedBy: input.pickedBy,
          relation: input.relation,
          time: timeIn(await campusTz(tx, input.campusId), now),
        },
      );
      return { id, passNo };
    });
  }

  cancelPass(access: TenantAccess, id: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [p] = await tx.select().from(passes).where(eq(passes.id, id));
      if (!p || !access.has(FO, p.campusId)) throw notFound('Gate pass');
      if (p.cancelledAt) throw new AppError('CONFLICT', 'Already cancelled');
      await tx
        .update(passes)
        .set({ cancelledAt: new Date(), cancelledBy: access.userId })
        .where(eq(passes.id, id));
      await this.audit.record(tx, access, {
        action: 'frontoffice.gate_pass_cancelled',
        entity: 'student',
        entityId: p.studentId,
        campusId: p.campusId,
        diff: { passNo: p.passNo },
      });
      return { id };
    });
  }

  passesList(access: TenantAccess, q: { campusId: string; from?: string; to?: string }) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, q.campusId, FO);
        const tz = await campusTz(tx, q.campusId);
        const today = await campusToday(tx, q.campusId);
        const from = q.from ?? today;
        const to = q.to ?? from;
        const items = (
          await tx.execute(sql`
            select p.id, p.pass_no as "passNo", p.student_id as "studentId",
              trim(s.first_name || ' ' || s.last_name) as "studentName", s.admission_number as "admissionNumber",
              (select gl.name || ' ' || sec.name from student_enrollments e
                 join sections sec on sec.tenant_id = e.tenant_id and sec.id = e.section_id
                 join grade_levels gl on gl.tenant_id = sec.tenant_id and gl.id = sec.grade_level_id
                 join academic_years y on y.tenant_id = e.tenant_id and y.id = e.academic_year_id
                 where e.tenant_id = s.tenant_id and e.student_id = s.id order by y.starts_on desc limit 1) as "className",
              p.out_at as "outAt", p.reason, p.picked_by as "pickedBy", p.relation, p.phone, p.note,
              p.cancelled_at as "cancelledAt", u.full_name as "issuedBy"
            from gate_passes p
            join students s on s.tenant_id = p.tenant_id and s.id = p.student_id
            left join users u on u.id = p.issued_by
            where p.campus_id = ${q.campusId} and ${this.dayWhere(sql`p.out_at`, tz, from, to)}
            order by p.out_at desc limit 1000`)
        ).rows;
        return { items, from, to, timezone: tz };
      },
      { readOnly: true },
    );
  }

  /* ------------------------------------------- desk log ------------------------------------------- */

  addLog(access: TenantAccess, input: DeskLogInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, FO);
      if (input.onDate > (await campusToday(tx, input.campusId)))
        throw new AppError('VALIDATION_FAILED', 'The date is in the future');
      const id = newId();
      await tx
        .insert(logs)
        .values({ id, tenantId: access.tenantId, ...input, createdBy: access.userId });
      return { id };
    });
  }

  updateLog(
    access: TenantAccess,
    id: string,
    input: { done?: boolean; followUpOn?: string | null; note?: string },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [l] = await tx.select().from(logs).where(eq(logs.id, id));
      if (!l || !access.has(FO, l.campusId)) throw notFound('Entry');
      if (input.followUpOn && input.followUpOn < l.onDate)
        throw new AppError('VALIDATION_FAILED', 'Follow up on or after the date');
      await tx.update(logs).set(input).where(eq(logs.id, id));
      return { id };
    });
  }

  removeLog(access: TenantAccess, id: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [l] = await tx.select().from(logs).where(eq(logs.id, id));
      if (!l || !access.has(FO, l.campusId)) throw notFound('Entry');
      if (l.createdBy !== access.userId)
        throw new AppError('FORBIDDEN', 'Only the person who entered it can delete it');
      await tx.delete(logs).where(eq(logs.id, id));
      return { id };
    });
  }

  logsList(
    access: TenantAccess,
    q: { campusId: string; from?: string; to?: string; kind?: string; followUps?: boolean },
  ) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, q.campusId, FO);
        const today = await campusToday(tx, q.campusId);
        const from = q.from ?? today;
        const to = q.to ?? from;
        const where = q.followUps
          ? sql`l.follow_up_on is not null and not l.done and l.follow_up_on <= ${today}`
          : sql`l.on_date between ${from} and ${to}`;
        const items = (
          await tx.execute(sql`
            select l.id, l.kind, l.on_date::text as "onDate", l.party, l.phone, l.subject, l.reference, l.note,
              l.follow_up_on::text as "followUpOn", l.done, u.full_name as "enteredBy",
              l.created_by = ${access.userId} as mine
            from desk_logs l left join users u on u.id = l.created_by
            where l.campus_id = ${q.campusId} and ${where}
              ${q.kind && q.kind in DESK_LOG_LABEL ? sql`and l.kind = ${q.kind}` : sql``}
            order by l.on_date desc, l.created_at desc limit 1000`)
        ).rows;
        const [due] = (
          await tx.execute(sql`
            select count(*)::int as n from desk_logs
            where campus_id = ${q.campusId} and follow_up_on is not null and not done and follow_up_on <= ${today}`)
        ).rows as Array<{ n: number }>;
        return { items, followUpsDue: due!.n, from, to };
      },
      { readOnly: true },
    );
  }

  /* ------------------------------------------ complaints ------------------------------------------ */

  addDeskComplaint(
    access: TenantAccess,
    input: {
      campusId: string;
      fromName: string;
      phone: string;
      studentId: string | null;
      category: ComplaintCategory;
      description: string;
    },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      if (!access.has(FO, input.campusId) && !access.has(CM, input.campusId))
        throw notFound('Campus');
      await assertCampus(tx, access, input.campusId, access.has(FO, input.campusId) ? FO : CM);
      if (input.studentId) {
        const [st] = await tx
          .select({ campusId: schema.students.campusId })
          .from(schema.students)
          .where(eq(schema.students.id, input.studentId));
        if (!st || st.campusId !== input.campusId) throw notFound('Student');
      }
      return this.insertComplaint(tx, access, { ...input, source: 'desk' });
    });
  }

  private async insertComplaint(
    tx: Transaction,
    access: TenantAccess,
    c: {
      campusId: string;
      source: 'desk' | 'parent';
      fromName: string;
      phone: string;
      studentId: string | null;
      category: ComplaintCategory;
      description: string;
    },
  ) {
    const number = await this.next(tx, 'complaints', c.campusId);
    const id = newId();
    await tx.insert(complaints).values({
      id,
      tenantId: access.tenantId,
      ...c,
      number,
      createdBy: access.userId,
    });
    await this.audit.record(tx, access, {
      action: 'complaint.created',
      entity: 'complaint',
      entityId: id,
      campusId: c.campusId,
      diff: { number, source: c.source, category: c.category },
    });
    return { id, number };
  }

  /** A parent's complaint about one of their own children. */
  addParentComplaint(
    access: TenantAccess,
    input: { studentId: string; category: ComplaintCategory; description: string },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [g] = (
        await tx.execute(sql`
          select g.full_name as name, g.phone, s.campus_id as "campusId"
          from guardians g
          join student_guardians sg on sg.tenant_id = g.tenant_id and sg.guardian_id = g.id
          join students s on s.tenant_id = sg.tenant_id and s.id = sg.student_id
          where g.user_id = ${access.userId} and s.id = ${input.studentId} limit 1`)
      ).rows as Array<{ name: string; phone: string | null; campusId: string }>;
      if (!g) throw notFound('Student');
      // At most 5 open complaints at a time from one parent, so the list stays useful.
      const [open] = (
        await tx.execute(sql`
          select count(*)::int as n from complaints
          where created_by = ${access.userId} and source = 'parent' and status <> 'resolved'`)
      ).rows as Array<{ n: number }>;
      if (open!.n >= 5)
        throw new AppError(
          'CONFLICT',
          'You have 5 open complaints; the school will reply to those first',
        );
      const phone = /^[0-9]{10}$/.test(g.phone ?? '') ? g.phone! : '';
      return this.insertComplaint(tx, access, {
        campusId: g.campusId,
        source: 'parent',
        fromName: g.name.slice(0, 80),
        phone,
        studentId: input.studentId,
        category: input.category,
        description: input.description,
      });
    });
  }

  myComplaints(access: TenantAccess) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => ({
        items: (
          await tx.execute(sql`
            select c.id, c.number, c.category, c.description, c.status, c.resolution,
              c.created_at as "createdAt", c.resolved_at as "resolvedAt",
              trim(s.first_name || ' ' || s.last_name) as "studentName"
            from complaints c left join students s on s.tenant_id = c.tenant_id and s.id = c.student_id
            where c.created_by = ${access.userId} and c.source = 'parent'
            order by c.created_at desc limit 50`)
        ).rows,
      }),
      { readOnly: true },
    );
  }

  complaintsList(access: TenantAccess, q: { campusId: string; status?: string; mine?: boolean }) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const manage = access.has(CM, q.campusId);
        const desk = access.has(FO, q.campusId);
        // Everyone else on staff sees only complaints assigned to them.
        if (!manage && !desk && !(await isStaffOf(tx, access.membershipId, q.campusId)))
          throw notFound('Campus');
        const onlyMine = q.mine || (!manage && !desk);
        const status =
          q.status === 'open'
            ? sql`and c.status <> 'resolved'`
            : q.status && q.status in COMPLAINT_STATUS_LABEL
              ? sql`and c.status = ${q.status}`
              : sql``;
        const items = (
          await tx.execute(sql`
            select c.id, c.number, c.source, c.from_name as "fromName", c.phone, c.category, c.description,
              c.status, c.resolution, c.created_at as "createdAt", c.resolved_at as "resolvedAt",
              c.assigned_to as "assignedTo", au.full_name as "assignedName",
              c.student_id as "studentId", trim(s.first_name || ' ' || s.last_name) as "studentName",
              s.admission_number as "admissionNumber"
            from complaints c
            left join students s on s.tenant_id = c.tenant_id and s.id = c.student_id
            left join tenant_memberships am on am.tenant_id = c.tenant_id and am.id = c.assigned_to
            left join users au on au.id = am.user_id
            where c.campus_id = ${q.campusId} ${status}
              ${onlyMine ? sql`and c.assigned_to = ${access.membershipId}` : sql``}
            order by (c.status = 'resolved'), c.created_at desc limit 500`)
        ).rows;
        const [counts] = (
          await tx.execute(sql`
            select count(*) filter (where status = 'open')::int as open,
              count(*) filter (where status = 'in_progress')::int as "inProgress",
              count(*) filter (where status = 'resolved' and resolved_at > now() - interval '30 days')::int as "resolved30"
            from complaints where campus_id = ${q.campusId}
              ${onlyMine ? sql`and assigned_to = ${access.membershipId}` : sql``}`)
        ).rows as Array<{ open: number; inProgress: number; resolved30: number }>;
        return {
          items,
          counts,
          canManage: manage,
          canTake: desk || manage,
          myId: access.membershipId,
        };
      },
      { readOnly: true },
    );
  }

  /** Who a complaint can be assigned to. */
  assignable(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, CM);
        return {
          items: (await staffOf(tx, campusId)).map((s) => ({
            membershipId: s.membershipId,
            name: s.name,
            designation: s.designation,
          })),
        };
      },
      { readOnly: true },
    );
  }

  updateComplaint(access: TenantAccess, id: string, input: ComplaintUpdateInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [c] = await tx.select().from(complaints).where(eq(complaints.id, id));
      if (!c) throw notFound('Complaint');
      const manage = access.has(CM, c.campusId);
      const assignee = c.assignedTo === access.membershipId;
      if (!manage && !assignee) throw notFound('Complaint');
      if (!manage && (input.assignedTo !== undefined || input.category !== undefined))
        throw new AppError('FORBIDDEN', 'Only complaint managers can reassign or recategorise');
      if (input.assignedTo && !(await isStaffOf(tx, input.assignedTo, c.campusId)))
        throw notFound('Staff member');
      const set: Partial<typeof complaints.$inferInsert> = { updatedAt: new Date() };
      if (input.category) set.category = input.category;
      if (input.assignedTo !== undefined) set.assignedTo = input.assignedTo;
      if (input.resolution !== undefined) set.resolution = input.resolution;
      if (input.status && input.status !== c.status) {
        set.status = input.status;
        set.resolvedAt = input.status === 'resolved' ? new Date() : null;
        if (input.status === 'resolved' && !(input.resolution ?? c.resolution).trim())
          throw new AppError('VALIDATION_FAILED', 'Say how it was resolved', {
            fields: { resolution: 'Say how it was resolved' },
          });
        if (input.status === 'open')
          throw new AppError('CONFLICT', 'A complaint goes back to "being looked into", not open');
      }
      // Assigning someone starts the work on it.
      if (input.assignedTo && c.status === 'open' && !set.status) set.status = 'in_progress';
      await tx.update(complaints).set(set).where(eq(complaints.id, id));
      await this.audit.record(tx, access, {
        action: 'complaint.updated',
        entity: 'complaint',
        entityId: id,
        campusId: c.campusId,
        diff: { ...input },
      });
      if (set.status === 'resolved' && c.source === 'parent' && c.studentId && c.createdBy)
        await this.notify.complaintResolved(
          tx,
          { tenantId: access.tenantId, requestId: access.requestId, userId: access.userId },
          { number: c.number, userId: c.createdBy, studentId: c.studentId },
        );
      return { id, status: set.status ?? c.status };
    });
  }

  /** The day at the desk in numbers, for the front-office home. */
  today(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, FO);
        const tz = await campusTz(tx, campusId);
        const today = await campusToday(tx, campusId);
        const [r] = (
          await tx.execute(sql`
            select
              (select count(*)::int from visitors where campus_id = ${campusId} and ${this.dayWhere(sql`in_at`, tz, today, today)}) as visitors,
              (select count(*)::int from visitors where campus_id = ${campusId} and out_at is null) as inside,
              (select count(*)::int from gate_passes where campus_id = ${campusId} and cancelled_at is null and ${this.dayWhere(sql`out_at`, tz, today, today)}) as "gatePasses",
              (select count(*)::int from desk_logs where campus_id = ${campusId} and on_date = ${today}) as logs,
              (select count(*)::int from desk_logs where campus_id = ${campusId} and follow_up_on is not null and not done and follow_up_on <= ${today}) as "followUps",
              (select count(*)::int from complaints where campus_id = ${campusId} and status <> 'resolved') as complaints`)
        ).rows as Array<Record<string, number>>;
        return { today, ...r };
      },
      { readOnly: true },
    );
  }
}
