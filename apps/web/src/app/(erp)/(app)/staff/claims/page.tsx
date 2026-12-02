'use client';

import { useState } from 'react';
import { post, upload } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import { RupeeField } from '@/components/fees/money';
import { ExpenseTable } from '@/components/expenses/expense-table';
import type { ExpenseRow } from '@/components/expenses/expense-table';
import {
  Alert,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  SelectField,
  Skeleton,
  TextareaField,
  toast,
} from '@/components/ui';

/** A staff member's claims for money they spent for the school. */
export default function MyClaimsPage() {
  const { campus, picker } = useCampus();
  const list = useApi<{ items: ExpenseRow[] }>(
    campus ? `/expenses?campusId=${campus.id}&kind=claim&mine=true` : null,
  );
  const cats = useApi<{ items: Array<{ id: string; name: string; active: boolean }> }>(
    '/expense-categories',
  );
  const [f, setF] = useState({
    spentOn: localToday(),
    categoryId: '',
    amount: null as number | null,
    description: '',
  });
  const [bill, setBill] = useState<File | null>(null);
  const act = useAction();
  const err = act.error?.fields ?? {};

  return (
    <>
      <PageHeader
        title="Expense claims"
        description="Spent your own money for the school? Claim it back with the bill; the office approves and pays it."
        actions={picker}
      />
      <Card title="New claim" className="mb-6">
        {!cats.data ? (
          <Skeleton rows={3} />
        ) : !cats.data.items.some((c) => c.active) ? (
          <Alert tone="info">The office has not set up expense categories yet.</Alert>
        ) : (
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!campus) return;
              const r = await act.run(() =>
                post<{ id: string; number: string }>('/expenses/claims', {
                  campusId: campus.id,
                  ...f,
                  description: f.description.trim(),
                }),
              );
              if (!r) return;
              const created = r as { id: string; number: string };
              if (bill) {
                const form = new FormData();
                form.append('file', bill);
                await act.run(() => upload(`/expenses/${created.id}/bill`, form));
              }
              toast.success(`Claim ${created.number} sent`);
              setF({ spentOn: localToday(), categoryId: '', amount: null, description: '' });
              setBill(null);
              await list.reload();
            }}
          >
            <Field
              label="Date spent"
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
              label="For"
              value={f.categoryId}
              onChange={(e) => setF({ ...f, categoryId: e.target.value })}
            >
              <option value="">Choose</option>
              {cats.data.items
                .filter((c) => c.active)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </SelectField>
            <label className="flex flex-col gap-1 text-sm font-semibold text-slate-800">
              Bill (PDF/JPEG/PNG up to 5 MB)
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                className="text-sm font-normal"
                onChange={(e) => setBill(e.target.files?.[0] ?? null)}
              />
            </label>
            <div className="sm:col-span-2">
              <TextareaField
                label="What you bought and why"
                rows={2}
                maxLength={500}
                value={f.description}
                error={err.description}
                onChange={(e) => setF({ ...f, description: e.target.value })}
              />
            </div>
            {act.error && !Object.keys(err).length && (
              <div className="sm:col-span-2">
                <Alert>{act.error.message}</Alert>
              </div>
            )}
            <div>
              <Button
                type="submit"
                loading={act.pending}
                disabled={!f.categoryId || !f.amount || f.description.trim().length < 3}
              >
                Send claim
              </Button>
            </div>
          </form>
        )}
      </Card>
      {list.error && <Alert>{list.error.message}</Alert>}
      {!list.data ? (
        !list.error && <Skeleton rows={4} />
      ) : !list.data.items.length ? (
        <EmptyState title="No claims yet" />
      ) : (
        <ExpenseTable
          rows={list.data.items}
          canManage={false}
          canApprove={false}
          onChanged={list.reload}
        />
      )}
    </>
  );
}
