'use client';

import { useState } from 'react';
import { patch, post } from '@/lib/api';
import type { StudentListItem } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import { StudentPicker } from '@/components/students/student-picker';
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
  buttonStyles,
  confirmAction,
  toast,
} from '@/components/ui';

interface Stop {
  id?: string;
  seq?: number;
  name: string;
  pickupAt: string | null;
  dropAt: string | null;
  feeStructureId: string | null;
  riders?: number;
}
interface RouteRow {
  id: string;
  name: string;
  status: 'active' | 'archived';
  vehicleId: string | null;
  vehicleNumber: string | null;
  capacity: number | null;
  driverName: string | null;
  driverPhone: string | null;
  feeStructureId: string | null;
  feeName: string | null;
  stops: Stop[];
  riders: number;
}
interface RoutesData {
  items: RouteRow[];
  fees: Array<{ id: string; name: string; year: string }>;
  canLinkFees: boolean;
}

const DIRECTION = { both: 'Both ways', pickup: 'Morning only', drop: 'Afternoon only' } as const;

/** Routes with their stops and times, and who rides from each stop. */
export default function RoutesPage() {
  const { campus, picker } = useCampus();
  const d = useApi<RoutesData>(campus ? `/transport/routes?campusId=${campus.id}` : null);
  const vehicles = useApi<{
    vehicles: Array<{ id: string; number: string; status: string; capacity: number }>;
  }>(campus ? `/transport/overview?campusId=${campus.id}` : null);
  const [editing, setEditing] = useState<RouteRow | 'new' | null>(null);
  const [open, setOpen] = useState<RouteRow | null>(null);

  return (
    <>
      <PageHeader
        title="Routes"
        description="Each route's stops in order with pick-up and drop times. Open a route to see and place its students."
        actions={
          <div className="flex items-center gap-2">
            {picker}
            <Button onClick={() => setEditing('new')}>Add route</Button>
          </div>
        }
      />
      {d.error && <Alert>{d.error.message}</Alert>}
      {!d.data ? (
        !d.error && <Skeleton rows={5} />
      ) : !d.data.items.length ? (
        <EmptyState
          title="No routes yet"
          description="Add vehicles first, then a route with its stops."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {d.data.items.map((r) => (
            <Card
              key={r.id}
              title={r.name}
              description={
                [
                  r.vehicleNumber ? `${r.vehicleNumber}, ${r.capacity} seats` : 'No vehicle',
                  r.driverName ? `Driver ${r.driverName}` : null,
                  r.feeName ? `Fare: ${r.feeName}` : null,
                ]
                  .filter(Boolean)
                  .join('. ') || undefined
              }
              actions={
                <div className="flex gap-2">
                  {r.status === 'archived' && <Badge>Archived</Badge>}
                  <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
                    Edit
                  </Button>
                  <Button size="sm" onClick={() => setOpen(r)}>
                    Students ({r.riders})
                  </Button>
                </div>
              }
            >
              {r.capacity !== null && r.riders > r.capacity && (
                <Alert className="mb-3">
                  {r.riders} students for {r.capacity} seats.
                </Alert>
              )}
              <ol className="flex flex-col gap-1 text-sm">
                {r.stops.map((s) => (
                  <li key={s.id} className="flex flex-wrap gap-x-3">
                    <span className="w-5 text-right tabular-nums text-slate-400">{s.seq}</span>
                    <span className="flex-1">{s.name}</span>
                    <span className="tabular-nums text-slate-600">
                      {s.pickupAt ?? '—'} / {s.dropAt ?? '—'}
                    </span>
                    <span className="w-16 text-right text-xs text-slate-500">
                      {s.riders} riding
                    </span>
                  </li>
                ))}
              </ol>
            </Card>
          ))}
        </div>
      )}
      {editing && campus && d.data && (
        <RouteModal
          campusId={campus.id}
          route={editing === 'new' ? null : editing}
          data={d.data}
          vehicles={(vehicles.data?.vehicles ?? []).filter((v) => v.status === 'active')}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await d.reload();
          }}
        />
      )}
      {open && (
        <RosterModal
          route={open}
          onClose={async () => {
            setOpen(null);
            await d.reload();
          }}
        />
      )}
    </>
  );
}

function RouteModal({
  campusId,
  route,
  data,
  vehicles,
  onClose,
  onSaved,
}: {
  campusId: string;
  route: RouteRow | null;
  data: RoutesData;
  vehicles: Array<{ id: string; number: string; capacity: number }>;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(route?.name ?? '');
  const [vehicleId, setVehicleId] = useState(route?.vehicleId ?? '');
  const [fee, setFee] = useState(route?.feeStructureId ?? '');
  const [status, setStatus] = useState(route?.status ?? 'active');
  const [stops, setStops] = useState<Stop[]>(
    route?.stops.map((s) => ({ ...s })) ?? [
      { name: '', pickupAt: null, dropAt: null, feeStructureId: null },
    ],
  );
  const act = useAction();
  const set = (i: number, p: Partial<Stop>) =>
    setStops(stops.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const feeName = (id: string | null) => data.fees.find((f) => f.id === id)?.name;

  return (
    <Modal
      open
      size="lg"
      title={route ? `Route: ${route.name}` : 'Add route'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            disabled={
              name.trim().length < 2 || !stops.length || stops.some((s) => s.name.trim().length < 2)
            }
            onClick={async () => {
              const body = {
                name: name.trim(),
                vehicleId: vehicleId || null,
                feeStructureId: fee || null,
                stops: stops.map((s) => ({
                  ...(s.id ? { id: s.id } : {}),
                  name: s.name.trim(),
                  pickupAt: s.pickupAt || null,
                  dropAt: s.dropAt || null,
                  feeStructureId: s.feeStructureId || null,
                })),
              };
              const r = await act.run(() =>
                route
                  ? patch(`/transport/routes/${route.id}`, { ...body, status })
                  : post('/transport/routes', { campusId, ...body }),
              );
              if (r) {
                toast.success('Route saved');
                await onSaved();
              }
            }}
          >
            Save route
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field
            label="Route name"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <SelectField
            label="Vehicle"
            value={vehicleId}
            onChange={(e) => setVehicleId(e.target.value)}
          >
            <option value="">None yet</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.number} ({v.capacity} seats)
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Fare (optional fee)"
            value={fee}
            disabled={!data.canLinkFees}
            onChange={(e) => setFee(e.target.value)}
          >
            <option value="">None</option>
            {fee && !feeName(fee) && (
              <option value={fee}>{route?.feeName ?? 'Current fare'}</option>
            )}
            {data.fees.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} ({f.year})
              </option>
            ))}
          </SelectField>
          {route && (
            <SelectField
              label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as RouteRow['status'])}
            >
              <option value="active">Running</option>
              <option value="archived">Archived</option>
            </SelectField>
          )}
        </div>
        {!data.canLinkFees && (
          <p className="text-xs text-slate-500">Fares are linked by someone who sets up fees.</p>
        )}
        <div>
          <p className="mb-2 text-sm font-medium">Stops in order</p>
          <ol className="flex flex-col gap-2">
            {stops.map((s, i) => (
              <li
                key={s.id ?? `n${i}`}
                className="grid items-end gap-2 sm:grid-cols-[1.5rem_1fr_7rem_7rem_12rem_auto]"
              >
                <span className="pb-2 text-right text-sm tabular-nums text-slate-500">{i + 1}</span>
                <Field
                  label="Stop"
                  maxLength={80}
                  value={s.name}
                  onChange={(e) => set(i, { name: e.target.value })}
                />
                <Field
                  label="Pick-up"
                  type="time"
                  value={s.pickupAt ?? ''}
                  onChange={(e) => set(i, { pickupAt: e.target.value || null })}
                />
                <Field
                  label="Drop"
                  type="time"
                  value={s.dropAt ?? ''}
                  onChange={(e) => set(i, { dropAt: e.target.value || null })}
                />
                <SelectField
                  label="Own fare"
                  value={s.feeStructureId ?? ''}
                  disabled={!data.canLinkFees}
                  onChange={(e) => set(i, { feeStructureId: e.target.value || null })}
                >
                  <option value="">Route fare</option>
                  {s.feeStructureId && !feeName(s.feeStructureId) && (
                    <option value={s.feeStructureId}>Current fare</option>
                  )}
                  {data.fees.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </SelectField>
                <Button
                  variant="ghost"
                  disabled={!!s.riders || stops.length === 1}
                  title={s.riders ? 'Students ride from this stop' : undefined}
                  onClick={() => setStops(stops.filter((_, j) => j !== i))}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ol>
          <Button
            className="mt-3"
            variant="secondary"
            size="sm"
            disabled={stops.length >= 100}
            onClick={() =>
              setStops([...stops, { name: '', pickupAt: null, dropAt: null, feeStructureId: null }])
            }
          >
            Add a stop
          </Button>
        </div>
        {act.error && <Alert>{act.error.message}</Alert>}
      </div>
    </Modal>
  );
}

interface Rider {
  id: string;
  studentId: string;
  name: string;
  admissionNumber: string;
  stop: string;
  pickupAt: string | null;
  dropAt: string | null;
  direction: keyof typeof DIRECTION;
  startsOn: string;
  onFee: boolean;
  class: string | null;
  parent: string | null;
}

function RosterModal({ route, onClose }: { route: RouteRow; onClose: () => void }) {
  const d = useApi<{ items: Rider[] }>(`/transport/routes/${route.id}/students`);
  const [student, setStudent] = useState<StudentListItem | null>(null);
  const [f, setF] = useState({
    stopId: route.stops[0]?.id ?? '',
    direction: 'both' as keyof typeof DIRECTION,
    startsOn: localToday(),
    addFee: true,
  });
  const act = useAction();
  return (
    <Modal open size="lg" title={`${route.name}: students`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {route.status === 'active' && (
          <div className="rounded-lg bg-slate-50 p-4">
            <p className="mb-3 text-sm font-medium">Put a student on this route</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <StudentPicker value={student} onChange={setStudent} />
              </div>
              <SelectField
                label="Stop"
                value={f.stopId}
                onChange={(e) => setF({ ...f, stopId: e.target.value })}
              >
                {route.stops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Rides"
                value={f.direction}
                onChange={(e) =>
                  setF({ ...f, direction: e.target.value as keyof typeof DIRECTION })
                }
              >
                {Object.entries(DIRECTION).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </SelectField>
              <Field
                label="From"
                type="date"
                value={f.startsOn}
                onChange={(e) => setF({ ...f, startsOn: e.target.value })}
              />
              <div className="self-end pb-2">
                <Checkbox
                  label="Also put on the transport fee"
                  checked={f.addFee}
                  onChange={(e) => setF({ ...f, addFee: e.target.checked })}
                />
              </div>
            </div>
            <Button
              className="mt-3"
              loading={act.pending}
              disabled={!student || !f.stopId || !f.startsOn}
              onClick={async () => {
                const r = await act.run(() =>
                  post<{ moved: boolean; onFee: boolean; feeNote: string | null }>(
                    '/transport/assignments',
                    {
                      studentId: student!.id,
                      ...f,
                    },
                  ),
                );
                if (r) {
                  const x = r as { moved: boolean; onFee: boolean; feeNote: string | null };
                  toast.success(
                    `${x.moved ? 'Moved from their old stop' : 'Added'}${x.onFee ? ', on the transport fee' : ''}`,
                  );
                  if (x.feeNote) toast.error(x.feeNote);
                  setStudent(null);
                  await d.reload();
                }
              }}
            >
              Add to route
            </Button>
            <p className="mt-2 text-xs text-slate-500">
              A student already on another route is moved: the old place ends the day before.
            </p>
          </div>
        )}
        {act.error && <Alert>{act.error.message}</Alert>}
        <div className="flex gap-2">
          <a
            className={buttonStyles('secondary')}
            href={`/api/v1/transport/routes/${route.id}/students/sheet?format=xlsx`}
          >
            Driver's list (Excel)
          </a>
          <a
            className={buttonStyles('secondary')}
            href={`/api/v1/transport/routes/${route.id}/students/sheet?format=csv`}
          >
            CSV
          </a>
        </div>
        {!d.data ? (
          <Skeleton rows={4} />
        ) : !d.data.items.length ? (
          <p className="text-sm text-slate-600">No students on this route yet.</p>
        ) : (
          <Table head={['Stop', 'Student', 'Class', 'Rides', 'Parent', '']}>
            {d.data.items.map((r) => (
              <tr key={r.id}>
                <Td>
                  {r.stop}
                  <span className="block text-xs text-slate-500">
                    {r.pickupAt ?? '—'} / {r.dropAt ?? '—'}
                  </span>
                </Td>
                <Td>
                  <p className="font-medium">{r.name}</p>
                  <p className="text-xs text-slate-500">
                    {r.admissionNumber}
                    {r.onFee ? ', on fee' : ''}
                  </p>
                </Td>
                <Td>{r.class ?? '—'}</Td>
                <Td>{DIRECTION[r.direction]}</Td>
                <Td className="text-xs">{r.parent ?? '—'}</Td>
                <Td className="text-right">
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={act.pending}
                    onClick={async () => {
                      if (
                        !(await confirmAction({
                          title: `Take ${r.name} off the route from today?`,
                          message: r.onFee
                            ? 'They are also taken off the transport fee. Bills already raised stay.'
                            : 'Their history stays.',
                          confirmLabel: 'Take off',
                        }))
                      )
                        return;
                      if (
                        await act.run(() =>
                          post(`/transport/assignments/${r.id}/end`, {
                            endsOn: localToday(),
                            removeFee: true,
                          }),
                        )
                      )
                        await d.reload();
                    }}
                  >
                    Take off
                  </Button>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </Modal>
  );
}
