'use client';

import { useState } from 'react';
import { VISITOR_PURPOSE_LABEL } from '@school-erp/validation';
import type { VisitorPurpose } from '@school-erp/validation';
import { post } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import { timeIn } from '@/components/front-office/time';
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
  buttonStyles,
  toast,
} from '@/components/ui';

interface VisitorRow {
  id: string;
  passNo: number;
  name: string;
  phone: string;
  purpose: VisitorPurpose;
  toMeet: string;
  people: number;
  note: string;
  inAt: string;
  outAt: string | null;
  enteredBy: string | null;
}

interface Today {
  visitors: number;
  inside: number;
  gatePasses: number;
  logs: number;
  followUps: number;
  complaints: number;
}

const EMPTY = {
  name: '',
  phone: '',
  purpose: 'parent_meeting' as VisitorPurpose,
  toMeet: '',
  people: 1,
  note: '',
};

/** The front desk's day: who is in the building, and the visitor book. */
export default function FrontOfficePage() {
  const { campus, picker } = useCampus();
  const [day, setDay] = useState(localToday());
  const [insideOnly, setInsideOnly] = useState(false);
  const list = useApi<{ items: VisitorRow[]; insideNow: number; timezone: string }>(
    campus
      ? `/front-office/visitors?campusId=${campus.id}${insideOnly ? '&inside=true' : `&from=${day}&to=${day}`}`
      : null,
  );
  const stats = useApi<Today>(campus ? `/front-office/today?campusId=${campus.id}` : null);
  const [f, setF] = useState(EMPTY);
  const act = useAction();
  const out = useAction();
  const err = act.error?.fields ?? {};
  const tz = list.data?.timezone ?? 'Asia/Kolkata';
  const [from, setFrom] = useState(localToday().slice(0, 8) + '01');
  const [to, setTo] = useState(localToday());

  const reload = async () => {
    await Promise.all([list.reload(), stats.reload()]);
  };

  return (
    <>
      <PageHeader
        title="Front desk"
        description="Write every visitor in when they arrive and out when they leave."
        actions={picker}
      />
      {stats.data && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {(
            [
              ['Visitors today', stats.data.visitors],
              ['In the building now', stats.data.inside],
              ['Gate passes today', stats.data.gatePasses],
              ['Follow-ups due', stats.data.followUps],
              ['Open complaints', stats.data.complaints],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-sm text-slate-600">{k}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{v}</p>
            </div>
          ))}
        </div>
      )}
      <Card title="New visitor" className="mb-6">
        <form
          className="grid gap-4 sm:grid-cols-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!campus) return;
            const r = await act.run(() =>
              post<{ passNo: number }>('/front-office/visitors', {
                campusId: campus.id,
                ...f,
                name: f.name.trim(),
                phone: f.phone.trim(),
              }),
            );
            if (!r) return;
            toast.success(`Visitor pass no. ${(r as { passNo: number }).passNo}`);
            setF(EMPTY);
            await reload();
          }}
        >
          <Field
            label="Name"
            required
            maxLength={80}
            value={f.name}
            error={err.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
          <Field
            label="Mobile"
            inputMode="numeric"
            maxLength={10}
            value={f.phone}
            error={err.phone}
            onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, '') })}
          />
          <SelectField
            label="Purpose"
            value={f.purpose}
            onChange={(e) => setF({ ...f, purpose: e.target.value as VisitorPurpose })}
          >
            {Object.entries(VISITOR_PURPOSE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </SelectField>
          <Field
            label="To meet"
            maxLength={80}
            placeholder="Person or office"
            value={f.toMeet}
            onChange={(e) => setF({ ...f, toMeet: e.target.value })}
          />
          <Field
            label="Number of people"
            type="number"
            min={1}
            max={50}
            value={String(f.people)}
            error={err.people}
            onChange={(e) => setF({ ...f, people: Math.max(1, Number(e.target.value) || 1) })}
          />
          <Field
            label="Note"
            maxLength={300}
            value={f.note}
            onChange={(e) => setF({ ...f, note: e.target.value })}
          />
          <div className="sm:col-span-3">
            {act.error && !Object.keys(err).length && (
              <Alert className="mb-3">{act.error.message}</Alert>
            )}
            <Button type="submit" loading={act.pending} disabled={f.name.trim().length < 2}>
              Write in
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
            disabled={insideOnly}
            value={day}
            onChange={(e) => e.target.value && setDay(e.target.value)}
          />
        </div>
        <Button
          variant={insideOnly ? 'primary' : 'secondary'}
          onClick={() => setInsideOnly(!insideOnly)}
          aria-pressed={insideOnly}
        >
          Still inside ({list.data?.insideNow ?? 0})
        </Button>
      </div>
      {out.error && <Alert className="mb-3">{out.error.message}</Alert>}
      {list.error && <Alert>{list.error.message}</Alert>}
      {!list.data ? (
        !list.error && <Skeleton rows={4} />
      ) : !list.data.items.length ? (
        <EmptyState title={insideOnly ? 'No one is inside' : 'No visitors this day'} />
      ) : (
        <Card flush>
          <Table head={['Pass', 'Visitor', 'Purpose', 'To meet', 'In', 'Out']}>
            {list.data.items.map((v) => (
              <tr key={v.id}>
                <Td className="tabular-nums">{v.passNo}</Td>
                <Td>
                  <p className="font-medium">
                    {v.name}
                    {v.people > 1 && <span className="text-slate-500"> +{v.people - 1}</span>}
                  </p>
                  <p className="text-xs text-slate-500">{v.phone}</p>
                </Td>
                <Td>{VISITOR_PURPOSE_LABEL[v.purpose]}</Td>
                <Td>{v.toMeet || '—'}</Td>
                <Td className="whitespace-nowrap tabular-nums">{timeIn(v.inAt, tz)}</Td>
                <Td className="whitespace-nowrap">
                  {v.outAt ? (
                    <span className="tabular-nums">{timeIn(v.outAt, tz)}</span>
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      <Badge tone="amber">Inside</Badge>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={out.pending}
                        onClick={async () => {
                          if (await out.run(() => post(`/front-office/visitors/${v.id}/out`, {})))
                            await reload();
                        }}
                      >
                        Write out
                      </Button>
                    </span>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      <Card title="Download the visitor book" className="mt-6">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <Field
              label="From"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="w-44">
            <Field label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          {campus && from && to && from <= to && (
            <>
              <a
                className={buttonStyles('secondary')}
                href={`/api/v1/front-office/visitors/book?campusId=${campus.id}&from=${from}&to=${to}&format=xlsx`}
              >
                Excel
              </a>
              <a
                className={buttonStyles('secondary')}
                href={`/api/v1/front-office/visitors/book?campusId=${campus.id}&from=${from}&to=${to}&format=csv`}
              >
                CSV
              </a>
            </>
          )}
        </div>
      </Card>
    </>
  );
}
