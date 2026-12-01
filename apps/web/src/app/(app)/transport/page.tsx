'use client';

import { useState } from 'react';
import { VEHICLE_KIND_LABEL } from '@school-erp/validation';
import { patch, post } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { formatDate } from '@/lib/format';
import {
  Alert,
  Badge,
  Button,
  Card,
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

interface Vehicle {
  id: string;
  number: string;
  kind: keyof typeof VEHICLE_KIND_LABEL;
  capacity: number;
  driverName: string;
  driverPhone: string;
  attendantName: string;
  attendantPhone: string;
  insuranceUntil: string | null;
  fitnessUntil: string | null;
  permitUntil: string | null;
  pucUntil: string | null;
  status: 'active' | 'retired';
  routes: string | null;
  riders: number;
}
interface Overview {
  today: string;
  vehicles: Vehicle[];
  papers: Array<{ vehicle: string; paper: string; until: string | null; expired: boolean }>;
  routes: number;
  riders: number;
}

/** Vehicles and their papers; how many ride each one. */
export default function TransportPage() {
  const { campus, picker } = useCampus();
  const d = useApi<Overview>(campus ? `/transport/overview?campusId=${campus.id}` : null);
  const [editing, setEditing] = useState<Vehicle | 'new' | null>(null);

  return (
    <>
      <PageHeader
        title="Transport"
        description="School vehicles, their drivers and papers. Routes and who rides them are on the Routes page."
        actions={
          <div className="flex items-center gap-2">
            {picker}
            <Button onClick={() => setEditing('new')}>Add vehicle</Button>
          </div>
        }
      />
      {d.error && <Alert>{d.error.message}</Alert>}
      {!d.data ? (
        !d.error && <Skeleton rows={6} />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-3 gap-3">
            {(
              [
                ['Vehicles', d.data.vehicles.filter((v) => v.status === 'active').length],
                ['Routes', d.data.routes],
                ['Students riding', d.data.riders],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-sm text-slate-600">{k}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{v}</p>
              </div>
            ))}
          </div>
          {d.data.papers.length > 0 && (
            <Alert tone="warning">
              Papers to renew:{' '}
              {d.data.papers
                .map(
                  (p) =>
                    `${p.vehicle} ${p.paper} ${p.until ? (p.expired ? `expired ${formatDate(p.until)}` : `ends ${formatDate(p.until)}`) : 'date not entered'}`,
                )
                .join('; ')}
              .
            </Alert>
          )}
          {!d.data.vehicles.length ? (
            <EmptyState title="No vehicles yet" description="Add the school's buses and vans." />
          ) : (
            <Card flush>
              <Table head={['Vehicle', 'Seats', 'Riding', 'Driver', 'Attendant', 'Routes', '']}>
                {d.data.vehicles.map((v) => (
                  <tr key={v.id} className={v.status === 'retired' ? 'text-slate-400' : undefined}>
                    <Td>
                      <p className="font-medium">{v.number}</p>
                      <p className="text-xs text-slate-500">
                        {VEHICLE_KIND_LABEL[v.kind]}
                        {v.status === 'retired' ? ', retired' : ''}
                      </p>
                    </Td>
                    <Td className="tabular-nums">{v.capacity}</Td>
                    <Td className="tabular-nums">
                      {v.riders > v.capacity ? (
                        <Badge tone="red">
                          {v.riders} (over by {v.riders - v.capacity})
                        </Badge>
                      ) : (
                        v.riders
                      )}
                    </Td>
                    <Td>
                      {v.driverName || '—'}
                      {v.driverPhone && (
                        <a className="block text-xs text-brand-700" href={`tel:${v.driverPhone}`}>
                          {v.driverPhone}
                        </a>
                      )}
                    </Td>
                    <Td>
                      {v.attendantName || '—'}
                      {v.attendantPhone && (
                        <a
                          className="block text-xs text-brand-700"
                          href={`tel:${v.attendantPhone}`}
                        >
                          {v.attendantPhone}
                        </a>
                      )}
                    </Td>
                    <Td>{v.routes ?? '—'}</Td>
                    <Td className="text-right">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(v)}>
                        Edit
                      </Button>
                    </Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </div>
      )}
      {editing && campus && (
        <VehicleModal
          campusId={campus.id}
          v={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await d.reload();
          }}
        />
      )}
    </>
  );
}

function VehicleModal({
  campusId,
  v,
  onClose,
  onSaved,
}: {
  campusId: string;
  v: Vehicle | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [f, setF] = useState({
    number: v?.number ?? '',
    kind: v?.kind ?? 'bus',
    capacity: v?.capacity ?? 40,
    driverName: v?.driverName ?? '',
    driverPhone: v?.driverPhone ?? '',
    attendantName: v?.attendantName ?? '',
    attendantPhone: v?.attendantPhone ?? '',
    insuranceUntil: v?.insuranceUntil ?? '',
    fitnessUntil: v?.fitnessUntil ?? '',
    permitUntil: v?.permitUntil ?? '',
    pucUntil: v?.pucUntil ?? '',
    status: v?.status ?? 'active',
  });
  const act = useAction();
  const err = act.error?.fields ?? {};
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const digits = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value.replace(/\D/g, '') });
  return (
    <Modal
      open
      size="lg"
      title={v ? `Vehicle ${v.number}` : 'Add vehicle'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            onClick={async () => {
              const common = {
                kind: f.kind,
                capacity: Number(f.capacity),
                driverName: f.driverName.trim(),
                driverPhone: f.driverPhone,
                attendantName: f.attendantName.trim(),
                attendantPhone: f.attendantPhone,
                insuranceUntil: f.insuranceUntil || null,
                fitnessUntil: f.fitnessUntil || null,
                permitUntil: f.permitUntil || null,
                pucUntil: f.pucUntil || null,
              };
              const r = await act.run(() =>
                v
                  ? patch(`/transport/vehicles/${v.id}`, { ...common, status: f.status })
                  : post('/transport/vehicles', { campusId, number: f.number.trim(), ...common }),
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
      <div className="grid gap-3 sm:grid-cols-3">
        <Field
          label="Registration number"
          value={f.number}
          disabled={!!v}
          maxLength={15}
          placeholder="RJ14 PB 1234"
          error={err.number}
          onChange={(e) => setF({ ...f, number: e.target.value.toUpperCase() })}
        />
        <SelectField label="Type" value={f.kind} onChange={set('kind')}>
          {Object.entries(VEHICLE_KIND_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </SelectField>
        <Field
          label="Seats"
          type="number"
          min={1}
          max={100}
          value={String(f.capacity)}
          error={err.capacity}
          onChange={(e) => setF({ ...f, capacity: Number(e.target.value) || 1 })}
        />
        <Field label="Driver" maxLength={80} value={f.driverName} onChange={set('driverName')} />
        <Field
          label="Driver's mobile"
          inputMode="numeric"
          maxLength={10}
          value={f.driverPhone}
          error={err.driverPhone}
          onChange={digits('driverPhone')}
        />
        <span />
        <Field
          label="Attendant"
          maxLength={80}
          value={f.attendantName}
          onChange={set('attendantName')}
        />
        <Field
          label="Attendant's mobile"
          inputMode="numeric"
          maxLength={10}
          value={f.attendantPhone}
          error={err.attendantPhone}
          onChange={digits('attendantPhone')}
        />
        <span />
        <Field
          label="Insurance valid till"
          type="date"
          value={f.insuranceUntil}
          onChange={set('insuranceUntil')}
        />
        <Field
          label="Fitness valid till"
          type="date"
          value={f.fitnessUntil}
          onChange={set('fitnessUntil')}
        />
        <Field
          label="Permit valid till"
          type="date"
          value={f.permitUntil}
          onChange={set('permitUntil')}
        />
        <Field label="PUC valid till" type="date" value={f.pucUntil} onChange={set('pucUntil')} />
        {v && (
          <SelectField label="Status" value={f.status} onChange={set('status')}>
            <option value="active">In use</option>
            <option value="retired">Retired</option>
          </SelectField>
        )}
        {act.error && !Object.keys(err).length && (
          <div className="sm:col-span-3">
            <Alert>{act.error.message}</Alert>
          </div>
        )}
      </div>
    </Modal>
  );
}
