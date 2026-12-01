import { sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, withTenant } from '@school-erp/db';
import type { DatabaseHandle } from '@school-erp/db';
import { APP_URL, createTestTenant, prepareDatabase } from '@school-erp/db/testing';
import { newId } from '@school-erp/shared';
import { MAX_ATTEMPTS, deliverQueued, sweepStuckDeliveries } from '../src/messaging/deliver.js';
import { Msg91Provider, ProviderError, placeholderOrder } from '../src/messaging/providers.js';
import type { MessageProvider, OutgoingMessage } from '../src/messaging/providers.js';

/** A provider that records sends and fails on demand. */
class FakeProvider implements MessageProvider {
  readonly name = 'fake';
  sent: OutgoingMessage[] = [];
  failNext: Array<'temporary' | 'permanent'> = [];
  async send(m: OutgoingMessage) {
    const f = this.failNext.shift();
    if (f) throw new ProviderError(`${f} failure`, f === 'permanent');
    this.sent.push(m);
    return { ref: `ref-${this.sent.length}` };
  }
}

describe('message delivery (worker)', () => {
  let owner: Pool;
  let app: DatabaseHandle;
  let A: { tenantId: string; userId: string };
  let B: { tenantId: string; userId: string };

  const ctx = (tenantId: string) => ({ tenantId, userId: null, requestId: `t-${newId()}` });

  /** One message with the given deliveries; returns ids. */
  const seed = async (
    tenantId: string,
    rows: Array<{ channel: string; address: string; status?: string; minutesAgo?: number }>,
    template?: { sms?: string; wa?: string; body?: string },
  ) =>
    withTenant(app.db, ctx(tenantId), async (tx) => {
      let templateId: string | null = null;
      if (template) {
        templateId = newId();
        await tx.execute(sql`insert into message_templates (id, tenant_id, name, body, sms_template_id, whatsapp_template)
          values (${templateId}, ${tenantId}, ${`T ${templateId.slice(-6)}`}, ${template.body ?? 'Hi {name}, {student_name} absent'},
            ${template.sms ?? null}, ${template.wa ?? null})`);
      }
      const messageId = newId();
      await tx.execute(sql`insert into messages (id, tenant_id, kind, title, body, channels, template_id)
        values (${messageId}, ${tenantId}, 'manual', 'Absent', 'Hi {name}', array['sms','whatsapp','email','in_app'], ${templateId})`);
      const ids: string[] = [];
      for (const r of rows) {
        const id = newId();
        ids.push(id);
        await tx.execute(sql`insert into message_deliveries
          (id, tenant_id, message_id, recipient_name, channel, address, body, vars, status, created_at)
          values (${id}, ${tenantId}, ${messageId}, 'Sunil', ${r.channel}, ${r.address}, 'Hi Sunil',
            ${JSON.stringify({ name: 'Sunil', student_name: 'Ira' })}::jsonb, ${r.status ?? 'queued'},
            now() - make_interval(mins => ${r.minutesAgo ?? 0}))`);
      }
      return { messageId, ids };
    });

  const statuses = (tenantId: string, ids: string[]) =>
    withTenant(app.db, ctx(tenantId), async (tx) => {
      const r = await tx.execute<{
        id: string;
        status: string;
        attempts: number;
        error: string | null;
      }>(
        sql`select id, status, attempts, error from message_deliveries
            where id in (${sql.join(
              ids.map((x) => sql`${x}`),
              sql`, `,
            )})`,
      );
      return ids.map((id) => r.rows.find((x) => x.id === id)!);
    });

  beforeAll(async () => {
    owner = await prepareDatabase();
    app = createDatabase({ connectionString: APP_URL, max: 3 });
    A = await createTestTenant(app.db, 'msgA');
    B = await createTestTenant(app.db, 'msgB');
  });

  afterAll(async () => {
    await app.close();
    await owner.end();
  });

  it('sends queued SMS/WhatsApp/email of one message and leaves in-app copies alone', async () => {
    const p = new FakeProvider();
    const { messageId, ids } = await seed(
      A.tenantId,
      [
        { channel: 'sms', address: '919876543210' },
        { channel: 'whatsapp', address: '919876543210' },
        { channel: 'email', address: 'sunil@example.test' },
        { channel: 'in_app', address: '', status: 'sent' },
      ],
      { sms: 'flow1234', wa: 'absent_alert' },
    );
    const r = await deliverQueued(app.db, A.tenantId, p, { messageId });
    expect(r).toEqual({ sent: 3, failed: 0, retry: 0 });
    expect(p.sent.map((m) => m.channel).sort()).toEqual(['email', 'sms', 'whatsapp']);
    const sms = p.sent.find((m) => m.channel === 'sms')!;
    expect(sms).toMatchObject({
      to: '919876543210',
      smsTemplateId: 'flow1234',
      whatsappTemplate: 'absent_alert',
      vars: { name: 'Sunil', student_name: 'Ira' },
    });
    expect((await statuses(A.tenantId, ids)).map((x) => x.status)).toEqual([
      'sent',
      'sent',
      'sent',
      'sent',
    ]);
    // Running again sends nothing twice.
    expect(await deliverQueued(app.db, A.tenantId, p, { messageId })).toEqual({
      sent: 0,
      failed: 0,
      retry: 0,
    });
  });

  it('retries temporary failures, gives up after the limit, and stops at once on permanent ones', async () => {
    const p = new FakeProvider();
    const { messageId, ids } = await seed(A.tenantId, [
      { channel: 'sms', address: '919876543211' },
      { channel: 'sms', address: '919876543212' },
    ]);
    p.failNext = ['temporary', 'permanent'];
    expect(await deliverQueued(app.db, A.tenantId, p, { messageId })).toEqual({
      sent: 0,
      failed: 1,
      retry: 1,
    });
    // Both rows share a creation time, so which one hit which failure is not fixed.
    const after = await statuses(A.tenantId, ids);
    const waiting = after.find((x) => x.status === 'queued')!;
    expect(waiting).toMatchObject({ attempts: 1, error: 'temporary failure' });
    expect(after.find((x) => x.status === 'failed')).toMatchObject({
      attempts: 1,
      error: 'permanent failure',
    });

    // Next run succeeds.
    expect(await deliverQueued(app.db, A.tenantId, p, { messageId })).toMatchObject({ sent: 1 });
    expect((await statuses(A.tenantId, [waiting.id]))[0]).toMatchObject({
      status: 'sent',
      attempts: 2,
      error: null,
    });

    // Always failing: failed after MAX_ATTEMPTS.
    const again = await seed(A.tenantId, [{ channel: 'sms', address: '919876543213' }]);
    for (let i = 0; i < MAX_ATTEMPTS; i += 1) {
      p.failNext = ['temporary'];
      await deliverQueued(app.db, A.tenantId, p, { messageId: again.messageId });
    }
    expect((await statuses(A.tenantId, again.ids))[0]).toMatchObject({
      status: 'failed',
      attempts: MAX_ATTEMPTS,
    });
  });

  it('never touches another school, and the sweep picks up only old stuck deliveries', async () => {
    const p = new FakeProvider();
    const a = await seed(A.tenantId, [{ channel: 'sms', address: '919876543214' }]);
    // School B's worker context cannot see or send school A's message.
    expect(await deliverQueued(app.db, B.tenantId, p, { messageId: a.messageId })).toEqual({
      sent: 0,
      failed: 0,
      retry: 0,
    });
    expect(p.sent).toHaveLength(0);

    const old = await seed(B.tenantId, [
      { channel: 'sms', address: '919876543215', minutesAgo: 30 },
    ]);
    const fresh = await seed(B.tenantId, [{ channel: 'sms', address: '919876543216' }]);
    const r = await sweepStuckDeliveries(app.db, p, 5);
    expect(r.sent).toBeGreaterThanOrEqual(1);
    expect((await statuses(B.tenantId, old.ids))[0]!.status).toBe('sent');
    expect((await statuses(B.tenantId, fresh.ids))[0]!.status).toBe('queued');
    expect((await statuses(A.tenantId, a.ids))[0]!.status).toBe('queued');
  });
});

describe('MSG91 provider', () => {
  const base: OutgoingMessage = {
    channel: 'sms',
    to: '919876543210',
    body: 'Hi Sunil, Ira absent',
    title: 'Absent',
    vars: { name: 'Sunil', student_name: 'Ira', date: '1 Dec 2026' },
    smsTemplateId: 'flow1234',
    whatsappTemplate: 'absent_alert',
    templateBody: 'Dear {name}, {student_name} was absent on {date}. Regards {name}',
  };
  const fake = (status: number, json: unknown) => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(json), { status });
    }) as unknown as typeof fetch;
    return { fn, calls };
  };

  it('sends SMS through the DLT flow with named variables and the key in a header', async () => {
    const f = fake(200, { type: 'success', message: 'req-1' });
    const p = new Msg91Provider('secret-auth-key', '919000000000', f.fn);
    expect(await p.send(base)).toEqual({ ref: 'req-1' });
    expect(f.calls[0]!.url).toBe('https://control.msg91.com/api/v5/flow');
    const headers = f.calls[0]!.init.headers as Record<string, string>;
    expect(headers.authkey).toBe('secret-auth-key');
    const body = JSON.parse(String(f.calls[0]!.init.body));
    expect(body).toEqual({
      template_id: 'flow1234',
      short_url: '0',
      recipients: [
        { mobiles: '919876543210', name: 'Sunil', student_name: 'Ira', date: '1 Dec 2026' },
      ],
    });
    expect(JSON.stringify(body)).not.toContain('secret-auth-key');
  });

  it('sends WhatsApp body parameters in template order', async () => {
    const f = fake(200, { status: 'success', request_id: 'wa-1' });
    const p = new Msg91Provider('secret-auth-key', '919000000000', f.fn);
    expect(await p.send({ ...base, channel: 'whatsapp' })).toEqual({ ref: 'wa-1' });
    const body = JSON.parse(String(f.calls[0]!.init.body));
    expect(body.integrated_number).toBe('919000000000');
    expect(body.payload.template.name).toBe('absent_alert');
    expect(body.payload.template.to_and_components[0]).toEqual({
      to: ['919876543210'],
      components: {
        body_1: { type: 'text', value: 'Sunil' },
        body_2: { type: 'text', value: 'Ira' },
        body_3: { type: 'text', value: '1 Dec 2026' },
      },
    });
    expect(placeholderOrder('{a} {b} {a} {c}')).toEqual(['a', 'b', 'c']);
  });

  it('classifies failures: 4xx and missing templates are permanent, 5xx and network are not', async () => {
    const bad = new Msg91Provider(
      'k-123456789',
      null,
      fake(400, { type: 'error', message: 'Invalid template' }).fn,
    );
    await expect(bad.send(base)).rejects.toMatchObject({
      permanent: true,
      message: 'MSG91: Invalid template',
    });
    const down = new Msg91Provider('k-123456789', null, fake(503, {}).fn);
    await expect(down.send(base)).rejects.toMatchObject({ permanent: false });
    const offline = new Msg91Provider('k-123456789', null, (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch);
    await expect(offline.send(base)).rejects.toMatchObject({ permanent: false });
    const p = new Msg91Provider('k-123456789', null, fake(200, {}).fn);
    await expect(p.send({ ...base, smsTemplateId: null })).rejects.toMatchObject({
      permanent: true,
    });
    await expect(p.send({ ...base, channel: 'whatsapp' })).rejects.toMatchObject({
      permanent: true,
    });
    await expect(p.send({ ...base, channel: 'email' })).rejects.toMatchObject({ permanent: true });
  });
});
