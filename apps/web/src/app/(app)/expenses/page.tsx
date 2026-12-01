'use client';

import Link from 'next/link';
import { useState } from 'react';
import { EXPENSE_MODE_LABEL, EXPENSE_MODES } from '@school-erp/validation';
import type { ExpenseMode } from '@school-erp/validation';
import { post, upload } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import { RupeeField, inr } from '@/components/fees/money';
import { ExpenseTable } from '@/components/expenses/expense-table';
import type { ExpenseRow } from '@/components/expenses/expense-table';
import {
  Alert,
  Button,
  Checkbox,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  SelectField,
  Skeleton,
  TextareaField,
  toast,
} from '@/components/ui';

interface ListResponse {
  items: ExpenseRow[];
  more: boolean;
  totals: { pending: number; pendingCount: number; unpaid: number; paidThisMonth: number } | null;
  canManage: boolean;
  canApprove: boolean;
  approvalAbove: number;
}

export default function ExpensesPage() {
  const { campus, picker } = useCampus();
  const [status, setStatus] = useState('open');
  const [kind, setKind] = useState('all');
  const [page, setPage] = useState(1);
  const list = useApi<ListResponse>(
    campus ? `/expenses?campusId=${campus.id}&status=${status}&kind=${kind}&page=${page}` : null,
  );
  const [adding, setAdding] = useState(false);
  const d = list.data;

  return (
    <>
      <PageHeader
        title="Expenses"
        description="Money the school spends, and staff claims. Paying an expense enters it in the accounts."
        actions={
          <div className="flex flex-wrap items-end gap-3">
            {picker}
            {d?.canManage && <Button onClick={() => setAdding(true)}>Add expense</Button>}
          </div>
        }
      />
      {d?.totals && (
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          {(
            [
              ['Waiting for approval', d.totals.pending, `${d.totals.pendingCount} entries`],
              ['Approved, not yet paid', d.totals.unpaid, ''],
              ['Paid this month', d.totals.paidThisMonth, ''],
            ] as const
          ).map(([k, v, sub]) => (
            <div key={k} className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-sm text-slate-600">{k}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{inr(v)}</p>
              {sub && <p className="text-xs text-slate-500">{sub}</p>}
            </div>
          ))}
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="w-52">
          <SelectField
            label="Show"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="open">To approve or pay</option>
            <option value="pending">Waiting for approval</option>
            <option value="approved">Approved, to pay</option>
            <option value="paid">Paid</option>
            <option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option>
            <option value="all">All</option>
          </SelectField>
        </div>
        <div className="w-44">
          <SelectField
            label="Type"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">Expenses and claims</option>
            <option value="expense">Expenses</option>
            <option value="claim">Staff claims</option>
          </SelectField>
        </div>
        {d && (
          <p className="text-sm text-slate-500">
            {d.approvalAbove > 0
              ? `Expenses above ${inr(d.approvalAbove)} need approval.`
              : 'Every expense needs approval.'}{' '}
            {d.canManage && (
              <Link href="/expenses/setup" className="text-brand-700 underline">
                Change
              </Link>
            )}
          </p>
        )}
      </div>
      {list.error && <Alert>{list.error.message}</Alert>}
      {!d ? (
        !list.error && <Skeleton rows={6} />
      ) : !d.items.length ? (
        <EmptyState title="Nothing here">
          {status === 'open' ? 'No expenses are waiting.' : 'Try another filter.'}
        </EmptyState>
      ) : (
        <ExpenseTable
          rows={d.items}
          canManage={d.canManage}
          canApprove={d.canApprove}
          onChanged={list.reload}
        />
      )}
      {d && (page > 1 || d.more) && (
        <div className="mt-3 flex gap-2">
          <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Newer
          </Button>
          <Button variant="secondary" disabled={!d.more} onClick={() => setPage(page + 1)}>
            Older
          </Button>
        </div>
      )}
      {adding && campus && d && (
        <AddExpense
          campusId={campus.id}
          approvalAbove={d.approvalAbove}
          onClose={() => setAdding(false)}
          onDone={async () => {
            setAdding(false);
            await list.reload();
          }}
        />
      )}
    </>
  );
}

function AddExpense({
  campusId,
  approvalAbove,
  onClose,
  onDone,
}: {
  campusId: string;
  approvalAbove: number;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const cats = useApi<{ items: Array<{ id: string; name: string; active: boolean }> }>(
    '/expense-categories',
  );
  const vendors = useApi<{ items: Array<{ id: string; name: string; active: boolean }> }>(
    '/vendors',
  );
  const [f, setF] = useState({
    spentOn: localToday(),
    categoryId: '',
    vendorId: '',
    amount: null as number | null,
    description: '',
    paidNow: false,
    mode: 'cash' as ExpenseMode,
    reference: '',
  });
  const [bill, setBill] = useState<File | null>(null);
  const act = useAction();
  const err = act.error?.fields ?? {};
  const needsApproval = f.amount !== null && f.amount > approvalAbove;
  const activeCats = cats.data?.items.filter((c) => c.active) ?? [];

  return (
    <Modal
      open
      onClose={onClose}
      title="Add expense"
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            disabled={!f.categoryId || !f.amount || f.description.trim().length < 3}
            onClick={async () => {
              const r = await act.run(() =>
                post<{ id: string; status: string; number: string }>('/expenses', {
                  campusId,
                  spentOn: f.spentOn,
                  categoryId: f.categoryId,
                  vendorId: f.vendorId || null,
                  amount: f.amount,
                  description: f.description.trim(),
                  paid:
                    f.paidNow && !needsApproval ? { mode: f.mode, reference: f.reference } : null,
                }),
              );
              if (!r) return;
              const created = r as { id: string; status: string; number: string };
              if (bill) {
                const form = new FormData();
                form.append('file', bill);
                await act.run(() => upload(`/expenses/${created.id}/bill`, form));
              }
              toast.success(
                created.status === 'pending'
                  ? `${created.number} saved for approval`
                  : created.status === 'paid'
                    ? `${created.number} paid`
                    : `${created.number} saved, ready to pay`,
              );
              await onDone();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      {!cats.data ? (
        <Skeleton rows={4} />
      ) : !activeCats.length ? (
        <Alert tone="info">
          Add expense categories first in{' '}
          <Link href="/expenses/setup" className="underline">
            Categories &amp; vendors
          </Link>
          .
        </Alert>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Date"
            type="date"
            max={localToday()}
            value={f.spentOn}
            error={err.spentOn}
            onChange={(e) => setF({ ...f, spentOn: e.target.value })}
          />
          <RupeeField
            label="Amount"
            required
            value={f.amount}
            error={err.amount}
            onChange={(amount) => setF({ ...f, amount })}
          />
          <SelectField
            label="Category"
            value={f.categoryId}
            onChange={(e) => setF({ ...f, categoryId: e.target.value })}
          >
            <option value="">Choose</option>
            {activeCats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Paid to (optional)"
            value={f.vendorId}
            onChange={(e) => setF({ ...f, vendorId: e.target.value })}
          >
            <option value="">No vendor</option>
            {vendors.data?.items
              .filter((v) => v.active)
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
          </SelectField>
          <div className="sm:col-span-2">
            <TextareaField
              label="What for"
              rows={2}
              maxLength={500}
              value={f.description}
              error={err.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
            />
          </div>
          <label className="flex flex-col gap-1 text-sm font-semibold text-slate-800 sm:col-span-2">
            Bill or receipt (optional, PDF/JPEG/PNG up to 5 MB)
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              className="text-sm font-normal"
              onChange={(e) => setBill(e.target.files?.[0] ?? null)}
            />
          </label>
          {needsApproval ? (
            <p className="text-sm text-amber-800 sm:col-span-2">
              Above {inr(approvalAbove)}: it is saved for approval and paid after that.
            </p>
          ) : (
            <div className="flex flex-col gap-3 sm:col-span-2">
              <Checkbox
                label="Already paid"
                checked={f.paidNow}
                onChange={(e) => setF({ ...f, paidNow: e.target.checked })}
              />
              {f.paidNow && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <SelectField
                    label="Paid by"
                    value={f.mode}
                    onChange={(e) => setF({ ...f, mode: e.target.value as ExpenseMode })}
                  >
                    {EXPENSE_MODES.map((m) => (
                      <option key={m} value={m}>
                        {EXPENSE_MODE_LABEL[m]}
                      </option>
                    ))}
                  </SelectField>
                  <Field
                    label="Reference (optional)"
                    value={f.reference}
                    maxLength={60}
                    onChange={(e) => setF({ ...f, reference: e.target.value })}
                  />
                </div>
              )}
            </div>
          )}
          {act.error && !Object.keys(err).length && (
            <div className="sm:col-span-2">
              <Alert>{act.error.message}</Alert>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
