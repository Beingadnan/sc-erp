import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, notFound } from '@school-erp/shared';
import { RULE_EVENTS, RULE_EVENT_KEYS, maskAddress } from '@school-erp/validation';
import type {
  ComposeMessageInput,
  MessageTemplateInput,
  MessagingSettingsInput,
  NotificationRuleInput,
  RuleEvent,
} from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { assertCampus } from '../academic/campus-check.js';
import { AuditService } from '../tenancy/audit.service.js';
import { MessageDispatcher } from './dispatch.js';
import type { Recipient } from './dispatch.js';
import { NotifyService } from './notify.service.js';

const tpl = schema.messageTemplates;
const msg = schema.messages;
const un = schema.userNotifications;
const ids = (list: string[]) =>
  sql.join(
    list.map((x) => sql`${x}`),
    sql`, `,
  );

/** Most people one manual message may reach (each on several channels). */
export const MAX_RECIPIENTS = 5000;

@Injectable()
export class MessagingService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    private readonly audit: AuditService,
    private readonly dispatch: MessageDispatcher,
    private readonly notify: NotifyService,
  ) {}

  private assertConfigure(access: TenantAccess) {
    if (!access.has('messages.configure'))
      throw new AppError('FORBIDDEN', 'You cannot change messaging settings');
  }

  /* ------------------------------------------ compose ------------------------------------------ */

  private async recipients(tx: Transaction, input: ComposeMessageInput): Promise<Recipient[]> {
    const a = input.audience;
    const campus = sql`en.campus_id = ${input.campusId} and ${MessageDispatcher.current}`;
    const parents = async (extra?: SQL) =>
      MessageDispatcher.fromParents(
        await this.dispatch.parents(tx, extra ? sql`${campus} and ${extra}` : campus),
      );
    const staff = async (membershipIds?: string[]) =>
      (await this.dispatch.staff(tx, input.campusId, membershipIds)).map((u) => ({
        ...u,
        vars: {},
      }));
    switch (a.kind) {
      case 'school':
        return [...(await parents()), ...(await staff())];
      case 'staff':
        return staff();
      case 'people':
        return staff(a.membershipIds);
      case 'students':
        return parents(sql`st.id in (${ids(a.studentIds)})`);
      case 'parents':
        if (a.sectionIds.length) return parents(sql`en.section_id in (${ids(a.sectionIds)})`);
        if (a.gradeLevelIds.length)
          return parents(sql`s.grade_level_id in (${ids(a.gradeLevelIds)})`);
        return parents();
    }
  }

  /** Who would receive it, without sending: counts per channel for the compose screen. */
  preview(access: TenantAccess, input: ComposeMessageInput) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, input.campusId, 'messages.send');
        const list = await this.recipients(tx, input);
        const people = new Set(list.map((r) => r.userId ?? `${r.name}|${r.phone}|${r.email}`));
        return {
          recipients: people.size,
          withApp: list.filter((r) => r.userId).length,
          withMobile: list.filter((r) => r.phone).length,
          withEmail: list.filter((r) => r.email).length,
          sample: list.slice(0, 5).map((r) => r.name),
        };
      },
      { readOnly: true },
    );
  }

  send(access: TenantAccess, input: ComposeMessageInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, 'messages.send');
      let templateId: string | null = null;
      if (input.templateId) {
        const [t] = await tx.select().from(tpl).where(eq(tpl.id, input.templateId));
        if (!t || t.status !== 'active') throw notFound('Template');
        templateId = t.id;
        // Paid channels with a real provider must use the provider's registered template.
        if (input.channels.includes('sms') && !t.smsTemplateId && providerNeedsTemplates())
          throw new AppError('VALIDATION_FAILED', 'This template has no SMS (DLT) template id', {
            fields: { templateId: 'Add the MSG91 SMS template id first' },
          });
        if (input.channels.includes('whatsapp') && !t.whatsappTemplate && providerNeedsTemplates())
          throw new AppError('VALIDATION_FAILED', 'This template has no WhatsApp template name', {
            fields: { templateId: 'Add the approved WhatsApp template name first' },
          });
      } else if (
        providerNeedsTemplates() &&
        input.channels.some((c) => c === 'sms' || c === 'whatsapp')
      ) {
        throw new AppError(
          'VALIDATION_FAILED',
          'SMS and WhatsApp need a saved template registered with the provider',
          { fields: { templateId: 'Choose a template' } },
        );
      }
      const list = await this.recipients(tx, input);
      if (!list.length)
        throw new AppError('VALIDATION_FAILED', 'Nobody matches this audience', {
          fields: { audience: 'Nobody to send to' },
        });
      if (list.length > MAX_RECIPIENTS)
        throw new AppError(
          'VALIDATION_FAILED',
          `At most ${MAX_RECIPIENTS} people per message; this audience has ${list.length}`,
          { fields: { audience: 'Too many recipients' } },
        );
      const res = await this.dispatch.create(tx, access.ctx, {
        campusId: input.campusId,
        kind: 'manual',
        event: null,
        title: input.title,
        body: input.body,
        channels: input.channels,
        audience: input.audience,
        templateId,
        link: null,
        createdBy: access.userId,
        recipients: list,
        strict: true,
      });
      if (!res) throw new AppError('VALIDATION_FAILED', 'Nobody matches this audience');
      await this.audit.record(tx, access, {
        action: 'message.sent',
        entity: 'message',
        entityId: res.id,
        campusId: input.campusId,
        diff: {
          title: input.title,
          channels: input.channels.join(', '),
          audience: input.audience.kind,
          recipients: res.recipients,
        },
      });
      return res;
    });
  }

  /* ------------------------------------------ sent ------------------------------------------ */

  list(access: TenantAccess, campusId: string, kind?: 'manual' | 'automatic') {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, 'messages.send');
        return (
          await tx.execute(sql`
            select m.id, m.kind, m.event, m.title, m.body, m.channels, m.recipients,
              m.created_at as "createdAt", u.full_name as "sentBy",
              count(d.*) filter (where d.status in ('sent', 'delivered'))::int as sent,
              count(d.*) filter (where d.status = 'queued')::int as queued,
              count(d.*) filter (where d.status = 'failed')::int as failed,
              count(d.*) filter (where d.status = 'skipped')::int as skipped
            from messages m
            left join users u on u.id = m.created_by
            left join message_deliveries d on d.tenant_id = m.tenant_id and d.message_id = m.id
            where (m.campus_id = ${campusId} or m.campus_id is null)
              ${kind ? sql`and m.kind = ${kind}` : sql``}
            group by m.id, u.full_name
            order by m.created_at desc
            limit 200`)
        ).rows;
      },
      { readOnly: true },
    );
  }

  detail(access: TenantAccess, id: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const [m] = await tx.select().from(msg).where(eq(msg.id, id));
        if (!m || !access.has('messages.send', m.campusId ?? undefined)) throw notFound('Message');
        const deliveries = (
          await tx.execute(sql`
            select id, recipient_name as "recipientName", channel, address, status, error,
              attempts, sent_at as "sentAt"
            from message_deliveries where message_id = ${id}
            order by recipient_name, channel
            limit 5000`)
        ).rows as Array<{ address: string } & Record<string, unknown>>;
        return {
          ...m,
          deliveries: deliveries.map((d) => ({ ...d, address: maskAddress(d.address) })),
        };
      },
      { readOnly: true },
    );
  }

  /* ------------------------------------------ templates ------------------------------------------ */

  templates(access: TenantAccess) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        if (!access.has('messages.send') && !access.has('messages.configure'))
          throw new AppError('FORBIDDEN', 'You cannot see message templates');
        return tx.select().from(tpl).orderBy(tpl.status, tpl.name);
      },
      { readOnly: true },
    );
  }

  createTemplate(access: TenantAccess, input: MessageTemplateInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      this.assertConfigure(access);
      const [t] = await tx
        .insert(tpl)
        .values({ tenantId: access.tenantId, ...input, createdBy: access.userId })
        .returning();
      await this.audit.record(tx, access, {
        action: 'message.template_created',
        entity: 'message_template',
        entityId: t!.id,
        diff: { name: input.name },
      });
      return t!;
    });
  }

  updateTemplate(
    access: TenantAccess,
    id: string,
    input: MessageTemplateInput & { status?: 'active' | 'archived' },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      this.assertConfigure(access);
      const [t] = await tx
        .update(tpl)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(tpl.id, id))
        .returning();
      if (!t) throw notFound('Template');
      await this.audit.record(tx, access, {
        action: 'message.template_updated',
        entity: 'message_template',
        entityId: id,
        diff: { name: input.name, status: input.status ?? t.status },
      });
      return t;
    });
  }

  /* ------------------------------------------ settings & rules ------------------------------------------ */

  settings(access: TenantAccess) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        if (!access.has('messages.send') && !access.has('messages.configure'))
          throw new AppError('FORBIDDEN', 'You cannot see messaging settings');
        const s = await this.dispatch.settings(tx);
        return {
          ...s,
          usedThisMonth: await this.dispatch.paidThisMonth(tx),
          provider: providerName(),
          needsTemplates: providerNeedsTemplates(),
          canConfigure: access.has('messages.configure'),
        };
      },
      { readOnly: true },
    );
  }

  putSettings(access: TenantAccess, input: MessagingSettingsInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      this.assertConfigure(access);
      const before = await this.dispatch.settings(tx);
      await tx
        .insert(schema.messagingSettings)
        .values({ tenantId: access.tenantId, ...input })
        .onConflictDoUpdate({
          target: schema.messagingSettings.tenantId,
          set: { ...input, updatedAt: new Date() },
        });
      await this.audit.record(tx, access, {
        action: 'messaging.settings_updated',
        entity: 'tenant',
        entityId: access.tenantId,
        diff: Object.fromEntries(
          (Object.keys(input) as Array<keyof MessagingSettingsInput>)
            .filter((k) => before[k] !== input[k])
            .map((k) => [k, { from: before[k], to: input[k] }]),
        ),
      });
      return this.dispatch.settings(tx);
    });
  }

  rules(access: TenantAccess) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        if (!access.has('messages.send') && !access.has('messages.configure'))
          throw new AppError('FORBIDDEN', 'You cannot see automatic messages');
        const rows = (
          await tx.execute(
            sql`select event, enabled, channels, template_id as "templateId" from notification_rules`,
          )
        ).rows as Array<{
          event: RuleEvent;
          enabled: boolean;
          channels: string[];
          templateId: string | null;
        }>;
        return RULE_EVENT_KEYS.map((event) => {
          const r = rows.find((x) => x.event === event);
          const def = RULE_EVENTS[event];
          return {
            event,
            label: def.label,
            to: def.to,
            enabled: r ? r.enabled : def.enabled,
            channels: r ? r.channels : [...def.channels],
            templateId: r?.templateId ?? null,
            isDefault: !r,
          };
        });
      },
      { readOnly: true },
    );
  }

  putRule(access: TenantAccess, event: string, input: NotificationRuleInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      this.assertConfigure(access);
      if (!(event in RULE_EVENTS)) throw notFound('Automatic message');
      if (input.templateId) {
        const [t] = await tx.select().from(tpl).where(eq(tpl.id, input.templateId));
        if (!t || t.status !== 'active')
          throw new AppError('VALIDATION_FAILED', 'Choose an active template', {
            fields: { templateId: 'Not found' },
          });
      }
      await tx
        .insert(schema.notificationRules)
        .values({ tenantId: access.tenantId, event, ...input })
        .onConflictDoUpdate({
          target: [schema.notificationRules.tenantId, schema.notificationRules.event],
          set: { ...input, updatedAt: new Date() },
        });
      await this.audit.record(tx, access, {
        action: 'messaging.rule_updated',
        entity: 'tenant',
        entityId: access.tenantId,
        diff: {
          event,
          enabled: input.enabled,
          channels: input.channels.join(', '),
          templateId: input.templateId,
        },
      });
      return { event, ...input };
    });
  }

  /* ------------------------------------------ inbox (everyone) ------------------------------------------ */

  inbox(access: TenantAccess, limit = 30) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const items = await tx
          .select({
            id: un.id,
            title: un.title,
            body: un.body,
            link: un.link,
            readAt: un.readAt,
            createdAt: un.createdAt,
          })
          .from(un)
          .where(eq(un.userId, access.userId))
          .orderBy(desc(un.createdAt))
          .limit(limit);
        const [c] = (
          await tx.execute(
            sql`select count(*)::int as n from user_notifications
                where user_id = ${access.userId} and read_at is null`,
          )
        ).rows as Array<{ n: number }>;
        return { unread: c?.n ?? 0, items };
      },
      { readOnly: true },
    );
  }

  markRead(access: TenantAccess, id: string | 'all') {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const mine = and(eq(un.userId, access.userId), isNull(un.readAt));
      await tx
        .update(un)
        .set({ readAt: new Date() })
        .where(id === 'all' ? mine : and(mine, eq(un.id, id)));
      return { ok: true };
    });
  }

  /** For other modules: the automatic-message service. */
  get events(): NotifyService {
    return this.notify;
  }
}

/** Which provider the worker sends with; decided by the platform environment. */
export const providerName = (): 'dev' | 'msg91' =>
  process.env.MESSAGING_PROVIDER === 'msg91' ? 'msg91' : 'dev';
/** MSG91 (DLT in India) only sends SMS/WhatsApp through registered templates. */
export const providerNeedsTemplates = () => providerName() === 'msg91';
