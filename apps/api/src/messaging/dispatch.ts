import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { schema } from '@school-erp/db';
import type { Transaction } from '@school-erp/db';
import { AppError, newId } from '@school-erp/shared';
import { PAID_CHANNELS, renderMessage, smsNumber } from '@school-erp/validation';
import type { Channel } from '@school-erp/validation';
import { OutboxService } from '../tenancy/outbox.service.js';

/** One person a message goes to, with the values for their placeholders. */
export interface Recipient {
  userId: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  vars: Record<string, string>;
}

export interface NewMessage {
  campusId: string | null;
  kind: 'manual' | 'automatic';
  event: string | null;
  title: string;
  body: string;
  channels: Channel[];
  audience: Record<string, unknown>;
  templateId: string | null;
  link: string | null;
  createdBy: string | null;
  recipients: Recipient[];
  /** Manual sends refuse when a channel is off or over the limit; automatic ones skip. */
  strict: boolean;
}

export interface MessagingSettings {
  smsEnabled: boolean;
  whatsappEnabled: boolean;
  emailEnabled: boolean;
  monthlySmsLimit: number;
}
export const DEFAULT_MESSAGING: MessagingSettings = {
  smsEnabled: false,
  whatsappEnabled: false,
  emailEnabled: false,
  monthlySmsLimit: 2000,
};

/** A guardian row as returned by the parent queries below. */
interface ParentRow {
  studentId: string;
  studentName: string;
  className: string | null;
  guardianName: string;
  userId: string | null;
  phone: string | null;
  email: string | null;
}

const CHANNEL_NAME: Record<Channel, string> = {
  in_app: 'App',
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  email: 'Email',
};

/**
 * Turns a message and its recipients into delivery rows, inside the caller's transaction. In-app
 * copies land in the bell at once; SMS/WhatsApp/email are queued for the worker through the outbox.
 * Nothing here calls an outside service.
 */
@Injectable()
export class MessageDispatcher {
  constructor(private readonly outbox: OutboxService) {}

  async settings(tx: Transaction): Promise<MessagingSettings> {
    const [row] = (
      await tx.execute(sql`
        select sms_enabled as "smsEnabled", whatsapp_enabled as "whatsappEnabled",
          email_enabled as "emailEnabled", monthly_sms_limit as "monthlySmsLimit"
        from messaging_settings`)
    ).rows as unknown as MessagingSettings[];
    return row ?? { ...DEFAULT_MESSAGING };
  }

  /** SMS + WhatsApp deliveries already queued or sent this calendar month (IST). */
  async paidThisMonth(tx: Transaction): Promise<number> {
    const [row] = (
      await tx.execute(sql`
        select count(*)::int as n from message_deliveries
        where channel in ('sms', 'whatsapp') and status in ('queued', 'sent', 'delivered')
          and created_at >= date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'`)
    ).rows as Array<{ n: number }>;
    return row?.n ?? 0;
  }

  async schoolName(tx: Transaction): Promise<string> {
    const [row] = (await tx.execute(sql`select name from tenants`)).rows as Array<{
      name: string;
    }>;
    return row?.name ?? '';
  }

  async create(
    tx: Transaction,
    ctx: { tenantId: string; requestId: string },
    m: NewMessage,
  ): Promise<{ id: string; recipients: number; queued: number; skipped: number } | null> {
    const settings = await this.settings(tx);
    const enabled: Record<Channel, boolean> = {
      in_app: true,
      sms: settings.smsEnabled,
      whatsapp: settings.whatsappEnabled,
      email: settings.emailEnabled,
    };
    if (m.strict) {
      const off = m.channels.filter((c) => !enabled[c]);
      if (off.length) {
        throw new AppError(
          'VALIDATION_FAILED',
          `${off.map((c) => CHANNEL_NAME[c]).join(', ')} ${off.length > 1 ? 'are' : 'is'} switched off in Messaging settings`,
          { fields: { channels: 'Switched off in Messaging settings' } },
        );
      }
    }
    const school = await this.schoolName(tx);

    // One row per person per channel; the same phone or user is not messaged twice.
    type Row = typeof schema.messageDeliveries.$inferInsert;
    const rows: Row[] = [];
    const seen = new Set<string>();
    const id = newId();
    for (const r of m.recipients) {
      const vars = { name: r.name, school_name: school, ...r.vars };
      const body = renderMessage(m.body, vars);
      for (const channel of m.channels) {
        const address =
          channel === 'in_app'
            ? ''
            : channel === 'email'
              ? (r.email ?? '').trim().toLowerCase()
              : (smsNumber(r.phone) ?? '');
        const key = `${channel}:${channel === 'in_app' ? (r.userId ?? r.name) : address || r.name}:${body}`;
        if (seen.has(key)) continue;
        seen.add(key);
        let status: 'queued' | 'sent' | 'skipped' = channel === 'in_app' ? 'sent' : 'queued';
        let error: string | null = null;
        if (channel === 'in_app' && !r.userId) {
          status = 'skipped';
          error = 'No app login';
        } else if (channel !== 'in_app' && !address) {
          status = 'skipped';
          error = channel === 'email' ? 'No email address' : 'No valid mobile number';
        } else if (!enabled[channel]) {
          status = 'skipped';
          error = `${CHANNEL_NAME[channel]} is switched off`;
        }
        rows.push({
          tenantId: ctx.tenantId,
          messageId: id,
          userId: r.userId,
          recipientName: r.name,
          channel,
          address,
          body,
          vars,
          status,
          error,
          sentAt: status === 'sent' ? new Date() : null,
        });
      }
    }
    if (!rows.length) return null;

    // Monthly limit on paid channels.
    const paid = rows.filter(
      (r) => r.status === 'queued' && PAID_CHANNELS.includes(r.channel as Channel),
    );
    if (paid.length) {
      const used = await this.paidThisMonth(tx);
      const left = Math.max(0, settings.monthlySmsLimit - used);
      if (paid.length > left) {
        if (m.strict) {
          throw new AppError(
            'VALIDATION_FAILED',
            `This needs ${paid.length} SMS/WhatsApp messages but only ${left} are left this month (limit ${settings.monthlySmsLimit}).`,
            { fields: { channels: 'Monthly SMS limit' } },
          );
        }
        for (const r of paid.slice(left)) {
          r.status = 'skipped';
          r.error = 'Monthly SMS limit reached';
        }
      }
    }

    const people = new Set(m.recipients.map((r) => r.userId ?? `${r.name}|${r.phone}|${r.email}`));
    await tx.insert(schema.messages).values({
      id,
      tenantId: ctx.tenantId,
      campusId: m.campusId,
      kind: m.kind,
      event: m.event,
      title: m.title,
      body: m.body,
      channels: m.channels,
      audience: m.audience,
      templateId: m.templateId,
      link: m.link,
      recipients: people.size,
      createdBy: m.createdBy,
    });
    for (let i = 0; i < rows.length; i += 500) {
      await tx.insert(schema.messageDeliveries).values(rows.slice(i, i + 500));
    }
    const bell = rows.filter((r) => r.channel === 'in_app' && r.status === 'sent');
    for (let i = 0; i < bell.length; i += 500) {
      await tx.insert(schema.userNotifications).values(
        bell.slice(i, i + 500).map((r) => ({
          tenantId: ctx.tenantId,
          userId: r.userId!,
          messageId: id,
          title: m.title,
          body: r.body,
          link: m.link,
        })),
      );
    }
    const queued = rows.filter((r) => r.status === 'queued').length;
    if (queued) await this.outbox.emit(tx, ctx, 'message.queued', { messageId: id });
    return {
      id,
      recipients: people.size,
      queued,
      skipped: rows.filter((r) => r.status === 'skipped').length,
    };
  }

  /* --------------------------------------- recipients --------------------------------------- */

  /**
   * Parents of the given students: the primary guardians, or every guardian when none is marked
   * primary. `where` narrows the active enrollments (by student, section, class or campus).
   */
  async parents(tx: Transaction, where: SQL): Promise<ParentRow[]> {
    return (
      await tx.execute(sql`
        select st.id as "studentId", trim(st.first_name || ' ' || st.last_name) as "studentName",
          g2.name || ' ' || s.name as "className",
          g.full_name as "guardianName", g.user_id as "userId", g.phone, g.email
        from student_enrollments en
        join students st on st.tenant_id = en.tenant_id and st.id = en.student_id
        join sections s on s.tenant_id = en.tenant_id and s.id = en.section_id
        join grade_levels g2 on g2.tenant_id = s.tenant_id and g2.id = s.grade_level_id
        join academic_years y on y.tenant_id = en.tenant_id and y.id = en.academic_year_id
        join student_guardians sg on sg.tenant_id = st.tenant_id and sg.student_id = st.id
        join guardians g on g.tenant_id = sg.tenant_id and g.id = sg.guardian_id
        where en.status = 'active' and ${where}
          and (sg.is_primary or not exists (select 1 from student_guardians p
                where p.tenant_id = sg.tenant_id and p.student_id = sg.student_id and p.is_primary))
        order by g2.sort_order, s.name, en.roll_number nulls last, st.first_name`)
    ).rows as unknown as ParentRow[];
  }

  /** Enrollments of the campus's current year only, so last year's sections are not messaged. */
  static current = sql`y.is_current`;

  /** Staff of a campus: active members holding any role other than parent/student there. */
  async staff(tx: Transaction, campusId: string | null, membershipIds?: string[]) {
    return (
      await tx.execute(sql`
        select distinct u.id as "userId", u.full_name as name,
          coalesce(u.phone, u.login_phone) as phone, u.email
        from tenant_memberships m
        join users u on u.id = m.user_id
        join membership_roles mr on mr.tenant_id = m.tenant_id and mr.membership_id = m.id
        join roles r on r.tenant_id = mr.tenant_id and r.id = mr.role_id
        where m.status = 'active' and coalesce(r.key, '') not in ('parent', 'student')
          ${campusId ? sql`and (mr.campus_id is null or mr.campus_id = ${campusId})` : sql``}
          ${
            membershipIds
              ? sql`and m.id in (${sql.join(
                  membershipIds.map((x) => sql`${x}`),
                  sql`, `,
                )})`
              : sql``
          }
        order by u.full_name`)
    ).rows as unknown as Array<{
      userId: string;
      name: string;
      phone: string | null;
      email: string | null;
    }>;
  }

  /** Parent rows → recipients with the student's name for `{student_name}`. */
  static fromParents(rows: ParentRow[], extra?: (r: ParentRow) => Record<string, string>) {
    return rows.map<Recipient>((r) => ({
      userId: r.userId,
      name: r.guardianName,
      phone: r.phone,
      email: r.email,
      vars: { student_name: r.studentName, class_name: r.className ?? '', ...(extra?.(r) ?? {}) },
    }));
  }
}
