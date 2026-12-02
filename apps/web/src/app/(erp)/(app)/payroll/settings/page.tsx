'use client';

import { useEffect, useState } from 'react';
import { put } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { RupeeField } from '@/components/fees/money';
import {
  Alert,
  Button,
  Card,
  Field,
  PageHeader,
  SelectField,
  Skeleton,
  Switch,
  toast,
} from '@/components/ui';

interface Settings {
  lopBasis: 'working' | 'calendar';
  payDay: number;
  pfEnabled: boolean;
  pfEmployeeBp: number;
  pfEmployerBp: number;
  pfWageCap: number;
  esiEnabled: boolean;
  esiEmployeeBp: number;
  esiEmployerBp: number;
  esiWageLimit: number;
  ptEnabled: boolean;
  ptAmount: number;
  overtimePerDay: number;
}

/** How salaries are worked out: loss of pay, PF, ESI, professional tax and overtime. */
export default function PayrollSettingsPage() {
  const { campus, picker } = useCampus();
  const d = useApi<Settings>(campus ? `/payroll/settings?campusId=${campus.id}` : null);
  const [f, setF] = useState<Settings | null>(null);
  const act = useAction();
  const err = act.error?.fields ?? {};
  useEffect(() => setF(d.data), [d.data]);

  const pctField = (label: string, key: keyof Settings, disabled: boolean) => (
    <PercentField
      label={label}
      disabled={disabled}
      value={f![key] as number}
      error={err[key]}
      onChange={(bp) => setF({ ...f!, [key]: bp })}
    />
  );

  return (
    <>
      <PageHeader
        title="Payroll settings"
        description="Statutory deductions and how absence is counted. Check the current PF, ESI and professional tax rules for your state with your accountant."
        actions={picker}
      />
      {d.error && <Alert>{d.error.message}</Alert>}
      {!f ? (
        !d.error && <Skeleton rows={6} />
      ) : (
        <form
          className="flex flex-col gap-5"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!campus) return;
            if (await act.run(() => put(`/payroll/settings?campusId=${campus.id}`, f))) {
              toast.success('Payroll settings saved');
              await d.reload();
            }
          }}
        >
          <Card title="Absence and pay day">
            <div className="grid gap-4 sm:grid-cols-3">
              <SelectField
                label="A day of loss of pay is"
                value={f.lopBasis}
                onChange={(e) => setF({ ...f, lopBasis: e.target.value as Settings['lopBasis'] })}
              >
                <option value="working">1 / working days of the month</option>
                <option value="calendar">1 / calendar days of the month</option>
              </SelectField>
              <Field
                label="Salary paid on (day of next month)"
                type="number"
                min={1}
                max={28}
                value={String(f.payDay)}
                error={err.payDay}
                onChange={(e) => setF({ ...f, payDay: Number(e.target.value) || 1 })}
              />
              <RupeeField
                label="Overtime pay per day"
                value={f.overtimePerDay}
                error={err.overtimePerDay}
                onChange={(v) => setF({ ...f, overtimePerDay: v ?? 0 })}
              />
            </div>
            <p className="mt-3 text-sm text-slate-600">
              Absent days and half days from staff attendance count as loss of pay, and so does
              approved leave of a type that is not paid.
            </p>
          </Card>
          <Card title="Provident fund (PF)">
            <div className="grid gap-4 sm:grid-cols-4">
              <Switch
                label="Deduct PF"
                checked={f.pfEnabled}
                onChange={(v) => setF({ ...f, pfEnabled: v })}
              />
              {pctField('Employee share %', 'pfEmployeeBp', !f.pfEnabled)}
              {pctField('Employer share %', 'pfEmployerBp', !f.pfEnabled)}
              <RupeeField
                label="On basic + DA up to"
                value={f.pfWageCap}
                error={err.pfWageCap}
                onChange={(v) => setF({ ...f, pfWageCap: v ?? 0 })}
              />
            </div>
          </Card>
          <Card title="Employees' State Insurance (ESI)">
            <div className="grid gap-4 sm:grid-cols-4">
              <Switch
                label="Deduct ESI"
                checked={f.esiEnabled}
                onChange={(v) => setF({ ...f, esiEnabled: v })}
              />
              {pctField('Employee share %', 'esiEmployeeBp', !f.esiEnabled)}
              {pctField('Employer share %', 'esiEmployerBp', !f.esiEnabled)}
              <RupeeField
                label="When gross is at most"
                value={f.esiWageLimit}
                error={err.esiWageLimit}
                onChange={(v) => setF({ ...f, esiWageLimit: v ?? 0 })}
              />
            </div>
          </Card>
          <Card title="Professional tax">
            <div className="grid gap-4 sm:grid-cols-4">
              <Switch
                label="Deduct professional tax"
                checked={f.ptEnabled}
                onChange={(v) => setF({ ...f, ptEnabled: v })}
              />
              <RupeeField
                label="Per month"
                value={f.ptAmount}
                error={err.ptAmount}
                onChange={(v) => setF({ ...f, ptAmount: v ?? 0 })}
              />
            </div>
          </Card>
          {act.error && !Object.keys(err).length && <Alert>{act.error.message}</Alert>}
          <div>
            <Button type="submit" loading={act.pending}>
              Save settings
            </Button>
          </div>
        </form>
      )}
    </>
  );
}

/** A percentage typed as text, reported in basis points (12% = 1200). */
function PercentField({
  label,
  value,
  onChange,
  disabled,
  error,
}: {
  label: string;
  value: number;
  onChange: (bp: number) => void;
  disabled: boolean;
  error?: string;
}) {
  const [text, setText] = useState(String(value / 100));
  const n = Number(text);
  const bad = text.trim() === '' || !Number.isFinite(n) || n < 0 || n > 50;
  return (
    <Field
      label={label}
      inputMode="decimal"
      disabled={disabled}
      value={text}
      error={error ?? (bad ? 'Enter a percentage like 12 or 0.75' : undefined)}
      onChange={(e) => {
        setText(e.target.value);
        const v = Number(e.target.value);
        if (e.target.value.trim() !== '' && Number.isFinite(v) && v >= 0 && v <= 50)
          onChange(Math.round(v * 100));
      }}
    />
  );
}
