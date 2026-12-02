'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { STAFF_STATUS_LABEL } from '@school-erp/validation';
import type { StaffStatus } from '@school-erp/validation';
import { put } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import { STATUS_TONE, getLocation } from '@/components/staff/labels';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Field,
  PageHeader,
  Skeleton,
  Table,
  Td,
  toast,
} from '@/components/ui';

interface DayRow {
  membershipId: string;
  name: string;
  designation: string | null;
  record: {
    status: StaffStatus;
    source: 'office' | 'self' | 'leave';
    note: string;
    checkInAt: string | null;
    checkOutAt: string | null;
  } | null;
}
interface Settings {
  startsAt: string;
  lateAfterMinutes: number;
  halfDayAfter: string | null;
  selfCheckIn: boolean;
  requireQr: boolean;
  geoLat: number | null;
  geoLng: number | null;
  geoRadiusM: number | null;
}
type Mark = 'present' | 'late' | 'half_day' | 'absent' | '';
const MARKS: Array<[Exclude<Mark, ''>, string]> = [
  ['present', 'P'],
  ['late', 'L'],
  ['half_day', 'H'],
  ['absent', 'A'],
];
const time = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '';

export default function StaffAttendancePage() {
  const { campus, picker } = useCampus();
  const [tab, setTab] = useState<'day' | 'month' | 'rules'>('day');
  return (
    <>
      <PageHeader
        title="Staff attendance"
        description="Mark the day, see the month, and set how staff check in."
        actions={
          <div className="flex flex-wrap items-end gap-3">
            {picker}
            <Link
              href="/staff/attendance/qr"
              className="inline-flex h-8 items-center rounded-[4px] border border-slate-300 bg-white px-3 text-sm font-medium hover:bg-slate-50"
            >
              Reception QR
            </Link>
          </div>
        }
      />
      <div role="tablist" className="mb-4 flex gap-1 border-b border-slate-200">
        {(
          [
            ['day', 'Day'],
            ['month', 'Month'],
            ['rules', 'Rules'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
              tab === k
                ? 'border-brand-600 text-brand-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {!campus ? (
        <Skeleton rows={4} />
      ) : tab === 'day' ? (
        <DayTab campusId={campus.id} />
      ) : tab === 'month' ? (
        <MonthTab campusId={campus.id} />
      ) : (
        <RulesTab campusId={campus.id} />
      )}
    </>
  );
}

function DayTab({ campusId }: { campusId: string }) {
  const [onDate, setOnDate] = useState(localToday());
  const day = useApi<{ working: boolean; staff: DayRow[] }>(
    `/staff/attendance/day?campusId=${campusId}&onDate=${onDate}`,
  );
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [dirty, setDirty] = useState(false);
  const act = useAction();
  useEffect(() => {
    if (day.data) {
      setMarks(
        Object.fromEntries(
          day.data.staff.map((s) => [
            s.membershipId,
            s.record && s.record.status !== 'on_leave' ? (s.record.status as Mark) : '',
          ]),
        ),
      );
      setDirty(false);
    }
  }, [day.data]);
  const d = day.data;
  const save = async () => {
    if (!d) return;
    const changed = d.staff.filter(
      (s) =>
        s.record?.source !== 'leave' && (marks[s.membershipId] ?? '') !== (s.record?.status ?? ''),
    );
    if (!changed.length) return;
    const r = await act.run(() =>
      put('/staff/attendance/day', {
        campusId,
        onDate,
        marks: changed.map((s) => ({
          membershipId: s.membershipId,
          status: marks[s.membershipId] || null,
        })),
      }),
    );
    if (r) {
      toast.success('Attendance saved');
      await day.reload();
    }
  };
  return (
    <Card
      title="Day register"
      actions={
        <Field
          label="Date"
          type="date"
          max={localToday()}
          value={onDate}
          onChange={(e) => setOnDate(e.target.value)}
        />
      }
      flush
    >
      {act.error && (
        <div className="p-4">
          <Alert>{act.error.message}</Alert>
        </div>
      )}
      {!d ? (
        <div className="p-4">
          <Skeleton rows={6} />
        </div>
      ) : !d.staff.length ? (
        <div className="p-4">
          <EmptyState title="No staff on this campus yet" />
        </div>
      ) : (
        <>
          {!d.working && (
            <div className="p-4 pb-0">
              <Alert tone="info">This is a holiday or weekly off on the school calendar.</Alert>
            </div>
          )}
          <div className="flex flex-wrap gap-2 p-4 pb-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setMarks((m) =>
                  Object.fromEntries(
                    d.staff.map((s) => [
                      s.membershipId,
                      s.record?.source === 'leave' ? '' : m[s.membershipId] || 'present',
                    ]),
                  ),
                );
                setDirty(true);
              }}
            >
              Mark the rest present
            </Button>
          </div>
          <Table head={['Name', 'Check-in', 'Mark', '']}>
            {d.staff.map((s) => (
              <tr key={s.membershipId}>
                <Td>
                  <span className="font-medium">{s.name}</span>
                  {s.designation && (
                    <span className="block text-xs text-slate-500">{s.designation}</span>
                  )}
                </Td>
                <Td className="text-sm text-slate-600">
                  {s.record?.checkInAt ? (
                    <>
                      {time(s.record.checkInAt)}
                      {s.record.checkOutAt && ` – ${time(s.record.checkOutAt)}`}
                    </>
                  ) : (
                    ''
                  )}
                </Td>
                <Td>
                  {s.record?.source === 'leave' ? (
                    <Badge tone={STATUS_TONE[s.record.status]}>
                      {STAFF_STATUS_LABEL[s.record.status]} (approved leave)
                    </Badge>
                  ) : (
                    <div
                      role="radiogroup"
                      aria-label={`${s.name} attendance`}
                      className="flex gap-1"
                    >
                      {MARKS.map(([v, short]) => (
                        <button
                          key={v}
                          type="button"
                          role="radio"
                          aria-checked={marks[s.membershipId] === v}
                          title={STAFF_STATUS_LABEL[v]}
                          onClick={() => {
                            setMarks((m) => ({
                              ...m,
                              [s.membershipId]: m[s.membershipId] === v ? '' : v,
                            }));
                            setDirty(true);
                          }}
                          className={`size-8 rounded-md border text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand-600 ${
                            marks[s.membershipId] === v
                              ? v === 'absent'
                                ? 'border-red-600 bg-red-600 text-white'
                                : v === 'present'
                                  ? 'border-emerald-600 bg-emerald-600 text-white'
                                  : 'border-amber-500 bg-amber-500 text-white'
                              : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {short}
                        </button>
                      ))}
                    </div>
                  )}
                </Td>
                <Td className="text-xs text-slate-500">
                  {s.record?.source === 'self' && 'Self check-in'}
                </Td>
              </tr>
            ))}
          </Table>
          <div className="flex items-center gap-3 border-t border-slate-200 p-4">
            <Button onClick={save} loading={act.pending} disabled={!dirty}>
              Save
            </Button>
            <span className="text-xs text-slate-500">
              P present · L late · H half day · A absent
            </span>
          </div>
        </>
      )}
    </Card>
  );
}

function MonthTab({ campusId }: { campusId: string }) {
  const [month, setMonth] = useState(localToday().slice(0, 7));
  const m = useApi<{
    workingDays: number;
    rows: Array<{
      membershipId: string;
      name: string;
      designation: string | null;
      present: number;
      late: number;
      halfDay: number;
      absent: number;
      onLeave: number;
    }>;
  }>(`/staff/attendance/month?campusId=${campusId}&month=${month}`);
  return (
    <Card
      title="Month"
      description={m.data ? `${m.data.workingDays} working days` : undefined}
      actions={
        <Field
          label="Month"
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
      }
      flush
    >
      {m.error && <Alert>{m.error.message}</Alert>}
      {!m.data ? (
        <div className="p-4">
          <Skeleton rows={6} />
        </div>
      ) : (
        <Table head={['Name', 'Present', 'Late', 'Half day', 'Absent', 'On leave', 'Not marked']}>
          {m.data.rows.map((r) => {
            const marked = r.present + r.late + r.halfDay + r.absent + r.onLeave;
            return (
              <tr key={r.membershipId}>
                <Td className="font-medium">{r.name}</Td>
                <Td>{r.present}</Td>
                <Td>{r.late}</Td>
                <Td>{r.halfDay}</Td>
                <Td className={r.absent ? 'font-semibold text-red-700' : ''}>{r.absent}</Td>
                <Td>{r.onLeave}</Td>
                <Td className="text-slate-500">{Math.max(0, m.data!.workingDays - marked)}</Td>
              </tr>
            );
          })}
        </Table>
      )}
    </Card>
  );
}

function RulesTab({ campusId }: { campusId: string }) {
  const s = useApi<Settings>(`/staff/attendance/settings?campusId=${campusId}`);
  const [f, setF] = useState<Settings | null>(null);
  const act = useAction();
  const [locating, setLocating] = useState(false);
  useEffect(() => {
    if (s.data) setF(s.data);
  }, [s.data]);
  if (s.error) return <Alert>{s.error.message}</Alert>;
  if (!f) return <Skeleton rows={6} />;
  const err = act.error?.fields ?? {};
  return (
    <Card title="Rules">
      <form
        className="flex max-w-xl flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act.run(() => put(`/staff/attendance/settings?campusId=${campusId}`, f))) {
            toast.success('Rules saved');
            await s.reload();
          }
        }}
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Field
            label="Day starts at"
            type="time"
            value={f.startsAt}
            onChange={(e) => setF({ ...f, startsAt: e.target.value })}
          />
          <Field
            label="Late after (minutes)"
            inputMode="numeric"
            value={String(f.lateAfterMinutes)}
            onChange={(e) =>
              setF({ ...f, lateAfterMinutes: Number(e.target.value.replace(/\D/g, '') || 0) })
            }
          />
          <Field
            label="Half day from (optional)"
            type="time"
            value={f.halfDayAfter ?? ''}
            error={err.halfDayAfter}
            onChange={(e) => setF({ ...f, halfDayAfter: e.target.value || null })}
          />
        </div>
        <Checkbox
          label="Staff can check themselves in from their phone"
          checked={f.selfCheckIn}
          onChange={(e) => setF({ ...f, selfCheckIn: e.target.checked })}
        />
        {f.selfCheckIn && (
          <div className="flex flex-col gap-4 rounded-lg border border-slate-200 p-4">
            <Checkbox
              label="Only by scanning the code shown at reception"
              description="The code changes every 30 seconds, so it cannot be shared from home."
              checked={f.requireQr}
              onChange={(e) => setF({ ...f, requireQr: e.target.checked })}
            />
            <Checkbox
              label="Only when the phone is near the school"
              description="The phone's location is checked at that moment and not stored."
              checked={f.geoRadiusM !== null}
              onChange={(e) => setF({ ...f, geoRadiusM: e.target.checked ? 200 : null })}
            />
            {f.geoRadiusM !== null && (
              <div className="grid gap-3 sm:grid-cols-3">
                <Field
                  label="Latitude"
                  value={f.geoLat === null ? '' : String(f.geoLat)}
                  error={err.geoLat}
                  onChange={(e) =>
                    setF({ ...f, geoLat: e.target.value ? Number(e.target.value) : null })
                  }
                />
                <Field
                  label="Longitude"
                  value={f.geoLng === null ? '' : String(f.geoLng)}
                  onChange={(e) =>
                    setF({ ...f, geoLng: e.target.value ? Number(e.target.value) : null })
                  }
                />
                <Field
                  label="Within (metres)"
                  inputMode="numeric"
                  value={String(f.geoRadiusM)}
                  onChange={(e) =>
                    setF({ ...f, geoRadiusM: Number(e.target.value.replace(/\D/g, '') || 0) })
                  }
                />
                <div className="sm:col-span-3">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={locating}
                    onClick={async () => {
                      setLocating(true);
                      const loc = await getLocation();
                      setLocating(false);
                      if (loc)
                        setF({
                          ...f,
                          geoLat: Number(loc.lat.toFixed(6)),
                          geoLng: Number(loc.lng.toFixed(6)),
                        });
                      else toast.error('Could not read this device’s location');
                    }}
                  >
                    Use this device’s location (stand at the school)
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
        {act.error && !Object.keys(err).length && <Alert>{act.error.message}</Alert>}
        <div>
          <Button type="submit" loading={act.pending}>
            Save rules
          </Button>
        </div>
      </form>
    </Card>
  );
}
