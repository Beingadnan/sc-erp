'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { del, post, put } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { localToday } from '@/components/attendance/status';
import { RupeeField, inr } from '@/components/fees/money';
import {
  RUN_STATUS_LABEL,
  RUN_STATUS_TONE,
  lineKey,
  monthLabel,
} from '@/components/payroll/labels';
import type { RunStatus, SalaryLine } from '@/components/payroll/labels';
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  buttonStyles,
  Card,
  Field,
  Modal,
  PageHeader,
  SelectField,
  Skeleton,
  Table,
  Td,
  confirmAction,
  toast,
} from '@/components/ui';

interface Slip {
  id: string;
  membershipId: string;
  name: string;
  designation: string | null;
  workingDays: number;
  lopDays: number;
  overtimeDays: number;
  gross: number;
  deductions: number;
  net: number;
  employerCost: number;
  adjustments: SalaryLine[];
  notes: string[];
}

interface RunDetail {
  run: {
    id: string;
    campusId: string;
    month: string;
    status: RunStatus;
    gross: number;
    deductions: number;
    net: number;
    employerCost: number;
    paidOn: string | null;
    payMode: string | null;
    payReference: string | null;
  };
  slips: Slip[];
  canManage: boolean;
  canApprove: boolean;
}

const MODE_LABEL: Record<string, string> = {
  bank_transfer: 'Bank transfer',
  cash: 'Cash',
  cheque: 'Cheque',
};

/** One month's payroll: check the slips, add arrears, approve, pay and download the bank sheet. */
export default function PayrollRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const d = useApi<RunDetail>(`/payroll/runs/${id}`);
  const act = useAction();
  const [editing, setEditing] = useState<Slip | null>(null);
  const [paying, setPaying] = useState(false);

  if (d.error) return <Alert>{d.error.message}</Alert>;
  if (!d.data) return <Skeleton rows={6} />;
  const { run, slips } = d.data;
  const draft = run.status === 'draft';

  return (
    <>
      <PageHeader
        title={`Payroll for ${monthLabel(run.month)}`}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={RUN_STATUS_TONE[run.status]}>{RUN_STATUS_LABEL[run.status]}</Badge>
            {run.paidOn && (
              <span>
                Paid on {run.paidOn} by {MODE_LABEL[run.payMode ?? ''] ?? run.payMode}
                {run.payReference ? `, ref. ${run.payReference}` : ''}
              </span>
            )}
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink variant="secondary" href="/payroll">
              All payrolls
            </ButtonLink>
            {!draft && d.data.canManage && (
              <>
                <a
                  className={buttonStyles('secondary')}
                  href={`/api/v1/payroll/runs/${run.id}/bank-sheet?format=xlsx`}
                >
                  Bank sheet (Excel)
                </a>
                <a
                  className={buttonStyles('secondary')}
                  href={`/api/v1/payroll/runs/${run.id}/bank-sheet?format=csv`}
                >
                  CSV
                </a>
              </>
            )}
            {draft && d.data.canManage && (
              <Button
                variant="danger"
                loading={act.pending}
                onClick={async () => {
                  if (
                    !(await confirmAction({
                      title: 'Delete this draft payroll?',
                      message: 'Its payslips and any arrears you added are removed.',
                      confirmLabel: 'Delete draft',
                    }))
                  )
                    return;
                  if (await act.run(() => del(`/payroll/runs/${run.id}`))) {
                    toast.success('Draft deleted');
                    router.push('/payroll');
                  }
                }}
              >
                Delete draft
              </Button>
            )}
            {draft && d.data.canApprove && (
              <Button
                loading={act.pending}
                onClick={async () => {
                  if (
                    !(await confirmAction({
                      title: `Approve ${monthLabel(run.month)} payroll?`,
                      message: `Net pay ${inr(run.net)} for ${slips.length} staff is entered in the accounts as salaries payable. Payslips then become final and staff can see them.`,
                      confirmLabel: 'Approve',
                      tone: 'primary',
                    }))
                  )
                    return;
                  if (await act.run(() => post(`/payroll/runs/${run.id}/approve`, {}))) {
                    toast.success('Payroll approved');
                    await d.reload();
                  }
                }}
              >
                Approve
              </Button>
            )}
            {run.status === 'approved' && d.data.canManage && (
              <Button onClick={() => setPaying(true)}>Record payment</Button>
            )}
          </div>
        }
      />
      {act.error && <Alert className="mb-4">{act.error.message}</Alert>}
      {draft && d.data.canManage && !d.data.canApprove && (
        <Alert tone="info" className="mb-4">
          Someone with payroll approval (not the person who prepared it) approves this payroll.
        </Alert>
      )}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(
          [
            ['Gross pay', run.gross],
            ['Deductions', run.deductions],
            ['Net pay', run.net],
            ['Employer PF/ESI', run.employerCost],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-600">{k}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums sm:text-2xl">{inr(v)}</p>
          </div>
        ))}
      </div>
      <Card flush>
        <Table
          head={['Staff', 'Days', 'Loss of pay', 'Overtime', 'Gross', 'Deductions', 'Net', '']}
        >
          {slips.map((s) => (
            <tr key={s.id}>
              <Td>
                <p className="font-medium">{s.name}</p>
                <p className="text-xs text-slate-500">{s.designation ?? ''}</p>
                {s.notes.map((n) => (
                  <p key={n} className="text-xs text-[#bc4b09]">
                    {n}
                  </p>
                ))}
              </Td>
              <Td className="tabular-nums">{s.workingDays}</Td>
              <Td className="tabular-nums">{s.lopDays || '—'}</Td>
              <Td className="tabular-nums">{s.overtimeDays || '—'}</Td>
              <Td className="tabular-nums">{inr(s.gross)}</Td>
              <Td className="tabular-nums">{inr(s.deductions)}</Td>
              <Td className="font-medium tabular-nums">{inr(s.net)}</Td>
              <Td className="whitespace-nowrap text-right">
                <a
                  className="text-sm text-brand-700 hover:underline"
                  href={`/api/v1/payroll/slips/${s.id}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Payslip
                </a>
                {draft && d.data!.canManage && (
                  <button
                    type="button"
                    className="ml-3 text-sm text-brand-700 hover:underline"
                    onClick={() => setEditing(s)}
                  >
                    Arrears / deductions
                    {s.adjustments.length ? ` (${s.adjustments.length})` : ''}
                  </button>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
      {!slips.length && (
        <p className="mt-3 text-sm text-slate-600">
          No one has a salary for this month. Add salary structures on{' '}
          <Link className="underline" href="/payroll/staff">
            Salaries &amp; bank details
          </Link>
          .
        </p>
      )}
      {editing && (
        <AdjustModal
          slip={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await d.reload();
          }}
        />
      )}
      {paying && (
        <PayModal
          runId={run.id}
          net={run.net}
          onClose={() => setPaying(false)}
          onSaved={async () => {
            setPaying(false);
            await d.reload();
          }}
        />
      )}
    </>
  );
}

function AdjustModal({
  slip,
  onClose,
  onSaved,
}: {
  slip: Slip;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [lines, setLines] = useState<SalaryLine[]>(slip.adjustments);
  const act = useAction();
  const valid = lines.every((l) => l.label.trim().length >= 2 && l.amount > 0);
  return (
    <Modal
      open
      size="lg"
      title={`Arrears and one-off deductions: ${slip.name}`}
      description="For this month only, e.g. a raise from the middle of last month, a bonus, or an advance recovered."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            disabled={!valid}
            onClick={async () => {
              const used = new Set<string>();
              const payload = lines.map((l) => {
                let key = lineKey(`x ${l.label}`);
                while (used.has(key)) key = `${key.slice(0, 22)}_${used.size}`;
                used.add(key);
                return { ...l, key, label: l.label.trim() };
              });
              const r = await act.run(() =>
                put<{ net: number }>(`/payroll/slips/${slip.id}/adjustments`, {
                  adjustments: payload,
                }),
              );
              if (r) {
                toast.success(`Saved. Net pay is now ${inr((r as { net: number }).net)}`);
                await onSaved();
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {lines.map((l, i) => (
          <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_9rem_9rem_auto]">
            <Field
              label="What"
              value={l.label}
              maxLength={40}
              onChange={(e) =>
                setLines(lines.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))
              }
            />
            <SelectField
              label="Type"
              value={l.kind}
              onChange={(e) =>
                setLines(
                  lines.map((x, j) =>
                    j === i ? { ...x, kind: e.target.value as SalaryLine['kind'] } : x,
                  ),
                )
              }
            >
              <option value="earning">Add to pay</option>
              <option value="deduction">Deduct</option>
            </SelectField>
            <RupeeField
              label="Amount"
              value={l.amount || null}
              onChange={(amount) =>
                setLines(lines.map((x, j) => (j === i ? { ...x, amount: amount ?? 0 } : x)))
              }
            />
            <Button variant="ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
              Remove
            </Button>
          </div>
        ))}
        {lines.length < 10 && (
          <div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                setLines([...lines, { key: '', label: 'Arrears', kind: 'earning', amount: 0 }])
              }
            >
              Add a line
            </Button>
          </div>
        )}
        {act.error && <Alert>{act.error.message}</Alert>}
      </div>
    </Modal>
  );
}

function PayModal({
  runId,
  net,
  onClose,
  onSaved,
}: {
  runId: string;
  net: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [f, setF] = useState({ mode: 'bank_transfer', paidOn: localToday(), reference: '' });
  const act = useAction();
  return (
    <Modal
      open
      size="sm"
      title="Record salary payment"
      description={`Net pay ${inr(net)} leaves the bank (or cash) and salaries payable is cleared.`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            onClick={async () => {
              if (await act.run(() => post(`/payroll/runs/${runId}/pay`, f))) {
                toast.success('Payment recorded');
                await onSaved();
              }
            }}
          >
            Record payment
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <SelectField
          label="Paid by"
          value={f.mode}
          onChange={(e) => setF({ ...f, mode: e.target.value })}
        >
          {Object.entries(MODE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
        <Field
          label="Paid on"
          type="date"
          max={localToday()}
          value={f.paidOn}
          onChange={(e) => setF({ ...f, paidOn: e.target.value })}
        />
        <Field
          label="Reference (NEFT batch, cheque no.)"
          maxLength={60}
          value={f.reference}
          onChange={(e) => setF({ ...f, reference: e.target.value })}
        />
        {act.error && <Alert>{act.error.message}</Alert>}
      </div>
    </Modal>
  );
}
