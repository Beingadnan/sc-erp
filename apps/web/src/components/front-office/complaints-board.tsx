'use client';

import { useState } from 'react';
import { COMPLAINT_CATEGORY_LABEL, COMPLAINT_STATUS_LABEL } from '@school-erp/validation';
import type { ComplaintCategory, ComplaintStatus } from '@school-erp/validation';
import type { StudentListItem } from '@/lib/api';
import { patch, post } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { StudentPicker } from '@/components/students/student-picker';
import { shortDate } from '@/components/front-office/time';
import {
  Alert,
  Badge,
  Button,
  DescriptionList,
  EmptyState,
  Field,
  Modal,
  SelectField,
  Skeleton,
  TextareaField,
  toast,
} from '@/components/ui';

export interface ComplaintRow {
  id: string;
  number: number;
  source: 'desk' | 'parent';
  fromName: string;
  phone: string;
  category: ComplaintCategory;
  description: string;
  status: ComplaintStatus;
  resolution: string;
  createdAt: string;
  resolvedAt: string | null;
  assignedTo: string | null;
  assignedName: string | null;
  studentName: string | null;
  admissionNumber: string | null;
}

interface ListResponse {
  items: ComplaintRow[];
  counts: { open: number; inProgress: number; resolved30: number };
  canManage: boolean;
  canTake: boolean;
  myId: string;
}

export const STATUS_TONE: Record<ComplaintStatus, 'amber' | 'blue' | 'green'> = {
  open: 'amber',
  in_progress: 'blue',
  resolved: 'green',
};

/** Complaints for one campus: everything for the office, only assigned ones for other staff. */
export function ComplaintsBoard({ campusId, mine = false }: { campusId: string; mine?: boolean }) {
  const [status, setStatus] = useState('open');
  const list = useApi<ListResponse>(
    `/front-office/complaints?campusId=${campusId}&status=${status}${mine ? '&mine=true' : ''}`,
  );
  const [taking, setTaking] = useState(false);
  const [open, setOpen] = useState<ComplaintRow | null>(null);
  const d = list.data;

  return (
    <>
      {d && (
        <div className="mb-5 grid grid-cols-3 gap-3">
          {(
            [
              ['Open', d.counts.open],
              ['Being looked into', d.counts.inProgress],
              ['Resolved in 30 days', d.counts.resolved30],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-sm text-slate-600">{k}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{v}</p>
            </div>
          ))}
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className="w-56">
          <SelectField label="Show" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="open">Not yet resolved</option>
            <option value="resolved">Resolved</option>
            <option value="all">All</option>
          </SelectField>
        </div>
        {d?.canTake && !mine && <Button onClick={() => setTaking(true)}>Take a complaint</Button>}
      </div>
      {list.error && <Alert>{list.error.message}</Alert>}
      {!d ? (
        !list.error && <Skeleton rows={4} />
      ) : !d.items.length ? (
        <EmptyState
          title={mine ? 'No complaints are assigned to you' : 'No complaints here'}
          description={status === 'open' ? 'Nothing is waiting.' : undefined}
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {d.items.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => setOpen(c)}
                className="w-full rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">No. {c.number}</span>
                  <Badge tone={STATUS_TONE[c.status]}>{COMPLAINT_STATUS_LABEL[c.status]}</Badge>
                  <Badge>{COMPLAINT_CATEGORY_LABEL[c.category]}</Badge>
                  {c.source === 'parent' && <Badge tone="blue">From the app</Badge>}
                  <span className="ml-auto text-xs text-slate-500">{shortDate(c.createdAt)}</span>
                </div>
                <p className="mt-2 line-clamp-2 text-sm text-slate-800">{c.description}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {c.fromName}
                  {c.studentName ? `, about ${c.studentName}` : ''}
                  {c.assignedName ? `, with ${c.assignedName}` : ''}
                </p>
              </button>
            </li>
          ))}
        </ul>
      )}
      {taking && (
        <TakeModal
          campusId={campusId}
          onClose={() => setTaking(false)}
          onSaved={async () => {
            setTaking(false);
            await list.reload();
          }}
        />
      )}
      {open && d && (
        <ComplaintModal
          c={open}
          campusId={campusId}
          canManage={d.canManage}
          canWork={d.canManage || open.assignedTo === d.myId}
          onClose={() => setOpen(null)}
          onSaved={async () => {
            setOpen(null);
            await list.reload();
          }}
        />
      )}
    </>
  );
}

function TakeModal({
  campusId,
  onClose,
  onSaved,
}: {
  campusId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [student, setStudent] = useState<StudentListItem | null>(null);
  const [f, setF] = useState({
    fromName: '',
    phone: '',
    category: 'academics' as ComplaintCategory,
    description: '',
  });
  const act = useAction();
  const err = act.error?.fields ?? {};
  return (
    <Modal
      open
      size="lg"
      title="Take a complaint"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            disabled={f.fromName.trim().length < 2 || f.description.trim().length < 10}
            onClick={async () => {
              const r = await act.run(() =>
                post<{ number: number }>('/front-office/complaints', {
                  campusId,
                  ...f,
                  fromName: f.fromName.trim(),
                  description: f.description.trim(),
                  studentId: student?.id ?? null,
                }),
              );
              if (r) {
                toast.success(`Complaint no. ${(r as { number: number }).number} written`);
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
          label="From"
          maxLength={80}
          value={f.fromName}
          error={err.fromName}
          onChange={(e) => setF({ ...f, fromName: e.target.value })}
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
          label="About"
          value={f.category}
          onChange={(e) => setF({ ...f, category: e.target.value as ComplaintCategory })}
        >
          {Object.entries(COMPLAINT_CATEGORY_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectField>
        <div className="sm:col-span-2">
          <StudentPicker value={student} onChange={setStudent} label="Student (if any)" />
        </div>
        <div className="sm:col-span-2">
          <TextareaField
            label="The complaint"
            rows={4}
            maxLength={2000}
            value={f.description}
            error={err.description}
            onChange={(e) => setF({ ...f, description: e.target.value })}
          />
        </div>
        {act.error && !Object.keys(err).length && (
          <div className="sm:col-span-2">
            <Alert>{act.error.message}</Alert>
          </div>
        )}
      </div>
    </Modal>
  );
}

function ComplaintModal({
  c,
  campusId,
  canManage,
  canWork,
  onClose,
  onSaved,
}: {
  c: ComplaintRow;
  campusId: string;
  canManage: boolean;
  canWork: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const staff = useApi<{
    items: Array<{ membershipId: string; name: string; designation: string | null }>;
  }>(canManage ? `/front-office/complaints/assignable?campusId=${campusId}` : null);
  const [assignedTo, setAssignedTo] = useState(c.assignedTo ?? '');
  const [resolution, setResolution] = useState(c.resolution);
  const act = useAction();
  const err = act.error?.fields ?? {};
  const save = async (body: Record<string, unknown>, done: string) => {
    if (await act.run(() => patch(`/front-office/complaints/${c.id}`, body))) {
      toast.success(done);
      await onSaved();
    }
  };
  return (
    <Modal open size="lg" title={`Complaint no. ${c.number}`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <DescriptionList
          items={[
            { label: 'From', value: `${c.fromName}${c.phone ? `, ${c.phone}` : ''}` },
            {
              label: 'Student',
              value: c.studentName ? `${c.studentName} (${c.admissionNumber})` : '—',
            },
            { label: 'About', value: COMPLAINT_CATEGORY_LABEL[c.category] },
            { label: 'Status', value: COMPLAINT_STATUS_LABEL[c.status] },
            { label: 'Received', value: shortDate(c.createdAt) },
            { label: 'With', value: c.assignedName ?? 'Not assigned' },
          ]}
        />
        <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm">{c.description}</p>
        {canManage && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1">
              <SelectField
                label="Assign to"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
              >
                <option value="">Nobody</option>
                {(staff.data?.items ?? []).map((s) => (
                  <option key={s.membershipId} value={s.membershipId}>
                    {s.name}
                    {s.designation ? ` (${s.designation})` : ''}
                  </option>
                ))}
              </SelectField>
            </div>
            <Button
              variant="secondary"
              loading={act.pending}
              disabled={assignedTo === (c.assignedTo ?? '')}
              onClick={() => save({ assignedTo: assignedTo || null }, 'Assigned')}
            >
              Assign
            </Button>
          </div>
        )}
        {canWork ? (
          <>
            <TextareaField
              label={
                c.status === 'resolved'
                  ? 'How it was resolved'
                  : 'What was done (shown to the parent)'
              }
              rows={3}
              maxLength={1000}
              value={resolution}
              error={err.resolution}
              onChange={(e) => setResolution(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              {c.status !== 'resolved' ? (
                <>
                  <Button
                    loading={act.pending}
                    disabled={resolution.trim().length < 5}
                    onClick={() =>
                      save({ status: 'resolved', resolution: resolution.trim() }, 'Resolved')
                    }
                  >
                    Mark resolved
                  </Button>
                  {c.status === 'open' && (
                    <Button
                      variant="secondary"
                      loading={act.pending}
                      onClick={() => save({ status: 'in_progress' }, 'Marked as being looked into')}
                    >
                      Start looking into it
                    </Button>
                  )}
                </>
              ) : (
                <Button
                  variant="secondary"
                  loading={act.pending}
                  onClick={() => save({ status: 'in_progress' }, 'Opened again')}
                >
                  Open again
                </Button>
              )}
            </div>
          </>
        ) : (
          c.resolution && <p className="text-sm">{c.resolution}</p>
        )}
        {act.error && !Object.keys(err).length && <Alert>{act.error.message}</Alert>}
      </div>
    </Modal>
  );
}
