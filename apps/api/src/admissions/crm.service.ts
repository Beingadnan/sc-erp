import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, newId, notFound } from '@school-erp/shared';
import type { FollowupInput, InquiryCrmUpdate } from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { isStaffOf } from '../staff/staff-common.js';
import { todayIn } from '../attendance/attendance.service.js';

const i = schema.admissionInquiries;
const f = schema.inquiryFollowups;
const VIEW = 'admissions.view';
const MANAGE = 'admissions.manage';

/**
 * Admissions CRM on top of inquiries: who follows each family up, how keen they are, the history
 * of calls and visits, the next follow-up date, why a lead was lost, and the funnel from inquiry
 * to admission. Access follows the inquiry's campus (an inquiry with no campus needs school-wide
 * admissions access).
 */
@Injectable()
export class CrmService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    private readonly audit: AuditService,
  ) {}

  /** Rows this user may see for a permission, as SQL on a campus column (default `q.campus_id`). */
  private scope(access: TenantAccess, permission: string, col: SQL = sql`q.campus_id`): SQL | null {
    const s = access.scopeOf(permission);
    if (s === null) return sql`true`;
    if (!s.size) return null;
    return sql`${col} in (${sql.join(
      [...s].map((x) => sql`${x}`),
      sql`, `,
    )})`;
  }

  private async inquiry(tx: Transaction, access: TenantAccess, id: string, permission: string) {
    const [row] = await tx.select().from(i).where(eq(i.id, id));
    if (!row || !access.has(VIEW, row.campusId)) throw notFound('Inquiry');
    if (!access.has(permission, row.campusId))
      throw new AppError('FORBIDDEN', 'You can see this inquiry but not change it');
    return row;
  }

  /** "Today" for follow-ups: the inquiry's campus time zone, or the school's first campus. */
  private async today(tx: Transaction, campusId: string | null) {
    const [c] = (
      await tx.execute(
        campusId
          ? sql`select timezone from campuses where id = ${campusId}`
          : sql`select timezone from campuses order by created_at limit 1`,
      )
    ).rows as Array<{ timezone: string }>;
    return todayIn(c?.timezone ?? 'Asia/Kolkata');
  }

  detail(access: TenantAccess, id: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const row = await this.inquiry(tx, access, id, VIEW);
        const [assignee] = row.assignedTo
          ? ((
              await tx.execute(sql`
                select u.full_name as name from tenant_memberships m join users u on u.id = m.user_id
                where m.id = ${row.assignedTo}`)
            ).rows as Array<{ name: string }>)
          : [];
        const history = (
          await tx.execute(sql`
            select x.id, x.kind, x.outcome, x.next_follow_up_on::text as "nextFollowUpOn",
              x.created_at as "createdAt", u.full_name as "by"
            from inquiry_followups x left join users u on u.id = x.created_by
            where x.inquiry_id = ${id} order by x.created_at desc limit 200`)
        ).rows;
        const applications = (
          await tx.execute(sql`
            select a.id, a.application_number as "applicationNumber", a.status,
              trim(a.first_name || ' ' || a.last_name) as "studentName", gl.name as "className"
            from admission_applications a
            join grade_levels gl on gl.tenant_id = a.tenant_id and gl.id = a.grade_level_id
            where a.inquiry_id = ${id} order by a.created_at`)
        ).rows;
        // Other inquiries and applications from the same mobile: likely the same family.
        const scope = this.scope(access, VIEW) ?? sql`false`;
        const sameFamily = (
          await tx.execute(sql`
            select q.id, 'inquiry' as kind, q.parent_name as name, q.student_name as "studentName",
              q.status, q.created_at as "createdAt"
            from admission_inquiries q where q.phone = ${row.phone} and q.id <> ${id} and ${scope}
            union all
            select a.id, 'application', a.guardian_name, trim(a.first_name || ' ' || a.last_name),
              a.status, a.created_at
            from admission_applications a
            where a.guardian_phone = ${row.phone} and (a.inquiry_id is distinct from ${id})
              and ${this.scope(access, VIEW, sql`a.campus_id`) ?? sql`false`}
            order by "createdAt" desc limit 10`)
        ).rows;
        return {
          inquiry: {
            ...row,
            assignedName: assignee?.name ?? null,
          },
          history,
          applications,
          sameFamily,
          canManage: access.has(MANAGE, row.campusId),
        };
      },
      { readOnly: true },
    );
  }

  addFollowup(access: TenantAccess, id: string, input: FollowupInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const row = await this.inquiry(tx, access, id, MANAGE);
      if (row.status === 'closed')
        throw new AppError('CONFLICT', 'This inquiry is closed; reopen it first');
      const today = await this.today(tx, row.campusId);
      if (input.nextFollowUpOn && input.nextFollowUpOn < today)
        throw new AppError('VALIDATION_FAILED', 'The next follow-up is in the past', {
          fields: { nextFollowUpOn: 'Choose today or later' },
        });
      const fid = newId();
      await tx.insert(f).values({
        id: fid,
        tenantId: access.tenantId,
        inquiryId: id,
        kind: input.kind,
        outcome: input.outcome,
        nextFollowUpOn: input.nextFollowUpOn,
        createdBy: access.userId,
      });
      await tx
        .update(i)
        .set({
          nextFollowUpOn: input.nextFollowUpOn,
          ...(input.interest ? { interest: input.interest } : {}),
          ...(row.status === 'new' && input.kind !== 'note' ? { status: 'contacted' } : {}),
          // Whoever follows up an unassigned family takes it on.
          ...(row.assignedTo ? {} : { assignedTo: access.membershipId }),
          updatedAt: new Date(),
        })
        .where(eq(i.id, id));
      return { id: fid };
    });
  }

  update(access: TenantAccess, id: string, input: InquiryCrmUpdate) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const row = await this.inquiry(tx, access, id, MANAGE);
      const set: Partial<typeof i.$inferInsert> = { updatedAt: new Date() };
      if (input.assignedTo !== undefined) {
        if (input.assignedTo) {
          const ok = row.campusId
            ? await isStaffOf(tx, input.assignedTo, row.campusId)
            : (
                await tx.execute(
                  sql`select 1 from tenant_memberships where id = ${input.assignedTo} and status = 'active'`,
                )
              ).rows.length > 0;
          if (!ok) throw notFound('Staff member');
        }
        set.assignedTo = input.assignedTo;
      }
      if (input.interest) set.interest = input.interest;
      if (input.nextFollowUpOn !== undefined) {
        if (input.nextFollowUpOn && input.nextFollowUpOn < (await this.today(tx, row.campusId)))
          throw new AppError('VALIDATION_FAILED', 'The next follow-up is in the past', {
            fields: { nextFollowUpOn: 'Choose today or later' },
          });
        set.nextFollowUpOn = input.nextFollowUpOn;
      }
      if (input.close !== undefined) {
        if (input.close) {
          set.status = 'closed';
          set.lostReason = input.close;
          set.nextFollowUpOn = null;
        } else {
          set.status = 'contacted';
          set.lostReason = null;
        }
      }
      await tx.update(i).set(set).where(eq(i.id, id));
      await this.audit.record(tx, access, {
        action: 'inquiry.crm_updated',
        entity: 'admission_inquiry',
        entityId: id,
        campusId: row.campusId,
        diff: { ...input },
      });
      return { id };
    });
  }

  /** Families to call today: follow-ups due or overdue, and new inquiries nobody has touched. */
  followUps(access: TenantAccess, q: { campusId?: string; mine: boolean }) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const scope = this.scope(access, VIEW);
        if (!scope) return { items: [], today: null };
        if (q.campusId && !access.has(VIEW, q.campusId)) throw notFound('Campus');
        const today = await this.today(tx, q.campusId ?? null);
        const items = (
          await tx.execute(sql`
            select q.id, q.parent_name as "parentName", q.phone, q.student_name as "studentName",
              q.class_sought as "classSought", q.source, q.status, q.interest,
              q.next_follow_up_on::text as "nextFollowUpOn", q.created_at as "createdAt",
              u.full_name as "assignedName", q.assigned_to as "assignedTo",
              (select x.outcome from inquiry_followups x where x.inquiry_id = q.id
                order by x.created_at desc limit 1) as "lastOutcome",
              case when q.next_follow_up_on < ${today} then 'overdue'
                   when q.next_follow_up_on = ${today} then 'today'
                   else 'untouched' end as due
            from admission_inquiries q
            left join tenant_memberships m on m.tenant_id = q.tenant_id and m.id = q.assigned_to
            left join users u on u.id = m.user_id
            where ${scope} and q.status <> 'closed'
              ${q.campusId ? sql`and q.campus_id = ${q.campusId}` : sql``}
              ${q.mine ? sql`and q.assigned_to = ${access.membershipId}` : sql``}
              and (q.next_follow_up_on <= ${today}
                or (q.status = 'new' and q.next_follow_up_on is null
                    and not exists (select 1 from inquiry_followups x where x.inquiry_id = q.id)))
            order by (q.interest = 'hot') desc, q.next_follow_up_on nulls last, q.created_at
            limit 500`)
        ).rows;
        return { items, today, myId: access.membershipId };
      },
      { readOnly: true },
    );
  }

  /** Who inquiries can be assigned to on a campus (or anyone active, school-wide). */
  assignable(access: TenantAccess, campusId: string | null) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        if (!access.has(MANAGE, campusId)) throw notFound('Campus');
        const rows = (
          await tx.execute(sql`
            select distinct m.id as "membershipId", u.full_name as name
            from tenant_memberships m join users u on u.id = m.user_id
            join membership_roles mr on mr.tenant_id = m.tenant_id and mr.membership_id = m.id
            join roles r on r.tenant_id = mr.tenant_id and r.id = mr.role_id
            where m.status = 'active' and r.key not in ('parent', 'student')
              ${campusId ? sql`and (mr.campus_id is null or mr.campus_id = ${campusId})` : sql``}
            order by u.full_name`)
        ).rows;
        return { items: rows };
      },
      { readOnly: true },
    );
  }

  /** From inquiry to admission, by source; and why families were lost. */
  funnel(access: TenantAccess, q: { campusId?: string; from: string; to: string }) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const scope = this.scope(access, VIEW);
        if (!scope) throw notFound('Campus');
        if (q.campusId && !access.has(VIEW, q.campusId)) throw notFound('Campus');
        const where = sql`${scope} and q.created_at >= ${q.from}::date and q.created_at < (${q.to}::date + 1)
          ${q.campusId ? sql`and q.campus_id = ${q.campusId}` : sql``}`;
        const bySource = (
          await tx.execute(sql`
            select q.source,
              count(*)::int as inquiries,
              count(*) filter (where q.status <> 'new' or exists (select 1 from inquiry_followups x where x.inquiry_id = q.id))::int as contacted,
              count(*) filter (where exists (select 1 from admission_applications a where a.inquiry_id = q.id))::int as applied,
              count(*) filter (where exists (select 1 from admission_applications a where a.inquiry_id = q.id and a.status = 'admitted'))::int as admitted,
              count(*) filter (where q.status = 'closed' and q.lost_reason is distinct from 'admitted')::int as lost
            from admission_inquiries q where ${where}
            group by q.source order by inquiries desc`)
        ).rows as Array<{
          source: string;
          inquiries: number;
          contacted: number;
          applied: number;
          admitted: number;
          lost: number;
        }>;
        const lostReasons = (
          await tx.execute(sql`
            select q.lost_reason as reason, count(*)::int as n from admission_inquiries q
            where ${where} and q.status = 'closed' and q.lost_reason is not null
            group by 1 order by 2 desc`)
        ).rows;
        const byMonth = (
          await tx.execute(sql`
            select to_char(q.created_at at time zone 'Asia/Kolkata', 'YYYY-MM') as month, count(*)::int as inquiries,
              count(*) filter (where exists (select 1 from admission_applications a where a.inquiry_id = q.id and a.status = 'admitted'))::int as admitted
            from admission_inquiries q where ${where} group by 1 order by 1`)
        ).rows;
        const byPerson = (
          await tx.execute(sql`
            select coalesce(u.full_name, 'Not assigned') as name, count(*)::int as inquiries,
              count(*) filter (where exists (select 1 from admission_applications a where a.inquiry_id = q.id and a.status = 'admitted'))::int as admitted,
              count(*) filter (where q.status <> 'closed' and q.next_follow_up_on < current_date)::int as overdue
            from admission_inquiries q
            left join tenant_memberships m on m.tenant_id = q.tenant_id and m.id = q.assigned_to
            left join users u on u.id = m.user_id
            where ${where} group by 1 order by 2 desc`)
        ).rows;
        const total = bySource.reduce(
          (t, r) => ({
            inquiries: t.inquiries + r.inquiries,
            contacted: t.contacted + r.contacted,
            applied: t.applied + r.applied,
            admitted: t.admitted + r.admitted,
            lost: t.lost + r.lost,
          }),
          { inquiries: 0, contacted: 0, applied: 0, admitted: 0, lost: 0 },
        );
        return { total, bySource, lostReasons, byMonth, byPerson };
      },
      { readOnly: true },
    );
  }
}
