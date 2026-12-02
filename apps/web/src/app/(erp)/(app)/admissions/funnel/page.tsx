'use client';

import { useState } from 'react';
import { LOST_REASON_LABEL } from '@school-erp/validation';
import type { LostReason } from '@school-erp/validation';
import { useApi } from '@/lib/use-api';
import { localToday } from '@/components/attendance/status';
import { Alert, Card, EmptyState, Field, PageHeader, Skeleton, Table, Td } from '@/components/ui';

interface Stage {
  inquiries: number;
  contacted: number;
  applied: number;
  admitted: number;
  lost: number;
}
interface Funnel {
  total: Stage;
  bySource: Array<Stage & { source: string }>;
  lostReasons: Array<{ reason: LostReason; n: number }>;
  byMonth: Array<{ month: string; inquiries: number; admitted: number }>;
  byPerson: Array<{ name: string; inquiries: number; admitted: number; overdue: number }>;
}

const SOURCE: Record<string, string> = {
  website: 'Website',
  walk_in: 'Walk-in',
  phone: 'Phone',
  referral: 'Referral',
  other: 'Other',
};
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

/** From inquiry to admission: where families come from and where they are lost. */
export default function FunnelPage() {
  const today = localToday();
  const yearStart = `${Number(today.slice(5, 7)) >= 4 ? today.slice(0, 4) : Number(today.slice(0, 4)) - 1}-04-01`;
  const [from, setFrom] = useState(yearStart);
  const [to, setTo] = useState(today);
  const valid = Boolean(from && to && from <= to);
  const d = useApi<Funnel>(valid ? `/crm/funnel?from=${from}&to=${to}` : null);
  const t = d.data?.total;

  return (
    <>
      <PageHeader
        title="Admissions funnel"
        description="Inquiries received in the period, and how far each one got."
        actions={
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-44">
              <Field
                label="From"
                type="date"
                value={from}
                max={to}
                onChange={(e) => setFrom(e.target.value)}
              />
            </div>
            <div className="w-44">
              <Field
                label="To"
                type="date"
                value={to}
                max={today}
                onChange={(e) => setTo(e.target.value)}
              />
            </div>
          </div>
        }
      />
      {d.error && <Alert>{d.error.message}</Alert>}
      {!d.data || !t ? (
        !d.error && <Skeleton rows={6} />
      ) : !t.inquiries ? (
        <EmptyState title="No inquiries in this period" />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {(
              [
                ['Inquiries', t.inquiries, ''],
                ['Contacted', t.contacted, pct(t.contacted, t.inquiries)],
                ['Applied', t.applied, pct(t.applied, t.inquiries)],
                ['Admitted', t.admitted, pct(t.admitted, t.inquiries)],
                ['Lost', t.lost, pct(t.lost, t.inquiries)],
              ] as const
            ).map(([k, v, p]) => (
              <div key={k} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-sm text-slate-600">{k}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{v}</p>
                {p && <p className="text-xs text-slate-500">{p} of inquiries</p>}
              </div>
            ))}
          </div>
          <Card title="By where they came from" flush>
            <Table
              head={[
                'Source',
                'Inquiries',
                'Contacted',
                'Applied',
                'Admitted',
                'Admitted %',
                'Lost',
              ]}
            >
              {d.data.bySource.map((r) => (
                <tr key={r.source}>
                  <Td className="font-medium">{SOURCE[r.source] ?? r.source}</Td>
                  <Td className="tabular-nums">{r.inquiries}</Td>
                  <Td className="tabular-nums">{r.contacted}</Td>
                  <Td className="tabular-nums">{r.applied}</Td>
                  <Td className="tabular-nums">{r.admitted}</Td>
                  <Td className="tabular-nums">{pct(r.admitted, r.inquiries)}</Td>
                  <Td className="tabular-nums">{r.lost}</Td>
                </tr>
              ))}
            </Table>
          </Card>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Why families were lost" flush>
              {!d.data.lostReasons.filter((r) => r.reason !== 'admitted').length ? (
                <p className="p-4 text-sm text-slate-600">No inquiries were closed as lost.</p>
              ) : (
                <Table head={['Reason', 'Families']}>
                  {d.data.lostReasons
                    .filter((r) => r.reason !== 'admitted')
                    .map((r) => (
                      <tr key={r.reason}>
                        <Td>{LOST_REASON_LABEL[r.reason] ?? r.reason}</Td>
                        <Td className="tabular-nums">{r.n}</Td>
                      </tr>
                    ))}
                </Table>
              )}
            </Card>
            <Card title="By person following up" flush>
              <Table head={['Person', 'Inquiries', 'Admitted', 'Overdue now']}>
                {d.data.byPerson.map((r) => (
                  <tr key={r.name}>
                    <Td>{r.name}</Td>
                    <Td className="tabular-nums">{r.inquiries}</Td>
                    <Td className="tabular-nums">{r.admitted}</Td>
                    <Td className="tabular-nums">{r.overdue}</Td>
                  </tr>
                ))}
              </Table>
            </Card>
          </div>
          <Card title="By month" flush>
            <Table head={['Month', 'Inquiries', 'Admitted']}>
              {d.data.byMonth.map((r) => (
                <tr key={r.month}>
                  <Td>{r.month}</Td>
                  <Td className="tabular-nums">{r.inquiries}</Td>
                  <Td className="tabular-nums">{r.admitted}</Td>
                </tr>
              ))}
            </Table>
          </Card>
        </div>
      )}
    </>
  );
}
