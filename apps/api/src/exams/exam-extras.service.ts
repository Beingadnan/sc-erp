import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, newId, notFound } from '@school-erp/shared';
import { DEFAULT_CO_AREAS, gradeFor, rankScores, weightedPercent } from '@school-erp/validation';
import type { CoGradesInput, FinalResultInput } from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { assertCampus } from '../academic/campus-check.js';
import { todayIn } from '../attendance/attendance.service.js';
import { ExamsService } from './exams.service.js';
import { renderAdmitCardsPdf } from './admit-card-pdf.js';
import { DocumentThemeService } from '../documents/theme.service.js';

const unique = (e: unknown) =>
  String((e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code) ===
  '23505';

/**
 * What schools add around marks entry: co-scholastic grades on the report card, a results
 * overview for the office, final results that combine exams by weight, and admit cards.
 */
@Injectable()
export class ExamExtrasService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    private readonly audit: AuditService,
    private readonly exams: ExamsService,
    private readonly themes: DocumentThemeService,
  ) {}

  /* -------------------------------------- co-scholastic areas -------------------------------------- */

  areas(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(
          tx,
          access,
          campusId,
          access.has('exams.manage', campusId) ? 'exams.manage' : 'academic.view',
        );
        const items = await tx
          .select({
            id: schema.coScholasticAreas.id,
            name: schema.coScholasticAreas.name,
            sortOrder: schema.coScholasticAreas.sortOrder,
            active: schema.coScholasticAreas.active,
          })
          .from(schema.coScholasticAreas)
          .where(eq(schema.coScholasticAreas.campusId, campusId))
          .orderBy(schema.coScholasticAreas.sortOrder, schema.coScholasticAreas.name);
        return { items, canManage: access.has('exams.manage', campusId) };
      },
      { readOnly: true },
    );
  }

  createArea(access: TenantAccess, input: { campusId: string; name: string; sortOrder: number }) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, 'exams.manage');
      const id = newId();
      try {
        await tx.insert(schema.coScholasticAreas).values({
          id,
          tenantId: access.tenantId,
          campusId: input.campusId,
          name: input.name,
          sortOrder: input.sortOrder,
        });
      } catch (e) {
        if (unique(e)) throw new AppError('CONFLICT', `"${input.name}" is already an area`);
        throw e;
      }
      await this.audit.record(tx, access, {
        action: 'exams.co_area_created',
        entity: 'co_scholastic_area',
        entityId: id,
        campusId: input.campusId,
        diff: { name: input.name },
      });
      return { id };
    });
  }

  /** Adds the four CBSE areas to a campus that has none yet. */
  addDefaultAreas(access: TenantAccess, campusId: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, campusId, 'exams.manage');
      const [{ count }] = (
        await tx.execute(
          sql`select count(*)::int as count from co_scholastic_areas where campus_id = ${campusId}`,
        )
      ).rows as [{ count: number }];
      if (count) throw new AppError('CONFLICT', 'This campus already has co-scholastic areas');
      for (const [i, name] of DEFAULT_CO_AREAS.entries()) {
        await tx.insert(schema.coScholasticAreas).values({
          id: newId(),
          tenantId: access.tenantId,
          campusId,
          name,
          sortOrder: i,
        });
      }
      await this.audit.record(tx, access, {
        action: 'exams.co_areas_defaults_added',
        entity: 'campus',
        entityId: campusId,
        campusId,
        diff: { areas: DEFAULT_CO_AREAS.length },
      });
      return { added: DEFAULT_CO_AREAS.length };
    });
  }

  updateArea(
    access: TenantAccess,
    id: string,
    input: { name?: string; sortOrder?: number; active?: boolean },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [a] = await tx
        .select({ campusId: schema.coScholasticAreas.campusId })
        .from(schema.coScholasticAreas)
        .where(eq(schema.coScholasticAreas.id, id));
      if (!a || !access.has('exams.manage', a.campusId)) throw notFound('Area');
      try {
        await tx
          .update(schema.coScholasticAreas)
          .set(input)
          .where(eq(schema.coScholasticAreas.id, id));
      } catch (e) {
        if (unique(e)) throw new AppError('CONFLICT', `"${input.name}" is already an area`);
        throw e;
      }
      await this.audit.record(tx, access, {
        action: 'exams.co_area_updated',
        entity: 'co_scholastic_area',
        entityId: id,
        campusId: a.campusId,
        diff: input,
      });
      return { id };
    });
  }

  /* ------------------------------------- co-scholastic grades ------------------------------------- */

  private async coScope(tx: Transaction, access: TenantAccess, examId: string, sectionId: string) {
    const e = await this.exams.exam(tx, examId);
    const s = await this.exams.section(tx, access, sectionId);
    if (s.campusId !== e.campusId || s.academicYearId !== e.academicYearId)
      throw notFound('Section');
    if (!s.office && !s.isClassTeacher) {
      throw new AppError('FORBIDDEN', 'Co-scholastic grades are given by the class teacher');
    }
    return {
      e,
      s,
      canEdit:
        (s.isClassTeacher || access.has('exams.manage', s.campusId)) && e.status !== 'published',
    };
  }

  coSheet(access: TenantAccess, examId: string, sectionId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const { e, s, canEdit } = await this.coScope(tx, access, examId, sectionId);
        const areas = (
          await tx.execute(sql`
            select id, name from co_scholastic_areas
            where campus_id = ${s.campusId} and active order by sort_order, name`)
        ).rows as Array<{ id: string; name: string }>;
        const students = (
          await tx.execute(sql`
            select en.id as "enrollmentId", en.roll_number as "rollNumber",
              trim(st.first_name || ' ' || st.last_name) as name,
              coalesce((select json_object_agg(g.area_id, g.grade) from exam_co_scholastic g
                 where g.tenant_id = en.tenant_id and g.exam_id = ${examId} and g.enrollment_id = en.id), '{}') as grades
            from student_enrollments en
            join students st on st.tenant_id = en.tenant_id and st.id = en.student_id
            where en.section_id = ${sectionId} and en.status = 'active'
            order by en.roll_number nulls last, st.first_name, st.last_name`)
        ).rows;
        return {
          exam: { id: e.id, name: e.name, status: e.status },
          section: { id: s.id, name: s.name, className: s.className },
          canEdit,
          areas,
          students,
        };
      },
      { readOnly: true },
    );
  }

  saveCoGrades(access: TenantAccess, examId: string, sectionId: string, input: CoGradesInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const { e, s, canEdit } = await this.coScope(tx, access, examId, sectionId);
      if (!canEdit) {
        throw new AppError(
          e.status === 'published' ? 'CONFLICT' : 'FORBIDDEN',
          e.status === 'published'
            ? 'Results are published; grades are locked'
            : 'Co-scholastic grades are given by the class teacher',
        );
      }
      const roster = new Set(
        (
          (
            await tx.execute(
              sql`select id from student_enrollments where section_id = ${sectionId} and status = 'active'`,
            )
          ).rows as Array<{ id: string }>
        ).map((r) => r.id),
      );
      const areas = new Set(
        (
          (
            await tx.execute(
              sql`select id from co_scholastic_areas where campus_id = ${s.campusId} and active`,
            )
          ).rows as Array<{ id: string }>
        ).map((r) => r.id),
      );
      for (const g of input.grades) {
        if (!roster.has(g.enrollmentId))
          throw new AppError('VALIDATION_FAILED', 'A student is not in this class');
        if (!areas.has(g.areaId)) throw new AppError('VALIDATION_FAILED', 'Unknown area');
        if (g.grade === null) {
          await tx.execute(sql`
            delete from exam_co_scholastic
            where exam_id = ${examId} and enrollment_id = ${g.enrollmentId} and area_id = ${g.areaId}`);
          continue;
        }
        await tx.execute(sql`
          insert into exam_co_scholastic (id, tenant_id, exam_id, enrollment_id, area_id, grade, updated_by)
          values (${newId()}, ${access.tenantId}, ${examId}, ${g.enrollmentId}, ${g.areaId}, ${g.grade}, ${access.userId})
          on conflict (tenant_id, exam_id, enrollment_id, area_id) do update
            set grade = excluded.grade, updated_by = excluded.updated_by, updated_at = now()`);
      }
      return { saved: input.grades.length };
    });
  }

  /* ------------------------------------------- overview ------------------------------------------- */

  /** Office view of one exam: each section's pass rate and average, and each subject's. */
  overview(access: TenantAccess, examId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const e = await this.exams.exam(tx, examId);
        if (!access.has('exams.manage', e.campusId) && !access.has('academic.manage', e.campusId))
          throw notFound('Exam');
        const sections = (
          await tx.execute(sql`
            select s.id, s.name, g.id as "gradeLevelId", g.name as "className", g.grading_scale_id as "scaleId"
            from sections s join grade_levels g on g.tenant_id = s.tenant_id and g.id = s.grade_level_id
            where s.campus_id = ${e.campusId} and s.academic_year_id = ${e.academicYearId}
              and exists (select 1 from exam_papers p where p.exam_id = ${examId} and p.grade_level_id = g.id)
            order by g.sort_order, g.name, s.name`)
        ).rows as Array<{
          id: string;
          name: string;
          gradeLevelId: string;
          className: string;
          scaleId: string | null;
        }>;
        const subjects = new Map<
          string,
          { subjectName: string; sat: number; passed: number; percentSum: number; top: number }
        >();
        const bySection = [];
        const grades = new Map<string, number>();
        for (const s of sections) {
          const { results } = await this.exams.computeSection(
            tx,
            examId,
            s.id,
            s.scaleId,
            s.gradeLevelId,
          );
          const done = results.filter((r) => r.complete);
          const topper = [...done].sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0))[0];
          bySection.push({
            sectionId: s.id,
            className: s.className,
            sectionName: s.name,
            students: results.length,
            complete: done.length,
            passed: done.filter((r) => !r.failedIn.length).length,
            average: done.length
              ? Math.round((done.reduce((a, r) => a + (r.percent ?? 0), 0) / done.length) * 100) /
                100
              : null,
            topper: topper ? { name: topper.name, percent: topper.percent } : null,
          });
          for (const r of done) if (r.grade) grades.set(r.grade, (grades.get(r.grade) ?? 0) + 1);
          for (const r of results) {
            for (const sub of r.subjects) {
              if (sub.status !== 'present' || sub.marks === null) continue;
              const pct = (sub.marks / sub.maxMarks) * 100;
              const x = subjects.get(sub.subjectName) ?? {
                subjectName: sub.subjectName,
                sat: 0,
                passed: 0,
                percentSum: 0,
                top: 0,
              };
              x.sat++;
              if (sub.passed) x.passed++;
              x.percentSum += pct;
              x.top = Math.max(x.top, pct);
              subjects.set(sub.subjectName, x);
            }
          }
        }
        const round = (v: number) => Math.round(v * 100) / 100;
        return {
          exam: { id: e.id, name: e.name, status: e.status },
          sections: bySection,
          subjects: [...subjects.values()]
            .map((x) => ({
              subjectName: x.subjectName,
              sat: x.sat,
              passRate: round((x.passed / x.sat) * 100),
              average: round(x.percentSum / x.sat),
              highest: round(x.top),
            }))
            .sort((a, b) => a.average - b.average),
          grades: [...grades.entries()].map(([grade, count]) => ({ grade, count })),
        };
      },
      { readOnly: true },
    );
  }

  /* ----------------------------------------- final results ----------------------------------------- */

  finalList(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(
          tx,
          access,
          campusId,
          access.has('exams.manage', campusId) ? 'exams.manage' : 'academic.view',
        );
        const yearId = await this.exams.currentYear(tx, campusId);
        const items = (
          await tx.execute(sql`
            select f.id, f.name,
              coalesce((select json_agg(json_build_object('examId', x.exam_id, 'name', e.name,
                  'weight', x.weight, 'status', e.status) order by e.starts_on nulls last, e.created_at)
                from final_result_exams x join exams e on e.tenant_id = x.tenant_id and e.id = x.exam_id
                where x.tenant_id = f.tenant_id and x.final_result_id = f.id), '[]') as exams
            from final_results f
            where f.campus_id = ${campusId} and f.academic_year_id = ${yearId}
            order by f.created_at`)
        ).rows;
        // The classes this person may open a final result for: all for the office, otherwise
        // the sections they are class teacher of.
        const office =
          access.has('exams.manage', campusId) || access.has('academic.manage', campusId);
        const sections = (
          await tx.execute(sql`
            select s.id, s.name, g.name as "className"
            from sections s join grade_levels g on g.tenant_id = s.tenant_id and g.id = s.grade_level_id
            where s.campus_id = ${campusId} and s.academic_year_id = ${yearId}
              ${office ? sql`` : sql`and s.class_teacher_membership_id = ${access.membershipId}`}
            order by g.sort_order, g.name, s.name`)
        ).rows;
        const exams = office
          ? (
              await tx.execute(sql`
                select id, name, kind, status from exams
                where campus_id = ${campusId} and academic_year_id = ${yearId}
                order by coalesce(starts_on, created_at::date), created_at`)
            ).rows
          : [];
        return {
          academicYearId: yearId,
          items,
          sections,
          exams,
          canManage: access.has('exams.manage', campusId),
        };
      },
      { readOnly: true },
    );
  }

  finalCreate(access: TenantAccess, input: FinalResultInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, 'exams.manage');
      const ok = (
        (
          await tx.execute(sql`
            select id from exams where campus_id = ${input.campusId}
              and academic_year_id = ${input.academicYearId}
              and id in (${sql.join(
                input.exams.map((x) => sql`${x.examId}`),
                sql`, `,
              )})`)
        ).rows as Array<{ id: string }>
      ).length;
      if (ok !== input.exams.length) throw notFound('Exam');
      const id = newId();
      try {
        await tx.insert(schema.finalResults).values({
          id,
          tenantId: access.tenantId,
          campusId: input.campusId,
          academicYearId: input.academicYearId,
          name: input.name,
          createdBy: access.userId,
        });
      } catch (e) {
        if (unique(e))
          throw new AppError('CONFLICT', `There is already a final result called "${input.name}"`);
        throw e;
      }
      for (const x of input.exams) {
        await tx.insert(schema.finalResultExams).values({
          tenantId: access.tenantId,
          finalResultId: id,
          examId: x.examId,
          weight: x.weight,
        });
      }
      await this.audit.record(tx, access, {
        action: 'exams.final_result_created',
        entity: 'final_result',
        entityId: id,
        campusId: input.campusId,
        diff: { name: input.name, exams: input.exams },
      });
      return { id };
    });
  }

  finalRemove(access: TenantAccess, id: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [f] = await tx
        .select({ campusId: schema.finalResults.campusId, name: schema.finalResults.name })
        .from(schema.finalResults)
        .where(eq(schema.finalResults.id, id));
      if (!f || !access.has('exams.manage', f.campusId)) throw notFound('Final result');
      await tx.delete(schema.finalResults).where(eq(schema.finalResults.id, id));
      await this.audit.record(tx, access, {
        action: 'exams.final_result_deleted',
        entity: 'final_result',
        entityId: id,
        campusId: f.campusId,
        diff: { name: f.name },
      });
      return { id };
    });
  }

  /** One section's final result: each exam's percentage, the weighted percentage, grade and rank. */
  finalSection(access: TenantAccess, id: string, sectionId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const [f] = (
          await tx.execute(sql`
            select id, name, campus_id as "campusId", academic_year_id as "academicYearId"
            from final_results where id = ${id}`)
        ).rows as Array<{ id: string; name: string; campusId: string; academicYearId: string }>;
        if (!f) throw notFound('Final result');
        const s = await this.exams.section(tx, access, sectionId);
        if (s.campusId !== f.campusId || s.academicYearId !== f.academicYearId)
          throw notFound('Section');
        if (!s.office && !s.isClassTeacher) {
          throw new AppError(
            'FORBIDDEN',
            'The full result is for the class teacher and the office',
          );
        }
        const parts = (
          await tx.execute(sql`
            select x.exam_id as "examId", x.weight, e.name, e.status
            from final_result_exams x join exams e on e.tenant_id = x.tenant_id and e.id = x.exam_id
            where x.final_result_id = ${id} order by e.starts_on nulls last, e.created_at`)
        ).rows as Array<{ examId: string; weight: number; name: string; status: string }>;
        const bands = await this.exams.bands(tx, s.scaleId);
        const per = new Map<string, Map<string, { percent: number | null; failed: string[] }>>();
        let roster: Array<{
          enrollmentId: string;
          name: string;
          rollNumber: number | null;
          admissionNumber: string;
        }> = [];
        for (const p of parts) {
          const { results } = await this.exams.computeSection(
            tx,
            p.examId,
            sectionId,
            s.scaleId,
            s.gradeLevelId,
          );
          if (!roster.length) roster = results;
          per.set(
            p.examId,
            new Map(
              results.map((r) => [
                r.enrollmentId,
                { percent: r.complete ? r.percent : null, failed: r.failedIn },
              ]),
            ),
          );
        }
        const rows = roster.map((st) => {
          const exams = parts.map((p) => ({
            examId: p.examId,
            percent: per.get(p.examId)?.get(st.enrollmentId)?.percent ?? null,
            weight: p.weight,
          }));
          const percent = weightedPercent(exams);
          // A subject failed in the last exam of the set is what decides promotion in most schools.
          const last = parts[parts.length - 1];
          const failedIn = last ? (per.get(last.examId)?.get(st.enrollmentId)?.failed ?? []) : [];
          return {
            enrollmentId: st.enrollmentId,
            name: st.name,
            rollNumber: st.rollNumber,
            admissionNumber: st.admissionNumber,
            exams: exams.map(({ examId, percent: pc }) => ({ examId, percent: pc })),
            missing: exams.filter((x) => x.percent === null).length,
            percent,
            grade: percent === null ? null : gradeFor(percent, bands),
            failedIn,
            rank: null as number | null,
          };
        });
        const ranks = rankScores(
          rows.map((r) => (r.missing || r.failedIn.length ? null : r.percent)),
        );
        rows.forEach((r, i) => (r.rank = ranks[i] ?? null));
        return {
          finalResult: { id: f.id, name: f.name },
          section: { id: s.id, name: s.name, className: s.className },
          exams: parts,
          provisional: parts.some((p) => p.status !== 'published'),
          rows,
        };
      },
      { readOnly: true },
    );
  }

  /* ------------------------------------------ admit cards ------------------------------------------ */

  admitCards(access: TenantAccess, examId: string, sectionId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const e = await this.exams.exam(tx, examId);
        const s = await this.exams.section(tx, access, sectionId);
        if (s.campusId !== e.campusId || s.academicYearId !== e.academicYearId)
          throw notFound('Section');
        // Printing is an office job; it also reveals who has overdue fees when that rule is on.
        if (!s.office) throw new AppError('FORBIDDEN', 'Admit cards are printed by the office');
        const [meta] = (
          await tx.execute(sql`
            select t.name as "schoolName", c.name as "campusName", c.address as "campusAddress",
              c.timezone as tz, y.name as "yearName",
              coalesce((select x.admit_card_block_dues from exam_settings x
                where x.tenant_id = c.tenant_id and x.campus_id = c.id), false) as "blockDues"
            from campuses c join tenants t on t.id = c.tenant_id
            join academic_years y on y.tenant_id = c.tenant_id and y.id = ${e.academicYearId}
            where c.id = ${e.campusId}`)
        ).rows as Array<{
          schoolName: string;
          campusName: string;
          campusAddress: string | null;
          tz: string;
          yearName: string;
          blockDues: boolean;
        }>;
        if (!meta) throw notFound('Exam');
        const papers = (
          await tx.execute(sql`
            select sub.name as "subjectName", p.exam_date::text as "examDate",
              to_char(p.starts_at, 'HH24:MI') as "startsAt"
            from exam_papers p join subjects sub on sub.tenant_id = p.tenant_id and sub.id = p.subject_id
            where p.exam_id = ${examId} and p.grade_level_id = ${s.gradeLevelId}
            order by p.exam_date nulls last, p.starts_at nulls last, p.sort_order`)
        ).rows as Array<{ subjectName: string; examDate: string | null; startsAt: string | null }>;
        if (!papers.length) throw new AppError('CONFLICT', 'This class has no date sheet yet');
        const today = todayIn(meta.tz);
        const students = (
          await tx.execute(sql`
            select trim(st.first_name || ' ' || st.last_name) as name, st.admission_number as "admissionNumber",
              en.roll_number as "rollNumber", st.date_of_birth::text as "dateOfBirth",
              (select g2.full_name from student_guardians sg join guardians g2 on g2.tenant_id = sg.tenant_id
                 and g2.id = sg.guardian_id where sg.tenant_id = st.tenant_id and sg.student_id = st.id
                 and sg.relationship = 'father' limit 1) as "fatherName",
              coalesce((select sum(greatest(l.amount - app.line_taken(l.tenant_id, l.id, null), 0))
                 from fee_invoice_lines l join fee_invoices v on v.tenant_id = l.tenant_id and v.id = l.invoice_id
                 where v.student_id = st.id and v.status = 'active' and v.due_on < ${today}), 0)::bigint as overdue
            from student_enrollments en
            join students st on st.tenant_id = en.tenant_id and st.id = en.student_id
            where en.section_id = ${sectionId} and en.status = 'active'
            order by en.roll_number nulls last, st.first_name, st.last_name`)
        ).rows as Array<{
          name: string;
          admissionNumber: string;
          rollNumber: number | null;
          dateOfBirth: string | null;
          fatherName: string | null;
          overdue: string;
        }>;
        const held = meta.blockDues ? students.filter((x) => Number(x.overdue) > 0) : [];
        const printed = meta.blockDues ? students.filter((x) => Number(x.overdue) <= 0) : students;
        if (!printed.length) {
          throw new AppError(
            'CONFLICT',
            students.length
              ? 'Every student in this class has overdue fees; no admit cards to print'
              : 'There are no students in this class',
          );
        }
        const bytes = await renderAdmitCardsPdf(
          {
            schoolName: meta.schoolName,
            campusName: meta.campusName,
            campusAddress: meta.campusAddress,
            examName: e.name,
            yearName: meta.yearName,
            className: `${s.className} ${s.name}`,
            papers,
            students: printed,
          },
          await this.themes.brandFor(tx, e.campusId),
        );
        const safe = `${s.className}-${s.name}`
          .replace(/[^A-Za-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        return {
          bytes,
          fileName: `admit-cards-${safe || 'class'}.pdf`,
          held: held.map((x) => x.name),
        };
      },
      { readOnly: true },
    );
  }

  /** Who would be held back from admit cards, for the office to see before printing. */
  admitPreview(access: TenantAccess, examId: string, sectionId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const e = await this.exams.exam(tx, examId);
        const s = await this.exams.section(tx, access, sectionId);
        if (s.campusId !== e.campusId || s.academicYearId !== e.academicYearId)
          throw notFound('Section');
        if (!s.office) throw notFound('Section');
        const [c] = (
          await tx.execute(sql`
            select c.timezone as tz,
              coalesce((select x.admit_card_block_dues from exam_settings x
                where x.tenant_id = c.tenant_id and x.campus_id = c.id), false) as "blockDues"
            from campuses c where c.id = ${e.campusId}`)
        ).rows as Array<{ tz: string; blockDues: boolean }>;
        if (!c) throw notFound('Exam');
        const today = todayIn(c.tz);
        const held = c.blockDues
          ? (
              (
                await tx.execute(sql`
                  select trim(st.first_name || ' ' || st.last_name) as name
                  from student_enrollments en
                  join students st on st.tenant_id = en.tenant_id and st.id = en.student_id
                  join lateral (select coalesce(sum(greatest(l.amount - app.line_taken(l.tenant_id, l.id, null), 0)), 0) as overdue
                     from fee_invoice_lines l join fee_invoices v on v.tenant_id = l.tenant_id and v.id = l.invoice_id
                     where v.student_id = st.id and v.status = 'active' and v.due_on < ${today}) x on true
                  where en.section_id = ${sectionId} and en.status = 'active' and x.overdue > 0
                  order by en.roll_number nulls last, st.first_name`)
              ).rows as Array<{ name: string }>
            ).map((r) => r.name)
          : [];
        return { blockDues: c.blockDues, held };
      },
      { readOnly: true },
    );
  }
}
