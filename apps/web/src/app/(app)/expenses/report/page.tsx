'use client';

import { useState } from 'react';
import { EXPENSE_MODE_LABEL } from '@school-erp/validation';
import type { ExpenseMode } from '@school-erp/validation';
import { useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import { inr } from '@/components/fees/money';
import { Alert, Card, EmptyState, Field, PageHeader, Skeleton } from '@/components/ui';

interface Line {
  label: string;
  count: number;
  amount: number;
}
interface Report {
  total: number;
  byCategory: Line[];
  byVendor: Line[];
  byMode: Line[];
  byMonth: Line[];
  year: { name: string } | null;
  budgets: Array<{ category: string; budget: number; spent: number }>;
}

const firstOfMonth = () => `${localToday().slice(0, 7)}-01`;

function Bars({
  title,
  lines,
  total,
  label = (l: string) => l,
}: {
  title: string;
  lines: Line[];
  total: number;
  label?: (l: string) => string;
}) {
  return (
    <Card title={title}>
      {!lines.length ? (
        <p className="text-sm text-slate-500">Nothing paid in these dates.</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {lines.map((l) => (
            <li key={l.label} className="text-sm">
              <div className="flex justify-between gap-3">
                <span>
                  {label(l.label)} <span className="text-xs text-slate-500">({l.count})</span>
                </span>
                <span className="tabular-nums">{inr(l.amount)}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-brand-600"
                  style={{ width: `${total ? (l.amount / total) * 100 : 0}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Money paid out between two dates, by category, vendor, mode and month, and the year's budgets. */
export default function ExpenseReportPage() {
  const { campus, picker } = useCampus();
  const [from, setFrom] = useState(firstOfMonth());
  const [to, setTo] = useState(localToday());
  const q = campus ? `/expenses/report?campusId=${campus.id}&from=${from}&to=${to}` : null;
  const r = useApi<Report>(q);
  const d = r.data;
  return (
    <>
      <PageHeader
        title="Expense report"
        description="Paid expenses and claims, by when they were paid."
        actions={
          <div className="flex flex-wrap items-end gap-3">
            {picker}
            <Field
              label="From"
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
            />
            <Field
              label="To"
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
            />
            {q && (
              <span className="flex gap-3 pb-1.5 text-sm">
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
      {r.error && <Alert>{r.error.message}</Alert>}
      {!d ? (
        !r.error && <Skeleton rows={6} />
      ) : !d.total && !d.budgets.length ? (
        <EmptyState title="Nothing paid in these dates" />
      ) : (
        <div className="flex flex-col gap-6">
          <p className="text-lg">
            Total paid: <span className="font-semibold tabular-nums">{inr(d.total)}</span>
          </p>
          <div className="grid gap-6 lg:grid-cols-2">
            <Bars title="By category" lines={d.byCategory} total={d.total} />
            <Bars title="By vendor" lines={d.byVendor} total={d.total} />
            <Bars title="By month" lines={d.byMonth} total={d.total} />
            <Bars
              title="By payment mode"
              lines={d.byMode}
              total={d.total}
              label={(m) => EXPENSE_MODE_LABEL[m as ExpenseMode] ?? m}
            />
          </div>
          {d.budgets.length > 0 && (
            <Card
              title={`Budgets, ${d.year?.name ?? ''}`}
              description="Spent so far in the whole year, against each category's budget."
            >
              <ul className="flex flex-col gap-3">
                {d.budgets.map((b) => {
                  const pct = b.budget ? Math.round((b.spent / b.budget) * 100) : 0;
                  return (
                    <li key={b.category} className="text-sm">
                      <div className="flex justify-between gap-3">
                        <span>{b.category}</span>
                        <span
                          className={`tabular-nums ${pct > 100 ? 'font-semibold text-red-700' : ''}`}
                        >
                          {inr(b.spent)} of {inr(b.budget)} ({pct}%)
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${pct > 100 ? 'bg-red-600' : pct > 85 ? 'bg-amber-500' : 'bg-emerald-600'}`}
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
