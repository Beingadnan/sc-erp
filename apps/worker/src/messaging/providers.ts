import { appendFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { maskAddress } from '@school-erp/validation';

/** One SMS / WhatsApp / email to one address. */
export interface OutgoingMessage {
  channel: 'sms' | 'whatsapp' | 'email';
  /** 91XXXXXXXXXX for SMS/WhatsApp, an email address for email. */
  to: string;
  /** The final text (used by the dev provider and email). */
  body: string;
  title: string;
  /** Placeholder values: MSG91 flow variables and WhatsApp body parameters. */
  vars: Record<string, string>;
  smsTemplateId: string | null;
  whatsappTemplate: string | null;
  /** The saved template text, for the order of WhatsApp body parameters. */
  templateBody: string | null;
}

/** A refusal or outage. `permanent` failures are not retried (bad number, missing template). */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly permanent: boolean,
  ) {
    super(message);
  }
}

export interface MessageProvider {
  readonly name: string;
  /** Resolves with the provider's reference; throws ProviderError on failure. */
  send(m: OutgoingMessage): Promise<{ ref: string | null }>;
}

/**
 * DEVELOPMENT ONLY. Writes each message to `.dev-mail/messages.log` (git-ignored) and prints a
 * masked line, so the whole flow can be followed without an SMS account.
 */
export class DevProvider implements MessageProvider {
  readonly name = 'dev';
  private count = 0;
  constructor(
    private readonly dir = resolve(import.meta.dirname, '../../../../.dev-mail'),
    private readonly quiet = false,
  ) {}

  async send(m: OutgoingMessage) {
    this.count += 1;
    const ref = `dev-${Date.now()}-${this.count}`;
    if (!this.quiet)
      console.warn(`[not delivered — dev only] ${m.channel} to ${maskAddress(m.to)} (${ref})`);
    try {
      await mkdir(this.dir, { recursive: true });
      await appendFile(
        resolve(this.dir, 'messages.log'),
        `--- ${new Date().toISOString()} ${m.channel} ${ref}\nTo: ${m.to}\n${m.title}\n${m.body}\n\n`,
      );
    } catch {
      // Best effort.
    }
    return { ref };
  }
}

type Fetch = typeof fetch;

/** Placeholders of a template in order of first appearance: "{name} … {date} … {name}" → name, date. */
export const placeholderOrder = (text: string): string[] => [
  ...new Set([...text.matchAll(/\{([a-z_]{1,30})\}/g)].map((x) => x[1]!)),
];

/**
 * MSG91: SMS through DLT "flow" templates (variables by name) and WhatsApp through approved
 * templates (body parameters in order). Only MSG91's fixed hosts are called; the auth key comes
 * from the environment and is never logged. Email is not handled by MSG91 here.
 */
export class Msg91Provider implements MessageProvider {
  readonly name = 'msg91';
  constructor(
    private readonly authKey: string,
    private readonly whatsappNumber: string | null,
    private readonly fetchImpl: Fetch = fetch,
    private readonly timeoutMs = 10_000,
  ) {}

  private async post(url: string, body: unknown): Promise<Record<string, unknown>> {
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          authkey: this.authKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new ProviderError('MSG91 could not be reached', false);
    }
    let json: Record<string, unknown> = {};
    try {
      json = (await res.json()) as Record<string, unknown>;
    } catch {
      // Non-JSON body: judged by the status code below.
    }
    if (!res.ok || (json.type !== undefined && json.type !== 'success')) {
      const text =
        typeof json.message === 'string' ? json.message.slice(0, 160) : `HTTP ${res.status}`;
      // 4xx: our request is wrong (template, number, key) — retrying will not help. 429/5xx: retry.
      const permanent = res.status >= 400 && res.status < 500 && res.status !== 429;
      throw new ProviderError(`MSG91: ${text}`, permanent);
    }
    return json;
  }

  async send(m: OutgoingMessage) {
    if (m.channel === 'sms') {
      if (!m.smsTemplateId)
        throw new ProviderError('No SMS (DLT) template set for this message', true);
      const json = await this.post('https://control.msg91.com/api/v5/flow', {
        template_id: m.smsTemplateId,
        short_url: '0',
        recipients: [{ mobiles: m.to, ...m.vars }],
      });
      return { ref: typeof json.message === 'string' ? json.message.slice(0, 100) : null };
    }
    if (m.channel === 'whatsapp') {
      if (!m.whatsappTemplate)
        throw new ProviderError('No WhatsApp template set for this message', true);
      if (!this.whatsappNumber)
        throw new ProviderError('No WhatsApp number is set up for sending', true);
      const order = placeholderOrder(m.templateBody ?? '');
      const components = Object.fromEntries(
        order.map((key, i) => [`body_${i + 1}`, { type: 'text', value: m.vars[key] ?? '' }]),
      );
      const json = await this.post(
        'https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/',
        {
          integrated_number: this.whatsappNumber,
          content_type: 'template',
          payload: {
            messaging_product: 'whatsapp',
            type: 'template',
            template: {
              name: m.whatsappTemplate,
              language: { code: 'en', policy: 'deterministic' },
              to_and_components: [{ to: [m.to], components }],
            },
          },
        },
      );
      const ref = json.request_id ?? json.message;
      return { ref: typeof ref === 'string' ? ref.slice(0, 100) : null };
    }
    throw new ProviderError('Email is not set up with this provider', true);
  }
}

export const providerFromEnv = (env: {
  MESSAGING_PROVIDER: 'dev' | 'msg91';
  MSG91_AUTH_KEY?: string;
  MSG91_WHATSAPP_NUMBER?: string;
}): MessageProvider =>
  env.MESSAGING_PROVIDER === 'msg91'
    ? new Msg91Provider(env.MSG91_AUTH_KEY!, env.MSG91_WHATSAPP_NUMBER ?? null)
    : new DevProvider();
