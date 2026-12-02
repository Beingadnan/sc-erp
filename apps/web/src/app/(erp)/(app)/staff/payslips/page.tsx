'use client';

import { useApi } from '@/lib/use-api';
import { inr } from '@/components/fees/money';
import { RUN_STATUS_LABEL, RUN_STATUS_TONE, monthLabel } from '@/components/payroll/labels';
import type { RunStatus } from '@/components/payroll/labels';
import { Alert, Badge, Card, EmptyState, PageHeader, Skeleton, Table, Td } from '@/components/ui';

interface MySlip {
  id: string;
  month: string;
  status: RunStatus;
  workingDays: string;
  lopDays: string;
  gross: number;
  deductions: number;
  net: number;
}

/** A staff member's own payslips, once the month's payroll is approved. */
export default function MyPayslipsPage() {
  const list = useApi<{ items: MySlip[] }>('/payroll/slips/mine');
  return (
    <>
      <PageHeader
        title="My payslips"
        description="Payslips appear here once the school approves the month's payroll."
      />
      {list.error && <Alert>{list.error.message}</Alert>}
      {!list.data ? (
        !list.error && <Skeleton rows={4} />
      ) : !list.data.items.length ? (
        <EmptyState title="No payslips yet" />
      ) : (
        <Card flush>
          <Table head={['Month', 'Status', 'Loss of pay', 'Gross', 'Deductions', 'Net pay', '']}>
            {list.data.items.map((s) => (
              <tr key={s.id}>
                <Td className="font-medium">{monthLabel(s.month)}</Td>
                <Td>
                  <Badge tone={RUN_STATUS_TONE[s.status]}>
                    {s.status === 'approved' ? 'Approved' : RUN_STATUS_LABEL[s.status]}
                  </Badge>
                </Td>
                <Td className="tabular-nums">
                  {Number(s.lopDays) ? `${Number(s.lopDays)} days` : '—'}
                </Td>
                <Td className="tabular-nums">{inr(s.gross)}</Td>
                <Td className="tabular-nums">{inr(s.deductions)}</Td>
                <Td className="font-medium tabular-nums">{inr(s.net)}</Td>
                <Td className="text-right">
                  <a
                    className="text-sm text-brand-700 hover:underline"
                    href={`/api/v1/payroll/slips/${s.id}/pdf`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Download PDF
                  </a>
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </>
  );
}
