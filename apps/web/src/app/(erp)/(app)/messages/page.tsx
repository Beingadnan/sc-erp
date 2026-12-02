'use client';

import Link from 'next/link';
import { useState } from 'react';
import { dateTime } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { CHANNEL_LABEL, EVENT_LABEL } from '@/components/messages/labels';
import type { Channel } from '@/components/messages/labels';
import {
  Alert,
  Badge,
  ButtonLink,
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
  Table,
  Td,
} from '@/components/ui';

interface SentRow {
  id: string;
  kind: 'manual' | 'automatic';
  event: string | null;
  title: string;
  body: string;
  channels: Channel[];
  recipients: number;
  createdAt: string;
  sentBy: string | null;
  sent: number;
  queued: number;
  failed: number;
  skipped: number;
}

const KINDS = [
  ['', 'All'],
  ['manual', 'Written by staff'],
  ['automatic', 'Automatic'],
] as const;

export default function SentMessagesPage() {
  const { campus, picker } = useCampus();
  const [kind, setKind] = useState<'' | 'manual' | 'automatic'>('');
  const list = useApi<SentRow[]>(
    campus ? `/messages?campusId=${campus.id}${kind ? `&kind=${kind}` : ''}` : null,
  );

  return (
    <>
      <PageHeader
        title="Sent messages"
        description="Everything sent from this school, with how many reached people on each channel."
        actions={
          <div className="flex items-center gap-2">
            {picker}
            <ButtonLink href="/messages/new" variant="primary">
              Compose
            </ButtonLink>
          </div>
        }
      />
      <div role="tablist" className="mb-4 flex w-fit gap-1 rounded-lg bg-slate-100 p-1 text-sm">
        {KINDS.map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={kind === k}
            onClick={() => setKind(k)}
            className={`rounded-md px-3 py-1.5 ${kind === k ? 'bg-white font-medium shadow-sm' : 'text-slate-600'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {list.error ? (
        <Alert>{list.error.message}</Alert>
      ) : !list.data ? (
        <Skeleton rows={6} />
      ) : !list.data.length ? (
        <EmptyState title="Nothing sent yet">
          Write to parents or staff from Compose. Automatic messages (absences, receipts, results)
          appear here as they go out.
        </EmptyState>
      ) : (
        <Card>
          <Table head={['Message', 'Channels', 'People', 'Delivered', 'When']}>
            {list.data.map((m) => (
              <tr key={m.id}>
                <Td>
                  <Link
                    href={`/messages/${m.id}`}
                    className="font-medium text-brand-700 hover:underline"
                  >
                    {m.title}
                  </Link>
                  <span className="mt-0.5 block max-w-md truncate text-xs text-slate-500">
                    {m.kind === 'automatic' ? (
                      <Badge tone="blue">{EVENT_LABEL[m.event ?? ''] ?? 'Automatic'}</Badge>
                    ) : (
                      m.sentBy
                    )}{' '}
                    {m.body}
                  </span>
                </Td>
                <Td className="text-sm whitespace-nowrap">
                  {m.channels.map((c) => CHANNEL_LABEL[c]).join(', ')}
                </Td>
                <Td className="tabular-nums">{m.recipients}</Td>
                <Td className="text-sm whitespace-nowrap">
                  <span className="text-emerald-700">{m.sent} sent</span>
                  {m.queued > 0 && <span className="text-amber-700"> · {m.queued} waiting</span>}
                  {m.failed > 0 && <span className="text-red-700"> · {m.failed} failed</span>}
                  {m.skipped > 0 && <span className="text-slate-500"> · {m.skipped} skipped</span>}
                </Td>
                <Td className="text-sm whitespace-nowrap text-slate-600">
                  {dateTime(m.createdAt)}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </>
  );
}
