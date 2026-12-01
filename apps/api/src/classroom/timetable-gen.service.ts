import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, notFound } from '@school-erp/shared';
import { generateTimetable, timetableCapacity } from '@school-erp/validation';
import type {
  ClassPeriodsInput,
  GenInput,
  GenerateTimetableInput,
  TimetableSettingsInput,
  UnavailabilityInput,
} from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { assertCampus } from '../academic/campus-check.js';
import { isStaffOf } from '../staff/staff-common.js';

const MANAGE = 'timetable.manage';
const te = schema.timetableEntries;
const DEFAULTS = { days: [1, 2, 3, 4, 5, 6], teacherMaxPerDay: 6 };

interface SectionRow {
  id: string;
  name: string;
  className: string;
  gradeLevelId: string;
  academicYearId: string;
}

/**
 * Timetable generator: periods a week for each class subject, school days, a daily limit per
 * teacher and the periods each teacher cannot take. Generating shows a preview; saving runs the
 * same deterministic generator again with the same seed and replaces those sections' timetables.
 */
@Injectable()
export class TimetableGenService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    private readonly audit: AuditService,
  ) {}

  private async settingsOf(tx: Transaction, campusId: string) {
    const [s] = await tx
      .select()
      .from(schema.timetableSettings)
      .where(eq(schema.timetableSettings.campusId, campusId));
    return s ? { days: s.days, teacherMaxPerDay: s.teacherMaxPerDay } : DEFAULTS;
  }

  private async currentYear(tx: Transaction, campusId: string) {
    const [y] = (
      await tx.execute(sql`
        select id, name from academic_years where campus_id = ${campusId}
        order by is_current desc, starts_on desc limit 1`)
    ).rows as Array<{ id: string; name: string }>;
    return y ?? null;
  }

  /** Everything the setup screen needs. */
  setup(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, MANAGE);
        const settings = await this.settingsOf(tx, campusId);
        const year = await this.currentYear(tx, campusId);
        const slots = (
          await tx.execute(sql`
            select id, label, to_char(starts_at, 'HH24:MI') as "startsAt", is_break as "isBreak"
            from period_slots where campus_id = ${campusId} order by seq`)
        ).rows as Array<{ id: string; label: string; startsAt: string; isBreak: boolean }>;
        const classes = (
          await tx.execute(sql`
            select g.id, g.name,
              coalesce(json_agg(json_build_object(
                'subjectId', sb.id, 'name', sb.name, 'periodsPerWeek', cs.periods_per_week,
                'maxPerDay', cs.max_per_day, 'preferMorning', cs.prefer_morning, 'isOptional', cs.is_optional)
                order by cs.sort_order, sb.name) filter (where sb.id is not null), '[]') as subjects
            from grade_levels g
            left join class_subjects cs on cs.tenant_id = g.tenant_id and cs.grade_level_id = g.id
            left join subjects sb on sb.tenant_id = cs.tenant_id and sb.id = cs.subject_id and sb.status = 'active'
            where g.campus_id = ${campusId} and g.status = 'active'
            group by g.id order by g.sort_order, g.name`)
        ).rows;
        const sections = year
          ? (
              await tx.execute(sql`
                select s.id, g.name || ' ' || s.name as name, s.grade_level_id as "gradeLevelId",
                  (select coalesce(sum(cs.periods_per_week), 0)::int from class_subjects cs
                     where cs.grade_level_id = s.grade_level_id) as needed,
                  (select count(*)::int from class_subjects cs where cs.grade_level_id = s.grade_level_id
                     and cs.periods_per_week is not null and not exists (
                       select 1 from teaching_assignments a where a.section_id = s.id and a.subject_id = cs.subject_id)) as "noTeacher",
                  (select count(*)::int from timetable_entries e where e.section_id = s.id) as filled
                from sections s join grade_levels g on g.tenant_id = s.tenant_id and g.id = s.grade_level_id
                where s.academic_year_id = ${year.id}
                order by g.sort_order, g.name, s.name`)
            ).rows
          : [];
        const teachers = year
          ? (
              await tx.execute(sql`
                select m.id as "membershipId", u.full_name as name,
                  coalesce(sum(cs.periods_per_week), 0)::int as load,
                  (select coalesce(json_agg(json_build_object('weekday', x.weekday, 'slotId', x.slot_id)), '[]')
                     from teacher_unavailability x where x.membership_id = m.id) as unavailable
                from teaching_assignments a
                join sections s on s.tenant_id = a.tenant_id and s.id = a.section_id and s.academic_year_id = ${year.id}
                join class_subjects cs on cs.tenant_id = s.tenant_id and cs.grade_level_id = s.grade_level_id and cs.subject_id = a.subject_id
                join tenant_memberships m on m.tenant_id = a.tenant_id and m.id = a.membership_id
                join users u on u.id = m.user_id
                group by m.id, u.full_name
                having coalesce(sum(cs.periods_per_week), 0) > 0
                  or exists (select 1 from teacher_unavailability x where x.membership_id = m.id)
                order by u.full_name`)
            ).rows
          : [];
        const teaching = slots.filter((s) => !s.isBreak).length;
        return {
          settings,
          year,
          slots,
          classes,
          sections,
          teachers,
          capacity: {
            perSection: settings.days.length * teaching,
            perTeacher: settings.days.length * Math.min(settings.teacherMaxPerDay, teaching),
          },
        };
      },
      { readOnly: true },
    );
  }

  putSettings(access: TenantAccess, campusId: string, input: TimetableSettingsInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, campusId, MANAGE);
      await tx
        .insert(schema.timetableSettings)
        .values({ tenantId: access.tenantId, campusId, ...input, updatedBy: access.userId })
        .onConflictDoUpdate({
          target: [schema.timetableSettings.tenantId, schema.timetableSettings.campusId],
          set: { ...input, updatedBy: access.userId, updatedAt: new Date() },
        });
      return input;
    });
  }

  putClassPeriods(access: TenantAccess, input: ClassPeriodsInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [g] = await tx
        .select({ campusId: schema.gradeLevels.campusId })
        .from(schema.gradeLevels)
        .where(eq(schema.gradeLevels.id, input.gradeLevelId));
      if (!g) throw notFound('Class');
      await assertCampus(tx, access, g.campusId, MANAGE);
      const cs = schema.classSubjects;
      for (const s of input.subjects) {
        if (s.maxPerDay > (s.periodsPerWeek ?? 8) && s.periodsPerWeek !== null)
          throw new AppError(
            'VALIDATION_FAILED',
            'A daily limit cannot be more than the weekly periods',
          );
        const r = await tx
          .update(cs)
          .set({
            periodsPerWeek: s.periodsPerWeek,
            maxPerDay: s.maxPerDay,
            preferMorning: s.preferMorning,
          })
          .where(and(eq(cs.gradeLevelId, input.gradeLevelId), eq(cs.subjectId, s.subjectId)))
          .returning({ id: cs.id });
        if (!r.length) throw notFound('Subject of this class');
      }
      await this.audit.record(tx, access, {
        action: 'timetable.periods_set',
        entity: 'grade_level',
        entityId: input.gradeLevelId,
        campusId: g.campusId,
        diff: { subjects: input.subjects.length },
      });
      return { saved: input.subjects.length };
    });
  }

  putUnavailability(access: TenantAccess, input: UnavailabilityInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, MANAGE);
      if (!(await isStaffOf(tx, input.membershipId, input.campusId))) throw notFound('Teacher');
      const slotIds = [...new Set(input.cells.map((c) => c.slotId))];
      if (slotIds.length) {
        const ok = await tx
          .select({ id: schema.periodSlots.id })
          .from(schema.periodSlots)
          .where(
            and(
              eq(schema.periodSlots.campusId, input.campusId),
              eq(schema.periodSlots.isBreak, false),
              inArray(schema.periodSlots.id, slotIds),
            ),
          );
        if (ok.length !== slotIds.length) throw notFound('Period');
      }
      // Only this campus's periods are replaced.
      await tx.execute(sql`
        delete from teacher_unavailability where membership_id = ${input.membershipId}
          and slot_id in (select id from period_slots where campus_id = ${input.campusId})`);
      if (input.cells.length)
        await tx
          .insert(schema.teacherUnavailability)
          .values(
            input.cells.map((c) => ({
              tenantId: access.tenantId,
              membershipId: input.membershipId,
              weekday: c.weekday,
              slotId: c.slotId,
            })),
          )
          .onConflictDoNothing();
      return { saved: input.cells.length };
    });
  }

  /** Gathers the generator's input from the database. */
  private async input(tx: Transaction, access: TenantAccess, q: GenerateTimetableInput) {
    await assertCampus(tx, access, q.campusId, MANAGE);
    const settings = await this.settingsOf(tx, q.campusId);
    const sections = (
      await tx.execute(sql`
        select s.id, s.name, g.name as "className", s.grade_level_id as "gradeLevelId", s.academic_year_id as "academicYearId"
        from sections s join grade_levels g on g.tenant_id = s.tenant_id and g.id = s.grade_level_id
        where s.campus_id = ${q.campusId} and s.id in (${sql.join(
          q.sectionIds.map((x) => sql`${x}`),
          sql`, `,
        )})`)
    ).rows as unknown as SectionRow[];
    if (sections.length !== new Set(q.sectionIds).size) throw notFound('Section');
    const yearId = sections[0]!.academicYearId;
    if (sections.some((s) => s.academicYearId !== yearId))
      throw new AppError('VALIDATION_FAILED', 'Choose sections from one academic year');
    const slots = (
      await tx.execute(sql`
        select id from period_slots where campus_id = ${q.campusId} and not is_break order by seq`)
    ).rows as Array<{ id: string }>;
    if (!slots.length) throw new AppError('CONFLICT', 'Set up the school bell (periods) first');
    const slotIds = slots.map((s) => s.id);
    const ids = sections.map((s) => s.id);
    const idList = sql.join(
      ids.map((x) => sql`${x}`),
      sql`, `,
    );

    const lessons = (
      await tx.execute(sql`
        select s.id as "sectionId", cs.subject_id as "subjectId", cs.periods_per_week as periods,
          cs.max_per_day as "maxPerDay", cs.prefer_morning as morning,
          (select a.membership_id from teaching_assignments a where a.section_id = s.id and a.subject_id = cs.subject_id
             order by a.membership_id limit 1) as "teacherId"
        from sections s join class_subjects cs on cs.tenant_id = s.tenant_id and cs.grade_level_id = s.grade_level_id
        where s.id in (${idList}) and cs.periods_per_week is not null`)
    ).rows as Array<{
      sectionId: string;
      subjectId: string;
      periods: number;
      maxPerDay: number;
      morning: boolean;
      teacherId: string | null;
    }>;
    const existing = q.keepExisting
      ? ((
          await tx.execute(sql`
            select section_id as "sectionId", weekday as day, slot_id as slot, subject_id as "subjectId",
              membership_id as "teacherId"
            from timetable_entries where section_id in (${idList})`)
        ).rows as Array<{
          sectionId: string;
          day: number;
          slot: string;
          subjectId: string;
          teacherId: string | null;
        }>)
      : [];
    // Teachers' periods elsewhere this year, and the periods they cannot take.
    const busy = (
      await tx.execute(sql`
        select e.membership_id as "teacherId", e.weekday as day, e.slot_id as slot
        from timetable_entries e join sections s on s.tenant_id = e.tenant_id and s.id = e.section_id
        where s.academic_year_id = ${yearId} and e.membership_id is not null and e.section_id not in (${idList})
        union
        select x.membership_id, x.weekday, x.slot_id from teacher_unavailability x
        join period_slots p on p.tenant_id = x.tenant_id and p.id = x.slot_id and p.campus_id = ${q.campusId}`)
    ).rows as Array<{ teacherId: string; day: number; slot: string }>;

    const genInput: GenInput = {
      days: settings.days,
      slots: slotIds,
      sections: sections.map((s) => ({
        id: s.id,
        lessons: lessons
          .filter((l) => l.sectionId === s.id)
          .map((l) => ({
            subjectId: l.subjectId,
            teacherId: l.teacherId,
            periods: l.periods,
            maxPerDay: l.maxPerDay,
            morning: l.morning,
          })),
        fixed: existing
          .filter(
            (e) =>
              e.sectionId === s.id && settings.days.includes(e.day) && slotIds.includes(e.slot),
          )
          .map((e) => ({
            day: e.day,
            slot: e.slot,
            subjectId: e.subjectId,
            teacherId: e.teacherId,
          })),
      })),
      teacherBusy: busy.filter((b) => settings.days.includes(b.day) && slotIds.includes(b.slot)),
      teacherMaxPerDay: settings.teacherMaxPerDay,
      seed: q.seed,
      attempts: 40,
    };
    return { genInput, sections };
  }

  private async names(tx: Transaction, ids: { subjects: string[]; teachers: string[] }) {
    const subjects = ids.subjects.length
      ? await tx
          .select({ id: schema.subjects.id, name: schema.subjects.name })
          .from(schema.subjects)
          .where(inArray(schema.subjects.id, ids.subjects))
      : [];
    const teachers = ids.teachers.length
      ? ((
          await tx.execute(sql`
            select m.id, u.full_name as name from tenant_memberships m join users u on u.id = m.user_id
            where m.id in (${sql.join(
              ids.teachers.map((x) => sql`${x}`),
              sql`, `,
            )})`)
        ).rows as Array<{ id: string; name: string }>)
      : [];
    return {
      subject: Object.fromEntries(subjects.map((s) => [s.id, s.name])),
      teacher: Object.fromEntries(teachers.map((t) => [t.id, t.name])),
    };
  }

  preview(access: TenantAccess, q: GenerateTimetableInput) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const { genInput, sections } = await this.input(tx, access, q);
        const r = generateTimetable(genInput);
        const cap = timetableCapacity(genInput);
        const fixed = genInput.sections.flatMap((s) =>
          (s.fixed ?? []).map((f) => ({ sectionId: s.id, ...f, kept: true })),
        );
        const all = [...fixed, ...r.cells.map((c) => ({ ...c, kept: false }))];
        const n = await this.names(tx, {
          subjects: [...new Set(all.map((c) => c.subjectId))],
          teachers: [
            ...new Set([
              ...all.map((c) => c.teacherId).filter((x): x is string => !!x),
              ...cap.teachers.map((t) => t.teacherId),
            ]),
          ],
        });
        return {
          seed: r.seed,
          days: genInput.days,
          slots: genInput.slots,
          placed: r.placed,
          wanted: r.wanted,
          sections: sections.map((s) => ({
            id: s.id,
            name: `${s.className} ${s.name}`,
            lessons: genInput.sections.find((x) => x.id === s.id)!.lessons.length,
          })),
          cells: all.map((c) => ({
            ...c,
            subjectName: n.subject[c.subjectId] ?? '',
            teacherName: c.teacherId ? (n.teacher[c.teacherId] ?? '') : null,
          })),
          unplaced: r.unplaced.map((u) => ({
            ...u,
            section: sections.find((s) => s.id === u.sectionId)
              ? `${sections.find((s) => s.id === u.sectionId)!.className} ${sections.find((s) => s.id === u.sectionId)!.name}`
              : '',
            subjectName: n.subject[u.subjectId] ?? '',
            teacherName: u.teacherId ? (n.teacher[u.teacherId] ?? '') : null,
          })),
          capacity: {
            sections: cap.sections
              .filter((c) => c.needed > c.available)
              .map((c) => ({ ...c, name: sections.find((s) => s.id === c.sectionId)!.className })),
            teachers: cap.teachers
              .filter((c) => c.needed > c.available)
              .map((c) => ({ ...c, name: n.teacher[c.teacherId] ?? '' })),
          },
        };
      },
      { readOnly: true },
    );
  }

  /** Runs the generator again with the previewed seed and saves the result. */
  apply(access: TenantAccess, q: GenerateTimetableInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      // One generation per campus at a time.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`timetable:${q.campusId}`}))`);
      const { genInput } = await this.input(tx, access, q);
      const r = generateTimetable(genInput);
      // A section with no periods set is left as it is, never emptied.
      const ids = genInput.sections.filter((s) => s.lessons.length).map((s) => s.id);
      if (!q.keepExisting && ids.length) await tx.delete(te).where(inArray(te.sectionId, ids));
      if (r.cells.length)
        await tx.insert(te).values(
          r.cells.map((c) => ({
            tenantId: access.tenantId,
            sectionId: c.sectionId,
            weekday: c.day,
            slotId: c.slot,
            subjectId: c.subjectId,
            membershipId: c.teacherId,
            updatedBy: access.userId,
          })),
        );
      await this.audit.record(tx, access, {
        action: 'timetable.generated',
        entity: 'campus',
        entityId: q.campusId,
        campusId: q.campusId,
        diff: {
          sections: ids.length,
          skipped: genInput.sections.length - ids.length,
          placed: r.placed,
          wanted: r.wanted,
          seed: q.seed,
          keepExisting: q.keepExisting,
        },
      });
      return { placed: r.placed, wanted: r.wanted, unplaced: r.unplaced.length };
    });
  }
}
