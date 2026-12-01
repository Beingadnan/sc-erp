import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withContext, withTenant } from '@school-erp/db';
import { AppError, newId, notFound } from '@school-erp/shared';
import type {
  GatewaySettingsInput,
  OnlineOrderInput,
  OnlineVerifyInput,
  SettlementInput,
} from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import { API_CONFIG } from '../config/api-config.js';
import type { ApiConfig } from '../config/api-config.js';
import { SystemAccess } from '../auth/access.js';
import type { TenantAccess } from '../auth/access.js';
import type { ClientInfo } from '../auth/decorators.js';
import { SecretBox } from '../auth/secret-box.js';
import { AuditService } from '../tenancy/audit.service.js';
import { FixedWindowLimiter } from '../common/rate-limiter.js';
import { todayIn } from '../attendance/attendance.service.js';
import { PaymentsService } from './payments.service.js';
import { PayToSchoolService } from './pay-to-school.service.js';
import { DiscountsService } from './discounts.service.js';
import { adapterFor, mockGateway } from './gateways.js';
import type { GatewayKeys } from './gateways.js';
import { ensureFeeBooks, postJournals } from './ledger.js';

const gw = schema.paymentGateways;
const ord = schema.onlinePaymentOrders;
const rq = schema.feePaymentRequests;
const MINUTE = 60_000;
const SETUP = ['fees.configure', 'settings.manage'];

/**
 * Online fee payments through a payment gateway (Razorpay; a mock in development):
 * the campus's gateway keys, checkout orders from a payment link, the checkout callback and
 * the gateway's webhook (either issues the receipt, exactly once), and settlements to the bank.
 */
@Injectable()
export class OnlinePaymentsService {
  private readonly logger = new Logger('OnlinePayments');
  private readonly box: SecretBox | null;
  private readonly limiter: FixedWindowLimiter;

  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    private readonly audit: AuditService,
    private readonly payments: PaymentsService,
    private readonly links: PayToSchoolService,
    private readonly discounts: DiscountsService,
  ) {
    this.box = config.PAYMENT_SECRETS_KEY ? new SecretBox(config.PAYMENT_SECRETS_KEY) : null;
    this.limiter = new FixedWindowLimiter(config.NODE_ENV === 'test' ? 50 : 1);
  }

  private get mockAllowed() {
    return this.config.NODE_ENV !== 'production';
  }

  private webhookUrl(id: string) {
    return `${this.config.API_PUBLIC_URL.replace(/\/$/, '')}/api/v1/public/gateways/${id}/webhook`;
  }

  private keys(row: typeof gw.$inferSelect): GatewayKeys {
    if (!this.box) throw new AppError('CONFLICT', 'Online payments are not set up on this server');
    return {
      keyId: row.keyId,
      keySecret: row.keySecretEnc ? this.box.open(row.keySecretEnc) : '',
      webhookSecret: row.webhookSecretEnc ? this.box.open(row.webhookSecretEnc) : '',
    };
  }

  private view(row: typeof gw.$inferSelect | undefined) {
    return {
      serverReady: !!this.box,
      mockAllowed: this.mockAllowed,
      gateway: row
        ? {
            id: row.id,
            provider: row.provider,
            keyId: row.keyId,
            hasKeySecret: !!row.keySecretEnc,
            hasWebhookSecret: !!row.webhookSecretEnc,
            enabled: row.enabled,
            webhookUrl: this.webhookUrl(row.id),
            updatedAt: row.updatedAt,
          }
        : null,
    };
  }

  /* ----------------------------------- school settings ----------------------------------- */

  /** The campus must be this school's (RLS hides others); permission grants may be school-wide. */
  private async campusOf(tx: Transaction, campusId: string) {
    const [c] = await tx
      .select({ id: schema.campuses.id, tz: schema.campuses.timezone })
      .from(schema.campuses)
      .where(eq(schema.campuses.id, campusId));
    if (!c) throw notFound('Campus');
    return c;
  }

  gateway(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        if (!SETUP.some((p) => access.has(p, campusId))) throw notFound('Campus');
        await this.campusOf(tx, campusId);
        const [row] = await tx.select().from(gw).where(eq(gw.campusId, campusId));
        return this.view(row);
      },
      { readOnly: true },
    );
  }

  saveGateway(access: TenantAccess, input: GatewaySettingsInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      if (!SETUP.some((p) => access.has(p, input.campusId)))
        throw new AppError('FORBIDDEN', 'You cannot change payment settings for this campus');
      await this.campusOf(tx, input.campusId);
      if (!this.box)
        throw new AppError(
          'CONFLICT',
          'Online payments need PAYMENT_SECRETS_KEY on the server; ask your administrator',
        );
      if (input.provider === 'mock' && !this.mockAllowed)
        throw new AppError('VALIDATION_FAILED', 'The test gateway is not available here', {
          fields: { provider: 'Choose Razorpay' },
        });
      const [cur] = await tx.select().from(gw).where(eq(gw.campusId, input.campusId));
      const switched = !cur || cur.provider !== input.provider;
      let keySecretEnc = switched ? '' : (cur?.keySecretEnc ?? '');
      let webhookSecretEnc = switched ? '' : (cur?.webhookSecretEnc ?? '');
      let keyId = input.keyId;
      if (input.provider === 'mock') {
        // The test gateway signs its own payments; it gets fresh random secrets once.
        keyId = 'mock';
        if (!keySecretEnc) keySecretEnc = this.box.seal(randomBytes(24).toString('hex'));
        if (!webhookSecretEnc) webhookSecretEnc = this.box.seal(randomBytes(24).toString('hex'));
      } else {
        if (input.keySecret) keySecretEnc = this.box.seal(input.keySecret);
        if (input.webhookSecret) webhookSecretEnc = this.box.seal(input.webhookSecret);
        if (input.enabled && !keySecretEnc)
          throw new AppError('VALIDATION_FAILED', 'Enter the Key Secret', {
            fields: { keySecret: 'Required to switch online payments on' },
          });
        if (input.enabled && !webhookSecretEnc)
          throw new AppError('VALIDATION_FAILED', 'Enter the webhook secret', {
            fields: {
              webhookSecret: 'Required so payments are recorded even if the parent closes the page',
            },
          });
      }
      const values = {
        provider: input.provider,
        keyId,
        keySecretEnc,
        webhookSecretEnc,
        enabled: input.enabled,
        updatedBy: access.userId,
        updatedAt: new Date(),
      };
      if (cur) await tx.update(gw).set(values).where(eq(gw.id, cur.id));
      else
        await tx
          .insert(gw)
          .values({ ...values, tenantId: access.tenantId, campusId: input.campusId });
      await this.audit.record(tx, access, {
        action: 'fees.gateway_updated',
        entity: 'payment_gateway',
        entityId: cur?.id ?? null,
        campusId: input.campusId,
        // Never the secrets themselves.
        diff: {
          provider: input.provider,
          keyId,
          enabled: input.enabled,
          keySecretChanged: !!input.keySecret,
          webhookSecretChanged: !!input.webhookSecret,
        },
      });
      const [row] = await tx.select().from(gw).where(eq(gw.campusId, input.campusId));
      return this.view(row);
    });
  }

  /* --------------------------------- parent (payment link) --------------------------------- */

  private async linkState(tx: Transaction, requestId: string) {
    const [r] = await tx.select().from(rq).where(eq(rq.id, requestId));
    if (!r) throw notFound('Payment link');
    const [g] = await tx
      .select()
      .from(gw)
      .where(and(eq(gw.campusId, r.campusId), eq(gw.enabled, true)));
    const usable = !!g && !!this.box && (g.provider !== 'mock' || this.mockAllowed);
    const open = r.status === 'open' && r.expiresAt.getTime() > Date.now();
    const lines = await this.payments.openLines(tx, r.studentId, r.campusId);
    const outstanding = lines.reduce((n, l) => n + l.outstanding, 0);
    return { r, g: usable ? g : null, open, outstanding };
  }

  /** What the parent can pay online from this link (null when online payment is off). */
  publicOptions(token: string, client: ClientInfo) {
    this.limiter.consume(`pay-online-view:${client.ip ?? 'unknown'}`, 60, MINUTE);
    return this.links.withLink(
      token,
      client,
      async (tx, _tenantId, requestId) => {
        const { r, g, open, outstanding } = await this.linkState(tx, requestId);
        if (!g || !open || outstanding <= 0) return { available: false as const };
        const quote = await this.discounts.quoteInTx(tx, r.studentId, r.campusId);
        const link = Math.min(r.amount, outstanding);
        return {
          available: true as const,
          provider: g.provider,
          link: { amount: link },
          all:
            outstanding > link || quote
              ? {
                  amount: outstanding - (quote?.discount ?? 0),
                  outstanding,
                  discount: quote?.discount ?? 0,
                  discountName: quote?.ruleName ?? null,
                  installments: quote?.installments ?? 0,
                }
              : null,
        };
      },
      true,
    );
  }

  /** Starts a checkout: computes the amount here (never trusts the browser) and asks the gateway. */
  async createOrder(token: string, input: OnlineOrderInput, client: ClientInfo) {
    this.limiter.consume(`pay-online-order:${client.ip ?? 'unknown'}`, 10, MINUTE);
    const plan = await this.links.withLink(
      token,
      client,
      async (tx, tenantId, requestId) => {
        const { r, g, open, outstanding } = await this.linkState(tx, requestId);
        if (!open) throw new AppError('CONFLICT', 'This payment link is no longer open');
        if (!g) throw new AppError('CONFLICT', 'Online payment is not available for this school');
        if (outstanding <= 0) throw new AppError('CONFLICT', 'Nothing is due now');
        const quote =
          input.option === 'all'
            ? await this.discounts.quoteInTx(tx, r.studentId, r.campusId)
            : null;
        const amount =
          input.option === 'all'
            ? outstanding - (quote?.discount ?? 0)
            : Math.min(r.amount, outstanding);
        if (amount < 100) throw new AppError('CONFLICT', 'The amount is too small to pay online');
        const [s] = (
          await tx.execute(sql`
            select t.name as school, st.first_name as "firstName", st.admission_number as adm
            from tenants t join students st on st.tenant_id = t.id and st.id = ${r.studentId}`)
        ).rows as Array<{ school: string; firstName: string; adm: string | null }>;
        return {
          tenantId,
          requestId,
          r,
          g,
          keys: this.keys(g),
          amount,
          discount: quote?.discount ?? 0,
          ruleId: quote?.ruleId ?? null,
          school: s?.school ?? '',
          firstName: s?.firstName ?? '',
        };
      },
      true,
    );
    const id = newId();
    const adapter = adapterFor(plan.g.provider);
    const { providerOrderId } = await adapter.createOrder(plan.keys, {
      amount: plan.amount,
      receipt: `o_${id.replace(/-/g, '').slice(0, 32)}`,
      notes: { order: id, student: plan.firstName },
    });
    await withTenant(
      this.handle.db,
      { tenantId: plan.tenantId, userId: null, requestId: client.requestId },
      (tx) =>
        tx.insert(ord).values({
          id,
          tenantId: plan.tenantId,
          campusId: plan.r.campusId,
          gatewayId: plan.g.id,
          requestId: plan.requestId,
          studentId: plan.r.studentId,
          provider: plan.g.provider,
          amount: plan.amount,
          discount: plan.discount,
          discountRuleId: plan.ruleId,
          providerOrderId,
        }),
    );
    return {
      orderId: id,
      provider: plan.g.provider,
      keyId: plan.g.provider === 'razorpay' ? plan.keys.keyId : null,
      providerOrderId,
      amount: plan.amount,
      discount: plan.discount,
      currency: 'INR',
      name: plan.school,
      description: `School fees — ${plan.firstName}`,
    };
  }

  /** The test gateway's "Pay" button (development only). */
  mockPay(token: string, orderId: string, client: ClientInfo) {
    if (!this.mockAllowed) throw notFound('Order');
    return this.links.withLink(
      token,
      client,
      async (tx, _t, requestId) => {
        const [o] = await tx
          .select()
          .from(ord)
          .where(and(eq(ord.id, orderId), eq(ord.requestId, requestId)));
        if (!o || o.provider !== 'mock') throw notFound('Order');
        const [g] = await tx.select().from(gw).where(eq(gw.id, o.gatewayId));
        return {
          ...mockGateway.pay(this.keys(g!), o.providerOrderId),
          providerOrderId: o.providerOrderId,
        };
      },
      true,
    );
  }

  /** The checkout window's success callback. The signature and the gateway's own record decide. */
  async verify(token: string, input: OnlineVerifyInput, client: ClientInfo) {
    this.limiter.consume(`pay-online-verify:${client.ip ?? 'unknown'}`, 20, MINUTE);
    const found = await this.links.withLink(
      token,
      client,
      async (tx, tenantId, requestId) => {
        const [o] = await tx
          .select()
          .from(ord)
          .where(and(eq(ord.id, input.orderId), eq(ord.requestId, requestId)));
        if (!o || o.providerOrderId !== input.providerOrderId) throw notFound('Order');
        const [g] = await tx.select().from(gw).where(eq(gw.id, o.gatewayId));
        return { tenantId, o, keys: this.keys(g!) };
      },
      true,
    );
    const adapter = adapterFor(found.o.provider);
    if (
      !adapter.checkSignature(
        found.keys,
        input.providerOrderId,
        input.providerPaymentId,
        input.signature,
      )
    ) {
      this.logger.warn(`Bad checkout signature for order ${found.o.id}`);
      throw new AppError('VALIDATION_FAILED', 'The payment could not be verified');
    }
    const p = await adapter.fetchPayment(found.keys, input.providerPaymentId);
    if (found.o.provider === 'razorpay') {
      if (p.providerOrderId !== found.o.providerOrderId || p.amount !== found.o.amount)
        throw new AppError('VALIDATION_FAILED', 'The payment does not match this order');
      if (p.status !== 'captured') {
        // Authorised but not yet captured: the webhook issues the receipt when it is.
        return { status: 'processing' as const, receiptNumber: null };
      }
    }
    return withTenant(
      this.handle.db,
      { tenantId: found.tenantId, userId: null, requestId: client.requestId },
      (tx) =>
        this.complete(tx, found.tenantId, client.requestId, found.o.id, input.providerPaymentId),
    );
  }

  /**
   * Issues the receipt for a paid order, once. Called from the checkout callback and the
   * webhook; whichever comes second finds the order paid and returns the same receipt.
   */
  private async complete(
    tx: Transaction,
    tenantId: string,
    requestId: string,
    orderId: string,
    providerPaymentId: string,
  ) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`order:${orderId}`}, 0))`);
    const [o] = await tx.select().from(ord).where(eq(ord.id, orderId));
    if (!o) throw notFound('Order');
    if (o.status === 'paid') {
      const [p] = await tx
        .select({ receiptNumber: schema.feePayments.receiptNumber })
        .from(schema.feePayments)
        .where(eq(schema.feePayments.id, o.paymentId!));
      return { status: 'paid' as const, receiptNumber: p?.receiptNumber ?? null, repeated: true };
    }
    const actor = new SystemAccess(
      tenantId,
      requestId,
      o.campusId,
      new Set(['fees.collect', 'fees.view']),
    );
    let discount = 0;
    if (o.discountRuleId && o.discount > 0) {
      discount = await this.discounts.applyInTx(
        tx,
        actor,
        o.studentId,
        o.campusId,
        o.discountRuleId,
      );
    }
    const receipt = await this.payments.recordInTx(
      tx,
      actor,
      {
        studentId: o.studentId,
        mode: 'online',
        amount: o.amount,
        reference: providerPaymentId,
        bankName: '',
        payerName: '',
        note: [
          `Paid online (${o.provider === 'mock' ? 'test gateway' : 'Razorpay'}) order ${o.providerOrderId}`,
          discount ? `advance payment discount ${discount / 100} applied` : '',
        ]
          .filter(Boolean)
          .join('; '),
        idempotencyKey: `gw:${o.provider}:${providerPaymentId}`,
      },
      { campusId: o.campusId },
    );
    await tx
      .update(ord)
      .set({
        status: 'paid',
        providerPaymentId,
        paymentId: receipt.id as string,
        paidAt: new Date(),
      })
      .where(eq(ord.id, o.id));
    await tx
      .update(rq)
      .set({ status: 'paid', paidAt: new Date() })
      .where(and(eq(rq.id, o.requestId), eq(rq.status, 'open')));
    await this.audit.record(tx, actor, {
      action: 'fees.online_payment_received',
      entity: 'fee_payment',
      entityId: receipt.id as string,
      campusId: o.campusId,
      diff: {
        provider: o.provider,
        order: o.providerOrderId,
        payment: providerPaymentId,
        amount: o.amount,
        discount,
        receiptNumber: receipt.receiptNumber as string,
      },
    });
    return {
      status: 'paid' as const,
      receiptNumber: receipt.receiptNumber as string,
      repeated: false,
    };
  }

  /* --------------------------------------- webhook --------------------------------------- */

  async webhook(
    gatewayId: string,
    rawBody: Buffer | undefined,
    signature: string,
    client: ClientInfo,
  ) {
    this.limiter.consume(`gateway-webhook:${gatewayId}`, 600, MINUTE);
    if (!rawBody?.length || !signature) throw new AppError('VALIDATION_FAILED', 'Bad webhook');
    const found = await withContext(
      this.handle.db,
      { requestId: client.requestId },
      (tx) =>
        tx.execute<{ tenant_id: string }>(
          sql`select tenant_id::text from app.payment_gateway_lookup(${gatewayId}::uuid)`,
        ),
      { readOnly: true },
    );
    const tenantId = found.rows[0]?.tenant_id;
    if (!tenantId) throw notFound('Gateway');
    const ctx = { tenantId, userId: null, requestId: client.requestId };
    const g = await withTenant(
      this.handle.db,
      ctx,
      async (tx) => (await tx.select().from(gw).where(eq(gw.id, gatewayId)))[0],
      { readOnly: true },
    );
    if (!g) throw notFound('Gateway');
    const adapter = adapterFor(g.provider);
    if (!adapter.checkWebhook(this.keys(g), rawBody, signature)) {
      this.logger.warn(`Bad webhook signature for gateway ${gatewayId}`);
      throw new AppError('FORBIDDEN', 'Bad signature');
    }
    let event: {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            amount?: number;
            status?: string;
            error_description?: string;
          };
        };
      };
    };
    try {
      event = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new AppError('VALIDATION_FAILED', 'Bad webhook');
    }
    const p = event.payload?.payment?.entity;
    if (!p?.id || !p.order_id) return { ok: true, handled: false };
    return withTenant(this.handle.db, ctx, async (tx) => {
      const [o] = await tx
        .select()
        .from(ord)
        .where(and(eq(ord.provider, g.provider), eq(ord.providerOrderId, p.order_id!)));
      if (!o) return { ok: true, handled: false };
      if (event.event === 'payment.captured' || event.event === 'order.paid') {
        if (p.amount !== o.amount) {
          this.logger.error(`Webhook amount ${p.amount} differs from order ${o.id} (${o.amount})`);
          return { ok: true, handled: false };
        }
        const r = await this.complete(tx, tenantId, client.requestId, o.id, p.id!);
        return { ok: true, handled: true, receiptNumber: r.receiptNumber };
      }
      if (event.event === 'payment.failed' && o.status === 'created') {
        await tx
          .update(ord)
          .set({
            status: 'failed',
            failureReason: (p.error_description ?? 'Payment failed').slice(0, 200),
          })
          .where(eq(ord.id, o.id));
        return { ok: true, handled: true };
      }
      return { ok: true, handled: false };
    });
  }

  /* -------------------------------------- settlements -------------------------------------- */

  /** The gateway paid money into the school's bank: in transit → bank, charges → expense. */
  settle(access: TenantAccess, input: SettlementInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      if (!access.has('fees.configure', input.campusId))
        throw new AppError('FORBIDDEN', 'You cannot record settlements for this campus');
      const c = await this.campusOf(tx, input.campusId);
      if (input.settledOn > todayIn(c.tz))
        throw new AppError('VALIDATION_FAILED', 'The date cannot be in the future', {
          fields: { settledOn: 'Today or earlier' },
        });
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`settle:${input.campusId}`}, 0))`,
      );
      const [bal] = (
        await tx.execute(sql`
          select coalesce(sum(e.debit - e.credit), 0)::bigint as balance
          from ledger_entries e
          join ledger_journals j on j.tenant_id = e.tenant_id and j.id = e.journal_id
          join ledger_accounts a on a.tenant_id = e.tenant_id and a.id = e.account_id
          where a.system_key = 'gateway' and j.campus_id = ${input.campusId}`)
      ).rows as Array<{ balance: string }>;
      const inTransit = Number(bal?.balance ?? 0);
      if (input.gross > inTransit)
        throw new AppError(
          'VALIDATION_FAILED',
          'More than the online payments still in transit to the bank',
          { fields: { gross: `At most ${inTransit} paise` } },
        );
      const books = await ensureFeeBooks(tx, access.tenantId);
      const id = newId();
      const [journalId] = await postJournals(
        tx,
        { tenantId: access.tenantId, userId: access.userId },
        [
          {
            campusId: input.campusId,
            postedOn: input.settledOn,
            sourceType: 'gateway_settlement',
            sourceId: id,
            memo: `Gateway settlement ${input.reference}`,
            entries: [
              { accountId: books.accounts.bank, debit: input.gross - input.charges },
              { accountId: books.accounts.gateway_charges, debit: input.charges },
              { accountId: books.accounts.gateway, credit: input.gross },
            ],
          },
        ],
      );
      try {
        await tx.insert(schema.gatewaySettlements).values({
          id,
          tenantId: access.tenantId,
          campusId: input.campusId,
          settledOn: input.settledOn,
          gross: input.gross,
          charges: input.charges,
          reference: input.reference,
          note: input.note,
          journalId: journalId!,
          createdBy: access.userId,
        });
      } catch (err) {
        if (
          /gateway_settlements_reference_uq/.test(String((err as { cause?: unknown }).cause ?? err))
        )
          throw new AppError('CONFLICT', 'This settlement reference is already recorded', {
            fields: { reference: 'Already recorded' },
          });
        throw err;
      }
      await this.audit.record(tx, access, {
        action: 'fees.gateway_settled',
        entity: 'gateway_settlement',
        entityId: id,
        campusId: input.campusId,
        diff: { ...input },
      });
      return { id, inTransit: inTransit - input.gross };
    });
  }
}
