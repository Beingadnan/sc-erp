import { z } from 'zod';

/** Channels a message can travel on; `in_app` is the bell and inbox inside the app. */
export const CHANNELS = ['in_app', 'sms', 'whatsapp', 'email'] as const;
export type Channel = (typeof CHANNELS)[number];
/** Channels that cost money and count against the monthly limit. */
export const PAID_CHANNELS: readonly Channel[] = ['sms', 'whatsapp'];

const channels = z
  .array(z.enum(CHANNELS))
  .min(1, 'Choose at least one channel')
  .max(4)
  .refine((c) => new Set(c).size === c.length, 'Each channel once');

const ids = (max: number) => z.array(z.uuid()).min(1).max(max);

/** Whom a message is for. Parents are reached through the guardians of active students. */
export const messageAudienceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('school') }),
  z.object({
    kind: z.literal('parents'),
    gradeLevelIds: z.array(z.uuid()).max(50).default([]),
    sectionIds: z.array(z.uuid()).max(200).default([]),
  }),
  z.object({ kind: z.literal('staff') }),
  z.object({ kind: z.literal('students'), studentIds: ids(500) }),
  z.object({ kind: z.literal('people'), membershipIds: ids(500) }),
]);
export type MessageAudience = z.infer<typeof messageAudienceSchema>;

const text = (max: number) => z.string().trim().min(1).max(max);

export const composeMessageSchema = z.object({
  campusId: z.uuid(),
  title: text(200),
  body: text(1000),
  channels,
  audience: messageAudienceSchema,
  templateId: z.uuid().nullable().default(null),
});
export type ComposeMessageInput = z.infer<typeof composeMessageSchema>;

export const messageTemplateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  body: text(1000),
  smsTemplateId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{4,64}$/, 'Letters, digits, - and _ only')
    .nullable()
    .default(null),
  whatsappTemplate: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{1,512}$/, 'Lower-case letters, digits and _ only')
    .nullable()
    .default(null),
});
export type MessageTemplateInput = z.infer<typeof messageTemplateSchema>;

export const messagingSettingsSchema = z.object({
  smsEnabled: z.boolean(),
  whatsappEnabled: z.boolean(),
  emailEnabled: z.boolean(),
  monthlySmsLimit: z.number().int().min(0).max(1_000_000),
});
export type MessagingSettingsInput = z.infer<typeof messagingSettingsSchema>;

/** Events that can send automatic messages, with the built-in defaults (no row = default). */
export const RULE_EVENTS = {
  'attendance.absent': {
    label: 'Student marked absent',
    to: 'Parents of the student',
    enabled: true,
    channels: ['in_app', 'sms'],
  },
  'fees.payment_received': {
    label: 'Fee receipt issued',
    to: 'Parents of the student',
    enabled: true,
    channels: ['in_app'],
  },
  'fees.reminder': {
    label: 'Fee reminder (overdue fees)',
    to: 'Parents of students with overdue fees',
    enabled: true,
    channels: ['in_app'],
  },
  'fees.cheque_bounced': {
    label: 'Cheque bounced',
    to: 'Parents of the student',
    enabled: true,
    channels: ['in_app', 'sms'],
  },
  'notice.published': {
    label: 'Notice published',
    to: 'The notice audience',
    enabled: true,
    channels: ['in_app'],
  },
  'homework.given': {
    label: 'Homework given',
    to: 'Parents of the section',
    enabled: false,
    channels: ['in_app'],
  },
  'exam.results_published': {
    label: 'Exam results published',
    to: 'Parents of students in the exam',
    enabled: true,
    channels: ['in_app'],
  },
  'leave.decided': {
    label: 'Leave approved or rejected',
    to: 'Parents of the student',
    enabled: true,
    channels: ['in_app'],
  },
  'student.gate_pass': {
    label: 'Student left early (gate pass)',
    to: 'Parents of the student',
    enabled: true,
    channels: ['in_app', 'sms'],
  },
  'online_class.scheduled': {
    label: 'Online class scheduled',
    to: 'Parents of the section',
    enabled: true,
    channels: ['in_app'],
  },
  'complaint.updated': {
    label: 'Complaint resolved',
    to: 'The parent who raised it',
    enabled: true,
    channels: ['in_app'],
  },
} as const satisfies Record<
  string,
  { label: string; to: string; enabled: boolean; channels: readonly Channel[] }
>;
export type RuleEvent = keyof typeof RULE_EVENTS;
export const RULE_EVENT_KEYS = Object.keys(RULE_EVENTS) as RuleEvent[];

export const notificationRuleSchema = z.object({
  enabled: z.boolean(),
  channels,
  /** Provider template for SMS/WhatsApp; needed with MSG91. */
  templateId: z.uuid().nullable().default(null),
});
export type NotificationRuleInput = z.infer<typeof notificationRuleSchema>;

/**
 * Fills `{name}`-style placeholders. Unknown placeholders are left as they are so a typo shows in
 * the preview instead of disappearing. Values are plain text; nothing is interpreted as markup.
 */
export function renderMessage(body: string, vars: Record<string, string | number>): string {
  return body.replace(/\{([a-z_]{1,30})\}/g, (whole, key: string) =>
    key in vars ? String(vars[key]) : whole,
  );
}

/** Indian mobile number for SMS/WhatsApp: 10 digits starting 6–9, returned as 91XXXXXXXXXX. */
export function smsNumber(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  const local = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? `91${local}` : null;
}

/** "91XXXXXX3210" → "••••••3210"; emails keep the first letter and the domain. */
export function maskAddress(address: string): string {
  if (!address) return '';
  if (address.includes('@')) {
    const [local = '', domain = ''] = address.split('@');
    return `${local.slice(0, 1)}•••@${domain}`;
  }
  return `••••••${address.slice(-4)}`;
}
