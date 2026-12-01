export type Channel = 'in_app' | 'sms' | 'whatsapp' | 'email';

export const CHANNEL_LABEL: Record<Channel, string> = {
  in_app: 'App',
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  email: 'Email',
};
export const CHANNELS: Channel[] = ['in_app', 'sms', 'whatsapp', 'email'];

export const DELIVERY_TONE: Record<string, 'neutral' | 'green' | 'amber' | 'red' | 'blue'> = {
  queued: 'amber',
  sent: 'green',
  delivered: 'green',
  failed: 'red',
  skipped: 'neutral',
};

export const EVENT_LABEL: Record<string, string> = {
  'attendance.absent': 'Absent',
  'fees.payment_received': 'Fee receipt',
  'fees.cheque_bounced': 'Cheque bounced',
  'notice.published': 'Notice',
  'homework.given': 'Homework',
  'exam.results_published': 'Results',
  'leave.decided': 'Leave',
};

export interface MessagingSettings {
  smsEnabled: boolean;
  whatsappEnabled: boolean;
  emailEnabled: boolean;
  monthlySmsLimit: number;
  usedThisMonth: number;
  provider: 'dev' | 'msg91';
  needsTemplates: boolean;
  canConfigure: boolean;
}

export interface MessageTemplate {
  id: string;
  name: string;
  body: string;
  smsTemplateId: string | null;
  whatsappTemplate: string | null;
  status: 'active' | 'archived';
}

export const channelOn = (s: MessagingSettings | null, c: Channel) =>
  c === 'in_app' ||
  Boolean(
    s && (c === 'sms' ? s.smsEnabled : c === 'whatsapp' ? s.whatsappEnabled : s.emailEnabled),
  );

/** Placeholders a message may use; the server fills them per person. */
export const PLACEHOLDERS = [
  { key: '{name}', help: 'Person receiving it' },
  { key: '{student_name}', help: "Student's name (parents)" },
  { key: '{class_name}', help: 'Class and section (parents)' },
  { key: '{school_name}', help: 'School name' },
];
