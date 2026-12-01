import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, newId, notFound } from '@school-erp/shared';
import { onlineClassHostOk } from '@school-erp/validation';
import type { OnlineClassInput, SyllabusInput } from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { NotifyService } from '../messaging/notify.service.js';
import { PortalService } from '../portal/portal.service.js';
import { todayIn } from '../attendance/attendance.service.js';

type Rows = Array<Record<string, unknown>>;

interface SectionAccess {
  id: string;
  name: string;
  campusId: string;
  gradeLevelId: string;
  timezone: string;
  isClassTeacher: boolean;
  /** Subjects this user teaches in the section. */
  subjects: string[];
  office: boolean;
  manage: boolean;
}

/** How early a parent may open a live class, and how late after it ends. */
const JOIN_BEFORE_MIN = 15;

/**
 * Classwork beyond giving homework: marking each student's homework, the syllabus and how far
 * each section has got, and live online classes (Meet, Zoom, Teams, Jitsi) with a join record.
 * Teachers act in sections and subjects they teach (class teachers in their section); the
 * office with `academic.manage` acts anywhere on the campus.
 */
@Injectable()
export class ClassworkService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
    private readonly portal: PortalService,
  ) {}

  private async section(
    tx: Transaction,
    access: TenantAccess,
    sectionId: string,
  ): Promise<SectionAccess> {
    const [s] = (
      await tx.execute(sql`
        select s.id, g.name || ' ' || s.name as name, s.campus_id as "campusId", s.grade_level_id as "gradeLevelId",
          c.timezone, coalesce(s.class_teacher_membership_id = ${access.membershipId}, false) as "isClassTeacher",
          coalesce((select array_agg(a.subject_id) from teaching_assignments a
            where a.section_id = s.id and a.membership_id = ${access.membershipId}), '{}') as subjects
        from sections s
        join grade_levels g on g.tenant_id = s.tenant_id and g.id = s.grade_level_id
        join campuses c on c.tenant_id = s.tenant_id and c.id = s.campus_id
        where s.id = ${sectionId}`)
    ).rows as Array<Omit<SectionAccess, 'office' | 'manage'>>;
    if (!s) throw notFound('Section');
    const office = access.has('academic.view', s.campusId);
    const manage = access.has('academic.manage', s.campusId);
    if (!office && !s.isClassTeacher && !s.subjects.length) throw notFound('Section');
    return { ...s, office, manage };
  }

  /** May this user act for this subject in the section? */
  private canTeach(s: SectionAccess, subjectId: string) {
    return s.manage || s.isClassTeacher || s.subjects.includes(subjectId);
  }

  /* -------------------------------------- homework checks -------------------------------------- */

  private async homework(tx: Transaction, access: TenantAccess, id: string) {
    const [h] = await tx.select().from(schema.homework).where(eq(schema.homework.id, id));
    if (!h || h.status !== 'active') throw notFound('Homework');
    const s = await this.section(tx, access, h.sectionId);
    if (!this.canTeach(s, h.subjectId) && h.createdBy !== access.userId) throw notFound('Homework');
    return { h, s };
  }

  homeworkChecks(access: TenantAccess, id: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const { h, s } = await this.homework(tx, access, id);
        const students = (
          await tx.execute(sql`
            select st.id, trim(st.first_name || ' ' || st.last_name) as name, e.roll_number as "rollNumber",
              hc.status
            from student_enrollments e
            join students st on st.tenant_id = e.tenant_id and st.id = e.student_id and st.status = 'active'
            left join homework_checks hc on hc.tenant_id = e.tenant_id and hc.homework_id = ${id} and hc.student_id = st.id
            where e.section_id = ${h.sectionId}
            order by e.roll_number nulls last, st.first_name`)
        ).rows;
        return {
          homework: { id: h.id, title: h.title, givenOn: h.givenOn, dueOn: h.dueOn },
          section: s.name,
          students,
        };
      },
      { readOnly: true },
    );
  }

  saveHomeworkChecks(
    access: TenantAccess,
    id: string,
    marks: Array<{ studentId: string; status: 'done' | 'late' | 'not_done' }>,
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const { h } = await this.homework(tx, access, id);
      const ids = [...new Set(marks.map((m) => m.studentId))];
      const inSection = (
        await tx.execute(sql`
          select student_id as id from student_enrollments
          where section_id = ${h.sectionId} and student_id in (${sql.join(
            ids.map((x) => sql`${x}`),
            sql`, `,
          )})`)
      ).rows as Array<{ id: string }>;
      if (inSection.length !== ids.length) throw notFound('Student');
      const hc = schema.homeworkChecks;
      for (const m of marks)
        await tx
          .insert(hc)
          .values({
            tenantId: access.tenantId,
            homeworkId: id,
            studentId: m.studentId,
            status: m.status,
            checkedBy: access.userId,
          })
          .onConflictDoUpdate({
            target: [hc.tenantId, hc.homeworkId, hc.studentId],
            set: { status: m.status, checkedBy: access.userId, checkedAt: new Date() },
          });
      return { saved: marks.length };
    });
  }

  /** A child's homework with the teacher's mark, for the parent app. */
  childHomework(access: TenantAccess, studentId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const c = await this.portal.child(tx, access, studentId);
        if (!c.sectionId) return { items: [] };
        const items = (
          await tx.execute(sql`
            select h.id, hc.status from homework h
            join homework_checks hc on hc.tenant_id = h.tenant_id and hc.homework_id = h.id and hc.student_id = ${studentId}
            where h.section_id = ${c.sectionId} and h.status = 'active'`)
        ).rows as Array<{ id: string; status: string }>;
        return { items };
      },
      { readOnly: true },
    );
  }

  /* -------------------------------------------- syllabus -------------------------------------------- */

  syllabus(access: TenantAccess, gradeLevelId: string, subjectId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const [g] = await tx
          .select({ campusId: schema.gradeLevels.campusId })
          .from(schema.gradeLevels)
          .where(eq(schema.gradeLevels.id, gradeLevelId));
        if (!g || !access.has('academic.view', g.campusId)) throw notFound('Class');
        const topics = await tx
          .select({
            id: schema.syllabusTopics.id,
            seq: schema.syllabusTopics.seq,
            title: schema.syllabusTopics.title,
            plannedMonth: schema.syllabusTopics.plannedMonth,
          })
          .from(schema.syllabusTopics)
          .where(
            and(
              eq(schema.syllabusTopics.gradeLevelId, gradeLevelId),
              eq(schema.syllabusTopics.subjectId, subjectId),
            ),
          )
          .orderBy(schema.syllabusTopics.seq);
        return { topics, canManage: access.has('academic.manage', g.campusId) };
      },
      { readOnly: true },
    );
  }

  /** Replaces a subject's syllabus for a class. Kept topics keep their id and progress. */
  saveSyllabus(access: TenantAccess, input: SyllabusInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [g] = await tx
        .select({ campusId: schema.gradeLevels.campusId })
        .from(schema.gradeLevels)
        .where(eq(schema.gradeLevels.id, input.gradeLevelId));
      if (!g || !access.has('academic.view', g.campusId)) throw notFound('Class');
      if (!access.has('academic.manage', g.campusId))
        throw new AppError('FORBIDDEN', 'Only the academic office can change the syllabus');
      const [taught] = await tx
        .select({ id: schema.classSubjects.id })
        .from(schema.classSubjects)
        .where(
          and(
            eq(schema.classSubjects.gradeLevelId, input.gradeLevelId),
            eq(schema.classSubjects.subjectId, input.subjectId),
          ),
        );
      if (!taught)
        throw new AppError('VALIDATION_FAILED', 'This subject is not taught in this class');
      const st = schema.syllabusTopics;
      const where = and(eq(st.gradeLevelId, input.gradeLevelId), eq(st.subjectId, input.subjectId));
      const existing = await tx.select({ id: st.id }).from(st).where(where);
      const have = new Set(existing.map((e) => e.id));
      const keep = new Set(input.topics.filter((t) => t.id).map((t) => t.id!));
      for (const id of keep) if (!have.has(id)) throw notFound('Topic');
      const gone = [...have].filter((id) => !keep.has(id));
      if (gone.length) await tx.delete(st).where(inArray(st.id, gone));
      for (const [i, t] of input.topics.entries()) {
        if (t.id)
          await tx
            .update(st)
            .set({
              seq: i + 1,
              title: t.title,
              plannedMonth: t.plannedMonth,
              updatedBy: access.userId,
              updatedAt: new Date(),
            })
            .where(eq(st.id, t.id));
        else
          await tx.insert(st).values({
            tenantId: access.tenantId,
            gradeLevelId: input.gradeLevelId,
            subjectId: input.subjectId,
            seq: i + 1,
            title: t.title,
            plannedMonth: t.plannedMonth,
            updatedBy: access.userId,
          });
      }
      await this.audit.record(tx, access, {
        action: 'syllabus.saved',
        entity: 'grade_level',
        entityId: input.gradeLevelId,
        campusId: g.campusId,
        diff: { subjectId: input.subjectId, topics: input.topics.length, removed: gone.length },
      });
      return { topics: input.topics.length, removed: gone.length };
    });
  }

  /** A section's syllabus with what is covered, for one subject or all. */
  sectionSyllabus(access: TenantAccess, sectionId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const s = await this.section(tx, access, sectionId);
        return {
          section: { id: s.id, name: s.name },
          subjects: await this.progressRows(tx, s, access),
        };
      },
      { readOnly: true },
    );
  }

  private async progressRows(
    tx: Transaction,
    s: { id: string; gradeLevelId: string; timezone: string },
    access?: TenantAccess,
  ) {
    const month = Number(todayIn(s.timezone).slice(5, 7));
    // School-year months run April (4) to March (3): a topic is "behind" if planned for a month already reached.
    const ord = (m: number) => (m + 8) % 12;
    const rows = (
      await tx.execute(sql`
        select sb.id as "subjectId", sb.name as "subjectName", t.id, t.seq, t.title, t.planned_month as "plannedMonth",
          p.covered_on::text as "coveredOn", u.full_name as "coveredBy"
        from class_subjects cs
        join subjects sb on sb.tenant_id = cs.tenant_id and sb.id = cs.subject_id
        join syllabus_topics t on t.tenant_id = cs.tenant_id and t.grade_level_id = cs.grade_level_id and t.subject_id = cs.subject_id
        left join syllabus_progress p on p.tenant_id = t.tenant_id and p.topic_id = t.id and p.section_id = ${s.id}
        left join users u on u.id = p.covered_by
        where cs.grade_level_id = ${s.gradeLevelId}
        order by cs.sort_order, sb.name, t.seq`)
    ).rows as Array<{
      subjectId: string;
      subjectName: string;
      id: string;
      seq: number;
      title: string;
      plannedMonth: number | null;
      coveredOn: string | null;
      coveredBy: string | null;
    }>;
    const bySubject = new Map<
      string,
      {
        subjectId: string;
        subjectName: string;
        total: number;
        covered: number;
        behind: number;
        canMark: boolean;
        topics: typeof rows;
      }
    >();
    const sec = access ? (s as SectionAccess) : null;
    for (const r of rows) {
      const b = bySubject.get(r.subjectId) ?? {
        subjectId: r.subjectId,
        subjectName: r.subjectName,
        total: 0,
        covered: 0,
        behind: 0,
        canMark: sec ? this.canTeach(sec, r.subjectId) : false,
        topics: [],
      };
      b.total++;
      if (r.coveredOn) b.covered++;
      else if (r.plannedMonth && ord(r.plannedMonth) < ord(month)) b.behind++;
      b.topics.push(r);
      bySubject.set(r.subjectId, b);
    }
    return [...bySubject.values()];
  }

  coverTopic(
    access: TenantAccess,
    sectionId: string,
    topicId: string,
    input: { covered: boolean; coveredOn?: string; note: string },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const s = await this.section(tx, access, sectionId);
      const [t] = await tx
        .select()
        .from(schema.syllabusTopics)
        .where(eq(schema.syllabusTopics.id, topicId));
      if (!t || t.gradeLevelId !== s.gradeLevelId) throw notFound('Topic');
      if (!this.canTeach(s, t.subjectId))
        throw new AppError('FORBIDDEN', 'Only the subject teacher marks the syllabus');
      const sp = schema.syllabusProgress;
      if (!input.covered) {
        await tx.delete(sp).where(and(eq(sp.sectionId, sectionId), eq(sp.topicId, topicId)));
        return { covered: false };
      }
      const today = todayIn(s.timezone);
      const on = input.coveredOn ?? today;
      if (on > today) throw new AppError('VALIDATION_FAILED', 'The date is in the future');
      await tx
        .insert(sp)
        .values({
          tenantId: access.tenantId,
          sectionId,
          topicId,
          coveredOn: on,
          coveredBy: access.userId,
          note: input.note,
        })
        .onConflictDoNothing();
      return { covered: true, coveredOn: on };
    });
  }

  /** Coverage of every section and subject on a campus, for the academic office. */
  progressReport(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        if (!access.has('academic.view', campusId)) throw notFound('Campus');
        const [c] = (await tx.execute(sql`select timezone from campuses where id = ${campusId}`))
          .rows as Array<{
          timezone: string;
        }>;
        if (!c) throw notFound('Campus');
        const sections = (
          await tx.execute(sql`
            select s.id, g.name || ' ' || s.name as name, s.grade_level_id as "gradeLevelId"
            from sections s join grade_levels g on g.tenant_id = s.tenant_id and g.id = s.grade_level_id
            join academic_years y on y.tenant_id = s.tenant_id and y.id = s.academic_year_id and y.is_current
            where s.campus_id = ${campusId} order by g.sort_order, g.name, s.name`)
        ).rows as Array<{ id: string; name: string; gradeLevelId: string }>;
        const out = [];
        for (const s of sections) {
          const subjects = await this.progressRows(tx, { ...s, timezone: c.timezone });
          if (subjects.length)
            out.push({
              sectionId: s.id,
              name: s.name,
              subjects: subjects.map(({ topics: _t, canMark: _m, ...x }) => x),
            });
        }
        return { items: out };
      },
      { readOnly: true },
    );
  }

  childSyllabus(access: TenantAccess, studentId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const c = await this.portal.child(tx, access, studentId);
        if (!c.sectionId) return { subjects: [] };
        const [s] = (
          await tx.execute(sql`
            select s.id, s.grade_level_id as "gradeLevelId", cm.timezone from sections s
            join campuses cm on cm.tenant_id = s.tenant_id and cm.id = s.campus_id where s.id = ${c.sectionId}`)
        ).rows as Array<{ id: string; gradeLevelId: string; timezone: string }>;
        const subjects = await this.progressRows(tx, s!);
        return {
          subjects: subjects.map(({ canMark: _m, topics, ...x }) => ({
            ...x,
            topics: topics.map((t) => ({ title: t.title, coveredOn: t.coveredOn })),
          })),
        };
      },
      { readOnly: true },
    );
  }

  /* ------------------------------------------ online classes ------------------------------------------ */

  scheduleClass(access: TenantAccess, input: OnlineClassInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const s = await this.section(tx, access, input.sectionId);
      if (!this.canTeach(s, input.subjectId))
        throw new AppError('FORBIDDEN', 'You can schedule classes only in the subjects you teach');
      const [taught] = await tx
        .select({ id: schema.classSubjects.id })
        .from(schema.classSubjects)
        .where(
          and(
            eq(schema.classSubjects.gradeLevelId, s.gradeLevelId),
            eq(schema.classSubjects.subjectId, input.subjectId),
          ),
        );
      if (!taught)
        throw new AppError('VALIDATION_FAILED', 'This subject is not taught in this class');
      if (!onlineClassHostOk(input.link))
        throw new AppError(
          'VALIDATION_FAILED',
          'Use a Google Meet, Zoom, Microsoft Teams or Jitsi link',
        );
      const starts = new Date(input.startsAt);
      if (starts.getTime() < Date.now() - 5 * 60_000)
        throw new AppError('VALIDATION_FAILED', 'The class starts in the past', {
          fields: { startsAt: 'In the past' },
        });
      if (starts.getTime() > Date.now() + 120 * 86_400_000)
        throw new AppError('VALIDATION_FAILED', 'Schedule at most four months ahead');
      const id = newId();
      await tx.insert(schema.onlineClasses).values({
        id,
        tenantId: access.tenantId,
        sectionId: input.sectionId,
        subjectId: input.subjectId,
        teacherId: access.membershipId,
        title: input.title,
        startsAt: starts,
        minutes: input.minutes,
        link: input.link,
        createdBy: access.userId,
      });
      const [sub] = await tx
        .select({ name: schema.subjects.name })
        .from(schema.subjects)
        .where(eq(schema.subjects.id, input.subjectId));
      await this.notify.onlineClassScheduled(
        tx,
        { tenantId: access.tenantId, requestId: access.requestId, userId: access.userId },
        {
          sectionId: input.sectionId,
          subject: sub?.name ?? 'a subject',
          title: input.title,
          when: starts.toLocaleString('en-IN', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            hour: 'numeric',
            minute: '2-digit',
            timeZone: s.timezone,
          }),
        },
      );
      return { id };
    });
  }

  cancelClass(access: TenantAccess, id: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [c] = await tx
        .select()
        .from(schema.onlineClasses)
        .where(eq(schema.onlineClasses.id, id));
      if (!c) throw notFound('Class');
      const s = await this.section(tx, access, c.sectionId);
      if (c.createdBy !== access.userId && !s.manage) throw notFound('Class');
      if (c.status === 'cancelled') throw new AppError('CONFLICT', 'Already cancelled');
      await tx
        .update(schema.onlineClasses)
        .set({ status: 'cancelled' })
        .where(eq(schema.onlineClasses.id, id));
      return { id, status: 'cancelled' };
    });
  }

  sectionClasses(access: TenantAccess, sectionId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const s = await this.section(tx, access, sectionId);
        const items = (
          await tx.execute(sql`
            select o.id, o.title, o.starts_at as "startsAt", o.minutes, o.link, o.status, o.subject_id as "subjectId",
              sb.name as "subjectName", u.full_name as "teacherName", o.created_by = ${access.userId} as mine,
              (select count(*)::int from online_class_joins j where j.online_class_id = o.id) as joined,
              (select count(*)::int from student_enrollments e join students st on st.tenant_id = e.tenant_id and st.id = e.student_id
                 and st.status = 'active' where e.section_id = o.section_id) as students
            from online_classes o
            join subjects sb on sb.tenant_id = o.tenant_id and sb.id = o.subject_id
            left join users u on u.id = o.created_by
            where o.section_id = ${sectionId} and o.starts_at > now() - interval '30 days'
            order by o.starts_at desc limit 100`)
        ).rows as Rows;
        return {
          section: { id: s.id, name: s.name },
          items: items.map((i) => ({ ...i, canCancel: i.mine === true || s.manage })),
          subjects: s.manage || s.isClassTeacher ? null : s.subjects,
        };
      },
      { readOnly: true },
    );
  }

  classJoins(access: TenantAccess, id: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const [c] = await tx
          .select()
          .from(schema.onlineClasses)
          .where(eq(schema.onlineClasses.id, id));
        if (!c) throw notFound('Class');
        await this.section(tx, access, c.sectionId);
        const students = (
          await tx.execute(sql`
            select st.id, trim(st.first_name || ' ' || st.last_name) as name, e.roll_number as "rollNumber",
              j.joined_at as "joinedAt"
            from student_enrollments e
            join students st on st.tenant_id = e.tenant_id and st.id = e.student_id and st.status = 'active'
            left join online_class_joins j on j.tenant_id = e.tenant_id and j.online_class_id = ${id} and j.student_id = st.id
            where e.section_id = ${c.sectionId}
            order by e.roll_number nulls last, st.first_name`)
        ).rows;
        return { title: c.title, startsAt: c.startsAt, students };
      },
      { readOnly: true },
    );
  }

  /** Upcoming and recent classes for a child. The link is given only when joining. */
  childClasses(access: TenantAccess, studentId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const c = await this.portal.child(tx, access, studentId);
        if (!c.sectionId) return { items: [] };
        const items = (
          await tx.execute(sql`
            select o.id, o.title, o.starts_at as "startsAt", o.minutes, o.status, sb.name as "subjectName",
              u.full_name as "teacherName", j.joined_at as "joinedAt",
              (now() >= o.starts_at - make_interval(mins => ${JOIN_BEFORE_MIN})
                and now() <= o.starts_at + make_interval(mins => o.minutes) and o.status = 'scheduled') as "canJoin"
            from online_classes o
            join subjects sb on sb.tenant_id = o.tenant_id and sb.id = o.subject_id
            left join users u on u.id = o.created_by
            left join online_class_joins j on j.tenant_id = o.tenant_id and j.online_class_id = o.id and j.student_id = ${studentId}
            where o.section_id = ${c.sectionId}
              and o.starts_at + make_interval(mins => o.minutes) > now() - interval '7 days'
              and o.starts_at < now() + interval '14 days'
            order by o.starts_at`)
        ).rows;
        return { items };
      },
      { readOnly: true },
    );
  }

  joinClass(access: TenantAccess, studentId: string, classId: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const c = await this.portal.child(tx, access, studentId);
      const [o] = await tx
        .select()
        .from(schema.onlineClasses)
        .where(eq(schema.onlineClasses.id, classId));
      if (!o || o.sectionId !== c.sectionId) throw notFound('Class');
      if (o.status !== 'scheduled') throw new AppError('CONFLICT', 'This class was cancelled');
      const now = Date.now();
      const start = o.startsAt.getTime();
      if (now < start - JOIN_BEFORE_MIN * 60_000)
        throw new AppError('CONFLICT', `You can join ${JOIN_BEFORE_MIN} minutes before it starts`);
      if (now > start + o.minutes * 60_000) throw new AppError('CONFLICT', 'This class is over');
      await tx
        .insert(schema.onlineClassJoins)
        .values({
          tenantId: access.tenantId,
          onlineClassId: classId,
          studentId,
          userId: access.userId,
        })
        .onConflictDoNothing();
      return { link: o.link };
    });
  }
}
