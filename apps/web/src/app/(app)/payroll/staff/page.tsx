'use client';

import { useState } from 'react';
import { post, put } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import { RupeeField, inr } from '@/components/fees/money';
import { lineKey, monthLabel } from '@/components/payroll/labels';
import type { SalaryLine } from '@/components/payroll/labels';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  SearchInput,
  SelectField,
  Skeleton,
  Table,
  Td,
  toast,
} from '@/components/ui';

interface StaffRow {
  membershipId: string;
  name: string;
  designation: string | null;
  employeeCode: string | null;
  structure: { id: string; effectiveFrom: string; lines: SalaryLine[] } | null;
  gross: number | null;
  joinedOn: string | null;
  leftOn: string | null;
  bankName: string;
  bankAccount: string;
  bankIfsc: string;
  pan: string | null;
}

/** Salary structures and the bank details salaries are paid to. */
export default function PayrollStaffPage() {
  const { campus, picker } = useCampus();
  const list = useApi<{ items: StaffRow[] }>(
    campus ? `/payroll/staff?campusId=${campus.id}` : null,
  );
  const [q, setQ] = useState('');
  const [salaryFor, setSalaryFor] = useState<StaffRow | null>(null);
  const [bankFor, setBankFor] = useState<StaffRow | null>(null);
  const rows = (list.data?.items ?? []).filter((r) =>
    r.name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const missing = (list.data?.items ?? []).filter((r) => !r.structure).length;

  return (
    <>
      <PageHeader
        title="Salaries & bank details"
        description="Each person's monthly salary from a date, and where it is paid. A new salary from a later month keeps the earlier one for the months before it."
        actions={picker}
      />
      {list.error && <Alert>{list.error.message}</Alert>}
      {!list.data ? (
        !list.error && <Skeleton rows={6} />
      ) : !list.data.items.length ? (
        <EmptyState title="No staff on this campus yet" />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div className="w-72">
              <SearchInput value={q} onChange={setQ} placeholder="Search staff" />
            </div>
            {missing > 0 && (
              <p className="text-sm text-[#bc4b09]">
                {missing} {missing === 1 ? 'person has' : 'people have'} no salary yet and are left
                out of payroll.
              </p>
            )}
          </div>
          <Card flush>
            <Table head={['Staff', 'Monthly gross', 'From', 'Bank', 'PAN', '']}>
              {rows.map((r) => (
                <tr key={r.membershipId}>
                  <Td>
                    <p className="font-medium">{r.name}</p>
                    <p className="text-xs text-slate-500">
                      {[r.designation, r.employeeCode].filter(Boolean).join(', ')}
                    </p>
                  </Td>
                  <Td className="tabular-nums">
                    {r.gross === null ? <Badge tone="amber">No salary</Badge> : inr(r.gross)}
                  </Td>
                  <Td>{r.structure ? monthLabel(r.structure.effectiveFrom.slice(0, 7)) : '—'}</Td>
                  <Td>
                    {r.bankAccount ? (
                      <span className="tabular-nums">
                        {r.bankName} {r.bankAccount}
                        <span className="block text-xs text-slate-500">{r.bankIfsc}</span>
                      </span>
                    ) : (
                      <span className="text-slate-500">Not added</span>
                    )}
                  </Td>
                  <Td>{r.pan ?? '—'}</Td>
                  <Td className="whitespace-nowrap text-right">
                    <Button variant="ghost" size="sm" onClick={() => setSalaryFor(r)}>
                      Salary
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setBankFor(r)}>
                      Bank &amp; PAN
                    </Button>
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        </>
      )}
      {salaryFor && campus && (
        <SalaryModal
          campusId={campus.id}
          person={salaryFor}
          onClose={() => setSalaryFor(null)}
          onSaved={async () => {
            setSalaryFor(null);
            await list.reload();
          }}
        />
      )}
      {bankFor && campus && (
        <BankModal
          campusId={campus.id}
          person={bankFor}
          onClose={() => setBankFor(null)}
          onSaved={async () => {
            setBankFor(null);
            await list.reload();
          }}
        />
      )}
    </>
  );
}

const STARTER: SalaryLine[] = [
  { key: 'basic', label: 'Basic pay', kind: 'earning', amount: 0 },
  { key: 'da', label: 'Dearness allowance', kind: 'earning', amount: 0 },
  { key: 'hra', label: 'House rent allowance', kind: 'earning', amount: 0 },
];

function SalaryModal({
  campusId,
  person,
  onClose,
  onSaved,
}: {
  campusId: string;
  person: StaffRow;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const history = useApi<{
    items: Array<{
      id: string;
      effectiveFrom: string;
      effectiveTo: string | null;
      lines: SalaryLine[];
    }>;
  }>(`/payroll/staff/${person.membershipId}/structures?campusId=${campusId}`);
  const nextMonth = (() => {
    const d = new Date(`${localToday().slice(0, 7)}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 1);
    return d.toISOString().slice(0, 7);
  })();
  const [from, setFrom] = useState(person.structure ? nextMonth : localToday().slice(0, 7));
  const [lines, setLines] = useState<SalaryLine[]>(
    person.structure?.lines.map((l) => ({ ...l })) ?? STARTER.map((l) => ({ ...l })),
  );
  const act = useAction();
  const earnings = lines.filter((l) => l.kind === 'earning').reduce((n, l) => n + l.amount, 0);
  const deductions = lines.filter((l) => l.kind === 'deduction').reduce((n, l) => n + l.amount, 0);
  const set = (i: number, patch: Partial<SalaryLine>) =>
    setLines(lines.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <Modal
      open
      size="lg"
      title={`Salary: ${person.name}`}
      description="Monthly amounts. PF, ESI and professional tax are worked out from the payroll settings; add fixed deductions such as TDS here."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            disabled={!from || lines.some((l) => l.label.trim().length < 2)}
            onClick={async () => {
              const r = await act.run(() =>
                post(`/payroll/structures?campusId=${campusId}`, {
                  membershipId: person.membershipId,
                  effectiveFrom: `${from}-01`,
                  lines: lines
                    .filter((l) => l.amount > 0 || l.key === 'basic')
                    .map((l) => ({ ...l, label: l.label.trim() })),
                }),
              );
              if (r) {
                toast.success(`Salary saved from ${monthLabel(from)}`);
                await onSaved();
              }
            }}
          >
            Save salary
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="w-56">
          <Field
            label="Applies from"
            type="month"
            value={from}
            error={act.error?.fields?.effectiveFrom}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        {lines.map((l, i) => (
          <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_9rem_9rem_auto]">
            <Field
              label="Line"
              value={l.label}
              maxLength={40}
              readOnly={l.key === 'basic'}
              onChange={(e) =>
                set(i, {
                  label: e.target.value,
                  ...(STARTER.some((s) => s.key === l.key) ? {} : { key: lineKey(e.target.value) }),
                })
              }
            />
            <SelectField
              label="Type"
              value={l.kind}
              disabled={l.key === 'basic'}
              onChange={(e) => set(i, { kind: e.target.value as SalaryLine['kind'] })}
            >
              <option value="earning">Earning</option>
              <option value="deduction">Deduction</option>
            </SelectField>
            <RupeeField
              label="Per month"
              value={l.amount || null}
              onChange={(amount) => set(i, { amount: amount ?? 0 })}
            />
            {l.key === 'basic' ? (
              <span />
            ) : (
              <Button variant="ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                Remove
              </Button>
            )}
          </div>
        ))}
        {lines.length < 20 && (
          <div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                setLines([
                  ...lines,
                  { key: `line_${lines.length}`, label: '', kind: 'earning', amount: 0 },
                ])
              }
            >
              Add a line
            </Button>
          </div>
        )}
        <p className="text-sm text-slate-700">
          Gross {inr(earnings)}
          {deductions > 0 && <>, fixed deductions {inr(deductions)}</>}
        </p>
        {act.error && <Alert>{act.error.message}</Alert>}
        <h3 className="mt-2 text-sm font-semibold">Earlier salaries</h3>
        {!history.data ? (
          <Skeleton rows={2} />
        ) : !history.data.items.length ? (
          <p className="text-sm text-slate-600">None yet.</p>
        ) : (
          <ul className="divide-y divide-slate-200 text-sm">
            {history.data.items.map((h) => (
              <li key={h.id} className="flex justify-between gap-3 py-2">
                <span>
                  {monthLabel(h.effectiveFrom.slice(0, 7))}
                  {h.effectiveTo ? ` to ${h.effectiveTo}` : ' onwards'}
                </span>
                <span className="tabular-nums">
                  {inr(
                    h.lines.filter((l) => l.kind === 'earning').reduce((n, l) => n + l.amount, 0),
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

function BankModal({
  campusId,
  person,
  onClose,
  onSaved,
}: {
  campusId: string;
  person: StaffRow;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [f, setF] = useState({
    bankName: person.bankName,
    bankAccount: '',
    bankIfsc: person.bankIfsc,
    pan: person.pan ?? '',
    joinedOn: person.joinedOn ?? '',
    leftOn: person.leftOn ?? '',
  });
  const act = useAction();
  const err = act.error?.fields ?? {};
  return (
    <Modal
      open
      title={`Bank & PAN: ${person.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            onClick={async () => {
              const r = await act.run(() =>
                put(`/payroll/staff/${person.membershipId}?campusId=${campusId}`, {
                  bankName: f.bankName.trim(),
                  bankAccount: f.bankAccount.trim(),
                  bankIfsc: f.bankIfsc.trim(),
                  pan: f.pan.trim() || null,
                  joinedOn: f.joinedOn || null,
                  leftOn: f.leftOn || null,
                }),
              );
              if (r) {
                toast.success('Saved');
                await onSaved();
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Bank"
          maxLength={60}
          value={f.bankName}
          error={err.bankName}
          onChange={(e) => setF({ ...f, bankName: e.target.value })}
        />
        <Field
          label="Account number"
          inputMode="numeric"
          autoComplete="off"
          maxLength={20}
          hint={
            person.bankAccount ? `Now ${person.bankAccount}. Leave empty to keep it.` : undefined
          }
          value={f.bankAccount}
          error={err.bankAccount}
          onChange={(e) => setF({ ...f, bankAccount: e.target.value })}
        />
        <Field
          label="IFSC"
          maxLength={11}
          value={f.bankIfsc}
          error={err.bankIfsc}
          onChange={(e) => setF({ ...f, bankIfsc: e.target.value.toUpperCase() })}
        />
        <Field
          label="PAN"
          maxLength={10}
          value={f.pan}
          error={err.pan}
          onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })}
        />
        <Field
          label="Joined on"
          type="date"
          value={f.joinedOn}
          error={err.joinedOn}
          onChange={(e) => setF({ ...f, joinedOn: e.target.value })}
        />
        <Field
          label="Left on"
          type="date"
          hint="Pay stops after this day"
          value={f.leftOn}
          error={err.leftOn}
          onChange={(e) => setF({ ...f, leftOn: e.target.value })}
        />
        {act.error && !Object.keys(err).length && (
          <div className="sm:col-span-2">
            <Alert>{act.error.message}</Alert>
          </div>
        )}
      </div>
    </Modal>
  );
}
