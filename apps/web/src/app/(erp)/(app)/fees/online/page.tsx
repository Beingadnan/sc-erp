'use client';

import { useEffect, useState } from 'react';
import { patch, post, put } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { RupeeField, inr } from '@/components/fees/money';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  SelectField,
  Skeleton,
  Table,
  Td,
  toast,
} from '@/components/ui';

interface GatewayView {
  serverReady: boolean;
  mockAllowed: boolean;
  gateway: {
    id: string;
    provider: 'razorpay' | 'mock';
    keyId: string;
    hasKeySecret: boolean;
    hasWebhookSecret: boolean;
    enabled: boolean;
    webhookUrl: string;
  } | null;
}
interface Rule {
  id: string;
  name: string;
  minInstallments: number;
  percentBp: number;
  maxDiscount: number | null;
  feeHeadId: string | null;
  feeHeadName: string | null;
  active: boolean;
}
interface OnlineReport {
  from: string;
  to: string;
  total: number;
  inTransit: number;
  orders: Array<{
    createdAt: string;
    paidAt: string | null;
    status: 'created' | 'paid' | 'failed';
    provider: string;
    orderId: string;
    paymentId: string;
    amount: number;
    discount: number;
    failureReason: string;
    student: string;
    receiptNumber: string | null;
  }>;
  settlements: Array<{
    settledOn: string;
    gross: number;
    charges: number;
    reference: string;
    recordedBy: string | null;
  }>;
}
interface FeeHead {
  id: string;
  name: string;
  category: string;
}

const STATUS_TONE = { created: 'neutral', paid: 'green', failed: 'red' } as const;
const STATUS_LABEL = { created: 'Started', paid: 'Paid', failed: 'Failed' } as const;
const today = () => new Date().toISOString().slice(0, 10);

function GatewayCard({ campusId, editable }: { campusId: string; editable: boolean }) {
  const res = useApi<GatewayView>(`/fees/gateway?campusId=${campusId}`);
  const save = useAction();
  const g = res.data?.gateway ?? null;
  const [form, setForm] = useState({
    provider: 'razorpay' as 'razorpay' | 'mock',
    keyId: '',
    keySecret: '',
    webhookSecret: '',
    enabled: false,
  });
  useEffect(() => {
    if (!res.data) return;
    setForm({
      provider: g?.provider ?? 'razorpay',
      keyId: g?.provider === 'razorpay' ? g.keyId : '',
      keySecret: '',
      webhookSecret: '',
      enabled: g?.enabled ?? false,
    });
  }, [res.data]);
  const err = save.error?.fields ?? {};
  if (!res.data)
    return (
      <Card title="Payment gateway">
        <Skeleton rows={4} />
      </Card>
    );
  return (
    <Card
      title="Payment gateway"
      description="Parents pay by UPI, card or net banking on the payment link, and the receipt is issued at once — no screenshot to check."
    >
      {!res.data.serverReady && (
        <Alert tone="info">
          Online payments are not set up on this server yet (PAYMENT_SECRETS_KEY is missing). Ask
          your administrator.
        </Alert>
      )}
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await save.run(() => put<GatewayView>('/fees/gateway', { campusId, ...form }));
          if (r) {
            res.setData(r);
            toast.success('Payment gateway saved');
          }
        }}
      >
        <fieldset disabled={!editable || !res.data.serverReady} className="contents">
          <SelectField
            label="Gateway"
            value={form.provider}
            onChange={(e) =>
              setForm((f) => ({ ...f, provider: e.target.value as 'razorpay' | 'mock' }))
            }
            className="sm:col-span-2"
          >
            <option value="razorpay">Razorpay</option>
            {res.data.mockAllowed && <option value="mock">Test gateway (no real money)</option>}
          </SelectField>
          {form.provider === 'razorpay' && (
            <>
              <Field
                label="Key Id"
                placeholder="rzp_live_…"
                value={form.keyId}
                onChange={(e) => setForm((f) => ({ ...f, keyId: e.target.value.trim() }))}
                error={err.keyId}
                hint="Razorpay Dashboard → Account & Settings → API Keys"
                className="sm:col-span-2"
              />
              <Field
                label="Key Secret"
                type="password"
                autoComplete="off"
                value={form.keySecret}
                onChange={(e) => setForm((f) => ({ ...f, keySecret: e.target.value }))}
                error={err.keySecret}
                placeholder={g?.hasKeySecret ? 'Saved — leave blank to keep' : ''}
              />
              <Field
                label="Webhook secret"
                type="password"
                autoComplete="off"
                value={form.webhookSecret}
                onChange={(e) => setForm((f) => ({ ...f, webhookSecret: e.target.value }))}
                error={err.webhookSecret}
                placeholder={g?.hasWebhookSecret ? 'Saved — leave blank to keep' : ''}
              />
            </>
          )}
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
            />
            Let parents pay online from payment links
          </label>
        </fieldset>
        {g && g.provider === 'razorpay' && (
          <div className="rounded-lg bg-slate-50 p-3 text-sm sm:col-span-2">
            <p className="font-semibold text-slate-800">Webhook address</p>
            <p className="mt-1 text-slate-600">
              In Razorpay → Webhooks, add this address with the events{' '}
              <span className="font-mono text-xs">payment.captured</span> and{' '}
              <span className="font-mono text-xs">payment.failed</span>, and the same secret as
              above. It records a payment even when the parent closes the page early.
            </p>
            <p className="mt-2 font-mono text-xs break-all text-slate-800">{g.webhookUrl}</p>
          </div>
        )}
        <div className="flex flex-col gap-3 sm:col-span-2">
          {save.error && <Alert>{save.error.message}</Alert>}
          {!editable && (
            <Alert tone="info">Only school administrators and accountants can change this.</Alert>
          )}
          {editable && res.data.serverReady && (
            <div>
              <Button type="submit" loading={save.pending}>
                Save gateway
              </Button>
            </div>
          )}
        </div>
      </form>
    </Card>
  );
}

function RuleModal({
  campusId,
  rule,
  heads,
  onClose,
  onSaved,
}: {
  campusId: string;
  rule: Rule | null;
  heads: FeeHead[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const save = useAction();
  const [name, setName] = useState(rule?.name ?? '');
  const [min, setMin] = useState(String(rule?.minInstallments ?? 2));
  const [percent, setPercent] = useState(rule ? String(rule.percentBp / 100) : '5');
  const [cap, setCap] = useState<number | null>(rule?.maxDiscount ?? null);
  const [headId, setHeadId] = useState(rule?.feeHeadId ?? '');
  const [active, setActive] = useState(rule?.active ?? true);
  const err = save.error?.fields ?? {};
  const percentBp = Math.round(Number(percent) * 100);
  return (
    <Modal
      open
      onClose={onClose}
      title={rule ? 'Edit discount rule' : 'New discount rule'}
      description="Applies when instalments that are not yet due are paid together, in full."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.pending}
            onClick={async () => {
              const body = {
                name,
                minInstallments: Number(min),
                percentBp,
                maxDiscount: cap,
                feeHeadId: headId || null,
                active,
              };
              const r = await save.run(() =>
                rule
                  ? patch(`/fees/discount-rules/${rule.id}`, body)
                  : post('/fees/discount-rules', { campusId, ...body }),
              );
              if (r) onSaved();
            }}
          >
            Save rule
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Pay the whole year, 5% off tuition"
          error={err.name}
          className="sm:col-span-2"
        />
        <Field
          label="Instalments paid together (at least)"
          type="number"
          min={2}
          max={24}
          value={min}
          onChange={(e) => setMin(e.target.value)}
          error={err.minInstallments}
        />
        <Field
          label="Discount %"
          type="number"
          min={0.01}
          max={50}
          step={0.01}
          value={percent}
          onChange={(e) => setPercent(e.target.value)}
          error={err.percentBp}
          hint="Up to 50%"
        />
        <RupeeField
          label="Most discount per payment (₹)"
          value={cap}
          onChange={setCap}
          error={err.maxDiscount}
          hint="Leave blank for no limit"
        />
        <SelectField label="Fee head" value={headId} onChange={(e) => setHeadId(e.target.value)}>
          <option value="">All fee heads (not late fees)</option>
          {heads
            .filter((h) => h.category !== 'late_fee')
            .map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
        </SelectField>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Active
        </label>
        {save.error && !Object.keys(err).length && (
          <Alert className="sm:col-span-2">{save.error.message}</Alert>
        )}
      </div>
    </Modal>
  );
}

function RulesCard({ campusId, editable }: { campusId: string; editable: boolean }) {
  const res = useApi<Rule[]>(`/fees/discount-rules?campusId=${campusId}`);
  const heads = useApi<FeeHead[]>('/fees/heads');
  const [editing, setEditing] = useState<Rule | 'new' | null>(null);
  return (
    <Card
      title="Advance-payment discounts"
      description="For example: pay three quarters together and get 5% off. Applied online when a parent pays everything, and at the counter with one click."
      actions={
        editable && (
          <Button size="sm" variant="secondary" onClick={() => setEditing('new')}>
            Add rule
          </Button>
        )
      }
    >
      {res.error && <Alert>{res.error.message}</Alert>}
      {!res.data ? (
        <Skeleton rows={2} />
      ) : !res.data.length ? (
        <EmptyState title="No discount rules" description="Parents pay the full amount." />
      ) : (
        <Table head={['Rule', 'When', 'Discount', 'Status', '']}>
          {res.data.map((r) => (
            <tr key={r.id}>
              <Td className="font-medium">{r.name}</Td>
              <Td>
                {r.minInstallments}+ instalments{r.feeHeadName ? ` of ${r.feeHeadName}` : ''}
              </Td>
              <Td>
                {r.percentBp / 100}%{r.maxDiscount ? `, at most ${inr(r.maxDiscount)}` : ''}
              </Td>
              <Td>
                <Badge tone={r.active ? 'green' : 'neutral'}>{r.active ? 'Active' : 'Off'}</Badge>
              </Td>
              <Td className="text-right">
                {editable && (
                  <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
                    Edit
                  </Button>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {editing && (
        <RuleModal
          campusId={campusId}
          rule={editing === 'new' ? null : editing}
          heads={heads.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void res.reload();
            toast.success('Discount rule saved');
          }}
        />
      )}
    </Card>
  );
}

function SettlementModal({
  campusId,
  inTransit,
  onClose,
  onSaved,
}: {
  campusId: string;
  inTransit: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const save = useAction();
  const [settledOn, setSettledOn] = useState(today());
  const [gross, setGross] = useState<number | null>(null);
  const [charges, setCharges] = useState<number | null>(0);
  const [reference, setReference] = useState('');
  const err = save.error?.fields ?? {};
  return (
    <Modal
      open
      onClose={onClose}
      title="Record a settlement"
      description={`Money the gateway paid into the school bank. Still in transit: ${inr(inTransit)}.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.pending}
            disabled={gross === null || charges === null}
            onClick={async () => {
              const r = await save.run(() =>
                post('/fees/gateway/settlements', {
                  campusId,
                  settledOn,
                  gross,
                  charges,
                  reference,
                }),
              );
              if (r) onSaved();
            }}
          >
            Record settlement
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Settled on"
          type="date"
          value={settledOn}
          onChange={(e) => setSettledOn(e.target.value)}
          error={err.settledOn}
        />
        <Field
          label="Settlement id / UTR"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          error={err.reference}
          placeholder="setl_…"
        />
        <RupeeField
          label="Amount settled (before charges)"
          value={gross}
          onChange={setGross}
          error={err.gross}
        />
        <RupeeField
          label="Gateway charges and GST"
          value={charges}
          onChange={setCharges}
          error={err.charges}
        />
        {gross !== null && charges !== null && (
          <p className="text-sm text-slate-600 sm:col-span-2">
            Reaches the bank: <strong>{inr(Math.max(gross - charges, 0))}</strong>
          </p>
        )}
        {save.error && !Object.keys(err).length && (
          <Alert className="sm:col-span-2">{save.error.message}</Alert>
        )}
      </div>
    </Modal>
  );
}

function PaymentsCard({ campusId, canSettle }: { campusId: string; canSettle: boolean }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const q = new URLSearchParams({ campusId });
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  const res = useApi<OnlineReport>(`/fees/reports/online?${q}`);
  const [settling, setSettling] = useState(false);
  const d = res.data;
  useEffect(() => {
    if (!d) return;
    if (!from) setFrom(d.from);
    if (!to) setTo(d.to);
  }, [d?.from, d?.to]);
  return (
    <Card
      title="Online payments"
      description="Every checkout started from a payment link. Paid ones have a receipt."
      actions={
        canSettle &&
        d && (
          <Button size="sm" variant="secondary" onClick={() => setSettling(true)}>
            Record settlement
          </Button>
        )
      }
    >
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field
          label="From"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="w-40"
        />
        <Field
          label="To"
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="w-40"
        />
        {d && (
          <a
            className="text-sm text-brand-700 hover:underline"
            href={`/api/v1/fees/reports/online?${q}&format=xlsx`}
          >
            Download Excel
          </a>
        )}
      </div>
      {res.error && <Alert>{res.error.message}</Alert>}
      {!d ? (
        <Skeleton rows={4} />
      ) : (
        <>
          <dl className="mb-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-slate-50 p-3">
              <dt className="text-xs text-slate-500">Paid online in this period</dt>
              <dd className="text-lg font-semibold">{inr(d.total)}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <dt className="text-xs text-slate-500">In transit to the bank (all time)</dt>
              <dd className="text-lg font-semibold">{inr(d.inTransit)}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <dt className="text-xs text-slate-500">Last settlement</dt>
              <dd className="text-lg font-semibold">
                {d.settlements[0]
                  ? `${inr(d.settlements[0].gross - d.settlements[0].charges)} on ${formatDate(d.settlements[0].settledOn)}`
                  : '—'}
              </dd>
            </div>
          </dl>
          {!d.orders.length ? (
            <EmptyState title="No online payments in this period" />
          ) : (
            <Table head={['When', 'Student', 'Amount', 'Status', 'Receipt', 'Gateway payment']}>
              {d.orders.map((o) => (
                <tr key={o.orderId}>
                  <Td className="whitespace-nowrap">
                    {formatDate((o.paidAt ?? o.createdAt).slice(0, 10))}
                  </Td>
                  <Td>{o.student}</Td>
                  <Td className="whitespace-nowrap">
                    {inr(o.amount)}
                    {o.discount > 0 && (
                      <span className="block text-xs text-slate-500">
                        after {inr(o.discount)} off
                      </span>
                    )}
                  </Td>
                  <Td>
                    <Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Badge>
                    {o.failureReason && (
                      <span className="block text-xs text-slate-500">{o.failureReason}</span>
                    )}
                  </Td>
                  <Td className="whitespace-nowrap">{o.receiptNumber ?? '—'}</Td>
                  <Td className="font-mono text-xs">{o.paymentId || o.orderId}</Td>
                </tr>
              ))}
            </Table>
          )}
          {d.settlements.length > 0 && (
            <div className="mt-6">
              <h3 className="mb-2 text-sm font-semibold">Settlements to the bank</h3>
              <Table head={['Date', 'Reference', 'Settled', 'Charges', 'To bank', 'Recorded by']}>
                {d.settlements.map((s) => (
                  <tr key={s.reference}>
                    <Td>{formatDate(s.settledOn)}</Td>
                    <Td className="font-mono text-xs">{s.reference}</Td>
                    <Td>{inr(s.gross)}</Td>
                    <Td>{inr(s.charges)}</Td>
                    <Td className="font-medium">{inr(s.gross - s.charges)}</Td>
                    <Td>{s.recordedBy ?? '—'}</Td>
                  </tr>
                ))}
              </Table>
            </div>
          )}
        </>
      )}
      {settling && d && (
        <SettlementModal
          campusId={campusId}
          inTransit={d.inTransit}
          onClose={() => setSettling(false)}
          onSaved={() => {
            setSettling(false);
            void res.reload();
            toast.success('Settlement recorded');
          }}
        />
      )}
    </Card>
  );
}

export default function OnlinePaymentsPage() {
  const { campus, picker } = useCampus();
  const { can } = useSession();
  const setup = !!campus && (can('fees.configure', campus.id) || can('settings.manage', campus.id));
  return (
    <>
      <PageHeader
        title="Online payments"
        description="Parents pay fees online from the payment link; receipts are issued automatically."
        actions={picker}
      />
      {!campus ? (
        <Skeleton rows={6} />
      ) : (
        <div className="flex flex-col gap-6">
          <PaymentsCard campusId={campus.id} canSettle={can('fees.configure', campus.id)} />
          <div className="grid gap-6 lg:grid-cols-2">
            {setup && <GatewayCard campusId={campus.id} editable={setup} />}
            <RulesCard campusId={campus.id} editable={can('fees.configure', campus.id)} />
          </div>
        </div>
      )}
    </>
  );
}
