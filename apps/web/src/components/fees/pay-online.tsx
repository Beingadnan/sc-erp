'use client';

import { useState } from 'react';
import { ApiError, post } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { inr } from '@/components/fees/money';
import { Alert, Button, Modal } from '@/components/ui';

interface Options {
  available: boolean;
  provider?: 'razorpay' | 'mock';
  link?: { amount: number };
  all?: {
    amount: number;
    outstanding: number;
    discount: number;
    discountName: string | null;
    installments: number;
  } | null;
}
interface Order {
  orderId: string;
  provider: 'razorpay' | 'mock';
  keyId: string | null;
  providerOrderId: string;
  amount: number;
  discount: number;
  currency: 'INR';
  name: string;
  description: string;
}
interface Verified {
  status: 'paid' | 'processing';
  receiptNumber: string | null;
}
interface RazorpayResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}
declare global {
  interface Window {
    Razorpay?: new (o: Record<string, unknown>) => { open: () => void };
  }
}

const CHECKOUT_JS = 'https://checkout.razorpay.com/v1/checkout.js';

/** Loads Razorpay's checkout script once (from Razorpay's own host only). */
const loadCheckout = () =>
  new Promise<void>((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const s = document.createElement('script');
    s.src = CHECKOUT_JS;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load the payment window'));
    document.head.appendChild(s);
  });

/**
 * "Pay online" on a payment link: the amount on the link, or everything due with any
 * advance-payment discount. The receipt is issued by the server after it verifies the payment.
 */
export function PayOnline({ token, onPaid }: { token: string; onPaid: () => void }) {
  const opts = useApi<Options>(`/public/pay/${token}/online`);
  const act = useAction();
  const [done, setDone] = useState<Verified | null>(null);
  const [testOrder, setTestOrder] = useState<Order | null>(null);
  const o = opts.data;
  if (!o?.available || !o.link) return null;

  const verify = async (orderId: string, r: RazorpayResponse) => {
    const res = await act.run(() =>
      post<Verified>(`/public/pay/${token}/online/verify`, {
        orderId,
        providerOrderId: r.razorpay_order_id,
        providerPaymentId: r.razorpay_payment_id,
        signature: r.razorpay_signature,
      }),
    );
    if (res) {
      setDone(res);
      onPaid();
    }
  };

  const start = async (option: 'link' | 'all') => {
    const order = await act.run(() =>
      post<Order>(`/public/pay/${token}/online/orders`, { option }),
    );
    if (!order) return;
    if (order.provider === 'mock') {
      setTestOrder(order);
      return;
    }
    try {
      await loadCheckout();
    } catch (e) {
      act.setError(new ApiError(0, { code: 'NETWORK', message: (e as Error).message }));
      return;
    }
    const rzp = new window.Razorpay!({
      key: order.keyId,
      order_id: order.providerOrderId,
      amount: order.amount,
      currency: order.currency,
      name: order.name,
      description: order.description,
      handler: (r: RazorpayResponse) => void verify(order.orderId, r),
      theme: { color: '#1d4ed8' },
    });
    rzp.open();
  };

  if (done) {
    return (
      <Alert tone="success">
        {done.status === 'paid'
          ? `Payment received. Receipt ${done.receiptNumber}. Thank you!`
          : 'Payment received by the bank. The receipt will appear here in a few minutes.'}
      </Alert>
    );
  }

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm">
      <h2 className="font-semibold">Pay online</h2>
      <p className="mt-1 text-sm text-slate-600">
        UPI, debit or credit card, or net banking. You get the receipt at once.
      </p>
      <div className="mt-4 flex flex-col gap-3">
        <Button loading={act.pending} onClick={() => void start('link')}>
          Pay {inr(o.link.amount)} now
        </Button>
        {o.all && o.all.amount !== o.link.amount && (
          <div className="rounded-lg border border-slate-200 p-3">
            <p className="text-sm">
              Or pay all fees of the year: <strong>{inr(o.all.amount)}</strong>
              {o.all.discount > 0 && (
                <>
                  {' '}
                  instead of {inr(o.all.outstanding)} —{' '}
                  <span className="font-semibold text-green-700">save {inr(o.all.discount)}</span> (
                  {o.all.discountName})
                </>
              )}
            </p>
            <Button
              className="mt-2"
              variant="secondary"
              loading={act.pending}
              onClick={() => void start('all')}
            >
              Pay {inr(o.all.amount)}
            </Button>
          </div>
        )}
        {act.error && <Alert>{act.error.message}</Alert>}
      </div>
      {testOrder && (
        <Modal
          open
          onClose={() => setTestOrder(null)}
          title="Test payment"
          description="This school uses the test gateway: no real money moves."
          footer={
            <>
              <Button variant="ghost" onClick={() => setTestOrder(null)}>
                Cancel payment
              </Button>
              <Button
                loading={act.pending}
                onClick={async () => {
                  const p = await act.run(() =>
                    post<{ providerPaymentId: string; signature: string; providerOrderId: string }>(
                      `/public/pay/${token}/online/orders/${testOrder.orderId}/test-pay`,
                    ),
                  );
                  if (!p) return;
                  const id = testOrder.orderId;
                  setTestOrder(null);
                  await verify(id, {
                    razorpay_order_id: p.providerOrderId,
                    razorpay_payment_id: p.providerPaymentId,
                    razorpay_signature: p.signature,
                  });
                }}
              >
                Pay {inr(testOrder.amount)}
              </Button>
            </>
          }
        />
      )}
    </section>
  );
}
