'use client';

import { useRef, useState } from 'react';
import { EXPENSE_MODE_LABEL, EXPENSE_MODES } from '@school-erp/validation';
import type { ExpenseMode, ExpenseStatus } from '@school-erp/validation';
import { api, post, upload } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAction } from '@/lib/use-api';
import { localToday } from '@/components/attendance/status';
import { inr } from '@/components/fees/money';
import { Alert, Badge, Button, Field, Modal, SelectField, Table, Td, toast } from '@/components/ui';

export interface ExpenseRow {
  id: string;
  kind: 'expense' | 'claim';
  number: string;
  spentOn: string;
  amount: number;
  description: string;
  status: ExpenseStatus;
  mode: ExpenseMode | null;
  paidOn: string | null;
  note: string;
  hasBill: boolean;
  category: string;
  vendor: string | null;
  claimant: string | null;
  createdByName: string | null;
  createdByMe: boolean;
  isMyClaim: boolean;
}

export const EXPENSE_STATUS: Record<
  ExpenseStatus,
  { label: string; tone: 'amber' | 'blue' | 'green' | 'red' | 'neutral' }
> = {
  pending: { label: 'Waiting for approval', tone: 'amber' },
  approved: { label: 'Approved, to pay', tone: 'blue' },
  paid: { label: 'Paid', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

/** The list of expenses or claims with the actions each person may take. */
export function ExpenseTable({
  rows,
  canManage,
  canApprove,
  onChanged,
}: {
  rows: ExpenseRow[];
  canManage: boolean;
  canApprove: boolean;
  onChanged: () => Promise<void>;
}) {
  const [paying, setPaying] = useState<ExpenseRow | null>(null);
  const [deciding, setDeciding] = useState<{ r: ExpenseRow; d: 'approved' | 'rejected' } | null>(
    null,
  );
  const [cancelling, setCancelling] = useState<ExpenseRow | null>(null);
  const act = useAction();
  const file = useRef<HTMLInputElement>(null);
  const [billFor, setBillFor] = useState<string | null>(null);

  const openBill = async (id: string) => {
    const r = await act.run(() => api<{ url: string }>(`/expenses/${id}/bill`));
    if (r) window.open((r as { url: string }).url, '_blank', 'noopener');
  };

  return (
    <>
      {act.error && (
        <div className="mb-3">
          <Alert>{act.error.message}</Alert>
        </div>
      )}
      <input
        ref={file}
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        className="sr-only"
        aria-label="Choose the bill"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f || !billFor) return;
          const form = new FormData();
          form.append('file', f);
          if (await act.run(() => upload(`/expenses/${billFor}/bill`, form))) {
            toast.success('Bill attached');
            await onChanged();
          }
        }}
      />
      <div className="rounded-xl border border-slate-200 bg-white">
        <Table head={['Number', 'For', 'Amount', 'Status', '']}>
          {rows.map((r) => {
            const mine = r.createdByMe || r.isMyClaim;
            return (
              <tr key={r.id}>
                <Td className="whitespace-nowrap">
                  <span className="font-medium">{r.number}</span>
                  <span className="block text-xs text-slate-500">{formatDate(r.spentOn)}</span>
                </Td>
                <Td className="max-w-md">
                  <span className="block">{r.description}</span>
                  <span className="text-xs text-slate-500">
                    {r.category}
                    {r.vendor && `, ${r.vendor}`}
                    {r.claimant && `, claimed by ${r.claimant}`}
                  </span>
                </Td>
                <Td className="font-medium whitespace-nowrap tabular-nums">{inr(r.amount)}</Td>
                <Td>
                  <Badge tone={EXPENSE_STATUS[r.status].tone}>
                    {EXPENSE_STATUS[r.status].label}
                  </Badge>
                  {r.status === 'paid' && r.mode && (
                    <span className="block text-xs text-slate-500">
                      {EXPENSE_MODE_LABEL[r.mode]}, {formatDate(r.paidOn!)}
                    </span>
                  )}
                  {r.note && r.status !== 'paid' && (
                    <span className="block text-xs text-slate-500">{r.note}</span>
                  )}
                </Td>
                <Td className="text-right whitespace-nowrap">
                  <span className="flex flex-wrap justify-end gap-2">
                    {r.status === 'pending' && canApprove && !mine && (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setDeciding({ r, d: 'rejected' })}
                        >
                          Reject
                        </Button>
                        <Button size="sm" onClick={() => setDeciding({ r, d: 'approved' })}>
                          Approve
                        </Button>
                      </>
                    )}
                    {r.status === 'approved' && canManage && (
                      <Button size="sm" onClick={() => setPaying(r)}>
                        Pay
                      </Button>
                    )}
                    {r.hasBill ? (
                      <Button size="sm" variant="ghost" onClick={() => void openBill(r.id)}>
                        Bill
                      </Button>
                    ) : (
                      (canManage || r.isMyClaim) &&
                      r.status !== 'cancelled' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setBillFor(r.id);
                            file.current?.click();
                          }}
                        >
                          Attach bill
                        </Button>
                      )
                    )}
                    {(canManage ? ['pending', 'approved', 'paid'] : ['pending']).includes(
                      r.status,
                    ) &&
                      (canManage || r.isMyClaim) && (
                        <Button size="sm" variant="ghost" onClick={() => setCancelling(r)}>
                          Cancel
                        </Button>
                      )}
                  </span>
                </Td>
              </tr>
            );
          })}
        </Table>
      </div>
      {paying && (
        <PayModal
          row={paying}
          onClose={() => setPaying(null)}
          onDone={async () => {
            setPaying(null);
            await onChanged();
          }}
        />
      )}
      {deciding && (
        <SimpleModal
          title={`${deciding.d === 'approved' ? 'Approve' : 'Reject'} ${deciding.r.number}?`}
          description={`${inr(deciding.r.amount)} for ${deciding.r.description}`}
          label="Note (optional)"
          minLength={0}
          confirm={deciding.d === 'approved' ? 'Approve' : 'Reject'}
          danger={deciding.d === 'rejected'}
          onClose={() => setDeciding(null)}
          onConfirm={(note) =>
            post(`/expenses/${deciding.r.id}/decide`, { decision: deciding.d, note })
          }
          onDone={async () => {
            setDeciding(null);
            await onChanged();
          }}
        />
      )}
      {cancelling && (
        <SimpleModal
          title={`Cancel ${cancelling.number}?`}
          description={
            cancelling.status === 'paid'
              ? 'It was paid: the payment is reversed in the accounts today. The number stays in the list.'
              : 'The number stays in the list as cancelled.'
          }
          label="Reason"
          minLength={3}
          confirm="Cancel it"
          danger
          onClose={() => setCancelling(null)}
          onConfirm={(note) => post(`/expenses/${cancelling.id}/cancel`, { note })}
          onDone={async () => {
            setCancelling(null);
            await onChanged();
          }}
        />
      )}
    </>
  );
}

function PayModal({
  row,
  onClose,
  onDone,
}: {
  row: ExpenseRow;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [mode, setMode] = useState<ExpenseMode>('bank_transfer');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(localToday());
  const act = useAction();
  return (
    <Modal
      open
      onClose={onClose}
      title={`Pay ${row.number}`}
      description={`${inr(row.amount)} for ${row.description}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            onClick={async () => {
              if (
                await act.run(() => post(`/expenses/${row.id}/pay`, { mode, reference, paidOn }))
              ) {
                toast.success('Paid and entered in the accounts');
                await onDone();
              }
            }}
          >
            Mark paid
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Paid by"
          value={mode}
          onChange={(e) => setMode(e.target.value as ExpenseMode)}
        >
          {EXPENSE_MODES.map((m) => (
            <option key={m} value={m}>
              {EXPENSE_MODE_LABEL[m]}
            </option>
          ))}
        </SelectField>
        <Field
          label="Paid on"
          type="date"
          max={localToday()}
          value={paidOn}
          onChange={(e) => setPaidOn(e.target.value)}
        />
        <div className="sm:col-span-2">
          <Field
            label="Reference (cheque no., UTR…)"
            value={reference}
            maxLength={60}
            onChange={(e) => setReference(e.target.value)}
          />
        </div>
        {mode === 'cash' && (
          <p className="text-sm text-slate-600 sm:col-span-2">
            Cash goes out of your cash in hand.
          </p>
        )}
        {act.error && (
          <div className="sm:col-span-2">
            <Alert>{act.error.message}</Alert>
          </div>
        )}
      </div>
    </Modal>
  );
}

function SimpleModal({
  title,
  description,
  label,
  minLength,
  confirm,
  danger,
  onClose,
  onConfirm,
  onDone,
}: {
  title: string;
  description: string;
  label: string;
  minLength: number;
  confirm: string;
  danger?: boolean;
  onClose: () => void;
  onConfirm: (note: string) => Promise<unknown>;
  onDone: () => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const act = useAction();
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Back
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            loading={act.pending}
            disabled={note.trim().length < minLength}
            onClick={async () => {
              if (await act.run(() => onConfirm(note.trim()))) await onDone();
            }}
          >
            {confirm}
          </Button>
        </>
      }
    >
      <Field label={label} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      {act.error && (
        <div className="mt-3">
          <Alert>{act.error.message}</Alert>
        </div>
      )}
    </Modal>
  );
}
