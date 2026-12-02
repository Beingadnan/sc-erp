'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import { inr } from '@/components/fees/money';
import {
  RUN_STATUS_LABEL,
  RUN_STATUS_TONE,
  lastMonth,
  monthLabel,
} from '@/components/payroll/labels';
import type { RunStatus } from '@/components/payroll/labels';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  Skeleton,
  Table,
  Td,
  toast,
} from '@/components/ui';

interface RunRow {
  id: string;
  month: string;
  status: RunStatus;
  gross: number;
  deductions: number;
  net: number;
  employerCost: number;
  staff: number;
  paidOn: string | null;
}

/** Monthly payrolls: work one out, then open it to check, approve and pay. */
export default function PayrollPage() {
  const router = useRouter();
  const { campus, picker } = useCampus();
  const list = useApi<{ items: RunRow[] }>(campus ? `/payroll/runs?campusId=${campus.id}` : null);
  const [month, setMonth] = useState(lastMonth(localToday()));
  const act = useAction();

  return (
    <>
      <PageHeader
        title="Payroll"
        description="Salaries from each person's salary structure, staff attendance, unpaid leave and overtime. A payroll is approved by someone other than the person who prepared it."
        actions={picker}
      />
      <Card title="Work out a month" className="mb-6">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!campus) return;
            const r = await act.run(() =>
              post<{ id: string; slips: number; skipped: string[] }>('/payroll/runs', {
                campusId: campus.id,
                month,
              }),
            );
            if (!r) return;
            const done = r as { id: string; slips: number; skipped: string[] };
            toast.success(
              `${done.slips} payslips worked out${done.skipped.length ? `; ${done.skipped.length} without a salary skipped` : ''}`,
            );
            router.push(`/payroll/${done.id}`);
          }}
        >
          <div className="w-48">
            <Field
              label="Month"
              type="month"
              max={localToday().slice(0, 7)}
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </div>
          <Button type="submit" loading={act.pending} disabled={!month || !campus}>
            Work out payroll
          </Button>
          <p className="basis-full text-sm text-slate-600">
            Working a draft month out again picks up attendance and leave changes, and keeps any
            arrears or one-off deductions you added.
          </p>
          {act.error && (
            <div className="basis-full">
              <Alert>{act.error.message}</Alert>
            </div>
          )}
        </form>
      </Card>
      {list.error && <Alert>{list.error.message}</Alert>}
      {!list.data ? (
        !list.error && <Skeleton rows={4} />
      ) : !list.data.items.length ? (
        <EmptyState
          title="No payrolls yet"
          description={
            <>
              Add salary structures on{' '}
              <Link className="underline" href="/payroll/staff">
                Salaries &amp; bank details
              </Link>
              , then work out the first month above.
            </>
          }
        />
      ) : (
        <Card flush>
          <Table
            head={['Month', 'Status', 'Staff', 'Gross', 'Deductions', 'Net pay', 'Cost to school']}
          >
            {list.data.items.map((r) => (
              <tr key={r.id}>
                <Td>
                  <Link
                    className="font-medium text-brand-700 hover:underline"
                    href={`/payroll/${r.id}`}
                  >
                    {monthLabel(r.month)}
                  </Link>
                </Td>
                <Td>
                  <Badge tone={RUN_STATUS_TONE[r.status]}>{RUN_STATUS_LABEL[r.status]}</Badge>
                  {r.paidOn && <span className="ml-2 text-xs text-slate-500">on {r.paidOn}</span>}
                </Td>
                <Td className="tabular-nums">{r.staff}</Td>
                <Td className="tabular-nums">{inr(r.gross)}</Td>
                <Td className="tabular-nums">{inr(r.deductions)}</Td>
                <Td className="font-medium tabular-nums">{inr(r.net)}</Td>
                <Td className="tabular-nums">{inr(r.gross + r.employerCost)}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </>
  );
}
