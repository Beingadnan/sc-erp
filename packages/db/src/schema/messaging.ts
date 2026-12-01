import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { campuses, tenants, users } from './platform.js';
import { idColumn } from './types.js';

const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' });

/** Channels a message can travel on. `in_app` is the bell/inbox inside the app. */
export const MESSAGE_CHANNELS = ['in_app', 'sms', 'whatsapp', 'email'] as const;
const channelList = (col: unknown) =>
  sql`${col} <@ array['in_app', 'sms', 'whatsapp', 'email']::text[] and cardinality(${col}) >= 1`;

/**
 * Messaging switches for the whole school. Provider keys are platform secrets in the environment,
 * never stored here. `monthly_sms_limit` caps SMS + WhatsApp sends so a mistake cannot run up costs.
 */
export const messagingSettings = pgTable(
  'messaging_settings',
  {
    tenantId: tenantId(),
    smsEnabled: boolean('sms_enabled').notNull().default(false),
    whatsappEnabled: boolean('whatsapp_enabled').notNull().default(false),
    emailEnabled: boolean('email_enabled').notNull().default(false),
    monthlySmsLimit: integer('monthly_sms_limit').notNull().default(2000),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('messaging_settings_tenant_uq').on(t.tenantId),
    check('messaging_settings_limit_chk', sql`${t.monthlySmsLimit} between 0 and 1000000`),
  ],
);

/**
 * Saved wording. SMS in India must match a DLT-registered template: with MSG91 the flow template
 * id goes in `sms_template_id`; WhatsApp needs an approved template name.
 */
export const messageTemplates = pgTable(
  'message_templates',
  {
    id: idColumn(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    body: text('body').notNull(),
    smsTemplateId: text('sms_template_id'),
    whatsappTemplate: text('whatsapp_template'),
    status: text('status').notNull().default('active'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('message_templates_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('message_templates_name_uq').on(t.tenantId, t.name),
    check('message_templates_status_chk', sql`${t.status} in ('active', 'archived')`),
    check('message_templates_name_chk', sql`length(${t.name}) between 2 and 80`),
    check('message_templates_body_chk', sql`length(${t.body}) between 1 and 1000`),
    check(
      'message_templates_ids_chk',
      sql`(${t.smsTemplateId} is null or ${t.smsTemplateId} ~ '^[A-Za-z0-9_-]{4,64}$')
        and (${t.whatsappTemplate} is null or (${t.whatsappTemplate} ~ '^[a-z0-9_]+$'
          and length(${t.whatsappTemplate}) <= 512))`,
    ),
  ],
);

/**
 * One send: written by a person (`manual`) or by an automatic rule (`automatic`, with `event`).
 * `audience` records whom it was meant for, as chosen; the deliveries are the actual recipients.
 */
export const messages = pgTable(
  'messages',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id'),
    kind: text('kind').notNull().default('manual'),
    event: text('event'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    channels: text('channels').array().notNull(),
    audience: jsonb('audience').notNull().default({}),
    templateId: uuid('template_id'),
    link: text('link'),
    recipients: integer('recipients').notNull().default(0),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('messages_tenant_id_id_uq').on(t.tenantId, t.id),
    foreignKey({
      name: 'messages_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }),
    foreignKey({
      name: 'messages_template_fk',
      columns: [t.tenantId, t.templateId],
      foreignColumns: [messageTemplates.tenantId, messageTemplates.id],
    }),
    index('messages_created_idx').on(t.tenantId, t.createdAt),
    check('messages_kind_chk', sql`${t.kind} in ('manual', 'automatic')`),
    check('messages_event_chk', sql`(${t.kind} = 'manual') = (${t.event} is null)`),
    check('messages_title_chk', sql`length(${t.title}) between 1 and 200`),
    check('messages_body_chk', sql`length(${t.body}) between 1 and 1000`),
    check('messages_channels_chk', channelList(t.channels)),
    check('messages_link_chk', sql`${t.link} is null or ${t.link} ~ '^/[A-Za-z0-9/_?=&.-]*$'`),
  ],
);

/** One recipient on one channel. Phone numbers and email addresses stay inside the tenant (RLS). */
export const messageDeliveries = pgTable(
  'message_deliveries',
  {
    id: idColumn(),
    tenantId: tenantId(),
    messageId: uuid('message_id').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    recipientName: text('recipient_name').notNull(),
    channel: text('channel').notNull(),
    address: text('address').notNull().default(''),
    body: text('body').notNull(),
    /** Placeholder values for provider templates (MSG91 flow variables, WhatsApp body params). */
    vars: jsonb('vars').notNull().default({}),
    status: text('status').notNull().default('queued'),
    providerRef: text('provider_ref'),
    error: text('error'),
    attempts: integer('attempts').notNull().default(0),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('message_deliveries_tenant_id_id_uq').on(t.tenantId, t.id),
    foreignKey({
      name: 'message_deliveries_message_fk',
      columns: [t.tenantId, t.messageId],
      foreignColumns: [messages.tenantId, messages.id],
    }).onDelete('cascade'),
    index('message_deliveries_message_idx').on(t.tenantId, t.messageId),
    index('message_deliveries_queued_idx')
      .on(t.tenantId, t.createdAt)
      .where(sql`${t.status} = 'queued'`),
    check(
      'message_deliveries_channel_chk',
      sql`${t.channel} in ('in_app', 'sms', 'whatsapp', 'email')`,
    ),
    check(
      'message_deliveries_status_chk',
      sql`${t.status} in ('queued', 'sent', 'delivered', 'failed', 'skipped')`,
    ),
    check('message_deliveries_attempts_chk', sql`${t.attempts} between 0 and 20`),
  ],
);

/** Automatic messages: which events send, and on which channels. Absent row = built-in default. */
export const notificationRules = pgTable(
  'notification_rules',
  {
    tenantId: tenantId(),
    event: text('event').notNull(),
    enabled: boolean('enabled').notNull(),
    channels: text('channels').array().notNull(),
    /** Provider template used for SMS/WhatsApp (required with MSG91). */
    templateId: uuid('template_id'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('notification_rules_event_uq').on(t.tenantId, t.event),
    foreignKey({
      name: 'notification_rules_template_fk',
      columns: [t.tenantId, t.templateId],
      foreignColumns: [messageTemplates.tenantId, messageTemplates.id],
    }),
    check(
      'notification_rules_event_chk',
      sql`${t.event} in ('attendance.absent', 'fees.payment_received', 'fees.cheque_bounced',
        'notice.published', 'homework.given', 'exam.results_published', 'leave.decided',
        'student.gate_pass', 'complaint.updated', 'online_class.scheduled')`,
    ),
    check('notification_rules_channels_chk', channelList(t.channels)),
  ],
);

/** The bell: one row per person per in-app message. */
export const userNotifications = pgTable(
  'user_notifications',
  {
    id: idColumn(),
    tenantId: tenantId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    link: text('link'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('user_notifications_tenant_id_id_uq').on(t.tenantId, t.id),
    foreignKey({
      name: 'user_notifications_message_fk',
      columns: [t.tenantId, t.messageId],
      foreignColumns: [messages.tenantId, messages.id],
    }).onDelete('cascade'),
    index('user_notifications_user_idx').on(t.tenantId, t.userId, t.createdAt),
  ],
);
