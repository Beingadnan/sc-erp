import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { AppError } from '@school-erp/shared';

/**
 * Payment gateway adapters. Only fixed, known hosts are called (no URLs from input), with a
 * timeout. Razorpay is called over its REST API with Basic auth — no SDK.
 */

export interface GatewayKeys {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

export interface CapturedPayment {
  providerPaymentId: string;
  providerOrderId: string;
  amount: number;
  /** captured | authorized | failed | … as the gateway reports it */
  status: string;
}

export interface GatewayAdapter {
  readonly provider: 'razorpay' | 'mock';
  createOrder(
    keys: GatewayKeys,
    o: { amount: number; receipt: string; notes: Record<string, string> },
  ): Promise<{ providerOrderId: string }>;
  /** The checkout callback's signature: HMAC-SHA256(order_id|payment_id, key secret). */
  checkSignature(keys: GatewayKeys, orderId: string, paymentId: string, signature: string): boolean;
  /** Asks the gateway what really happened, so a forged callback cannot issue a receipt. */
  fetchPayment(keys: GatewayKeys, paymentId: string): Promise<CapturedPayment>;
  checkWebhook(keys: GatewayKeys, rawBody: Buffer, signature: string): boolean;
}

const hmacHex = (secret: string, data: string | Buffer) =>
  createHmac('sha256', secret).update(data).digest('hex');

/** Constant-time comparison of two hex strings. */
export const sameHex = (a: string, b: string) => {
  if (!/^[0-9a-f]+$/i.test(a) || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
};

const RAZORPAY = 'https://api.razorpay.com/v1';

const unavailable = (detail: string) =>
  new AppError('SERVICE_UNAVAILABLE', `The payment gateway did not respond: ${detail}`);

async function razorpayCall<T>(keys: GatewayKeys, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${RAZORPAY}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64')}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    throw unavailable(err instanceof Error ? err.name : 'network error');
  }
  if (res.status === 401) {
    throw new AppError('CONFLICT', 'Razorpay refused the keys; check Settings → Online payments');
  }
  if (!res.ok) throw unavailable(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export const razorpay: GatewayAdapter = {
  provider: 'razorpay',
  async createOrder(keys, o) {
    const r = await razorpayCall<{ id: string }>(keys, '/orders', {
      amount: o.amount,
      currency: 'INR',
      receipt: o.receipt.slice(0, 40),
      notes: o.notes,
    });
    return { providerOrderId: r.id };
  },
  checkSignature(keys, orderId, paymentId, signature) {
    return sameHex(hmacHex(keys.keySecret, `${orderId}|${paymentId}`), signature);
  },
  async fetchPayment(keys, paymentId) {
    if (!/^pay_[A-Za-z0-9]{6,40}$/.test(paymentId))
      throw new AppError('VALIDATION_FAILED', 'Unknown payment');
    const p = await razorpayCall<{ id: string; order_id: string; amount: number; status: string }>(
      keys,
      `/payments/${paymentId}`,
    );
    return {
      providerPaymentId: p.id,
      providerOrderId: p.order_id,
      amount: p.amount,
      status: p.status,
    };
  },
  checkWebhook(keys, rawBody, signature) {
    if (!keys.webhookSecret) return false;
    return sameHex(hmacHex(keys.webhookSecret, rawBody), signature);
  },
};

/**
 * A stand-in gateway for development and tests: orders and payments are made up locally and
 * signed with the gateway's own secret, exactly like Razorpay's checkout signature. Refused in
 * production by the service.
 */
export const mockGateway: GatewayAdapter & {
  pay(keys: GatewayKeys, orderId: string): { providerPaymentId: string; signature: string };
} = {
  provider: 'mock',
  async createOrder() {
    return { providerOrderId: `order_mock${randomBytes(8).toString('hex')}` };
  },
  checkSignature(keys, orderId, paymentId, signature) {
    return sameHex(hmacHex(keys.keySecret, `${orderId}|${paymentId}`), signature);
  },
  async fetchPayment(_keys, paymentId) {
    // The mock trusts the signature check; amount and order are checked against our row.
    return { providerPaymentId: paymentId, providerOrderId: '', amount: -1, status: 'captured' };
  },
  checkWebhook(keys, rawBody, signature) {
    return !!keys.webhookSecret && sameHex(hmacHex(keys.webhookSecret, rawBody), signature);
  },
  pay(keys, orderId) {
    const providerPaymentId = `pay_mock${randomBytes(8).toString('hex')}`;
    return {
      providerPaymentId,
      signature: hmacHex(keys.keySecret, `${orderId}|${providerPaymentId}`),
    };
  },
};

export const adapterFor = (provider: string): GatewayAdapter =>
  provider === 'razorpay' ? razorpay : mockGateway;
