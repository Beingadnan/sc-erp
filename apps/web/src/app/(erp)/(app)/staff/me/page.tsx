'use client';

import Link from 'next/link';
import { useState } from 'react';
import { STAFF_STATUS_LABEL } from '@school-erp/validation';
import type { StaffStatus } from '@school-erp/validation';
import { post } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAction, useApi } from '@/lib/use-api';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Field,
  PageHeader,
  SelectField,
  Skeleton,
  TextareaField,
  toast,
} from '@/components/ui';
import { STATUS_TONE, getLocation } from '@/components/staff/labels';

interface MyAttendance {
  campuses: Array<{
    campusId: string;
    campusName: string;
    today: string;
    selfCheckIn: boolean;
    requireQr: boolean;
    needsLocation: boolean;
    todayRecord: {
      status: StaffStatus;
      checkInAt: string | null;
      checkOutAt: string | null;
    } | null;
    days: Array<{
      onDate: string;
      status: StaffStatus;
      checkInAt: string | null;
      checkOutAt: string | null;
    }>;
  }>;
}
interface Balance {
  leaveTypeId: string;
  code: string;
  name: string;
  paid: boolean;
  allowed: number | null;
  used: number;
  pending: number;
  available: number | null;
}
interface MyLeave {
  campuses: Array<{
    campusId: string;
    campusName: string;
    year: { name: string } | null;
    balances: Balance[];
  }>;
  requests: Array<{
    id: string;
    fromDate: string;
    toDate: string;
    halfDay: boolean;
    days: string;
    reason: string;
    status: 'pending' | 'approved' | 'rejected' | 'cancelled';
    decisionNote: string;
    typeName: string;
  }>;
}

const REQ_TONE = {
  pending: 'amber',
  approved: 'green',
  rejected: 'red',
  cancelled: 'neutral',
} as const;
const time = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';

export default function MyDayPage() {
  const att = useApi<MyAttendance>('/staff/attendance/me');
  const leave = useApi<MyLeave>('/staff/leave/me');
  const check = useAction();
  const [applying, setApplying] = useState(false);

  return (
    <>
      <PageHeader
        title="My day & leave"
        description="Check in, see your attendance this month, and apply for leave."
        actions={
          <Link href="/staff/tasks" className="text-sm font-medium text-brand-700 hover:underline">
            My tasks
          </Link>
        }
      />
      {att.error && <Alert>{att.error.message}</Alert>}
      {!att.data ? (
        !att.error && <Skeleton rows={4} />
      ) : !att.data.campuses.length ? (
        <EmptyState title="You are not on the staff of any campus" />
      ) : (
        <div className="flex flex-col gap-6">
          {att.data.campuses.map((c) => (
            <Card key={c.campusId} title={att.data!.campuses.length > 1 ? c.campusName : 'Today'}>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  {c.todayRecord ? (
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <Badge tone={STATUS_TONE[c.todayRecord.status]}>
                        {STAFF_STATUS_LABEL[c.todayRecord.status]}
                      </Badge>
                      {c.todayRecord.checkInAt && (
                        <span>In at {time(c.todayRecord.checkInAt)}</span>
                      )}
                      {c.todayRecord.checkOutAt && (
                        <span>Out at {time(c.todayRecord.checkOutAt)}</span>
                      )}
                    </p>
                  ) : (
                    <p className="text-sm text-slate-600">Not marked yet today.</p>
                  )}
                </div>
                {c.selfCheckIn &&
                  c.todayRecord?.status !== 'on_leave' &&
                  (c.requireQr ? (
                    <p className="max-w-xs text-sm text-slate-600">
                      Scan the code shown at reception with your phone camera to check{' '}
                      {c.todayRecord?.checkInAt ? 'out' : 'in'}.
                    </p>
                  ) : (
                    <Button
                      loading={check.pending}
                      onClick={async () => {
                        const loc = c.needsLocation ? await getLocation() : null;
                        const r = await check.run(() =>
                          post<{ action: 'in' | 'out' }>('/staff/attendance/check-in', {
                            campusId: c.campusId,
                            ...(loc ?? {}),
                          }),
                        );
                        if (r) {
                          toast.success(
                            (r as { action: string }).action === 'in'
                              ? 'Checked in'
                              : 'Checked out',
                          );
                          await att.reload();
                        }
                      }}
                    >
                      {c.todayRecord?.checkInAt ? 'Check out' : 'Check in'}
                    </Button>
                  ))}
              </div>
              {check.error && (
                <div className="mt-3">
                  <Alert>{check.error.message}</Alert>
                </div>
              )}
              {c.days.length > 0 && (
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm font-medium text-slate-700">
                    This month ({c.days.length} day{c.days.length === 1 ? '' : 's'} marked)
                  </summary>
                  <ul className="mt-2 divide-y divide-slate-100 text-sm">
                    {c.days.map((d) => (
                      <li key={d.onDate} className="flex items-center justify-between py-1.5">
                        <span>{formatDate(d.onDate)}</span>
                        <span className="flex items-center gap-2 text-slate-600">
                          {d.checkInAt && <span>{time(d.checkInAt)}</span>}
                          <Badge tone={STATUS_TONE[d.status]}>{STAFF_STATUS_LABEL[d.status]}</Badge>
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </Card>
          ))}
        </div>
      )}

      <div className="mt-8 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Leave</h2>
        {leave.data?.campuses.length ? (
          <Button onClick={() => setApplying(true)}>Apply for leave</Button>
        ) : null}
      </div>
      {leave.error && <Alert>{leave.error.message}</Alert>}
      {!leave.data ? (
        !leave.error && <Skeleton rows={4} />
      ) : (
        <div className="mt-3 flex flex-col gap-6">
          {leave.data.campuses.map((c) =>
            !c.balances.length ? (
              <Alert key={c.campusId} tone="info">
                The school has not set up leave types yet.
              </Alert>
            ) : (
              <div key={c.campusId} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {c.balances.map((b) => (
                  <div
                    key={b.leaveTypeId}
                    className="rounded-xl border border-slate-200 bg-white p-4"
                  >
                    <p className="text-sm text-slate-600">{b.name}</p>
                    <p className="mt-1 text-2xl font-semibold">
                      {b.available === null ? 'No limit' : b.available}
                    </p>
                    <p className="text-xs text-slate-500">
                      {b.used} used
                      {b.pending > 0 && `, ${b.pending} waiting for approval`}
                    </p>
                  </div>
                ))}
              </div>
            ),
          )}
          {applying && (
            <ApplyForm
              campuses={leave.data.campuses}
              onClose={() => setApplying(false)}
              onDone={async () => {
                setApplying(false);
                await Promise.all([leave.reload(), att.reload()]);
              }}
            />
          )}
          <Card title="My applications" flush>
            {!leave.data.requests.length ? (
              <p className="p-4 text-sm text-slate-600">No leave applied for yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {leave.data.requests.map((r) => (
                  <li
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <div>
                      <p className="font-medium">
                        {r.typeName}: {formatDate(r.fromDate)}
                        {r.toDate !== r.fromDate && ` to ${formatDate(r.toDate)}`}
                        {r.halfDay && ' (half day)'}
                      </p>
                      <p className="text-slate-600">{r.reason}</p>
                      {r.decisionNote && (
                        <p className="text-xs text-slate-500">Note: {r.decisionNote}</p>
                      )}
                    </div>
                    <span className="flex items-center gap-3">
                      <Badge tone={REQ_TONE[r.status]}>
                        {r.status[0]!.toUpperCase() + r.status.slice(1)}
                      </Badge>
                      {(r.status === 'pending' || r.status === 'approved') && (
                        <CancelButton id={r.id} onDone={() => void leave.reload()} />
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

function CancelButton({ id, onDone }: { id: string; onDone: () => void }) {
  const act = useAction();
  return (
    <>
      <button
        type="button"
        className="text-sm text-slate-500 hover:text-red-700"
        disabled={act.pending}
        onClick={async () => {
          if (await act.run(() => post(`/staff/leave/requests/${id}/cancel`, {}))) onDone();
        }}
      >
        Cancel
      </button>
      {act.error && <span className="text-xs text-red-700">{act.error.message}</span>}
    </>
  );
}

function ApplyForm({
  campuses,
  onClose,
  onDone,
}: {
  campuses: MyLeave['campuses'];
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [campusId, setCampusId] = useState(campuses[0]!.campusId);
  const balances = campuses.find((c) => c.campusId === campusId)?.balances ?? [];
  const [form, setForm] = useState({
    leaveTypeId: balances[0]?.leaveTypeId ?? '',
    fromDate: '',
    toDate: '',
    halfDay: false,
    reason: '',
  });
  const act = useAction();
  const err = act.error?.fields ?? {};
  return (
    <Card title="Apply for leave">
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await act.run(() =>
            post<{ days: number }>('/staff/leave/requests', {
              campusId,
              ...form,
              toDate: form.halfDay ? form.fromDate : form.toDate || form.fromDate,
            }),
          );
          if (r) {
            toast.success(`Applied for ${(r as { days: number }).days} day(s)`);
            await onDone();
          }
        }}
      >
        {campuses.length > 1 && (
          <SelectField
            label="Campus"
            value={campusId}
            onChange={(e) => setCampusId(e.target.value)}
          >
            {campuses.map((c) => (
              <option key={c.campusId} value={c.campusId}>
                {c.campusName}
              </option>
            ))}
          </SelectField>
        )}
        <SelectField
          label="Leave type"
          value={form.leaveTypeId}
          onChange={(e) => setForm({ ...form, leaveTypeId: e.target.value })}
        >
          {balances.map((b) => (
            <option key={b.leaveTypeId} value={b.leaveTypeId}>
              {b.name} ({b.available === null ? 'no limit' : `${b.available} left`})
            </option>
          ))}
        </SelectField>
        <Field
          label="From"
          type="date"
          required
          value={form.fromDate}
          error={err.fromDate}
          onChange={(e) => setForm({ ...form, fromDate: e.target.value })}
        />
        {!form.halfDay && (
          <Field
            label="To"
            type="date"
            min={form.fromDate}
            value={form.toDate}
            error={err.toDate}
            hint="Leave empty for one day."
            onChange={(e) => setForm({ ...form, toDate: e.target.value })}
          />
        )}
        <Checkbox
          label="Half day"
          checked={form.halfDay}
          onChange={(e) => setForm({ ...form, halfDay: e.target.checked })}
        />
        <div className="sm:col-span-2">
          <TextareaField
            label="Reason"
            required
            rows={2}
            maxLength={500}
            value={form.reason}
            error={err.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
          />
        </div>
        {act.error && !Object.keys(err).length && (
          <div className="sm:col-span-2">
            <Alert>{act.error.message}</Alert>
          </div>
        )}
        <div className="flex gap-2 sm:col-span-2">
          <Button
            type="submit"
            loading={act.pending}
            disabled={!form.fromDate || form.reason.trim().length < 3}
          >
            Apply
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
