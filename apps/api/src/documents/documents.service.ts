import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withContext, withTenant } from '@school-erp/db';
import { AppError, newId, notFound } from '@school-erp/shared';
import {
  CERTIFICATE_LABEL,
  CERTIFICATE_PREFIX,
  financialYearOf,
  financialYearRange,
} from '@school-erp/validation';
import type {
  CertificateIssueInput,
  CertificateKind,
  IdCardPrintInput,
} from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import { API_CONFIG } from '../config/api-config.js';
import type { ApiConfig } from '../config/api-config.js';
import type { TenantAccess } from '../auth/access.js';
import type { ClientInfo } from '../auth/decorators.js';
import { AuditService } from '../tenancy/audit.service.js';
import { assertCampus } from '../academic/campus-check.js';
import { todayIn } from '../attendance/attendance.service.js';
import { FixedWindowLimiter } from '../common/rate-limiter.js';
import { FILE_STORAGE } from '../storage/file-storage.js';
import type { FileStorage } from '../storage/file-storage.js';
import { DocumentThemeService } from './theme.service.js';
import { renderCertificatePdf } from './certificate-pdf.js';
import type { CertificateDetails } from './certificate-pdf.js';

const MINUTE = 60_000;
const token = () => randomBytes(16).toString('base64url');
const canIssue = (access: TenantAccess, kind: CertificateKind, campusId: string) =>
  kind === 'fee' ? access.has('fees.collect', campusId) : access.has('students.manage', campusId);
const canSee = (access: TenantAccess, kind: CertificateKind, campusId: string) =>
  kind === 'fee'
    ? access.has('fees.view', campusId) || access.has('fees.collect', campusId)
    : access.has('students.view', campusId) || access.has('students.manage', campusId);

/**
 * Certificates (bonafide, character, fee), ID cards for students and staff, and the public page
 * that checks a printed certificate or card from its link or QR code.
 */
@Injectable()
export class SchoolDocumentsService {
  private readonly limiter: FixedWindowLimiter;

  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    private readonly audit: AuditService,
    private readonly themes: DocumentThemeService,
  ) {
    this.limiter = new FixedWindowLimiter(config.NODE_ENV === 'test' ? 50 : 1);
  }

  verifyUrl(t: string) {
    return `${this.config.APP_URL}/verify/${t}`;
  }

  /* ----------------------------------------- certificates ----------------------------------------- */

  /** Everything a certificate prints about the student, as of today. */
  private async studentFacts(tx: Transaction, studentId: string) {
    const [s] = (
      await tx.execute(sql`
        select st.id, st.campus_id as "campusId", trim(st.first_name || ' ' || st.last_name) as name,
          st.gender, st.admission_number as "admissionNumber", st.admission_date::text as "admissionDate",
          st.date_of_birth::text as "dateOfBirth", st.status,
          t.name as "schoolName", concat_ws(', ', c.name, c.address) as address, c.timezone as tz,
          (select json_build_object('name', g.full_name, 'relation', sg.relationship)
             from student_guardians sg join guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
             where sg.tenant_id = st.tenant_id and sg.student_id = st.id
             order by (sg.relationship = 'father') desc, sg.is_primary desc limit 1) as guardian,
          (select json_build_object('className', gl.name || ' ' || sec.name, 'yearName', y.name,
                   'current', y.is_current)
             from student_enrollments en
             join sections sec on sec.tenant_id = en.tenant_id and sec.id = en.section_id
             join grade_levels gl on gl.tenant_id = sec.tenant_id and gl.id = sec.grade_level_id
             join academic_years y on y.tenant_id = en.tenant_id and y.id = en.academic_year_id
             where en.tenant_id = st.tenant_id and en.student_id = st.id
             order by y.starts_on desc limit 1) as enrollment
        from students st
        join campuses c on c.tenant_id = st.tenant_id and c.id = st.campus_id
        join tenants t on t.id = st.tenant_id
        where st.id = ${studentId}`)
    ).rows as Array<{
      id: string;
      campusId: string;
      name: string;
      gender: 'male' | 'female' | 'other';
      admissionNumber: string;
      admissionDate: string;
      dateOfBirth: string;
      status: string;
      schoolName: string;
      address: string;
      tz: string;
      guardian: { name: string; relation: string } | null;
      enrollment: { className: string; yearName: string; current: boolean } | null;
    }>;
    return s ?? null;
  }

  /** Fees received in a financial year by fee head, less refunds paid in that year. */
  private async feesInYear(tx: Transaction, studentId: string, fy: string) {
    const { from, to } = financialYearRange(fy);
    const rows = (
      await tx.execute(sql`
        with paid as (
          select l.fee_head_id as head, sum(a.amount)::bigint as amount
          from fee_allocations a
          join fee_payments p on p.tenant_id = a.tenant_id and p.id = a.payment_id
          join fee_invoice_lines l on l.tenant_id = a.tenant_id and l.id = a.line_id
          where p.student_id = ${studentId} and p.status = 'cleared' and a.release_journal_id is null
            and p.received_on between ${from} and ${to}
          group by l.fee_head_id
        ), refunded as (
          select l.fee_head_id as head, sum(rp.amount)::bigint as amount
          from fee_refund_parts rp
          join fee_refunds r on r.tenant_id = rp.tenant_id and r.id = rp.refund_id
          join fee_invoice_lines l on l.tenant_id = rp.tenant_id and l.id = rp.line_id
          where r.student_id = ${studentId} and r.status = 'paid' and r.paid_on between ${from} and ${to}
          group by l.fee_head_id
        )
        select h.name as head, (coalesce(p.amount, 0) - coalesce(r.amount, 0))::bigint as amount
        from fee_heads h
        left join paid p on p.head = h.id
        left join refunded r on r.head = h.id
        where p.head is not null or r.head is not null
        order by h.name`)
    ).rows as Array<{ head: string; amount: string }>;
    const lines = rows
      .map((r) => ({ head: r.head, amount: Number(r.amount) }))
      .filter((r) => r.amount > 0);
    return { financialYear: fy, lines, total: lines.reduce((n, l) => n + l.amount, 0) };
  }

  issue(access: TenantAccess, input: CertificateIssueInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const s = await this.studentFacts(tx, input.studentId);
      if (!s || !canIssue(access, input.kind, s.campusId)) throw notFound('Student');
      const today = todayIn(s.tz);
      const fee =
        input.kind === 'fee' ? await this.feesInYear(tx, s.id, input.financialYear!) : undefined;
      if (fee && !fee.total) {
        throw new AppError(
          'CONFLICT',
          `No fees were received for this student in ${input.financialYear}`,
        );
      }
      const details: CertificateDetails = {
        schoolName: s.schoolName,
        address: s.address,
        studentName: s.name,
        gender: s.gender,
        guardianName: s.guardian?.name ?? null,
        guardianRelation: s.guardian?.relation ?? null,
        admissionNumber: s.admissionNumber,
        admissionDate: s.admissionDate,
        dateOfBirth: s.dateOfBirth,
        className: s.enrollment?.className ?? null,
        yearName: s.enrollment?.yearName ?? null,
        studying: s.status === 'active',
        purpose: input.purpose,
        conduct: input.conduct,
        ...(fee ? { fee } : {}),
      };
      const fy = financialYearOf(today);
      const key = `certificate:${input.kind}:${fy}`;
      const [{ n }] = (
        await tx.execute(sql`
          insert into number_counters (tenant_id, counter_key, last_value)
          values (${access.tenantId}, ${key}, 1)
          on conflict (tenant_id, counter_key) do update set last_value = number_counters.last_value + 1
          returning last_value as n`)
      ).rows as [{ n: number }];
      const serialNo = `${CERTIFICATE_PREFIX[input.kind]}/${fy}/${String(n).padStart(4, '0')}`;
      const id = newId();
      await tx.insert(schema.certificates).values({
        id,
        tenantId: access.tenantId,
        campusId: s.campusId,
        studentId: s.id,
        kind: input.kind,
        serialNo,
        issuedOn: today,
        purpose: input.purpose,
        details: details as unknown as Record<string, unknown>,
        verifyToken: token(),
        issuedBy: access.userId,
      });
      await this.audit.record(tx, access, {
        action: 'documents.certificate_issued',
        entity: 'certificate',
        entityId: id,
        campusId: s.campusId,
        diff: { kind: input.kind, serialNo, studentId: s.id },
      });
      return { id, serialNo };
    });
  }

  list(
    access: TenantAccess,
    q: { campusId: string; kind?: CertificateKind; studentId?: string; page: number },
  ) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const kinds = (['bonafide', 'character', 'fee'] as const).filter((k) =>
          canSee(access, k, q.campusId),
        );
        // Permissions were checked per kind above; this confirms the campus is in this school.
        const [campus] = await tx
          .select({ id: schema.campuses.id })
          .from(schema.campuses)
          .where(eq(schema.campuses.id, q.campusId));
        if (!kinds.length || !campus) throw notFound('Campus');
        const shown = q.kind ? kinds.filter((k) => k === q.kind) : kinds;
        const limit = 50;
        const items = shown.length
          ? (
              await tx.execute(sql`
                select c.id, c.kind, c.serial_no as "serialNo", c.issued_on::text as "issuedOn",
                  c.purpose, c.cancelled_at as "cancelledAt", c.cancel_reason as "cancelReason",
                  c.student_id as "studentId", c.details->>'studentName' as "studentName",
                  c.details->>'className' as "className", u.full_name as "issuedBy"
                from certificates c left join users u on u.id = c.issued_by
                where c.campus_id = ${q.campusId}
                  and c.kind in (${sql.join(
                    shown.map((k) => sql`${k}`),
                    sql`, `,
                  )})
                  ${q.studentId ? sql`and c.student_id = ${q.studentId}` : sql``}
                order by c.created_at desc
                limit ${limit + 1} offset ${(q.page - 1) * limit}`)
            ).rows
          : [];
        return {
          items: items.slice(0, limit),
          more: items.length > limit,
          kinds,
          canIssue: (['bonafide', 'character', 'fee'] as const).filter((k) =>
            canIssue(access, k, q.campusId),
          ),
        };
      },
      { readOnly: true },
    );
  }

  private async certificateRow(tx: Transaction, id: string) {
    const [c] = await tx.select().from(schema.certificates).where(eq(schema.certificates.id, id));
    return c ?? null;
  }

  pdf(access: TenantAccess, id: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const c = await this.certificateRow(tx, id);
        if (!c || !canSee(access, c.kind as CertificateKind, c.campusId))
          throw notFound('Certificate');
        const bytes = await renderCertificatePdf(
          {
            kind: c.kind as CertificateKind,
            serialNo: c.serialNo,
            issuedOn: c.issuedOn,
            verifyUrl: this.verifyUrl(c.verifyToken),
            cancelled: !!c.cancelledAt,
            details: c.details as unknown as CertificateDetails,
          },
          await this.themes.brandFor(tx, c.campusId),
        );
        return { bytes, fileName: `${c.serialNo.replace(/\//g, '-')}.pdf` };
      },
      { readOnly: true },
    );
  }

  cancel(access: TenantAccess, id: string, reason: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const c = await this.certificateRow(tx, id);
      if (!c || !canIssue(access, c.kind as CertificateKind, c.campusId))
        throw notFound('Certificate');
      if (c.cancelledAt) throw new AppError('CONFLICT', 'This certificate is already cancelled');
      await tx
        .update(schema.certificates)
        .set({ cancelledAt: new Date(), cancelledBy: access.userId, cancelReason: reason })
        .where(eq(schema.certificates.id, id));
      await this.audit.record(tx, access, {
        action: 'documents.certificate_cancelled',
        entity: 'certificate',
        entityId: id,
        campusId: c.campusId,
        diff: { serialNo: c.serialNo, reason },
      });
      return { id };
    });
  }

  /* ------------------------------------------- ID cards ------------------------------------------- */

  /**
   * Issues (or reuses) the ID cards for the chosen people and returns what the print sheet
   * shows. The browser lays the cards out and draws the QR codes.
   */
  idCards(access: TenantAccess, input: IdCardPrintInput) {
    const perm = input.holderKind === 'student' ? 'students.manage' : 'members.manage';
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, perm);
      const [campus] = (
        await tx.execute(sql`
          select t.name as "schoolName", concat_ws(', ', c.name, c.address) as address,
            c.phone, c.timezone as tz
          from campuses c join tenants t on t.id = c.tenant_id where c.id = ${input.campusId}`)
      ).rows as Array<{ schoolName: string; address: string; phone: string | null; tz: string }>;
      if (input.validUntil < todayIn(campus!.tz)) {
        throw new AppError('VALIDATION_FAILED', 'The valid-until date has passed', {
          fields: { validUntil: 'In the past' },
        });
      }
      type Holder = {
        holderId: string;
        name: string;
        line1: string;
        line2: string;
        bloodGroup: string | null;
        phone: string | null;
        address: string | null;
        photoKey: string | null;
      };
      let holders: Holder[];
      if (input.holderKind === 'student') {
        holders = (
          await tx.execute(sql`
            select st.id as "holderId", trim(st.first_name || ' ' || st.last_name) as name,
              gl.name || ' ' || sec.name as line1, 'Adm. no. ' || st.admission_number as line2,
              st.blood_group as "bloodGroup", st.address,
              (select g.phone from student_guardians sg join guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
                 where sg.tenant_id = st.tenant_id and sg.student_id = st.id order by sg.is_primary desc limit 1) as phone,
              (select d.storage_key from documents d where d.tenant_id = st.tenant_id and d.student_id = st.id
                 and d.doc_type = 'photo' and d.deleted_at is null and d.content_type in ('image/jpeg', 'image/png', 'image/webp')
                 order by d.created_at desc limit 1) as "photoKey"
            from student_enrollments en
            join students st on st.tenant_id = en.tenant_id and st.id = en.student_id
            join sections sec on sec.tenant_id = en.tenant_id and sec.id = en.section_id
            join grade_levels gl on gl.tenant_id = sec.tenant_id and gl.id = sec.grade_level_id
            join academic_years y on y.tenant_id = en.tenant_id and y.id = en.academic_year_id and y.is_current
            where en.status = 'active' and st.status = 'active' and st.campus_id = ${input.campusId}
              ${input.sectionId ? sql`and en.section_id = ${input.sectionId}` : sql``}
              ${
                input.studentIds?.length
                  ? sql`and st.id in (${sql.join(
                      input.studentIds.map((x) => sql`${x}`),
                      sql`, `,
                    )})`
                  : sql``
              }
            order by gl.sort_order, sec.name, en.roll_number nulls last, st.first_name`)
        ).rows as Holder[];
      } else {
        holders = (
          await tx.execute(sql`
            select m.id as "holderId", u.full_name as name,
              coalesce(nullif(sp.designation, ''), 'Staff') as line1,
              case when sp.employee_code is not null then 'Emp. code ' || sp.employee_code else '' end as line2,
              null as "bloodGroup", coalesce(sp.phone, u.phone) as phone, null as address, null as "photoKey"
            from tenant_memberships m
            join users u on u.id = m.user_id
            left join staff_profiles sp on sp.tenant_id = m.tenant_id and sp.membership_id = m.id
            where m.status = 'active'
              and exists (select 1 from membership_roles mr join roles r on r.tenant_id = mr.tenant_id and r.id = mr.role_id
                           where mr.tenant_id = m.tenant_id and mr.membership_id = m.id
                             and (mr.campus_id is null or mr.campus_id = ${input.campusId})
                             and r.key <> 'parent')
              ${
                input.membershipIds?.length
                  ? sql`and m.id in (${sql.join(
                      input.membershipIds.map((x) => sql`${x}`),
                      sql`, `,
                    )})`
                  : sql``
              }
            order by u.full_name`)
        ).rows as Holder[];
      }
      if (!holders.length) throw new AppError('CONFLICT', 'No one to print a card for');
      if (holders.length > 500)
        throw new AppError('VALIDATION_FAILED', 'Print at most 500 at a time');

      const cards = [];
      let created = 0;
      for (const h of holders) {
        const col = input.holderKind === 'student' ? 'student_id' : 'membership_id';
        const [existing] = (
          await tx.execute(sql`
            select id, verify_token as t from id_cards
            where ${sql.raw(col)} = ${h.holderId} and revoked_at is null`)
        ).rows as Array<{ id: string; t: string }>;
        let card = existing;
        if (!card) {
          card = { id: newId(), t: token() };
          await tx.insert(schema.idCards).values({
            id: card.id,
            tenantId: access.tenantId,
            campusId: input.campusId,
            holderKind: input.holderKind,
            studentId: input.holderKind === 'student' ? h.holderId : null,
            membershipId: input.holderKind === 'staff' ? h.holderId : null,
            verifyToken: card.t,
            validUntil: input.validUntil,
            issuedBy: access.userId,
          });
          created++;
        }
        cards.push({
          cardId: card.id,
          name: h.name,
          line1: h.line1,
          line2: h.line2,
          bloodGroup: h.bloodGroup,
          phone: h.phone,
          address: h.address,
          photoUrl: h.photoKey ? await this.storage.signedDownloadUrl(h.photoKey, 900) : null,
          verifyUrl: this.verifyUrl(card.t),
        });
      }
      await this.audit.record(tx, access, {
        action: 'documents.id_cards_printed',
        entity: 'campus',
        entityId: input.campusId,
        campusId: input.campusId,
        diff: { holderKind: input.holderKind, printed: cards.length, newCards: created },
      });
      const theme = await this.themes.view(tx, input.campusId);
      return {
        school: { name: campus!.schoolName, address: campus!.address, phone: campus!.phone },
        theme,
        validUntil: input.validUntil,
        holderKind: input.holderKind,
        cards,
      };
    });
  }

  idCardRegister(access: TenantAccess, campusId: string, holderKind: 'student' | 'staff') {
    const perm = holderKind === 'student' ? 'students.manage' : 'members.manage';
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, perm);
        const items = (
          await tx.execute(sql`
            select i.id, i.valid_until::text as "validUntil", i.created_at as "issuedAt",
              i.revoked_at as "revokedAt",
              coalesce(trim(st.first_name || ' ' || st.last_name), u.full_name) as name,
              st.admission_number as "admissionNumber"
            from id_cards i
            left join students st on st.tenant_id = i.tenant_id and st.id = i.student_id
            left join tenant_memberships m on m.tenant_id = i.tenant_id and m.id = i.membership_id
            left join users u on u.id = m.user_id
            where i.campus_id = ${campusId} and i.holder_kind = ${holderKind}
            order by i.created_at desc limit 300`)
        ).rows;
        return { items };
      },
      { readOnly: true },
    );
  }

  revokeCard(access: TenantAccess, id: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [c] = await tx.select().from(schema.idCards).where(eq(schema.idCards.id, id));
      const perm = c?.holderKind === 'student' ? 'students.manage' : 'members.manage';
      if (!c || !access.has(perm, c.campusId)) throw notFound('ID card');
      if (c.revokedAt) throw new AppError('CONFLICT', 'This card is already cancelled');
      await tx
        .update(schema.idCards)
        .set({ revokedAt: new Date(), revokedBy: access.userId })
        .where(eq(schema.idCards.id, id));
      await this.audit.record(tx, access, {
        action: 'documents.id_card_revoked',
        entity: 'id_card',
        entityId: id,
        campusId: c.campusId,
        diff: { holderKind: c.holderKind },
      });
      return { id };
    });
  }

  /* -------------------------------------------- verify -------------------------------------------- */

  /**
   * The public check behind a certificate's link or an ID card's QR code. Shows only what the
   * paper already shows, and whether it is still valid.
   */
  async verify(t: string, client: ClientInfo) {
    this.limiter.consume(`verify:${client.ip ?? 'unknown'}`, 30, MINUTE);
    if (!/^[A-Za-z0-9_-]{22}$/.test(t)) throw notFound('Document');
    const found = await withContext(
      this.handle.db,
      { requestId: client.requestId },
      (tx) =>
        tx.execute<{ tenant_id: string; doc_kind: string; doc_id: string }>(
          sql`select tenant_id::text, doc_kind, doc_id::text from app.document_lookup(${t})`,
        ),
      { readOnly: true },
    );
    const hit = found.rows[0];
    if (!hit) throw notFound('Document');
    const ctx = { tenantId: hit.tenant_id, userId: null, requestId: client.requestId };
    return withTenant(
      this.handle.db,
      ctx,
      async (tx) => {
        if (hit.doc_kind === 'certificate') {
          const [c] = (
            await tx.execute(sql`
              select c.kind, c.serial_no as "serialNo", c.issued_on::text as "issuedOn",
                c.cancelled_at is not null as cancelled, t.name as school,
                c.details->>'studentName' as name, c.details->>'className' as "className"
              from certificates c join tenants t on t.id = c.tenant_id where c.id = ${hit.doc_id}`)
          ).rows as Array<{
            kind: CertificateKind;
            serialNo: string;
            issuedOn: string;
            cancelled: boolean;
            school: string;
            name: string;
            className: string | null;
          }>;
          if (!c) throw notFound('Document');
          return {
            type: 'certificate' as const,
            title: CERTIFICATE_LABEL[c.kind],
            valid: !c.cancelled,
            reason: c.cancelled ? 'This certificate was cancelled by the school.' : null,
            school: c.school,
            name: c.name,
            detail: c.className,
            number: c.serialNo,
            date: c.issuedOn,
          };
        }
        const [i] = (
          await tx.execute(sql`
            select i.holder_kind as kind, i.valid_until::text as "validUntil", i.revoked_at is not null as revoked,
              t.name as school, c.timezone as tz,
              coalesce(trim(st.first_name || ' ' || st.last_name), u.full_name) as name,
              coalesce(st.status = 'active', m.status = 'active') as active,
              case when i.holder_kind = 'student' then st.admission_number
                   else nullif(sp.designation, '') end as detail
            from id_cards i
            join tenants t on t.id = i.tenant_id
            join campuses c on c.tenant_id = i.tenant_id and c.id = i.campus_id
            left join students st on st.tenant_id = i.tenant_id and st.id = i.student_id
            left join tenant_memberships m on m.tenant_id = i.tenant_id and m.id = i.membership_id
            left join users u on u.id = m.user_id
            left join staff_profiles sp on sp.tenant_id = i.tenant_id and sp.membership_id = i.membership_id
            where i.id = ${hit.doc_id}`)
        ).rows as Array<{
          kind: 'student' | 'staff';
          validUntil: string;
          revoked: boolean;
          school: string;
          tz: string;
          name: string;
          active: boolean;
          detail: string | null;
        }>;
        if (!i) throw notFound('Document');
        const expired = i.validUntil < todayIn(i.tz);
        const reason = i.revoked
          ? 'This card was cancelled by the school.'
          : !i.active
            ? `This person is no longer ${i.kind === 'student' ? 'a student' : 'on the staff'} at the school.`
            : expired
              ? 'This card has expired.'
              : null;
        return {
          type: 'id_card' as const,
          title: i.kind === 'student' ? 'Student ID card' : 'Staff ID card',
          valid: !reason,
          reason,
          school: i.school,
          name: i.name,
          detail: i.kind === 'student' && i.detail ? `Adm. no. ${i.detail}` : i.detail,
          number: null,
          date: i.validUntil,
        };
      },
      { readOnly: true },
    );
  }
}
