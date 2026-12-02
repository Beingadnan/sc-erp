'use client';

import { useState } from 'react';
import { patch, post, put } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  SelectField,
  Skeleton,
  Table,
  Td,
  toast,
} from '@/components/ui';

type Status = 'pending' | 'approved' | 'rejected' | 'cancelled';
interface Req {
  id: string;
  name: string;
  fromDate: string;
  toDate: string;
  halfDay: boolean;
  days: string;
  reason: string;
  status: Status;
  decisionNote: string;
  typeName: string;
  decidedBy: string | null;
}
interface LeaveType {
  id: string;
  code: string;
  name: string;
  paid: boolean;
  daysPerYear: number;
  carryForwardMax: number;
  active: boolean;
}
interface BalanceRow {
  membershipId: string;
  name: string;
  designation: string | null;
  balances: Array<{
    leaveTypeId: string;
    code: string;
    allowed: number | null;
    adjusted: number;
    used: number;
    pending: number;
    available: number | null;
  }>;
}
const TONE = {
  pending: 'amber',
  approved: 'green',
  rejected: 'red',
  cancelled: 'neutral',
} as const;

export default function StaffLeavePage() {
  const { campus, picker } = useCampus();
  const [tab, setTab] = useState<'requests' | 'balances' | 'types'>('requests');
  return (
    <>
      <PageHeader
        title="Staff leave"
        description="Approve leave, see everyone's balance, and set the leave types."
        actions={picker}
      />
      <div role="tablist" className="mb-4 flex gap-1 border-b border-slate-200">
        {(
          [
            ['requests', 'Applications'],
            ['balances', 'Balances'],
            ['types', 'Leave types'],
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
      ) : tab === 'requests' ? (
        <Requests campusId={campus.id} />
      ) : tab === 'balances' ? (
        <Balances campusId={campus.id} />
      ) : (
        <Types />
      )}
    </>
  );
}

function Requests({ campusId }: { campusId: string }) {
  const [status, setStatus] = useState<Status | 'all'>('pending');
  const list = useApi<{ items: Req[] }>(
    `/staff/leave/requests?campusId=${campusId}&status=${status}`,
  );
  const [deciding, setDeciding] = useState<{ r: Req; decision: 'approved' | 'rejected' } | null>(
    null,
  );
  return (
    <>
      <div className="mb-3 w-48">
        <SelectField
          label="Show"
          value={status}
          onChange={(e) => setStatus(e.target.value as Status | 'all')}
        >
          <option value="pending">Waiting for approval</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="cancelled">Cancelled</option>
          <option value="all">All</option>
        </SelectField>
      </div>
      {list.error && <Alert>{list.error.message}</Alert>}
      {!list.data ? (
        !list.error && <Skeleton rows={5} />
      ) : !list.data.items.length ? (
        <EmptyState title={status === 'pending' ? 'Nothing waiting' : 'No applications'} />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white">
          <Table head={['Staff', 'Leave', 'Days', 'Reason', 'Status', '']}>
            {list.data.items.map((r) => (
              <tr key={r.id}>
                <Td className="font-medium">{r.name}</Td>
                <Td className="whitespace-nowrap">
                  {r.typeName}
                  <span className="block text-xs text-slate-500">
                    {formatDate(r.fromDate)}
                    {r.toDate !== r.fromDate && ` – ${formatDate(r.toDate)}`}
                    {r.halfDay && ' (half)'}
                  </span>
                </Td>
                <Td>{Number(r.days)}</Td>
                <Td className="max-w-xs text-sm">{r.reason}</Td>
                <Td>
                  <Badge tone={TONE[r.status]}>{r.status}</Badge>
                  {r.decidedBy && (
                    <span className="block text-xs text-slate-500">{r.decidedBy}</span>
                  )}
                </Td>
                <Td className="text-right whitespace-nowrap">
                  {r.status === 'pending' && (
                    <span className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setDeciding({ r, decision: 'rejected' })}
                      >
                        Reject
                      </Button>
                      <Button size="sm" onClick={() => setDeciding({ r, decision: 'approved' })}>
                        Approve
                      </Button>
                    </span>
                  )}
                  {r.status === 'approved' && <CancelLeave id={r.id} onDone={list.reload} />}
                </Td>
              </tr>
            ))}
          </Table>
        </div>
      )}
      {deciding && (
        <Decide
          {...deciding}
          onClose={() => setDeciding(null)}
          onDone={async () => {
            setDeciding(null);
            await list.reload();
          }}
        />
      )}
    </>
  );
}

function CancelLeave({ id, onDone }: { id: string; onDone: () => Promise<void> }) {
  const act = useAction();
  return (
    <button
      type="button"
      className="text-sm text-slate-500 hover:text-red-700"
      title={act.error?.message}
      onClick={async () => {
        if (await act.run(() => post(`/staff/leave/requests/${id}/cancel`, {}))) await onDone();
      }}
    >
      Cancel leave
    </button>
  );
}

function Decide({
  r,
  decision,
  onClose,
  onDone,
}: {
  r: Req;
  decision: 'approved' | 'rejected';
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const act = useAction();
  return (
    <Modal
      open
      onClose={onClose}
      title={`${decision === 'approved' ? 'Approve' : 'Reject'} ${r.name}'s leave?`}
      description={`${r.typeName}, ${Number(r.days)} day(s) from ${formatDate(r.fromDate)}. ${
        decision === 'approved' ? 'The days are marked "on leave" in staff attendance.' : ''
      }`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Back
          </Button>
          <Button
            variant={decision === 'approved' ? 'primary' : 'danger'}
            loading={act.pending}
            onClick={async () => {
              if (
                await act.run(() =>
                  post(`/staff/leave/requests/${r.id}/decide`, { decision, note: note.trim() }),
                )
              )
                await onDone();
            }}
          >
            {decision === 'approved' ? 'Approve' : 'Reject'}
          </Button>
        </>
      }
    >
      <Field
        label="Note to the applicant (optional)"
        value={note}
        maxLength={300}
        onChange={(e) => setNote(e.target.value)}
      />
      {act.error && (
        <div className="mt-3">
          <Alert>{act.error.message}</Alert>
        </div>
      )}
    </Modal>
  );
}

function Balances({ campusId }: { campusId: string }) {
  const b = useApi<{ year: { id: string; name: string }; rows: BalanceRow[] }>(
    `/staff/leave/balances?campusId=${campusId}`,
  );
  const [adjusting, setAdjusting] = useState<{
    row: BalanceRow;
    bal: BalanceRow['balances'][number];
  } | null>(null);
  if (b.error) return <Alert>{b.error.message}</Alert>;
  if (!b.data) return <Skeleton rows={6} />;
  const codes = b.data.rows[0]?.balances.map((x) => x.code) ?? [];
  if (!codes.length) return <EmptyState title="Set up leave types first" />;
  return (
    <Card
      title={`Balances, ${b.data.year.name}`}
      description="Days left (used). Click a number to adjust it."
      flush
    >
      <Table head={['Staff', ...codes]}>
        {b.data.rows.map((r) => (
          <tr key={r.membershipId}>
            <Td className="font-medium">
              {r.name}
              {r.designation && (
                <span className="block text-xs font-normal text-slate-500">{r.designation}</span>
              )}
            </Td>
            {r.balances.map((x) => (
              <Td key={x.leaveTypeId}>
                <button
                  type="button"
                  className="rounded px-1 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-600"
                  onClick={() => setAdjusting({ row: r, bal: x })}
                >
                  {x.available === null ? '–' : x.available}
                  <span className="text-xs text-slate-500"> ({x.used})</span>
                </button>
              </Td>
            ))}
          </tr>
        ))}
      </Table>
      {adjusting && (
        <Adjust
          campusId={campusId}
          yearId={b.data.year.id}
          {...adjusting}
          onClose={() => setAdjusting(null)}
          onDone={async () => {
            setAdjusting(null);
            await b.reload();
          }}
        />
      )}
    </Card>
  );
}

function Adjust({
  campusId,
  yearId,
  row,
  bal,
  onClose,
  onDone,
}: {
  campusId: string;
  yearId: string;
  row: BalanceRow;
  bal: BalanceRow['balances'][number];
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [adjusted, setAdjusted] = useState(String(bal.adjusted));
  const [reason, setReason] = useState('');
  const act = useAction();
  return (
    <Modal
      open
      onClose={onClose}
      title={`Adjust ${row.name}'s ${bal.code}`}
      description="Add days (e.g. worked on a holiday) or take them away. The reason goes into the audit log."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            disabled={reason.trim().length < 3 || Number.isNaN(Number(adjusted))}
            onClick={async () => {
              if (
                await act.run(() =>
                  put(`/staff/leave/balances?campusId=${campusId}`, {
                    membershipId: row.membershipId,
                    leaveTypeId: bal.leaveTypeId,
                    academicYearId: yearId,
                    adjusted: Number(adjusted),
                    reason: reason.trim(),
                  }),
                )
              )
                await onDone();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field
          label="Extra days (use a minus sign to take days away)"
          inputMode="decimal"
          value={adjusted}
          onChange={(e) => setAdjusted(e.target.value.replace(/[^\d.-]/g, ''))}
        />
        <Field
          label="Reason"
          value={reason}
          maxLength={200}
          onChange={(e) => setReason(e.target.value)}
        />
        {act.error && <Alert>{act.error.message}</Alert>}
      </div>
    </Modal>
  );
}

function Types() {
  const types = useApi<{ items: LeaveType[]; canManage: boolean }>('/staff/leave/types');
  const act = useAction();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({
    code: '',
    name: '',
    paid: true,
    daysPerYear: '0',
    carryForwardMax: '0',
  });
  if (types.error) return <Alert>{types.error.message}</Alert>;
  if (!types.data) return <Skeleton rows={4} />;
  const d = types.data;
  return (
    <Card
      title="Leave types"
      description="The same types are used on every campus. Days are per academic year; 0 means no limit."
      actions={
        d.canManage && (
          <div className="flex gap-2">
            {!d.items.length && (
              <Button
                variant="secondary"
                loading={act.pending}
                onClick={async () => {
                  if (await act.run(() => post('/staff/leave/types/defaults', {}))) {
                    toast.success('CL, SL, EL and LWP added');
                    await types.reload();
                  }
                }}
              >
                Add the usual types
              </Button>
            )}
            <Button onClick={() => setAdding(true)}>Add type</Button>
          </div>
        )
      }
      flush
    >
      {act.error && (
        <div className="p-4">
          <Alert>{act.error.message}</Alert>
        </div>
      )}
      {!d.items.length ? (
        <div className="p-4">
          <EmptyState title="No leave types yet" />
        </div>
      ) : (
        <Table head={['Code', 'Name', 'Days a year', 'Carry forward', 'Paid', '']}>
          {d.items.map((t) => (
            <tr key={t.id} className={t.active ? '' : 'opacity-60'}>
              <Td className="font-medium">{t.code}</Td>
              <Td>{t.name}</Td>
              <Td>{t.daysPerYear || 'No limit'}</Td>
              <Td>{t.carryForwardMax || '–'}</Td>
              <Td>{t.paid ? 'Yes' : 'No'}</Td>
              <Td className="text-right">
                {d.canManage && (
                  <button
                    type="button"
                    className="text-sm text-slate-500 hover:text-slate-900"
                    onClick={async () => {
                      if (
                        await act.run(() =>
                          patch(`/staff/leave/types/${t.id}`, { active: !t.active }),
                        )
                      )
                        await types.reload();
                    }}
                  >
                    {t.active ? 'Stop using' : 'Use again'}
                  </button>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title="Add a leave type"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button
              loading={act.pending}
              onClick={async () => {
                if (
                  await act.run(() =>
                    post('/staff/leave/types', {
                      ...form,
                      daysPerYear: Number(form.daysPerYear),
                      carryForwardMax: Number(form.carryForwardMax),
                      sortOrder: d.items.length,
                    }),
                  )
                ) {
                  setAdding(false);
                  await types.reload();
                }
              }}
            >
              Add
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Code"
            value={form.code}
            maxLength={6}
            placeholder="ML"
            onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
          />
          <Field
            label="Name"
            value={form.name}
            maxLength={40}
            placeholder="Maternity leave"
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <Field
            label="Days a year (0 = no limit)"
            inputMode="decimal"
            value={form.daysPerYear}
            onChange={(e) => setForm({ ...form, daysPerYear: e.target.value })}
          />
          <Field
            label="Most days carried forward"
            inputMode="decimal"
            value={form.carryForwardMax}
            onChange={(e) => setForm({ ...form, carryForwardMax: e.target.value })}
          />
          <Checkbox
            label="Paid leave"
            checked={form.paid}
            onChange={(e) => setForm({ ...form, paid: e.target.checked })}
          />
        </div>
        {act.error && (
          <div className="mt-3">
            <Alert>{act.error.message}</Alert>
          </div>
        )}
      </Modal>
    </Card>
  );
}
