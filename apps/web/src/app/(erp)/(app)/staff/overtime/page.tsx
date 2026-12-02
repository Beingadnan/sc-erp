'use client';

import { useState } from 'react';
import { post } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import { monthLabel } from '@/components/payroll/labels';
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

interface OvertimeRow {
  id: string;
  membershipId: string;
  name: string;
  onDate: string;
  days: string;
  note: string;
  status: 'pending' | 'approved' | 'rejected';
}

const TONE = { pending: 'amber', approved: 'green', rejected: 'red' } as const;
const LABEL = { pending: 'Waiting', approved: 'Approved', rejected: 'Not approved' } as const;

/**
 * Extra days worked (exam duty, annual-day rehearsals). Staff enter their own; the office
 * approves them, or enters them for someone directly. Approved days are paid in that month's payroll.
 */
export default function OvertimePage() {
  const { campus, picker } = useCampus();
  const [month, setMonth] = useState(localToday().slice(0, 7));
  const list = useApi<{ items: OvertimeRow[]; canDecide: boolean }>(
    campus ? `/payroll/overtime?campusId=${campus.id}&month=${month}` : null,
  );
  const staff = useApi<{ items: Array<{ membershipId: string; name: string }> }>(
    campus && list.data?.canDecide ? `/payroll/staff?campusId=${campus.id}` : null,
  );
  const [f, setF] = useState({ onDate: localToday(), days: 1, note: '', membershipId: '' });
  const act = useAction();
  const decide = useAction();

  return (
    <>
      <PageHeader
        title="Overtime"
        description="Extra days worked, paid at the overtime rate in the payroll settings once approved."
        actions={picker}
      />
      <Card title="Enter overtime" className="mb-6">
        <form
          className="grid gap-4 sm:grid-cols-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!campus) return;
            const r = await act.run(() =>
              post('/payroll/overtime', {
                campusId: campus.id,
                onDate: f.onDate,
                days: f.days,
                note: f.note.trim(),
                ...(f.membershipId ? { membershipId: f.membershipId } : {}),
              }),
            );
            if (r) {
              toast.success(f.membershipId ? 'Overtime entered' : 'Sent for approval');
              setF({ ...f, note: '' });
              await list.reload();
            }
          }}
        >
          {list.data?.canDecide && (
            <SelectField
              label="For"
              value={f.membershipId}
              onChange={(e) => setF({ ...f, membershipId: e.target.value })}
            >
              <option value="">Myself</option>
              {(staff.data?.items ?? []).map((s) => (
                <option key={s.membershipId} value={s.membershipId}>
                  {s.name}
                </option>
              ))}
            </SelectField>
          )}
          <Field
            label="Date"
            type="date"
            max={localToday()}
            value={f.onDate}
            onChange={(e) => setF({ ...f, onDate: e.target.value })}
          />
          <SelectField
            label="How much"
            value={String(f.days)}
            onChange={(e) => setF({ ...f, days: Number(e.target.value) })}
          >
            <option value="1">Full day</option>
            <option value="0.5">Half day</option>
          </SelectField>
          <Field
            label="What for"
            maxLength={200}
            value={f.note}
            onChange={(e) => setF({ ...f, note: e.target.value })}
          />
          <div className="sm:col-span-4">
            {act.error && <Alert className="mb-3">{act.error.message}</Alert>}
            <Button type="submit" loading={act.pending} disabled={f.note.trim().length < 3}>
              {f.membershipId ? 'Enter overtime' : 'Send for approval'}
            </Button>
          </div>
        </form>
      </Card>
      <div className="mb-3 w-48">
        <Field
          label="Month"
          type="month"
          max={localToday().slice(0, 7)}
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
      </div>
      {decide.error && <Alert className="mb-3">{decide.error.message}</Alert>}
      {list.error && <Alert>{list.error.message}</Alert>}
      {!list.data ? (
        !list.error && <Skeleton rows={4} />
      ) : !list.data.items.length ? (
        <EmptyState title={`No overtime in ${monthLabel(month)}`} />
      ) : (
        <Card flush>
          <Table head={['Date', 'Staff', 'Days', 'What for', 'Status', '']}>
            {list.data.items.map((o) => (
              <tr key={o.id}>
                <Td className="whitespace-nowrap">{o.onDate}</Td>
                <Td>{o.name}</Td>
                <Td className="tabular-nums">{Number(o.days) === 1 ? 'Full' : 'Half'}</Td>
                <Td>{o.note}</Td>
                <Td>
                  <Badge tone={TONE[o.status]}>{LABEL[o.status]}</Badge>
                </Td>
                <Td className="whitespace-nowrap text-right">
                  {list.data!.canDecide && o.status === 'pending' && (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={decide.pending}
                        onClick={async () => {
                          if (
                            await decide.run(() =>
                              post(`/payroll/overtime/${o.id}/decide`, { decision: 'approved' }),
                            )
                          )
                            await list.reload();
                        }}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={decide.pending}
                        onClick={async () => {
                          if (
                            await decide.run(() =>
                              post(`/payroll/overtime/${o.id}/decide`, { decision: 'rejected' }),
                            )
                          )
                            await list.reload();
                        }}
                      >
                        Reject
                      </Button>
                    </>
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
