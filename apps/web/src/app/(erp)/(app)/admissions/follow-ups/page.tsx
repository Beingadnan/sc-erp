'use client';

import Link from 'next/link';
import { useState } from 'react';
import { INTEREST_LABEL } from '@school-erp/validation';
import type { Interest } from '@school-erp/validation';
import { useApi } from '@/lib/use-api';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
  Table,
  Td,
} from '@/components/ui';

interface Due {
  id: string;
  parentName: string;
  phone: string;
  studentName: string | null;
  classSought: string | null;
  source: string;
  status: string;
  interest: Interest;
  nextFollowUpOn: string | null;
  assignedName: string | null;
  lastOutcome: string | null;
  due: 'overdue' | 'today' | 'untouched';
}

const DUE = {
  overdue: { label: 'Overdue', tone: 'red' },
  today: { label: 'Today', tone: 'amber' },
  untouched: { label: 'Not yet called', tone: 'blue' },
} as const;

/** Families to call today: follow-ups that are due or overdue, and new inquiries nobody has called. */
export default function FollowUpsPage() {
  const [mine, setMine] = useState(false);
  const list = useApi<{ items: Due[]; today: string | null }>(
    `/crm/follow-ups${mine ? '?mine=true' : ''}`,
  );
  return (
    <>
      <PageHeader
        title="Follow-ups"
        description="Keen families first. Log each call on the inquiry and set the next date."
        actions={
          <Button
            variant={mine ? 'primary' : 'secondary'}
            aria-pressed={mine}
            onClick={() => setMine(!mine)}
          >
            Only mine
          </Button>
        }
      />
      {list.error && <Alert>{list.error.message}</Alert>}
      {!list.data ? (
        !list.error && <Skeleton rows={5} />
      ) : !list.data.items.length ? (
        <EmptyState
          title="No one to call today"
          description="Follow-ups appear here on their day."
        />
      ) : (
        <Card flush>
          <Table head={['Family', 'Class', 'Keen', 'Due', 'Last time', 'With']}>
            {list.data.items.map((r) => (
              <tr key={r.id}>
                <Td>
                  <Link
                    className="font-medium text-brand-700 hover:underline"
                    href={`/admissions/inquiries/${r.id}`}
                  >
                    {r.parentName}
                  </Link>
                  <a
                    href={`tel:${r.phone}`}
                    className="block text-xs text-slate-500 hover:underline"
                  >
                    {r.phone}
                  </a>
                </Td>
                <Td>
                  {r.classSought ?? '—'}
                  {r.studentName && (
                    <span className="block text-xs text-slate-500">{r.studentName}</span>
                  )}
                </Td>
                <Td>
                  <Badge
                    tone={
                      r.interest === 'hot' ? 'red' : r.interest === 'warm' ? 'amber' : 'neutral'
                    }
                  >
                    {INTEREST_LABEL[r.interest]}
                  </Badge>
                </Td>
                <Td className="whitespace-nowrap">
                  <Badge tone={DUE[r.due].tone}>{DUE[r.due].label}</Badge>
                  {r.due === 'overdue' && r.nextFollowUpOn && (
                    <span className="block text-xs text-slate-500">since {r.nextFollowUpOn}</span>
                  )}
                </Td>
                <Td className="max-w-xs text-slate-700">{r.lastOutcome ?? '—'}</Td>
                <Td>{r.assignedName ?? <span className="text-slate-500">Nobody</span>}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </>
  );
}
