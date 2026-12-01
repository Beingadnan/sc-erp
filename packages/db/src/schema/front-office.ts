import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { campuses, tenantMemberships, tenants, users } from './platform.js';
import { students } from './students.js';
import { idColumn } from './types.js';

const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' });
const byUser = (name: string) => uuid(name).references(() => users.id, { onDelete: 'set null' });
const at = (name: string) => timestamp(name, { withTimezone: true });

export const VISITOR_PURPOSES = [
  'admission',
  'parent_meeting',
  'fees',
  'interview',
  'vendor',
  'official',
  'other',
] as const;

/** The visitor book: who came in, to meet whom, and when they left. */
export const visitors = pgTable(
  'visitors',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    passNo: integer('pass_no').notNull(),
    name: text('name').notNull(),
    phone: text('phone').notNull().default(''),
    purpose: text('purpose').notNull(),
    toMeet: text('to_meet').notNull().default(''),
    people: integer('people').notNull().default(1),
    note: text('note').notNull().default(''),
    inAt: at('in_at').notNull().defaultNow(),
    outAt: at('out_at'),
    createdBy: byUser('created_by'),
    checkedOutBy: byUser('checked_out_by'),
  },
  (t) => [
    unique('visitors_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('visitors_pass_uq').on(t.tenantId, t.campusId, t.passNo),
    foreignKey({
      name: 'visitors_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }).onDelete('cascade'),
    index('visitors_in_idx').on(t.tenantId, t.campusId, t.inAt),
    check('visitors_name_chk', sql`char_length(${t.name}) between 2 and 80`),
    check('visitors_phone_chk', sql`${t.phone} ~ '^([0-9]{10})?$'`),
    check(
      'visitors_purpose_chk',
      sql`${t.purpose} in ('admission', 'parent_meeting', 'fees', 'interview', 'vendor', 'official', 'other')`,
    ),
    check('visitors_to_meet_chk', sql`char_length(${t.toMeet}) <= 80`),
    check('visitors_people_chk', sql`${t.people} between 1 and 50`),
    check('visitors_note_chk', sql`char_length(${t.note}) <= 300`),
    check('visitors_out_chk', sql`${t.outAt} is null or ${t.outAt} >= ${t.inAt}`),
  ],
);

/** A student leaving school early, and who took them. */
export const gatePasses = pgTable(
  'gate_passes',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    passNo: integer('pass_no').notNull(),
    studentId: uuid('student_id').notNull(),
    outAt: at('out_at').notNull().defaultNow(),
    reason: text('reason').notNull(),
    pickedBy: text('picked_by').notNull(),
    relation: text('relation').notNull(),
    phone: text('phone').notNull().default(''),
    note: text('note').notNull().default(''),
    issuedBy: byUser('issued_by'),
    cancelledAt: at('cancelled_at'),
    cancelledBy: byUser('cancelled_by'),
  },
  (t) => [
    unique('gate_passes_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('gate_passes_pass_uq').on(t.tenantId, t.campusId, t.passNo),
    foreignKey({
      name: 'gate_passes_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'gate_passes_student_fk',
      columns: [t.tenantId, t.studentId],
      foreignColumns: [students.tenantId, students.id],
    }).onDelete('cascade'),
    index('gate_passes_out_idx').on(t.tenantId, t.campusId, t.outAt),
    index('gate_passes_student_idx').on(t.tenantId, t.studentId),
    check('gate_passes_reason_chk', sql`char_length(${t.reason}) between 3 and 200`),
    check('gate_passes_picked_chk', sql`char_length(${t.pickedBy}) between 2 and 80`),
    check('gate_passes_relation_chk', sql`char_length(${t.relation}) between 2 and 40`),
    check('gate_passes_phone_chk', sql`${t.phone} ~ '^([0-9]{10})?$'`),
    check('gate_passes_note_chk', sql`char_length(${t.note}) <= 300`),
  ],
);

export const DESK_LOG_KINDS = ['call_in', 'call_out', 'post_in', 'post_out'] as const;

/** Phone calls and post (letters, couriers) in and out, with an optional follow-up date. */
export const deskLogs = pgTable(
  'desk_logs',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    kind: text('kind').notNull(),
    onDate: date('on_date').notNull(),
    party: text('party').notNull(),
    phone: text('phone').notNull().default(''),
    subject: text('subject').notNull(),
    reference: text('reference').notNull().default(''),
    note: text('note').notNull().default(''),
    followUpOn: date('follow_up_on'),
    done: boolean('done').notNull().default(false),
    createdBy: byUser('created_by'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('desk_logs_tenant_id_id_uq').on(t.tenantId, t.id),
    foreignKey({
      name: 'desk_logs_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }).onDelete('cascade'),
    index('desk_logs_date_idx').on(t.tenantId, t.campusId, t.onDate),
    check('desk_logs_kind_chk', sql`${t.kind} in ('call_in', 'call_out', 'post_in', 'post_out')`),
    check('desk_logs_party_chk', sql`char_length(${t.party}) between 2 and 80`),
    check('desk_logs_phone_chk', sql`${t.phone} ~ '^([0-9]{10})?$'`),
    check('desk_logs_subject_chk', sql`char_length(${t.subject}) between 2 and 200`),
    check('desk_logs_reference_chk', sql`char_length(${t.reference}) <= 60`),
    check('desk_logs_note_chk', sql`char_length(${t.note}) <= 500`),
    check('desk_logs_follow_chk', sql`${t.followUpOn} is null or ${t.followUpOn} >= ${t.onDate}`),
  ],
);

export const COMPLAINT_CATEGORIES = [
  'academics',
  'fees',
  'transport',
  'facilities',
  'staff',
  'safety',
  'other',
] as const;

/** Complaints and grievances, from the front desk or from parents in the app. */
export const complaints = pgTable(
  'complaints',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    number: integer('number').notNull(),
    source: text('source').notNull(),
    fromName: text('from_name').notNull(),
    phone: text('phone').notNull().default(''),
    studentId: uuid('student_id'),
    category: text('category').notNull(),
    description: text('description').notNull(),
    status: text('status').notNull().default('open'),
    assignedTo: uuid('assigned_to'),
    resolution: text('resolution').notNull().default(''),
    resolvedAt: at('resolved_at'),
    createdBy: byUser('created_by'),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('complaints_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('complaints_number_uq').on(t.tenantId, t.campusId, t.number),
    foreignKey({
      name: 'complaints_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'complaints_student_fk',
      columns: [t.tenantId, t.studentId],
      foreignColumns: [students.tenantId, students.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'complaints_assignee_fk',
      columns: [t.tenantId, t.assignedTo],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.id],
    }).onDelete('set null'),
    index('complaints_status_idx').on(t.tenantId, t.campusId, t.status),
    check('complaints_source_chk', sql`${t.source} in ('desk', 'parent')`),
    check('complaints_from_chk', sql`char_length(${t.fromName}) between 2 and 80`),
    check('complaints_phone_chk', sql`${t.phone} ~ '^([0-9]{10})?$'`),
    check(
      'complaints_category_chk',
      sql`${t.category} in ('academics', 'fees', 'transport', 'facilities', 'staff', 'safety', 'other')`,
    ),
    check('complaints_desc_chk', sql`char_length(${t.description}) between 10 and 2000`),
    check('complaints_status_chk', sql`${t.status} in ('open', 'in_progress', 'resolved')`),
    check('complaints_resolution_chk', sql`char_length(${t.resolution}) <= 1000`),
    check(
      'complaints_resolved_chk',
      sql`(${t.status} = 'resolved') = (${t.resolvedAt} is not null)`,
    ),
  ],
);
