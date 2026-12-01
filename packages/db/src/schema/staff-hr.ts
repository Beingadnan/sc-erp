import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  time,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { academicYears } from './academic.js';
import { campuses, tenantMemberships, tenants, users } from './platform.js';
import { idColumn } from './types.js';

const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' });
const memberFk = (name: string, t: { tenantId: AnyPgColumn; membershipId: AnyPgColumn }) =>
  foreignKey({
    name,
    columns: [t.tenantId, t.membershipId],
    foreignColumns: [tenantMemberships.tenantId, tenantMemberships.id],
  }).onDelete('cascade');
const campusFk = (name: string, t: { tenantId: AnyPgColumn; campusId: AnyPgColumn }) =>
  foreignKey({
    name,
    columns: [t.tenantId, t.campusId],
    foreignColumns: [campuses.tenantId, campuses.id],
  }).onDelete('cascade');

/* --------------------------------------- staff attendance --------------------------------------- */

/**
 * How staff attendance works on a campus: the day's start time and late rule, and whether staff
 * may check themselves in (optionally only within a distance of the school, and/or by scanning
 * the rotating QR code shown at reception).
 */
export const staffAttendanceSettings = pgTable(
  'staff_attendance_settings',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    startsAt: time('starts_at').notNull().default('08:00'),
    /** Minutes after the start time when a check-in counts as late. */
    lateAfterMinutes: integer('late_after_minutes').notNull().default(10),
    /** Check-ins at or after this time count as a half day; null = never. */
    halfDayAfter: time('half_day_after'),
    selfCheckIn: boolean('self_check_in').notNull().default(false),
    requireQr: boolean('require_qr').notNull().default(false),
    geoLat: numeric('geo_lat', { precision: 9, scale: 6 }),
    geoLng: numeric('geo_lng', { precision: 9, scale: 6 }),
    /** Self check-in must be within this many metres of the school; null = no distance check. */
    geoRadiusM: integer('geo_radius_m'),
    /** Key for the rotating reception QR code (never sent to browsers). */
    qrSecret: text('qr_secret').notNull(),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('staff_attendance_settings_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('staff_attendance_settings_campus_uq').on(t.tenantId, t.campusId),
    campusFk('staff_attendance_settings_campus_fk', t),
    check('staff_att_settings_late_chk', sql`${t.lateAfterMinutes} between 0 and 240`),
    check(
      'staff_att_settings_geo_chk',
      sql`(${t.geoRadiusM} is null) or (${t.geoRadiusM} between 25 and 5000 and ${t.geoLat} between -90 and 90 and ${t.geoLng} between -180 and 180)`,
    ),
  ],
);

export const staffAttendance = pgTable(
  'staff_attendance',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    onDate: date('on_date').notNull(),
    /** present | late | half_day | absent | on_leave */
    status: text('status').notNull(),
    checkInAt: timestamp('check_in_at', { withTimezone: true }),
    checkOutAt: timestamp('check_out_at', { withTimezone: true }),
    /** office | self | leave */
    source: text('source').notNull(),
    note: text('note').notNull().default(''),
    markedBy: uuid('marked_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('staff_attendance_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('staff_attendance_day_uq').on(t.tenantId, t.membershipId, t.onDate),
    index('staff_attendance_campus_day_idx').on(t.tenantId, t.campusId, t.onDate),
    campusFk('staff_attendance_campus_fk', t),
    memberFk('staff_attendance_member_fk', t),
    check(
      'staff_attendance_status_chk',
      sql`${t.status} in ('present', 'late', 'half_day', 'absent', 'on_leave')`,
    ),
    check('staff_attendance_source_chk', sql`${t.source} in ('office', 'self', 'leave')`),
    check('staff_attendance_note_chk', sql`char_length(${t.note}) <= 200`),
    check(
      'staff_attendance_out_chk',
      sql`${t.checkOutAt} is null or (${t.checkInAt} is not null and ${t.checkOutAt} >= ${t.checkInAt})`,
    ),
  ],
);

/* ------------------------------------------- staff leave ------------------------------------------- */

export const leaveTypes = pgTable(
  'leave_types',
  {
    id: idColumn(),
    tenantId: tenantId(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    paid: boolean('paid').notNull().default(true),
    /** Days each staff member gets per academic year; 0 = no limit (e.g. unpaid leave). */
    daysPerYear: numeric('days_per_year', { precision: 5, scale: 1 }).notNull().default('0'),
    /** Most unused days that move to the next year. */
    carryForwardMax: numeric('carry_forward_max', { precision: 5, scale: 1 })
      .notNull()
      .default('0'),
    active: boolean('active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('leave_types_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('leave_types_code_uq').on(t.tenantId, t.code),
    check('leave_types_code_chk', sql`${t.code} ~ '^[A-Z][A-Z0-9]{0,5}$'`),
    check('leave_types_name_chk', sql`char_length(${t.name}) between 2 and 40`),
    check(
      'leave_types_days_chk',
      sql`${t.daysPerYear} between 0 and 365 and ${t.carryForwardMax} between 0 and 365`,
    ),
  ],
);

/**
 * A staff member's leave for one type and year when it differs from the type's default:
 * days carried from last year and manual adjustments (with a reason in the audit log).
 */
export const leaveAllocations = pgTable(
  'leave_allocations',
  {
    id: idColumn(),
    tenantId: tenantId(),
    membershipId: uuid('membership_id').notNull(),
    leaveTypeId: uuid('leave_type_id').notNull(),
    academicYearId: uuid('academic_year_id').notNull(),
    carried: numeric('carried', { precision: 5, scale: 1 }).notNull().default('0'),
    adjusted: numeric('adjusted', { precision: 5, scale: 1 }).notNull().default('0'),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('leave_allocations_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('leave_allocations_uq').on(t.tenantId, t.membershipId, t.leaveTypeId, t.academicYearId),
    memberFk('leave_allocations_member_fk', t),
    foreignKey({
      name: 'leave_allocations_type_fk',
      columns: [t.tenantId, t.leaveTypeId],
      foreignColumns: [leaveTypes.tenantId, leaveTypes.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'leave_allocations_year_fk',
      columns: [t.tenantId, t.academicYearId],
      foreignColumns: [academicYears.tenantId, academicYears.id],
    }).onDelete('cascade'),
    check(
      'leave_allocations_days_chk',
      sql`${t.carried} between 0 and 365 and ${t.adjusted} between -365 and 365`,
    ),
  ],
);

export const staffLeaveRequests = pgTable(
  'staff_leave_requests',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    leaveTypeId: uuid('leave_type_id').notNull(),
    academicYearId: uuid('academic_year_id').notNull(),
    fromDate: date('from_date').notNull(),
    toDate: date('to_date').notNull(),
    halfDay: boolean('half_day').notNull().default(false),
    /** Working days in the range (holidays and weekly offs left out). */
    days: numeric('days', { precision: 5, scale: 1 }).notNull(),
    reason: text('reason').notNull(),
    /** pending | approved | rejected | cancelled */
    status: text('status').notNull().default('pending'),
    decidedBy: uuid('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionNote: text('decision_note').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('staff_leave_requests_tenant_id_id_uq').on(t.tenantId, t.id),
    index('staff_leave_requests_member_idx').on(t.tenantId, t.membershipId, t.fromDate),
    index('staff_leave_requests_campus_idx').on(t.tenantId, t.campusId, t.status),
    campusFk('staff_leave_requests_campus_fk', t),
    memberFk('staff_leave_requests_member_fk', t),
    foreignKey({
      name: 'staff_leave_requests_type_fk',
      columns: [t.tenantId, t.leaveTypeId],
      foreignColumns: [leaveTypes.tenantId, leaveTypes.id],
    }),
    foreignKey({
      name: 'staff_leave_requests_year_fk',
      columns: [t.tenantId, t.academicYearId],
      foreignColumns: [academicYears.tenantId, academicYears.id],
    }),
    check(
      'staff_leave_requests_status_chk',
      sql`${t.status} in ('pending', 'approved', 'rejected', 'cancelled')`,
    ),
    check('staff_leave_requests_dates_chk', sql`${t.toDate} >= ${t.fromDate}`),
    check('staff_leave_requests_half_chk', sql`not ${t.halfDay} or ${t.toDate} = ${t.fromDate}`),
    check('staff_leave_requests_days_chk', sql`${t.days} > 0 and ${t.days} <= 120`),
    check('staff_leave_requests_reason_chk', sql`char_length(${t.reason}) between 3 and 500`),
  ],
);

/* -------------------------------------------- staff tasks -------------------------------------------- */

export const staffTasks = pgTable(
  'staff_tasks',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    title: text('title').notNull(),
    details: text('details').notNull().default(''),
    assignedTo: uuid('assigned_to').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    dueOn: date('due_on'),
    /** low | normal | high */
    priority: text('priority').notNull().default('normal'),
    /** open | in_progress | done | cancelled */
    status: text('status').notNull().default('open'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('staff_tasks_tenant_id_id_uq').on(t.tenantId, t.id),
    index('staff_tasks_assignee_idx').on(t.tenantId, t.assignedTo, t.status),
    index('staff_tasks_campus_idx').on(t.tenantId, t.campusId, t.status),
    campusFk('staff_tasks_campus_fk', t),
    foreignKey({
      name: 'staff_tasks_assignee_fk',
      columns: [t.tenantId, t.assignedTo],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.id],
    }).onDelete('cascade'),
    check('staff_tasks_title_chk', sql`char_length(${t.title}) between 3 and 120`),
    check('staff_tasks_details_chk', sql`char_length(${t.details}) <= 2000`),
    check('staff_tasks_priority_chk', sql`${t.priority} in ('low', 'normal', 'high')`),
    check(
      'staff_tasks_status_chk',
      sql`${t.status} in ('open', 'in_progress', 'done', 'cancelled')`,
    ),
  ],
);

export const staffTaskComments = pgTable(
  'staff_task_comments',
  {
    id: idColumn(),
    tenantId: tenantId(),
    taskId: uuid('task_id').notNull(),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('staff_task_comments_tenant_id_id_uq').on(t.tenantId, t.id),
    index('staff_task_comments_task_idx').on(t.tenantId, t.taskId, t.createdAt),
    foreignKey({
      name: 'staff_task_comments_task_fk',
      columns: [t.tenantId, t.taskId],
      foreignColumns: [staffTasks.tenantId, staffTasks.id],
    }).onDelete('cascade'),
    check('staff_task_comments_body_chk', sql`char_length(${t.body}) between 1 and 1000`),
  ],
);
