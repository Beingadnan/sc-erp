'use client';

import { useState } from 'react';
import { DESK_LOG_LABEL } from '@school-erp/validation';
import type { DeskLogKind } from '@school-erp/validation';
import { del, patch, post } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  SelectField,
  Skeleton,
  Table,
  Td,
  toast,
} from '@/components/ui';

interface LogRow {
  id: string;
  kind: DeskLogKind;
  onDate: string;
  party: string;
  phone: string;
  subject: string;
  reference: string;
  note: string;
  followUpOn: string | null;
  done: boolean;
  enteredBy: string | null;
  mine: boolean;
}

const EMPTY = {
  kind: 'call_in' as DeskLogKind,
  onDate: localToday(),
  party: '',
  phone: '',
  subject: '',
  reference: '',
  followUpOn: '',
};

/** Phone calls and post in and out, with follow-ups that come back on their day. */
export default function CallsAndPostPage() {
  const { campus, picker } = useCampus();
  const [view, setView] = useState<'day' | 'followups'>('day');
  const [day, setDay] = useState(localToday());
  const list = useApi<{ items: LogRow[]; followUpsDue: number }>(
    campus
      ? `/front-office/logs?campusId=${campus.id}${view === 'followups' ? '&followUps=true' : `&from=${day}&to=${day}`}`
      : null,
  );
  const [f, setF] = useState(EMPTY);
  const act = useAction();
  const row = useAction();
  const err = act.error?.fields ?? {};
  const isPost = f.kind.startsWith('post');

  return (
    <>
      <PageHeader
        title="Calls & post"
        description="A note of each call and each letter or courier, so nothing is forgotten."
        actions={picker}
      />
      <Card title="New entry" className="mb-6">
        <form
          className="grid gap-4 sm:grid-cols-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!campus) return;
            const r = await act.run(() =>
              post('/front-office/logs', {
                campusId: campus.id,
                ...f,
                party: f.party.trim(),
                subject: f.subject.trim(),
                followUpOn: f.followUpOn || null,
              }),
            );
            if (!r) return;
            toast.success('Saved');
            setF({ ...EMPTY, kind: f.kind });
            await list.reload();
          }}
        >
          <SelectField
            label="Type"
            value={f.kind}
            onChange={(e) => setF({ ...f, kind: e.target.value as DeskLogKind })}
          >
            {Object.entries(DESK_LOG_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </SelectField>
          <Field
            label="Date"
            type="date"
            max={localToday()}
            value={f.onDate}
            error={err.onDate}
            onChange={(e) => setF({ ...f, onDate: e.target.value })}
          />
          <Field
            label={isPost ? (f.kind === 'post_in' ? 'From' : 'To') : 'Caller / called'}
            maxLength={80}
            value={f.party}
            error={err.party}
            onChange={(e) => setF({ ...f, party: e.target.value })}
          />
          <Field
            label="Mobile"
            inputMode="numeric"
            maxLength={10}
            value={f.phone}
            error={err.phone}
            onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, '') })}
          />
          <Field
            label="About"
            maxLength={200}
            value={f.subject}
            error={err.subject}
            onChange={(e) => setF({ ...f, subject: e.target.value })}
          />
          {isPost ? (
            <Field
              label="Tracking / reference no."
              maxLength={60}
              value={f.reference}
              onChange={(e) => setF({ ...f, reference: e.target.value })}
            />
          ) : (
            <Field
              label="Follow up on"
              type="date"
              min={f.onDate}
              value={f.followUpOn}
              error={err.followUpOn}
              onChange={(e) => setF({ ...f, followUpOn: e.target.value })}
            />
          )}
          <div className="sm:col-span-3">
            {act.error && !Object.keys(err).length && (
              <Alert className="mb-3">{act.error.message}</Alert>
            )}
            <Button
              type="submit"
              loading={act.pending}
              disabled={f.party.trim().length < 2 || f.subject.trim().length < 2}
            >
              Save
            </Button>
          </div>
        </form>
      </Card>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="w-48">
          <Field
            label="Day"
            type="date"
            max={localToday()}
            disabled={view === 'followups'}
            value={day}
            onChange={(e) => e.target.value && setDay(e.target.value)}
          />
        </div>
        <Button
          variant={view === 'followups' ? 'primary' : 'secondary'}
          aria-pressed={view === 'followups'}
          onClick={() => setView(view === 'followups' ? 'day' : 'followups')}
        >
          Follow-ups due ({list.data?.followUpsDue ?? 0})
        </Button>
      </div>
      {row.error && <Alert className="mb-3">{row.error.message}</Alert>}
      {list.error && <Alert>{list.error.message}</Alert>}
      {!list.data ? (
        !list.error && <Skeleton rows={4} />
      ) : !list.data.items.length ? (
        <EmptyState
          title={view === 'followups' ? 'No follow-ups due' : 'Nothing written this day'}
        />
      ) : (
        <Card flush>
          <Table head={['Date', 'Type', 'Who', 'About', 'Follow up', '']}>
            {list.data.items.map((l) => (
              <tr key={l.id}>
                <Td className="whitespace-nowrap">{l.onDate}</Td>
                <Td className="whitespace-nowrap">{DESK_LOG_LABEL[l.kind]}</Td>
                <Td>
                  <p className="font-medium">{l.party}</p>
                  <p className="text-xs text-slate-500">{l.phone}</p>
                </Td>
                <Td>
                  {l.subject}
                  {l.reference && (
                    <span className="block text-xs text-slate-500">Ref. {l.reference}</span>
                  )}
                </Td>
                <Td className="whitespace-nowrap">
                  {l.followUpOn ? (
                    l.done ? (
                      <Badge tone="green">Done</Badge>
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        <Badge tone={l.followUpOn <= localToday() ? 'amber' : 'neutral'}>
                          {l.followUpOn}
                        </Badge>
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={row.pending}
                          onClick={async () => {
                            if (
                              await row.run(() =>
                                patch(`/front-office/logs/${l.id}`, { done: true }),
                              )
                            )
                              await list.reload();
                          }}
                        >
                          Mark done
                        </Button>
                      </span>
                    )
                  ) : (
                    '—'
                  )}
                </Td>
                <Td className="text-right">
                  {l.mine && (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={row.pending}
                      onClick={async () => {
                        if (await row.run(() => del(`/front-office/logs/${l.id}`)))
                          await list.reload();
                      }}
                    >
                      Delete
                    </Button>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </>
  );
}
