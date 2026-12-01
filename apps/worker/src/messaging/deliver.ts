import { sql } from 'drizzle-orm';
import type { Database } from '@school-erp/db';
import { withContext, withTenant } from '@school-erp/db';
import { newId } from '@school-erp/shared';
import { ProviderError } from './providers.js';
import type { MessageProvider, OutgoingMessage } from './providers.js';

/** Attempts per delivery before it is marked failed. */
export const MAX_ATTEMPTS = 3;

interface Row {
  id: string;
  channel: OutgoingMessage['channel'];
  address: string;
  body: string;
  vars: Record<string, string>;
  attempts: number;
  title: string;
  smsTemplateId: string | null;
  whatsappTemplate: string | null;
  templateBody: string | null;
}

export interface DeliveryResult {
  sent: number;
  failed: number;
  /** Still queued after a temporary failure; the caller should try again later. */
  retry: number;
}

/**
 * Sends a tenant's queued SMS/WhatsApp/email deliveries: one message's (`messageId`) or every
 * delivery queued for longer than `olderThanMinutes` (the recovery sweep). Rows are claimed with
 * FOR UPDATE SKIP LOCKED in small batches, so two workers never send the same delivery and a
 * crash mid-batch leaves the rest queued. Logs carry ids only — never numbers or text.
 */
export async function deliverQueued(
  db: Database,
  tenantId: string,
  provider: MessageProvider,
  opts: { messageId?: string; olderThanMinutes?: number; batch?: number; requestId?: string },
): Promise<DeliveryResult> {
  const batch = opts.batch ?? 10;
  const result: DeliveryResult = { sent: 0, failed: 0, retry: 0 };
  const seen: string[] = [];
  for (;;) {
    const handled = await withTenant(
      db,
      { tenantId, userId: null, requestId: opts.requestId ?? `deliver-${newId()}` },
      async (tx) => {
        const rows = (
          await tx.execute(sql`
            select d.id, d.channel, d.address, d.body, d.vars, d.attempts, m.title,
              t.sms_template_id as "smsTemplateId", t.whatsapp_template as "whatsappTemplate",
              t.body as "templateBody"
            from message_deliveries d
            join messages m on m.tenant_id = d.tenant_id and m.id = d.message_id
            left join message_templates t on t.tenant_id = m.tenant_id and t.id = m.template_id
            where d.status = 'queued' and d.channel <> 'in_app'
              ${opts.messageId ? sql`and d.message_id = ${opts.messageId}` : sql``}
              ${
                opts.olderThanMinutes
                  ? sql`and d.created_at < now() - make_interval(mins => ${opts.olderThanMinutes})`
                  : sql``
              }
              ${
                seen.length
                  ? sql`and d.id not in (${sql.join(
                      seen.map((x) => sql`${x}`),
                      sql`, `,
                    )})`
                  : sql``
              }
            order by d.created_at, d.id
            limit ${batch}
            for update of d skip locked`)
        ).rows as unknown as Row[];
        for (const d of rows) {
          seen.push(d.id);
          const attempts = d.attempts + 1;
          try {
            const { ref } = await provider.send({
              channel: d.channel,
              to: d.address,
              body: d.body,
              title: d.title,
              vars: d.vars ?? {},
              smsTemplateId: d.smsTemplateId,
              whatsappTemplate: d.whatsappTemplate,
              templateBody: d.templateBody,
            });
            await tx.execute(sql`
              update message_deliveries set status = 'sent', provider_ref = ${ref}, error = null,
                attempts = ${attempts}, sent_at = now(), updated_at = now()
              where id = ${d.id}`);
            result.sent += 1;
          } catch (err) {
            const known = err instanceof ProviderError;
            const message = known ? err.message.slice(0, 200) : 'Unexpected error while sending';
            const give = (known && err.permanent) || attempts >= MAX_ATTEMPTS;
            await tx.execute(sql`
              update message_deliveries set status = ${give ? 'failed' : 'queued'},
                error = ${message}, attempts = ${attempts}, updated_at = now()
              where id = ${d.id}`);
            if (give) result.failed += 1;
            else result.retry += 1;
          }
        }
        return rows.length;
      },
    );
    if (handled < batch) break;
  }
  return result;
}

/** Recovery sweep: tenants with deliveries queued for longer than `minutes`, then send them. */
export async function sweepStuckDeliveries(
  db: Database,
  provider: MessageProvider,
  minutes = 5,
): Promise<DeliveryResult> {
  const tenants = await withContext(db, { requestId: `sweep-${newId()}` }, async (tx) => {
    const r = await tx.execute<{ t: string }>(
      sql`select app.messages_stuck_tenants(${minutes}, 100) as t`,
    );
    return r.rows.map((x) => x.t);
  });
  const total: DeliveryResult = { sent: 0, failed: 0, retry: 0 };
  for (const tenantId of tenants) {
    const r = await deliverQueued(db, tenantId, provider, { olderThanMinutes: minutes });
    total.sent += r.sent;
    total.failed += r.failed;
    total.retry += r.retry;
  }
  return total;
}
