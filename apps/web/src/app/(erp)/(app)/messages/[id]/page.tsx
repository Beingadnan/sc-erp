'use client';

import Link from 'next/link';
import { use, useMemo, useState } from 'react';
import { dateTime } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { CHANNEL_LABEL, DELIVERY_TONE, EVENT_LABEL } from '@/components/messages/labels';
import type { Channel } from '@/components/messages/labels';
import { Alert, Badge, Card, PageHeader, SelectField, Skeleton, Table, Td } from '@/components/ui';

interface Detail {
  id: string;
  kind: 'manual' | 'automatic';
  event: string | null;
  title: string;
  body: string;
  channels: Channel[];
  recipients: number;
  createdAt: string;
  deliveries: Array<{
    id: string;
    recipientName: string;
    channel: Channel;
    address: string;
    status: string;
    error: string | null;
    attempts: number;
    sentAt: string | null;
  }>;
}

const STATUS_LABEL: Record<string, string> = {
  queued: 'Waiting',
  sent: 'Sent',
  delivered: 'Delivered',
  failed: 'Failed',
  skipped: 'Skipped',
};

export default function MessageDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const m = useApi<Detail>(`/messages/${id}`);
  const [status, setStatus] = useState('');
  const rows = useMemo(
    () => (m.data?.deliveries ?? []).filter((d) => !status || d.status === status),
    [m.data, status],
  );

  if (m.error)
    return (
      <Alert>
        {m.error.status === 404
          ? 'This message does not exist or is not yours to see.'
          : m.error.message}
      </Alert>
    );
  if (!m.data) return <Skeleton rows={8} />;
  const d = m.data;
  const count = (s: string) => d.deliveries.filter((x) => x.status === s).length;

  return (
    <>
      <PageHeader
        title={d.title}
        description={`${d.kind === 'automatic' ? `Automatic · ${EVENT_LABEL[d.event ?? ''] ?? ''}` : 'Written by staff'} · ${dateTime(d.createdAt)} · ${d.recipients} ${d.recipients === 1 ? 'person' : 'people'}`}
        actions={
          <Link href="/messages" className="text-sm text-brand-700 hover:underline">
            ← Sent messages
          </Link>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <Card
          title="Deliveries"
          description="Phone numbers and emails are partly hidden."
          actions={
            <SelectField
              label="Show"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-40"
            >
              <option value="">All ({d.deliveries.length})</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v} ({count(k)})
                </option>
              ))}
            </SelectField>
          }
        >
          <Table head={['Person', 'Channel', 'To', 'Status']}>
            {rows.map((x) => (
              <tr key={x.id}>
                <Td>{x.recipientName}</Td>
                <Td>{CHANNEL_LABEL[x.channel]}</Td>
                <Td className="font-mono text-xs text-slate-600">{x.address || '—'}</Td>
                <Td>
                  <Badge tone={DELIVERY_TONE[x.status]}>{STATUS_LABEL[x.status] ?? x.status}</Badge>
                  {x.error && (
                    <span className="mt-0.5 block text-xs text-slate-500">{x.error}</span>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Text">
          <p className="text-sm whitespace-pre-wrap text-slate-700">{d.body}</p>
          <p className="mt-3 text-xs text-slate-500">
            Sent by {d.channels.map((c) => CHANNEL_LABEL[c]).join(', ')}. Placeholders were filled
            in for each person.
          </p>
        </Card>
      </div>
    </>
  );
}
