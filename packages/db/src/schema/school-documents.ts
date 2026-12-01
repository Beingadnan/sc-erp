import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { campuses, tenantMemberships, tenants, users } from './platform.js';
import { students } from './students.js';
import { idColumn } from './types.js';

const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' });

/**
 * How the school's printed documents look on one campus: logo, accent colour, a line under the
 * address (affiliation number…), footer, and the principal's name and signature. Applied to
 * receipts, TCs, report cards, admit cards, certificates and ID cards.
 */
export const documentThemes = pgTable(
  'document_themes',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    accent: text('accent').notNull().default('#1f3a8a'),
    headerLine: text('header_line').notNull().default(''),
    footerText: text('footer_text').notNull().default(''),
    principalName: text('principal_name').notNull().default(''),
    /** Object keys of PNG/JPEG images in private storage. */
    logoKey: text('logo_key'),
    logoType: text('logo_type'),
    signatureKey: text('signature_key'),
    signatureType: text('signature_type'),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('document_themes_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('document_themes_campus_uq').on(t.tenantId, t.campusId),
    foreignKey({
      name: 'document_themes_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }).onDelete('cascade'),
    check('document_themes_accent_chk', sql`${t.accent} ~ '^#[0-9a-f]{6}$'`),
    check(
      'document_themes_text_chk',
      sql`char_length(${t.headerLine}) <= 120 and char_length(${t.footerText}) <= 160 and char_length(${t.principalName}) <= 80`,
    ),
    check(
      'document_themes_image_chk',
      sql`(${t.logoKey} is null) = (${t.logoType} is null) and (${t.signatureKey} is null) = (${t.signatureType} is null)
          and coalesce(${t.logoType}, 'image/png') in ('image/png', 'image/jpeg')
          and coalesce(${t.signatureType}, 'image/png') in ('image/png', 'image/jpeg')`,
    ),
  ],
);

/**
 * Certificates issued to students (bonafide, character, fee paid for income tax), numbered per
 * kind and year, with a public verify link. `details` is a snapshot of what was printed, so a
 * reprint shows the same text even after the student's record changes.
 */
export const certificates = pgTable(
  'certificates',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    studentId: uuid('student_id').notNull(),
    /** bonafide | character | fee */
    kind: text('kind').notNull(),
    serialNo: text('serial_no').notNull(),
    issuedOn: date('issued_on').notNull(),
    purpose: text('purpose').notNull().default(''),
    details: jsonb('details').$type<Record<string, unknown>>().notNull(),
    verifyToken: text('verify_token').notNull(),
    issuedBy: uuid('issued_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),
    cancelReason: text('cancel_reason'),
  },
  (t) => [
    unique('certificates_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('certificates_serial_uq').on(t.tenantId, t.serialNo),
    unique('certificates_token_uq').on(t.verifyToken),
    index('certificates_student_idx').on(t.tenantId, t.studentId),
    index('certificates_campus_idx').on(t.tenantId, t.campusId, t.createdAt),
    foreignKey({
      name: 'certificates_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }),
    foreignKey({
      name: 'certificates_student_fk',
      columns: [t.tenantId, t.studentId],
      foreignColumns: [students.tenantId, students.id],
    }),
    check('certificates_kind_chk', sql`${t.kind} in ('bonafide', 'character', 'fee')`),
    check('certificates_purpose_chk', sql`char_length(${t.purpose}) <= 200`),
    check('certificates_token_chk', sql`${t.verifyToken} ~ '^[A-Za-z0-9_-]{22}$'`),
    check('certificates_cancel_chk', sql`(${t.cancelledAt} is null) = (${t.cancelReason} is null)`),
  ],
);

/**
 * ID cards issued to students and staff. One active card per person; reprinting reuses it, and
 * revoking it makes its QR show "not valid".
 */
export const idCards = pgTable(
  'id_cards',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    /** student | staff */
    holderKind: text('holder_kind').notNull(),
    studentId: uuid('student_id'),
    membershipId: uuid('membership_id'),
    verifyToken: text('verify_token').notNull(),
    validUntil: date('valid_until').notNull(),
    issuedBy: uuid('issued_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedBy: uuid('revoked_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    unique('id_cards_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('id_cards_token_uq').on(t.verifyToken),
    uniqueIndex('id_cards_student_active_uq')
      .on(t.tenantId, t.studentId)
      .where(sql`${t.studentId} is not null and ${t.revokedAt} is null`),
    uniqueIndex('id_cards_staff_active_uq')
      .on(t.tenantId, t.membershipId)
      .where(sql`${t.membershipId} is not null and ${t.revokedAt} is null`),
    foreignKey({
      name: 'id_cards_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }),
    foreignKey({
      name: 'id_cards_student_fk',
      columns: [t.tenantId, t.studentId],
      foreignColumns: [students.tenantId, students.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'id_cards_membership_fk',
      columns: [t.tenantId, t.membershipId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.id],
    }).onDelete('cascade'),
    check(
      'id_cards_holder_chk',
      sql`(${t.holderKind} = 'student' and ${t.studentId} is not null and ${t.membershipId} is null)
          or (${t.holderKind} = 'staff' and ${t.membershipId} is not null and ${t.studentId} is null)`,
    ),
    check('id_cards_token_chk', sql`${t.verifyToken} ~ '^[A-Za-z0-9_-]{22}$'`),
  ],
);
