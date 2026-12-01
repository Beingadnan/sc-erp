import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, newId, notFound } from '@school-erp/shared';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { assertStaffOf, isStaffOf, staffOf } from './staff-common.js';

const tk = schema.staffTasks;
type Status = 'open' | 'in_progress' | 'done' | 'cancelled';

/**
 * Tasks given to staff (prepare the annual-day list, submit lesson plans…): a due date, priority,
 * status and comments. Anyone on the staff can keep their own to-dos; giving tasks to others needs
 * tasks.manage.
 */
@Injectable()
export class StaffTasksService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    private readonly audit: AuditService,
  ) {}

  private async task(tx: Transaction, access: TenantAccess, id: string) {
    const [t] = await tx.select().from(tk).where(eq(tk.id, id));
    if (!t) throw notFound('Task');
    const manager = access.has('tasks.manage', t.campusId);
    const assignee = t.assignedTo === access.membershipId;
    const creator = t.createdBy === access.userId;
    if (!manager && !assignee && !creator) throw notFound('Task');
    return { t, manager, assignee, creator };
  }

  list(
    access: TenantAccess,
    q: { campusId: string; scope: 'mine' | 'given' | 'all'; status: 'active' | 'done' | 'all' },
  ) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const manager = access.has('tasks.manage', q.campusId);
        if (!manager && !(await isStaffOf(tx, access.membershipId, q.campusId)))
          throw notFound('Campus');
        if (q.scope === 'all' && !manager)
          throw new AppError('FORBIDDEN', 'Only for task managers');
        const items = (
          await tx.execute(sql`
            select t.id, t.title, t.details, t.due_on::text as "dueOn", t.priority, t.status,
              t.assigned_to as "assignedTo", au.full_name as "assignedName", cu.full_name as "createdByName",
              t.created_by = ${access.userId} as "isMine", t.completed_at as "completedAt", t.updated_at as "updatedAt",
              (select count(*)::int from staff_task_comments c where c.tenant_id = t.tenant_id and c.task_id = t.id) as comments
            from staff_tasks t
            join tenant_memberships am on am.tenant_id = t.tenant_id and am.id = t.assigned_to
            join users au on au.id = am.user_id
            left join users cu on cu.id = t.created_by
            where t.campus_id = ${q.campusId}
              ${q.scope === 'mine' ? sql`and t.assigned_to = ${access.membershipId}` : sql``}
              ${q.scope === 'given' ? sql`and t.created_by = ${access.userId} and t.assigned_to <> ${access.membershipId}` : sql``}
              ${
                q.status === 'active'
                  ? sql`and t.status in ('open', 'in_progress')`
                  : q.status === 'done'
                    ? sql`and t.status in ('done', 'cancelled')`
                    : sql``
              }
            order by (t.status in ('open', 'in_progress')) desc, t.due_on nulls last,
              (case t.priority when 'high' then 0 when 'normal' then 1 else 2 end), t.created_at desc
            limit 300`)
        ).rows;
        return {
          myId: access.membershipId,
          items,
          canAssign: manager,
          staff: manager ? await staffOf(tx, q.campusId) : [],
        };
      },
      { readOnly: true },
    );
  }

  create(
    access: TenantAccess,
    input: {
      campusId: string;
      title: string;
      details: string;
      assignedTo: string;
      dueOn: string | null;
      priority: 'low' | 'normal' | 'high';
    },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const self = input.assignedTo === access.membershipId;
      if (!self && !access.has('tasks.manage', input.campusId)) {
        throw new AppError('FORBIDDEN', 'You can only add tasks for yourself');
      }
      await assertStaffOf(tx, input.assignedTo, input.campusId);
      const id = newId();
      await tx
        .insert(tk)
        .values({ id, tenantId: access.tenantId, ...input, createdBy: access.userId });
      await this.audit.record(tx, access, {
        action: 'staff.task_created',
        entity: 'staff_task',
        entityId: id,
        campusId: input.campusId,
        diff: { title: input.title, assignedTo: input.assignedTo },
      });
      return { id };
    });
  }

  update(
    access: TenantAccess,
    id: string,
    input: Partial<{
      title: string;
      details: string;
      assignedTo: string;
      dueOn: string | null;
      priority: 'low' | 'normal' | 'high';
      status: Status;
    }>,
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const { t, manager, assignee, creator } = await this.task(tx, access, id);
      const editor = manager || creator;
      const onlyStatus = Object.keys(input).every((k) => k === 'status');
      // The person doing the task moves it along; changing what the task is belongs to whoever gave it.
      if (!editor && !(assignee && onlyStatus)) {
        throw new AppError('FORBIDDEN', 'Only the person who gave this task can change it');
      }
      if (input.status === 'cancelled' && !editor) {
        throw new AppError('FORBIDDEN', 'Only the person who gave this task can cancel it');
      }
      if (input.assignedTo && input.assignedTo !== t.assignedTo) {
        if (!manager && input.assignedTo !== access.membershipId) {
          throw new AppError('FORBIDDEN', 'Only a task manager can give it to someone else');
        }
        await assertStaffOf(tx, input.assignedTo, t.campusId);
      }
      const status = input.status;
      await tx
        .update(tk)
        .set({
          ...input,
          ...(status ? { completedAt: status === 'done' ? new Date() : null } : {}),
          updatedAt: new Date(),
        })
        .where(eq(tk.id, id));
      await this.audit.record(tx, access, {
        action: 'staff.task_updated',
        entity: 'staff_task',
        entityId: id,
        campusId: t.campusId,
        diff: input,
      });
      return { id };
    });
  }

  detail(access: TenantAccess, id: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const { t, manager, assignee, creator } = await this.task(tx, access, id);
        const comments = (
          await tx.execute(sql`
            select c.id, c.body, c.created_at as "createdAt", u.full_name as author
            from staff_task_comments c left join users u on u.id = c.author_id
            where c.task_id = ${id} order by c.created_at`)
        ).rows;
        return {
          task: t,
          canEdit: manager || creator,
          canMove: manager || creator || assignee,
          comments,
        };
      },
      { readOnly: true },
    );
  }

  comment(access: TenantAccess, id: string, body: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await this.task(tx, access, id);
      const cid = newId();
      await tx.insert(schema.staffTaskComments).values({
        id: cid,
        tenantId: access.tenantId,
        taskId: id,
        authorId: access.userId,
        body,
      });
      await tx.update(tk).set({ updatedAt: new Date() }).where(eq(tk.id, id));
      return { id: cid };
    });
  }
}
