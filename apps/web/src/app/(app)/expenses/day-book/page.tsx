'use client';

import { useState } from 'react';
import { EXPENSE_MODE_LABEL } from '@school-erp/validation';
import type { ExpenseMode } from '@school-erp/validation';
import { useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import { MODE_LABEL, inr } from '@/components/fees/money';
import { Alert, Card, EmptyState, Field, PageHeader, Skeleton, Table, Td } from '@/components/ui';

interface DayBook {
  income: Array<{
    ref: string;
    party: string;
    mode: string;
    amount: number;
    status: string;
    by: string | null;
  }>;
  outgo: Array<{
    ref: string;
    party: string;
    category: string;
    description: string;
    mode: ExpenseMode;
    amount: number;
    by: string | null;
  }>;
  deposits: Array<{ reference: string; amount: number }>;
  byMode: Array<{ mode: string; amount: number }>;
  byCategory: Array<{ category: string; amount: number }>;
  totals: {
    income: number;
    expense: number;
    net: number;
    cashIn: number;
    cashOut: number;
    deposited: number;
    cashNet: number;
    bankIn: number;
    bankOut: number;
  };
}

/** One day's money in and out, read from receipts and paid expenses. */
export default function DayBookPage() {
  const { campus, picker } = useCampus();
  const [date, setDate] = useState(localToday());
  const q = campus ? `/day-book?campusId=${campus.id}&date=${date}` : null;
  const d = useApi<DayBook>(q);
  const t = d.data?.totals;
  return (
    <>
      <PageHeader
        title="Day book"
        description="Fees received and expenses paid on one day."
        actions={
          <div className="flex flex-wrap items-end gap-3">
            {picker}
            <Field
              label="Date"
              type="date"
              max={localToday()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            {q && (
              <span className="flex gap-3 pb-1.5 text-sm">
                <a
                  className="font-medium text-brand-700 hover:underline"
                  href={`/api/v1${q}&format=pdf`}
                  target="_blank"
                  rel="noopener"
                >
                  PDF
                </a>
                <a
                  className="font-medium text-brand-700 hover:underline"
                  href={`/api/v1${q}&format=xlsx`}
                >
                  Excel
                </a>
                <a
                  className="font-medium text-brand-700 hover:underline"
                  href={`/api/v1${q}&format=csv`}
                >
                  CSV
                </a>
              </span>
            )}
          </div>
        }
      />
      {d.error && <Alert>{d.error.message}</Alert>}
      {!d.data || !t ? (
        !d.error && <Skeleton rows={6} />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid gap-3 sm:grid-cols-3">
            {(
              [
                ['Received', t.income, `${d.data.income.length} receipts`],
                ['Paid out', t.expense, `${d.data.outgo.length} expenses`],
                [t.net >= 0 ? 'Surplus' : 'Deficit', t.net, ''],
              ] as const
            ).map(([k, v, sub]) => (
              <div key={k} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-sm text-slate-600">{k}</p>
                <p
                  className={`mt-1 text-2xl font-semibold tabular-nums ${k === 'Deficit' ? 'text-red-700' : ''}`}
                >
                  {inr(Math.abs(v))}
                </p>
                {sub && <p className="text-xs text-slate-500">{sub}</p>}
              </div>
            ))}
          </div>
          <Card title="Cash and bank">
            <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
              <div className="flex justify-between">
                <dt className="text-slate-600">Cash received</dt>
                <dd className="tabular-nums">{inr(t.cashIn)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">Bank / UPI / cheque received</dt>
                <dd className="tabular-nums">{inr(t.bankIn - t.deposited)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">Cash paid out</dt>
                <dd className="tabular-nums">{inr(t.cashOut)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">Paid from bank</dt>
                <dd className="tabular-nums">{inr(t.bankOut)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">Cash deposited in bank</dt>
                <dd className="tabular-nums">{inr(t.deposited)}</dd>
              </div>
              <div className="flex justify-between font-medium">
                <dt>Change in cash in hand</dt>
                <dd className="tabular-nums">
                  {t.cashNet < 0 ? '−' : ''}
                  {inr(Math.abs(t.cashNet))}
                </dd>
              </div>
            </dl>
          </Card>
          <Card title="Received" flush>
            {!d.data.income.length ? (
              <div className="p-4">
                <EmptyState title="No fees received this day" />
              </div>
            ) : (
              <Table head={['Receipt', 'Student', 'Mode', 'Collected by', 'Amount']}>
                {d.data.income.map((r) => (
                  <tr key={r.ref}>
                    <Td className="font-medium">{r.ref}</Td>
                    <Td>{r.party}</Td>
                    <Td>
                      {MODE_LABEL[r.mode] ?? r.mode}
                      {r.status === 'pending' && (
                        <span className="block text-xs text-amber-700">Awaiting clearance</span>
                      )}
                    </Td>
                    <Td className="text-sm text-slate-600">{r.by ?? 'Online'}</Td>
                    <Td className="text-right tabular-nums">{inr(r.amount)}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <Card title="Paid out" flush>
            {!d.data.outgo.length ? (
              <div className="p-4">
                <EmptyState title="No expenses paid this day" />
              </div>
            ) : (
              <Table head={['Number', 'For', 'Mode', 'Paid by', 'Amount']}>
                {d.data.outgo.map((r) => (
                  <tr key={r.ref}>
                    <Td className="font-medium">{r.ref}</Td>
                    <Td>
                      {r.description}
                      <span className="block text-xs text-slate-500">
                        {r.category}
                        {r.party && `, ${r.party}`}
                      </span>
                    </Td>
                    <Td>{EXPENSE_MODE_LABEL[r.mode]}</Td>
                    <Td className="text-sm text-slate-600">{r.by ?? ''}</Td>
                    <Td className="text-right tabular-nums">{inr(r.amount)}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
