'use client';

import { useEffect, useState } from 'react';
import { patch, post, put } from '@/lib/api';
import type { AcademicYear } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { RupeeField, inr } from '@/components/fees/money';
import {
  Alert,
  Button,
  Card,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  Skeleton,
  Table,
  Td,
  toast,
} from '@/components/ui';

interface Category {
  id: string;
  name: string;
  description: string;
  active: boolean;
}
interface Vendor {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  gstin: string | null;
  pan: string | null;
  upiId: string;
  bankName: string;
  accountNumber: string;
  ifsc: string;
  active: boolean;
}

export default function ExpenseSetupPage() {
  const { campus, picker } = useCampus();
  return (
    <>
      <PageHeader
        title="Categories & vendors"
        description="What money is spent on, who it is paid to, the approval limit and yearly budgets."
        actions={picker}
      />
      <div className="flex flex-col gap-6">
        {campus && <Limit campusId={campus.id} />}
        <Categories campusId={campus?.id ?? null} />
        <Vendors />
      </div>
    </>
  );
}

function Limit({ campusId }: { campusId: string }) {
  const s = useApi<{ approvalAbove: number }>(`/expenses/settings?campusId=${campusId}`);
  const [v, setV] = useState<number | null>(null);
  const act = useAction();
  useEffect(() => {
    if (s.data) setV(s.data.approvalAbove);
  }, [s.data]);
  return (
    <Card
      title="Approval limit"
      description="Expenses above this amount wait for someone else to approve them. 0 means every expense. Staff claims always need approval."
    >
      {s.error ? (
        <Alert>{s.error.message}</Alert>
      ) : v === null ? (
        <Skeleton rows={1} />
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <RupeeField label="Approve above" value={v} onChange={(x) => setV(x ?? 0)} />
          <Button
            loading={act.pending}
            onClick={async () => {
              if (
                await act.run(() =>
                  put(`/expenses/settings?campusId=${campusId}`, { approvalAbove: v }),
                )
              ) {
                toast.success('Limit saved');
                await s.reload();
              }
            }}
          >
            Save
          </Button>
          {act.error && (
            <Alert>
              {act.error.status === 404
                ? 'Only someone who can approve expenses can change this.'
                : act.error.message}
            </Alert>
          )}
        </div>
      )}
    </Card>
  );
}

function Categories({ campusId }: { campusId: string | null }) {
  const cats = useApi<{ items: Category[] }>('/expense-categories');
  const years = useApi<AcademicYear[]>(campusId ? `/academic-years?campusId=${campusId}` : null);
  const year = years.data?.find((y) => y.isCurrent) ?? null;
  const report = useApi<{ budgets: Array<{ category: string; budget: number; spent: number }> }>(
    campusId && year
      ? `/expenses/report?campusId=${campusId}&from=${year.startsOn}&to=${year.endsOn}`
      : null,
  );
  const act = useAction();
  const [name, setName] = useState('');
  const [budgetFor, setBudgetFor] = useState<Category | null>(null);
  const budgets = new Map((report.data?.budgets ?? []).map((b) => [b.category, b]));
  return (
    <Card
      title="Categories"
      description={year ? `Budgets are for ${year.name}.` : undefined}
      actions={
        cats.data && !cats.data.items.length ? (
          <Button
            variant="secondary"
            loading={act.pending}
            onClick={async () => {
              if (await act.run(() => post('/expense-categories/defaults', {})))
                await cats.reload();
            }}
          >
            Add the usual categories
          </Button>
        ) : undefined
      }
      flush
    >
      {act.error && (
        <div className="p-4">
          <Alert>{act.error.message}</Alert>
        </div>
      )}
      {!cats.data ? (
        <div className="p-4">
          <Skeleton rows={4} />
        </div>
      ) : !cats.data.items.length ? (
        <div className="p-4">
          <EmptyState title="No categories yet" />
        </div>
      ) : (
        <Table head={['Category', 'Budget this year', 'Spent', '']}>
          {cats.data.items.map((c) => {
            const b = budgets.get(c.name);
            return (
              <tr key={c.id} className={c.active ? '' : 'opacity-60'}>
                <Td className="font-medium">{c.name}</Td>
                <Td className="tabular-nums">{b ? inr(b.budget) : '–'}</Td>
                <Td
                  className={`tabular-nums ${b && b.spent > b.budget ? 'font-semibold text-red-700' : ''}`}
                >
                  {b ? inr(b.spent) : '–'}
                </Td>
                <Td className="text-right whitespace-nowrap">
                  {year && c.active && (
                    <button
                      type="button"
                      className="mr-3 text-sm text-brand-700 hover:underline"
                      onClick={() => setBudgetFor(c)}
                    >
                      Budget
                    </button>
                  )}
                  <button
                    type="button"
                    className="text-sm text-slate-500 hover:text-slate-900"
                    onClick={async () => {
                      if (
                        await act.run(() =>
                          patch(`/expense-categories/${c.id}`, { active: !c.active }),
                        )
                      )
                        await cats.reload();
                    }}
                  >
                    {c.active ? 'Stop using' : 'Use again'}
                  </button>
                </Td>
              </tr>
            );
          })}
        </Table>
      )}
      <form
        className="flex flex-wrap items-end gap-2 border-t border-slate-200 p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act.run(() => post('/expense-categories', { name: name.trim() }))) {
            setName('');
            await cats.reload();
          }
        }}
      >
        <Field
          label="New category"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" disabled={name.trim().length < 2} loading={act.pending}>
          Add
        </Button>
      </form>
      {budgetFor && campusId && year && (
        <BudgetModal
          campusId={campusId}
          yearId={year.id}
          category={budgetFor}
          current={budgets.get(budgetFor.name)?.budget ?? null}
          onClose={() => setBudgetFor(null)}
          onDone={async () => {
            setBudgetFor(null);
            await report.reload();
          }}
        />
      )}
    </Card>
  );
}

function BudgetModal({
  campusId,
  yearId,
  category,
  current,
  onClose,
  onDone,
}: {
  campusId: string;
  yearId: string;
  category: Category;
  current: number | null;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [amount, setAmount] = useState<number | null>(current);
  const act = useAction();
  return (
    <Modal
      open
      onClose={onClose}
      title={`Budget for ${category.name}`}
      description="For the whole academic year. Leave it at 0 to remove the budget."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            onClick={async () => {
              if (
                await act.run(() =>
                  put('/expenses/budgets', {
                    campusId,
                    categoryId: category.id,
                    academicYearId: yearId,
                    amount: amount ?? 0,
                  }),
                )
              )
                await onDone();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <RupeeField label="Budget" value={amount} onChange={setAmount} />
      {act.error && (
        <div className="mt-3">
          <Alert>{act.error.message}</Alert>
        </div>
      )}
    </Modal>
  );
}

const EMPTY_VENDOR = {
  name: '',
  contactPerson: '',
  phone: '',
  email: '',
  gstin: '',
  pan: '',
  upiId: '',
  bankName: '',
  accountNumber: '',
  ifsc: '',
};

function Vendors() {
  const v = useApi<{ items: Vendor[] }>('/vendors');
  const [editing, setEditing] = useState<Vendor | 'new' | null>(null);
  return (
    <Card
      title="Vendors and payees"
      actions={
        <Button variant="secondary" onClick={() => setEditing('new')}>
          Add vendor
        </Button>
      }
      flush
    >
      {v.error && <Alert>{v.error.message}</Alert>}
      {!v.data ? (
        <div className="p-4">
          <Skeleton rows={3} />
        </div>
      ) : !v.data.items.length ? (
        <div className="p-4">
          <EmptyState title="No vendors yet">
            Shops, contractors and utilities you pay often.
          </EmptyState>
        </div>
      ) : (
        <Table head={['Name', 'Contact', 'GSTIN', 'Bank', '']}>
          {v.data.items.map((x) => (
            <tr key={x.id} className={x.active ? '' : 'opacity-60'}>
              <Td className="font-medium">{x.name}</Td>
              <Td>
                {x.contactPerson}
                {x.phone && <span className="block text-xs text-slate-500">{x.phone}</span>}
              </Td>
              <Td>{x.gstin ?? '–'}</Td>
              <Td className="text-sm">
                {x.accountNumber ? `${x.bankName} ${x.accountNumber}` : x.upiId || '–'}
              </Td>
              <Td className="text-right">
                <button
                  type="button"
                  className="text-sm text-brand-700 hover:underline"
                  onClick={() => setEditing(x)}
                >
                  Edit
                </button>
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {editing && (
        <VendorModal
          vendor={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onDone={async () => {
            setEditing(null);
            await v.reload();
          }}
        />
      )}
    </Card>
  );
}

function VendorModal({
  vendor,
  onClose,
  onDone,
}: {
  vendor: Vendor | null;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [f, setF] = useState(
    vendor
      ? {
          ...EMPTY_VENDOR,
          ...vendor,
          gstin: vendor.gstin ?? '',
          pan: vendor.pan ?? '',
          accountNumber: '',
        }
      : EMPTY_VENDOR,
  );
  const act = useAction();
  const err = act.error?.fields ?? {};
  const set = (k: keyof typeof EMPTY_VENDOR) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      open
      onClose={onClose}
      title={vendor ? `Edit ${vendor.name}` : 'Add vendor'}
      size="lg"
      footer={
        <>
          {vendor && (
            <Button
              variant="ghost"
              onClick={async () => {
                if (await act.run(() => patch(`/vendors/${vendor.id}`, { active: !vendor.active })))
                  await onDone();
              }}
            >
              {vendor.active ? 'Stop using' : 'Use again'}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            disabled={f.name.trim().length < 2}
            onClick={async () => {
              const { accountNumber, ...rest } = f;
              const body = {
                ...rest,
                gstin: f.gstin.trim() || null,
                pan: f.pan.trim() || null,
                ...(accountNumber || !vendor ? { accountNumber } : {}),
              };
              if (
                await act.run(() =>
                  vendor ? patch(`/vendors/${vendor.id}`, body) : post('/vendors', body),
                )
              )
                await onDone();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Name"
          value={f.name}
          maxLength={100}
          error={err.name}
          onChange={set('name')}
        />
        <Field
          label="Contact person"
          value={f.contactPerson}
          maxLength={80}
          onChange={set('contactPerson')}
        />
        <Field label="Phone" value={f.phone} maxLength={20} onChange={set('phone')} />
        <Field label="Email" value={f.email} error={err.email} onChange={set('email')} />
        <Field label="GSTIN" value={f.gstin} error={err.gstin} onChange={set('gstin')} />
        <Field label="PAN" value={f.pan} error={err.pan} onChange={set('pan')} />
        <Field label="UPI ID" value={f.upiId} maxLength={60} onChange={set('upiId')} />
        <Field label="Bank name" value={f.bankName} maxLength={60} onChange={set('bankName')} />
        <Field
          label="Account number"
          inputMode="numeric"
          value={f.accountNumber}
          error={err.accountNumber}
          hint={
            vendor?.accountNumber ? `Saved: ${vendor.accountNumber}. Type to replace.` : undefined
          }
          onChange={set('accountNumber')}
        />
        <Field label="IFSC" value={f.ifsc} error={err.ifsc} onChange={set('ifsc')} />
        {act.error && !Object.keys(err).length && (
          <div className="sm:col-span-2">
            <Alert>{act.error.message}</Alert>
          </div>
        )}
      </div>
    </Modal>
  );
}
