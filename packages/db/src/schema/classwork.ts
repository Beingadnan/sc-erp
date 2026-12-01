import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { gradeLevels, sections, subjects } from './academic.js';
import { homework } from './classroom.js';
import { tenantMemberships, tenants, users } from './platform.js';
import { students } from './students.js';
import { idColumn } from './types.js';

const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' });
const byUser = (name: string) => uuid(name).references(() => users.id, { onDelete: 'set null' });
const at = (name: string) => timestamp(name, { withTimezone: true });

/** The teacher's mark on each student's homework. */
export const homeworkChecks = pgTable(
  'homework_checks',
  {
    id: idColumn(),
    tenantId: tenantId(),
    homeworkId: uuid('homework_id').notNull(),
    studentId: uuid('student_id').notNull(),
    status: text('status').notNull(),
    checkedBy: byUser('checked_by'),
    checkedAt: at('checked_at').notNull().defaultNow(),
  },
  (t) => [
    unique('homework_checks_uq').on(t.tenantId, t.homeworkId, t.studentId),
    foreignKey({
      name: 'homework_checks_homework_fk',
      columns: [t.tenantId, t.homeworkId],
      foreignColumns: [homework.tenantId, homework.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'homework_checks_student_fk',
      columns: [t.tenantId, t.studentId],
      foreignColumns: [students.tenantId, students.id],
    }).onDelete('cascade'),
    index('homework_checks_student_idx').on(t.tenantId, t.studentId),
    check('homework_checks_status_chk', sql`${t.status} in ('done', 'late', 'not_done')`),
  ],
);

/** The syllabus of a subject in a class, chapter by chapter, with the month it is planned for. */
export const syllabusTopics = pgTable(
  'syllabus_topics',
  {
    id: idColumn(),
    tenantId: tenantId(),
    gradeLevelId: uuid('grade_level_id').notNull(),
    subjectId: uuid('subject_id').notNull(),
    seq: smallint('seq').notNull(),
    title: text('title').notNull(),
    plannedMonth: smallint('planned_month'),
    updatedBy: byUser('updated_by'),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('syllabus_topics_tenant_id_id_uq').on(t.tenantId, t.id),
    index('syllabus_topics_class_idx').on(t.tenantId, t.gradeLevelId, t.subjectId, t.seq),
    foreignKey({
      name: 'syllabus_topics_class_fk',
      columns: [t.tenantId, t.gradeLevelId],
      foreignColumns: [gradeLevels.tenantId, gradeLevels.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'syllabus_topics_subject_fk',
      columns: [t.tenantId, t.subjectId],
      foreignColumns: [subjects.tenantId, subjects.id],
    }).onDelete('cascade'),
    check('syllabus_topics_title_chk', sql`char_length(${t.title}) between 2 and 200`),
    check('syllabus_topics_seq_chk', sql`${t.seq} between 1 and 200`),
    check(
      'syllabus_topics_month_chk',
      sql`${t.plannedMonth} is null or ${t.plannedMonth} between 1 and 12`,
    ),
  ],
);

/** A topic finished in a section. */
export const syllabusProgress = pgTable(
  'syllabus_progress',
  {
    id: idColumn(),
    tenantId: tenantId(),
    sectionId: uuid('section_id').notNull(),
    topicId: uuid('topic_id').notNull(),
    coveredOn: date('covered_on').notNull(),
    coveredBy: byUser('covered_by'),
    note: text('note').notNull().default(''),
  },
  (t) => [
    unique('syllabus_progress_uq').on(t.tenantId, t.sectionId, t.topicId),
    foreignKey({
      name: 'syllabus_progress_section_fk',
      columns: [t.tenantId, t.sectionId],
      foreignColumns: [sections.tenantId, sections.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'syllabus_progress_topic_fk',
      columns: [t.tenantId, t.topicId],
      foreignColumns: [syllabusTopics.tenantId, syllabusTopics.id],
    }).onDelete('cascade'),
    check('syllabus_progress_note_chk', sql`char_length(${t.note}) <= 300`),
  ],
);

/** A live class on Google Meet, Zoom, Teams or Jitsi for one section. */
export const onlineClasses = pgTable(
  'online_classes',
  {
    id: idColumn(),
    tenantId: tenantId(),
    sectionId: uuid('section_id').notNull(),
    subjectId: uuid('subject_id').notNull(),
    teacherId: uuid('teacher_id'),
    title: text('title').notNull(),
    startsAt: at('starts_at').notNull(),
    minutes: integer('minutes').notNull(),
    link: text('link').notNull(),
    status: text('status').notNull().default('scheduled'),
    createdBy: byUser('created_by'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('online_classes_tenant_id_id_uq').on(t.tenantId, t.id),
    index('online_classes_section_idx').on(t.tenantId, t.sectionId, t.startsAt),
    foreignKey({
      name: 'online_classes_section_fk',
      columns: [t.tenantId, t.sectionId],
      foreignColumns: [sections.tenantId, sections.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'online_classes_subject_fk',
      columns: [t.tenantId, t.subjectId],
      foreignColumns: [subjects.tenantId, subjects.id],
    }),
    foreignKey({
      name: 'online_classes_teacher_fk',
      columns: [t.tenantId, t.teacherId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.id],
    }).onDelete('set null'),
    check('online_classes_title_chk', sql`char_length(${t.title}) between 2 and 120`),
    check('online_classes_minutes_chk', sql`${t.minutes} between 10 and 240`),
    check('online_classes_link_chk', sql`${t.link} ~ '^https://' and char_length(${t.link}) <= 500`),
    check('online_classes_status_chk', sql`${t.status} in ('scheduled', 'cancelled')`),
  ],
);

/** A student opening the class from the parent app (first time only). */
export const onlineClassJoins = pgTable(
  'online_class_joins',
  {
    id: idColumn(),
    tenantId: tenantId(),
    onlineClassId: uuid('online_class_id').notNull(),
    studentId: uuid('student_id').notNull(),
    userId: byUser('user_id'),
    joinedAt: at('joined_at').notNull().defaultNow(),
  },
  (t) => [
    unique('online_class_joins_uq').on(t.tenantId, t.onlineClassId, t.studentId),
    foreignKey({
      name: 'online_class_joins_class_fk',
      columns: [t.tenantId, t.onlineClassId],
      foreignColumns: [onlineClasses.tenantId, onlineClasses.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'online_class_joins_student_fk',
      columns: [t.tenantId, t.studentId],
      foreignColumns: [students.tenantId, students.id],
    }).onDelete('cascade'),
  ],
);
