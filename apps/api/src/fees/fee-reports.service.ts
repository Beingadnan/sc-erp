import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { notFound } from '@school-erp/shared';
import { financialYear } from '@school-erp/validation';
import type { DefaulterReminderInput, DefaultersQuery, ReportQuery } from '@school-erp/validation';
import { AppError } from '@school-erp/shared';
import { NotifyService } from '../messaging/notify.service.js';
import { AuditService } from '../tenancy/audit.service.js';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { todayIn } from '../attendance/attendance.service.js';
import type { Table } from '../common/tabular.js';

const VIEW = ['fees.view', 'fees.configure', 'fees.collect', 'fees.concession.approve'];
const MODE: Record<string, string> = {
  cash: 'Cash',
  cheque: 'Cheque',
  dd: 'DD',
  upi: 'UPI',
  card: 'Card',
  bank_transfer: 'Bank transfer',
  opening: 'Old balance (brought forward)',
  online: 'Online',
};
type Rows = Array<Record<string, unknown>>;
const n = (v: unknown) => Number(v ?? 0);

@Injectable()
export class FeeReportsService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    private readonly notify: NotifyService,
    private readonly audit: AuditService,
  ) {}

  private async scope(tx: Transaction, access: TenantAccess, q: ReportQuery) {
    if (!VIEW.some((p) => access.has(p, q.campusId))) throw notFound('Campus');
    const [c] = await tx
      .select({ tz: schema.campuses.timezone, name: schema.campuses.name })
      .from(schema.campuses)
      .where(eq(schema.campuses.id, q.campusId));
    if (!c) throw notFound('Campus');
    const today = todayIn(c.tz);
    return { from: q.from ?? today, to: q.to ?? today, campusName: c.name };
  }

  /** Receipts in a period, with totals by mode, cashier and fee head. */
  collection(access: TenantAccess, q: ReportQuery) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const { from, to, campusName } = await this.scope(tx, access, q);
        const receipts = (
          await tx.execute(sql`
            select p.receipt_number as "receiptNumber", p.received_on::text as date, p.mode, p.reference,
              p.amount::bigint as amount, p.status, trim(s.first_name || ' ' || s.last_name) as student,
              s.admission_number as "admissionNumber", g.name || ' ' || sec.name as class, u.full_name as cashier
            from fee_payments p
            join students s on s.tenant_id = p.tenant_id and s.id = p.student_id
            join student_enrollments e on e.tenant_id = p.tenant_id and e.id = p.enrollment_id
            join sections sec on sec.tenant_id = e.tenant_id and sec.id = e.section_id
            join grade_levels g on g.tenant_id = sec.tenant_id and g.id = sec.grade_level_id
            left join users u on u.id = p.collected_by
            where p.campus_id = ${q.campusId} and p.received_on between ${from} and ${to}
              and p.mode <> 'opening'
            order by p.received_on, p.receipt_number`)
        ).rows as Rows;
        const live = receipts.filter((r) => r.status === 'cleared' || r.status === 'pending');
        const group = (key: string) => {
          const m = new Map<string, { receipts: number; amount: number }>();
          for (const r of live) {
            const k = String(r[key] ?? '—');
            const x = m.get(k) ?? { receipts: 0, amount: 0 };
            m.set(k, { receipts: x.receipts + 1, amount: x.amount + n(r.amount) });
          }
          return [...m].map(([k, v]) => ({ key: k, ...v })).sort((a, b) => b.amount - a.amount);
        };
        const byHead = (
          await tx.execute(sql`
            select h.name as head, sum(x.amount)::bigint as amount
            from fee_allocations x
            join fee_payments p on p.tenant_id = x.tenant_id and p.id = x.payment_id
            join fee_invoice_lines l on l.tenant_id = x.tenant_id and l.id = x.line_id
            join fee_heads h on h.tenant_id = l.tenant_id and h.id = l.fee_head_id
            where p.campus_id = ${q.campusId} and p.received_on between ${from} and ${to}
              and x.released_at is null and p.status in ('cleared', 'pending') and x.source = 'payment'
            group by h.name, h.sort_order order by h.sort_order, h.name`)
        ).rows as Rows;
        const total = live.reduce((s, r) => s + n(r.amount), 0);
        const allocatedTotal = byHead.reduce((s, r) => s + n(r.amount), 0);
        const data = {
          campusName,
          from,
          to,
          total,
          receipts: receipts.map(
            (r) => ({ ...r, amount: n(r.amount) }) as Record<string, unknown> & { amount: number },
          ),
          byMode: group('mode').map((g) => ({
            mode: g.key,
            receipts: g.receipts,
            amount: g.amount,
          })),
          byCashier: group('cashier').map((g) => ({
            cashier: g.key,
            receipts: g.receipts,
            amount: g.amount,
          })),
          byHead: [
            ...byHead.map((h) => ({ head: h.head as string, amount: n(h.amount) })),
            ...(total - allocatedTotal > 0
              ? [{ head: 'Advance (not yet due)', amount: total - allocatedTotal }]
              : []),
          ],
        };
        const table: Table = {
          title: `Collection ${from} to ${to}`,
          columns: [
            { key: 'date', label: 'Date', width: 12 },
            { key: 'receiptNumber', label: 'Receipt no.', width: 22 },
            { key: 'student', label: 'Student', width: 26 },
            { key: 'admissionNumber', label: 'Admission no.' },
            { key: 'class', label: 'Class', width: 12 },
            { key: 'mode', label: 'Mode', width: 12 },
            { key: 'reference', label: 'Reference' },
            { key: 'status', label: 'Status', width: 12 },
            { key: 'cashier', label: 'Received by', width: 20 },
            { key: 'amount', label: 'Amount (Rs.)', money: true },
          ],
          rows: data.receipts.map((r) => ({
            ...(r as Record<string, string | number | null>),
            mode: MODE[r.mode as string] ?? (r.mode as string),
            amount: r.status === 'cleared' || r.status === 'pending' ? r.amount : 0,
          })),
          totals: { date: 'Total', amount: total },
        };
        return { data, table };
      },
      { readOnly: true },
    );
  }

  /** Outstanding by class and section for a year (active demands). */
  outstanding(access: TenantAccess, q: ReportQuery) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const { campusName } = await this.scope(tx, access, q);
        const [c] = await tx
          .select({ tz: schema.campuses.timezone })
          .from(schema.campuses)
          .where(eq(schema.campuses.id, q.campusId));
        const today = todayIn(c!.tz);
        const rows = (
          await tx.execute(sql`
            with t as (
              select v.id, v.enrollment_id, v.due_on,
                (select coalesce(sum(l.amount), 0) from fee_invoice_lines l where l.tenant_id = v.tenant_id and l.invoice_id = v.id) as billed,
                (select coalesce(sum(a.amount), 0) from fee_adjustments a where a.tenant_id = v.tenant_id and a.invoice_id = v.id and a.status = 'approved') as reduced,
                (select coalesce(sum(x.amount), 0) from fee_allocations x join fee_payments p on p.tenant_id = x.tenant_id and p.id = x.payment_id
                  where x.tenant_id = v.tenant_id and x.invoice_id = v.id and x.released_at is null and p.status in ('cleared', 'pending')) as paid
              from fee_invoices v
              where v.campus_id = ${q.campusId} and v.status = 'active'
                ${q.academicYearId ? sql`and v.academic_year_id = ${q.academicYearId}` : sql``}
            )
            select g.name as "className", sec.name as "sectionName", g.sort_order as sort,
              count(distinct e.student_id)::int as students,
              sum(t.billed)::bigint as billed, sum(t.reduced)::bigint as reduced, sum(t.paid)::bigint as paid,
              sum(greatest(t.billed - t.reduced - t.paid, 0))::bigint as outstanding,
              sum(case when t.due_on < ${today} then greatest(t.billed - t.reduced - t.paid, 0) else 0 end)::bigint as overdue,
              count(distinct e.student_id) filter (where t.due_on < ${today} and t.billed - t.reduced - t.paid > 0)::int as defaulters
            from t
            join student_enrollments e on e.tenant_id = ${access.tenantId} and e.id = t.enrollment_id
            join sections sec on sec.tenant_id = e.tenant_id and sec.id = e.section_id
            join grade_levels g on g.tenant_id = sec.tenant_id and g.id = sec.grade_level_id
            group by g.name, g.sort_order, sec.name
            order by g.sort_order, sec.name`)
        ).rows as Rows;
        const list = rows.map((r) => ({
          className: r.className as string,
          sectionName: r.sectionName as string,
          students: n(r.students),
          billed: n(r.billed),
          reduced: n(r.reduced),
          paid: n(r.paid),
          outstanding: n(r.outstanding),
          overdue: n(r.overdue),
          defaulters: n(r.defaulters),
        }));
        const sum = (k: keyof (typeof list)[number]) =>
          list.reduce((s, r) => s + (r[k] as number), 0);
        const totals = {
          students: sum('students'),
          billed: sum('billed'),
          reduced: sum('reduced'),
          paid: sum('paid'),
          outstanding: sum('outstanding'),
          overdue: sum('overdue'),
          defaulters: sum('defaulters'),
        };
        const table: Table = {
          title: 'Outstanding by class',
          columns: [
            { key: 'className', label: 'Class', width: 14 },
            { key: 'sectionName', label: 'Section', width: 10 },
            { key: 'students', label: 'Students', width: 10 },
            { key: 'billed', label: 'Billed (Rs.)', money: true },
            { key: 'reduced', label: 'Concessions & waivers (Rs.)', money: true, width: 22 },
            { key: 'paid', label: 'Paid (Rs.)', money: true },
            { key: 'outstanding', label: 'Outstanding (Rs.)', money: true, width: 16 },
            { key: 'overdue', label: 'Overdue (Rs.)', money: true },
            { key: 'defaulters', label: 'Students overdue', width: 16 },
          ],
          rows: list,
          totals: { className: 'Total', ...totals },
        };
        return { data: { campusName, today, classes: list, totals }, table };
      },
      { readOnly: true },
    );
  }

  /** Concessions and waivers decided in a period. */
  concessions(access: TenantAccess, q: ReportQuery) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const { from, to, campusName } = await this.scope(tx, access, q);
        const rows = (
          await tx.execute(sql`
            select a.decided_at::date::text as date, a.kind, a.reason, a.status, sum(a.amount)::bigint as amount,
              trim(s.first_name || ' ' || s.last_name) as student, s.admission_number as "admissionNumber",
              g.name || ' ' || sec.name as class, u.full_name as "approvedBy"
            from fee_adjustments a
            join fee_invoices v on v.tenant_id = a.tenant_id and v.id = a.invoice_id
            join students s on s.tenant_id = v.tenant_id and s.id = v.student_id
            join student_enrollments e on e.tenant_id = v.tenant_id and e.id = v.enrollment_id
            join sections sec on sec.tenant_id = e.tenant_id and sec.id = e.section_id
            join grade_levels g on g.tenant_id = sec.tenant_id and g.id = sec.grade_level_id
            left join users u on u.id = a.decided_by
            where v.campus_id = ${q.campusId} and a.status in ('approved', 'reversed')
              and a.decided_at::date between ${from} and ${to}
            group by a.decided_at::date, a.kind, a.reason, a.status, s.first_name, s.last_name, s.admission_number,
              g.name, g.sort_order, sec.name, u.full_name
            order by a.decided_at::date, g.sort_order, s.first_name`)
        ).rows as Rows;
        const list = rows.map((r) => ({ ...r, amount: n(r.amount) })) as Array<
          Record<string, string | number | null>
        >;
        const total = list
          .filter((r) => r.status === 'approved')
          .reduce((s, r) => s + (r.amount as number), 0);
        const table: Table = {
          title: `Concessions ${from} to ${to}`,
          columns: [
            { key: 'date', label: 'Date', width: 12 },
            { key: 'student', label: 'Student', width: 26 },
            { key: 'admissionNumber', label: 'Admission no.' },
            { key: 'class', label: 'Class', width: 12 },
            { key: 'kind', label: 'Kind', width: 12 },
            { key: 'reason', label: 'Concession / reason', width: 30 },
            { key: 'status', label: 'Status', width: 12 },
            { key: 'approvedBy', label: 'Decided by', width: 20 },
            { key: 'amount', label: 'Amount (Rs.)', money: true },
          ],
          rows: list,
          totals: { date: 'Total (standing)', amount: total },
        };
        return { data: { campusName, from, to, total, rows: list }, table };
      },
      { readOnly: true },
    );
  }

  /**
   * Students with overdue fees (demand due before today and not fully paid or reduced), with
   * the primary guardian to call. Filters: section, minimum overdue amount, days overdue.
   */
  defaulters(access: TenantAccess, q: DefaultersQuery) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const { campusName } = await this.scope(tx, access, { ...q, format: 'json' });
        const [c] = await tx
          .select({ tz: schema.campuses.timezone })
          .from(schema.campuses)
          .where(eq(schema.campuses.id, q.campusId));
        const today = todayIn(c!.tz);
        const rows = (
          await tx.execute(sql`
            with open_lines as (
              select v.student_id, v.enrollment_id, v.due_on,
                greatest(l.amount - app.line_taken(l.tenant_id, l.id, null), 0) as left_amt
              from fee_invoice_lines l
              join fee_invoices v on v.tenant_id = l.tenant_id and v.id = l.invoice_id
              where v.campus_id = ${q.campusId} and v.status = 'active'
            ), per as (
              select student_id,
                (array_agg(enrollment_id order by due_on desc))[1] as enrollment_id,
                sum(left_amt) filter (where due_on < ${today})::bigint as overdue,
                sum(left_amt)::bigint as outstanding,
                min(due_on) filter (where due_on < ${today} and left_amt > 0) as oldest,
                count(*) filter (where due_on < ${today} and left_amt > 0)::int as items
              from open_lines group by student_id
            )
            select st.id as "studentId", trim(st.first_name || ' ' || st.last_name) as student,
              st.admission_number as "admissionNumber", g.name || ' ' || sec.name as class,
              sec.id as "sectionId", g.sort_order as sort, per.overdue, per.outstanding,
              per.oldest::text as "oldestDueOn", (${today}::date - per.oldest)::int as "daysOverdue",
              per.items,
              (select gd.full_name from student_guardians sg join guardians gd on gd.tenant_id = sg.tenant_id and gd.id = sg.guardian_id
                where sg.tenant_id = st.tenant_id and sg.student_id = st.id order by sg.is_primary desc limit 1) as guardian,
              (select gd.phone from student_guardians sg join guardians gd on gd.tenant_id = sg.tenant_id and gd.id = sg.guardian_id
                where sg.tenant_id = st.tenant_id and sg.student_id = st.id order by sg.is_primary desc limit 1) as phone
            from per
            join students st on st.tenant_id = ${access.tenantId} and st.id = per.student_id
            join student_enrollments e on e.tenant_id = st.tenant_id and e.id = per.enrollment_id
            join sections sec on sec.tenant_id = e.tenant_id and sec.id = e.section_id
            join grade_levels g on g.tenant_id = sec.tenant_id and g.id = sec.grade_level_id
            where per.overdue > 0
              ${q.sectionId ? sql`and sec.id = ${q.sectionId}` : sql``}
              ${q.minAmount ? sql`and per.overdue >= ${q.minAmount}` : sql``}
              ${q.minDaysOverdue ? sql`and (${today}::date - per.oldest) >= ${q.minDaysOverdue}` : sql``}
            order by per.overdue desc, g.sort_order, st.first_name`)
        ).rows as Rows;
        const list = rows.map((r) => ({
          studentId: r.studentId as string,
          student: r.student as string,
          admissionNumber: (r.admissionNumber as string | null) ?? '',
          class: r.class as string,
          guardian: (r.guardian as string | null) ?? '',
          phone: (r.phone as string | null) ?? '',
          overdue: n(r.overdue),
          outstanding: n(r.outstanding),
          oldestDueOn: r.oldestDueOn as string,
          daysOverdue: n(r.daysOverdue),
          items: n(r.items),
        }));
        const total = list.reduce((s, r) => s + r.overdue, 0);
        const table: Table = {
          title: `Fee defaulters ${today}`,
          columns: [
            { key: 'student', label: 'Student', width: 26 },
            { key: 'admissionNumber', label: 'Admission no.' },
            { key: 'class', label: 'Class', width: 12 },
            { key: 'guardian', label: 'Parent', width: 22 },
            { key: 'phone', label: 'Phone', width: 16 },
            { key: 'oldestDueOn', label: 'Overdue since', width: 14 },
            { key: 'daysOverdue', label: 'Days', width: 8 },
            { key: 'overdue', label: 'Overdue (Rs.)', money: true },
            { key: 'outstanding', label: 'All outstanding (Rs.)', money: true, width: 18 },
          ],
          rows: list,
          totals: { student: `Total (${list.length} students)`, overdue: total },
        };
        return { data: { campusName, today, total, students: list }, table };
      },
      { readOnly: true },
    );
  }

  /** Receipts cancelled or bounced in a period (they keep their numbers; this is the audit view). */
  cancelled(access: TenantAccess, q: ReportQuery) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const { from, to, campusName } = await this.scope(tx, access, q);
        const rows = (
          await tx.execute(sql`
            select p.receipt_number as "receiptNumber", p.received_on::text as "receivedOn", p.mode,
              p.amount::bigint as amount, p.status,
              coalesce(p.cancelled_at::date, p.bounced_on)::text as date,
              coalesce(p.cancel_reason, p.bounce_reason, '') as reason,
              trim(s.first_name || ' ' || s.last_name) as student, s.admission_number as "admissionNumber",
              uc.full_name as "cancelledBy", ur.full_name as "receivedBy"
            from fee_payments p
            join students s on s.tenant_id = p.tenant_id and s.id = p.student_id
            left join users uc on uc.id = p.cancelled_by
            left join users ur on ur.id = p.collected_by
            where p.campus_id = ${q.campusId} and p.status in ('cancelled', 'bounced')
              and coalesce(p.cancelled_at::date, p.bounced_on) between ${from} and ${to}
            order by 6, p.receipt_number`)
        ).rows as Rows;
        const list = rows.map((r) => ({
          ...(r as Record<string, string | number | null>),
          amount: n(r.amount),
          mode: MODE[r.mode as string] ?? (r.mode as string),
        }));
        const total = list.reduce((s, r) => s + (r.amount as number), 0);
        const table: Table = {
          title: `Cancelled and bounced receipts ${from} to ${to}`,
          columns: [
            { key: 'date', label: 'Cancelled / bounced on', width: 18 },
            { key: 'receiptNumber', label: 'Receipt no.', width: 22 },
            { key: 'receivedOn', label: 'Receipt date', width: 12 },
            { key: 'student', label: 'Student', width: 26 },
            { key: 'admissionNumber', label: 'Admission no.' },
            { key: 'mode', label: 'Mode', width: 12 },
            { key: 'status', label: 'Status', width: 12 },
            { key: 'reason', label: 'Reason', width: 30 },
            { key: 'receivedBy', label: 'Received by', width: 20 },
            { key: 'cancelledBy', label: 'Cancelled by', width: 20 },
            { key: 'amount', label: 'Amount (Rs.)', money: true },
          ],
          rows: list,
          totals: { date: 'Total', amount: total },
        };
        return {
          data: { report: 'cancelled' as const, campusName, from, to, total, rows: list },
          table,
        };
      },
      { readOnly: true },
    );
  }

  /**
   * GST on fees collected in a period, by fee head. Amounts are GST-inclusive: taxable value =
   * amount × 100 / (100 + rate). School education fees are usually exempt (rate 0).
   */
  gst(access: TenantAccess, q: ReportQuery) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const { from, to, campusName } = await this.scope(tx, access, q);
        const rows = (
          await tx.execute(sql`
            select h.name as head, h.gst_rate as rate, sum(x.amount)::bigint as amount
            from fee_allocations x
            join fee_payments p on p.tenant_id = x.tenant_id and p.id = x.payment_id
            join fee_invoice_lines l on l.tenant_id = x.tenant_id and l.id = x.line_id
            join fee_heads h on h.tenant_id = l.tenant_id and h.id = l.fee_head_id
            where p.campus_id = ${q.campusId} and p.received_on between ${from} and ${to}
              and x.released_at is null and p.status in ('cleared', 'pending')
            group by h.name, h.gst_rate, h.sort_order order by h.sort_order, h.name`)
        ).rows as Rows;
        const list = rows.map((r) => {
          const amount = n(r.amount);
          const rate = n(r.rate);
          const taxable = Math.round((amount * 100) / (100 + rate));
          return { head: r.head as string, rate, amount, taxable, gst: amount - taxable };
        });
        const sum = (k: 'amount' | 'taxable' | 'gst') => list.reduce((s, r) => s + r[k], 0);
        const table: Table = {
          title: `GST on fees ${from} to ${to}`,
          columns: [
            { key: 'head', label: 'Fee head', width: 24 },
            { key: 'rate', label: 'GST %', width: 8 },
            { key: 'amount', label: 'Collected (Rs.)', money: true },
            { key: 'taxable', label: 'Taxable value (Rs.)', money: true, width: 18 },
            { key: 'gst', label: 'GST (Rs.)', money: true },
          ],
          rows: list,
          totals: {
            head: 'Total',
            amount: sum('amount'),
            taxable: sum('taxable'),
            gst: sum('gst'),
          },
        };
        return {
          data: {
            campusName,
            from,
            to,
            financialYear: financialYear(from),
            rows: list,
            totals: { amount: sum('amount'), taxable: sum('taxable'), gst: sum('gst') },
          },
          table,
        };
      },
      { readOnly: true },
    );
  }

  /** Online payments (gateway) in a period, with the amount still in transit to the bank. */
  online(access: TenantAccess, q: ReportQuery) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const { from, to, campusName } = await this.scope(tx, access, q);
        const rows = (
          await tx.execute(sql`
            select o.created_at as "createdAt", o.paid_at as "paidAt", o.status, o.provider,
              o.provider_order_id as "orderId", coalesce(o.provider_payment_id, '') as "paymentId",
              o.amount::bigint as amount, o.discount::bigint as discount, o.failure_reason as "failureReason",
              trim(s.first_name || ' ' || s.last_name) as student, p.receipt_number as "receiptNumber"
            from online_payment_orders o
            join students s on s.tenant_id = o.tenant_id and s.id = o.student_id
            left join fee_payments p on p.tenant_id = o.tenant_id and p.id = o.payment_id
            where o.campus_id = ${q.campusId}
              and (o.created_at at time zone 'Asia/Kolkata')::date between ${from} and ${to}
            order by o.created_at desc`)
        ).rows as Rows;
        const [bal] = (
          await tx.execute(sql`
            select coalesce(sum(e.debit - e.credit), 0)::bigint as balance
            from ledger_entries e
            join ledger_journals j on j.tenant_id = e.tenant_id and j.id = e.journal_id
            join ledger_accounts a on a.tenant_id = e.tenant_id and a.id = e.account_id
            where a.system_key = 'gateway' and j.campus_id = ${q.campusId}`)
        ).rows as Rows;
        const settlements = (
          await tx.execute(sql`
            select s.settled_on::text as "settledOn", s.gross::bigint as gross, s.charges::bigint as charges,
              s.reference, s.note, u.full_name as "recordedBy"
            from gateway_settlements s left join users u on u.id = s.created_by
            where s.campus_id = ${q.campusId} order by s.settled_on desc limit 50`)
        ).rows as Rows;
        const list: Array<Record<string, string | number | null>> = rows.map((r) => ({
          ...(r as Record<string, string | number | null>),
          amount: n(r.amount),
          discount: n(r.discount),
        }));
        const paid = list.filter((r) => r.status === 'paid');
        const total = paid.reduce((s, r) => s + (r.amount as number), 0);
        const table: Table = {
          title: `Online payments ${from} to ${to}`,
          columns: [
            { key: 'paidAt', label: 'Paid at', width: 20 },
            { key: 'student', label: 'Student', width: 26 },
            { key: 'status', label: 'Status', width: 10 },
            { key: 'receiptNumber', label: 'Receipt no.', width: 22 },
            { key: 'orderId', label: 'Gateway order', width: 24 },
            { key: 'paymentId', label: 'Gateway payment', width: 24 },
            { key: 'discount', label: 'Discount (Rs.)', money: true },
            { key: 'amount', label: 'Amount (Rs.)', money: true },
          ],
          rows: list,
          totals: { paidAt: 'Total paid', amount: total },
        };
        return {
          data: {
            campusName,
            from,
            to,
            total,
            inTransit: n(bal?.balance),
            orders: list,
            settlements: settlements.map((s) => ({
              ...s,
              gross: n(s.gross),
              charges: n(s.charges),
            })),
          },
          table,
        };
      },
      { readOnly: true },
    );
  }

  /** Sends the "Fee reminder" automatic message to parents of the chosen defaulters. */
  async remind(access: TenantAccess, input: DefaulterReminderInput) {
    if (
      !access.has('fees.collect', input.campusId) &&
      !access.has('fees.configure', input.campusId)
    )
      throw new AppError('FORBIDDEN', 'You cannot send fee reminders for this campus');
    const { data } = await this.defaulters(access, { campusId: input.campusId, format: 'json' });
    const wanted = new Set(input.studentIds);
    const items = data.students
      .filter((s) => wanted.has(s.studentId))
      .map((s) => ({ studentId: s.studentId, overdue: s.overdue, oldestDueOn: s.oldestDueOn }));
    if (!items.length)
      throw new AppError('VALIDATION_FAILED', 'None of these students has overdue fees');
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const res = await this.notify.feeReminder(
        tx,
        { tenantId: access.tenantId, requestId: access.requestId, userId: access.userId },
        input.campusId,
        items,
      );
      await this.audit.record(tx, access, {
        action: 'fees.reminders_sent',
        entity: 'message',
        entityId: res?.id ?? null,
        campusId: input.campusId,
        diff: { students: items.length, recipients: res?.recipients ?? 0 },
      });
      if (!res)
        throw new AppError(
          'CONFLICT',
          'Fee reminders are switched off in Messages → Automatic messages, or no parent can be reached',
        );
      return { students: items.length, ...res };
    });
  }
}
