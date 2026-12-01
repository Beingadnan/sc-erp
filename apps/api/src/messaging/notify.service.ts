import { Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Transaction } from '@school-erp/db';
import { RULE_EVENTS } from '@school-erp/validation';
import type { Channel, RuleEvent } from '@school-erp/validation';
import { MessageDispatcher } from './dispatch.js';
import type { Recipient } from './dispatch.js';

interface Ctx {
  tenantId: string;
  requestId: string;
  userId: string | null;
}

const inr = (amount: string | number) =>
  `₹${Number(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const ids = (list: string[]) =>
  sql.join(
    list.map((x) => sql`${x}`),
    sql`, `,
  );

/**
 * Automatic messages. Called by other modules inside their own transaction, right where the event
 * happens, so a message exists exactly when the change it reports was saved. Each event checks the
 * school's rule (or the built-in default) first. Wording is fixed and short enough for one SMS.
 */
@Injectable()
export class NotifyService {
  private readonly logger = new Logger('Notify');
  constructor(private readonly dispatch: MessageDispatcher) {}

  async rule(
    tx: Transaction,
    event: RuleEvent,
  ): Promise<{ channels: Channel[]; templateId: string | null } | null> {
    const [row] = (
      await tx.execute(
        sql`select r.enabled, r.channels, t.id as "templateId", t.body as "templateBody"
            from notification_rules r
            left join message_templates t on t.tenant_id = r.tenant_id and t.id = r.template_id
              and t.status = 'active'
            where r.event = ${event}`,
      )
    ).rows as Array<{ enabled: boolean; channels: Channel[]; templateId: string | null }>;
    const def = RULE_EVENTS[event];
    const enabled = row ? row.enabled : def.enabled;
    if (!enabled) return null;
    return { channels: row?.channels ?? [...def.channels], templateId: row?.templateId ?? null };
  }

  private async send(
    tx: Transaction,
    ctx: Ctx,
    event: RuleEvent,
    m: {
      campusId: string | null;
      title: string;
      body: string;
      link: string | null;
      audience: Record<string, unknown>;
      recipients: Recipient[];
    },
  ) {
    const rule = await this.rule(tx, event);
    if (!rule || !m.recipients.length) return null;
    const res = await this.dispatch.create(tx, ctx, {
      ...m,
      kind: 'automatic',
      event,
      channels: rule.channels,
      templateId: rule.templateId,
      createdBy: ctx.userId,
      strict: false,
    });
    if (res) this.logger.debug(`${event}: message ${res.id} for ${res.recipients} recipients`);
    return res;
  }

  private parents(tx: Transaction, where: SQL) {
    return this.dispatch.parents(tx, where);
  }

  /** Students newly marked absent in one register. */
  async absent(tx: Transaction, ctx: Ctx, sectionId: string, studentIds: string[], date: string) {
    if (!studentIds.length) return null;
    const rows = await this.parents(
      tx,
      sql`en.section_id = ${sectionId} and st.id in (${ids(studentIds)})`,
    );
    return this.send(tx, ctx, 'attendance.absent', {
      campusId: null,
      title: 'Marked absent',
      body: '{student_name} ({class_name}) is marked absent today, {date}. — {school_name}',
      link: '/parent',
      audience: { kind: 'students', studentIds },
      recipients: MessageDispatcher.fromParents(rows, () => ({ date: day(date) })),
    });
  }

  async paymentReceived(
    tx: Transaction,
    ctx: Ctx,
    p: { studentId: string; amount: string | number; receiptNumber: string },
  ) {
    const rows = await this.parents(
      tx,
      sql`st.id = ${p.studentId} and ${MessageDispatcher.current}`,
    );
    return this.send(tx, ctx, 'fees.payment_received', {
      campusId: null,
      title: 'Fee received',
      body: 'Received {amount} for {student_name}. Receipt {receipt}. Thank you. — {school_name}',
      link: '/parent',
      audience: { kind: 'students', studentIds: [p.studentId] },
      recipients: MessageDispatcher.fromParents(rows, () => ({
        amount: inr(p.amount),
        receipt: p.receiptNumber,
      })),
    });
  }

  /** Reminders for overdue fees: one message, each parent sees their own child's amount. */
  async feeReminder(
    tx: Transaction,
    ctx: Ctx,
    campusId: string,
    items: Array<{ studentId: string; overdue: number; oldestDueOn: string }>,
  ) {
    if (!items.length) return null;
    const by = new Map(items.map((i) => [i.studentId, i]));
    const rows = await this.parents(
      tx,
      sql`st.id in (${ids(items.map((i) => i.studentId))}) and ${MessageDispatcher.current}`,
    );
    return this.send(tx, ctx, 'fees.reminder', {
      campusId,
      title: 'Fee reminder',
      body: 'Fees of {due_amount} for {student_name} ({class_name}) are overdue since {due_date}. Please pay at the school office or online. — {school_name}',
      link: '/parent',
      audience: { kind: 'students', studentIds: [...by.keys()] },
      recipients: MessageDispatcher.fromParents(rows, (r) => {
        const it = by.get(r.studentId)!;
        return { due_amount: inr(it.overdue), due_date: day(it.oldestDueOn) };
      }),
    });
  }

  async chequeBounced(
    tx: Transaction,
    ctx: Ctx,
    p: { studentId: string; amount: string | number; receiptNumber: string },
  ) {
    const rows = await this.parents(
      tx,
      sql`st.id = ${p.studentId} and ${MessageDispatcher.current}`,
    );
    return this.send(tx, ctx, 'fees.cheque_bounced', {
      campusId: null,
      title: 'Cheque bounced',
      body: 'The cheque of {amount} for {student_name} (receipt {receipt}) has bounced. Please contact the school office. — {school_name}',
      link: '/parent',
      audience: { kind: 'students', studentIds: [p.studentId] },
      recipients: MessageDispatcher.fromParents(rows, () => ({
        amount: inr(p.amount),
        receipt: p.receiptNumber,
      })),
    });
  }

  /** A notice to everyone/parents/staff, optionally only some classes or sections. */
  async noticePublished(
    tx: Transaction,
    ctx: Ctx,
    n: {
      campusId: string | null;
      title: string;
      body: string;
      audience: string;
      gradeLevelIds: string[];
      sectionIds: string[];
    },
  ) {
    const recipients: Recipient[] = [];
    if (n.audience !== 'staff') {
      const scope: SQL[] = [MessageDispatcher.current];
      if (n.campusId) scope.push(sql`en.campus_id = ${n.campusId}`);
      if (n.sectionIds.length) scope.push(sql`en.section_id in (${ids(n.sectionIds)})`);
      else if (n.gradeLevelIds.length)
        scope.push(sql`s.grade_level_id in (${ids(n.gradeLevelIds)})`);
      recipients.push(
        ...MessageDispatcher.fromParents(await this.parents(tx, sql.join(scope, sql` and `))),
      );
    }
    if (n.audience !== 'parents') {
      recipients.push(
        ...(await this.dispatch.staff(tx, n.campusId)).map((u) => ({ ...u, vars: {} })),
      );
    }
    const text = n.body.length > 300 ? `${n.body.slice(0, 297)}…` : n.body;
    return this.send(tx, ctx, 'notice.published', {
      campusId: n.campusId,
      title: n.title.slice(0, 200),
      body: `${n.title}: ${text}`.slice(0, 1000),
      link: null,
      audience: { kind: 'notice', audience: n.audience },
      recipients,
    });
  }

  async homeworkGiven(
    tx: Transaction,
    ctx: Ctx,
    h: { sectionId: string; subject: string; title: string; dueOn: string | null },
  ) {
    const rows = await this.parents(tx, sql`en.section_id = ${h.sectionId}`);
    return this.send(tx, ctx, 'homework.given', {
      campusId: null,
      title: `Homework: ${h.subject}`.slice(0, 200),
      body: `Homework for {student_name} in {subject}: {title}${h.dueOn ? '. Submit by {due}' : ''}. — {school_name}`,
      link: '/parent',
      audience: { kind: 'parents', sectionIds: [h.sectionId] },
      recipients: MessageDispatcher.fromParents(rows, () => ({
        subject: h.subject,
        title: h.title.slice(0, 120),
        due: h.dueOn ? day(h.dueOn) : '',
      })),
    });
  }

  async onlineClassScheduled(
    tx: Transaction,
    ctx: Ctx,
    o: { sectionId: string; subject: string; title: string; when: string },
  ) {
    const rows = await this.parents(tx, sql`en.section_id = ${o.sectionId}`);
    return this.send(tx, ctx, 'online_class.scheduled', {
      campusId: null,
      title: `Online class: ${o.subject}`.slice(0, 200),
      body: 'Online {subject} class for {student_name}: {title}, {when}. Join from the app. — {school_name}',
      link: '/parent',
      audience: { kind: 'parents', sectionIds: [o.sectionId] },
      recipients: MessageDispatcher.fromParents(rows, () => ({
        subject: o.subject,
        title: o.title.slice(0, 100),
        when: o.when,
      })),
    });
  }

  /** Every student enrolled in a class that has papers in the exam. */
  async resultsPublished(
    tx: Transaction,
    ctx: Ctx,
    e: { examId: string; name: string; campusId: string; academicYearId: string },
  ) {
    const rows = await this.parents(
      tx,
      sql`en.academic_year_id = ${e.academicYearId} and en.campus_id = ${e.campusId}
        and exists (select 1 from exam_papers p where p.tenant_id = s.tenant_id
          and p.exam_id = ${e.examId} and p.grade_level_id = s.grade_level_id)`,
    );
    return this.send(tx, ctx, 'exam.results_published', {
      campusId: e.campusId,
      title: `${e.name} results`.slice(0, 200),
      body: 'Results of {exam} for {student_name} are out. Open the app to see marks and the report card. — {school_name}',
      link: '/parent',
      audience: { kind: 'exam', examId: e.examId },
      recipients: MessageDispatcher.fromParents(rows, () => ({ exam: e.name })),
    });
  }

  async leaveDecided(
    tx: Transaction,
    ctx: Ctx,
    l: { studentId: string; from: string; to: string; approved: boolean },
  ) {
    const rows = await this.parents(
      tx,
      sql`st.id = ${l.studentId} and ${MessageDispatcher.current}`,
    );
    return this.send(tx, ctx, 'leave.decided', {
      campusId: null,
      title: l.approved ? 'Leave approved' : 'Leave not approved',
      body: `Leave for {student_name} from {from} to {to} was ${l.approved ? 'approved' : 'not approved'}. — {school_name}`,
      link: '/parent',
      audience: { kind: 'students', studentIds: [l.studentId] },
      recipients: MessageDispatcher.fromParents(rows, () => ({ from: day(l.from), to: day(l.to) })),
    });
  }

  /** A student was taken home early on a gate pass. */
  async gatePass(
    tx: Transaction,
    ctx: Ctx,
    g: { studentId: string; pickedBy: string; relation: string; time: string },
  ) {
    const rows = await this.parents(
      tx,
      sql`st.id = ${g.studentId} and ${MessageDispatcher.current}`,
    );
    return this.send(tx, ctx, 'student.gate_pass', {
      campusId: null,
      title: 'Left school early',
      body: '{student_name} left school at {time} with {picked_by} ({relation}). — {school_name}',
      link: '/parent',
      audience: { kind: 'students', studentIds: [g.studentId] },
      recipients: MessageDispatcher.fromParents(rows, () => ({
        time: g.time,
        picked_by: g.pickedBy,
        relation: g.relation,
      })),
    });
  }

  /** A complaint a parent raised was resolved. Sent to that parent only. */
  async complaintResolved(
    tx: Transaction,
    ctx: Ctx,
    c: { number: number; userId: string; studentId: string },
  ) {
    const rows = (
      await this.parents(tx, sql`st.id = ${c.studentId} and ${MessageDispatcher.current}`)
    ).filter((r) => (r as { userId?: string | null }).userId === c.userId);
    return this.send(tx, ctx, 'complaint.updated', {
      campusId: null,
      title: 'Complaint resolved',
      body: `Your complaint no. ${c.number} about {student_name} is resolved. See the details in the app. — {school_name}`,
      link: '/parent/complaints',
      audience: { kind: 'students', studentIds: [c.studentId] },
      recipients: MessageDispatcher.fromParents(rows, () => ({})),
    });
  }
}
