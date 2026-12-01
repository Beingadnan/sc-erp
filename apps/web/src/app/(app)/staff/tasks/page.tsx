'use client';

import { useState } from 'react';
import { patch, post } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  SelectField,
  Skeleton,
  TextareaField,
  toast,
} from '@/components/ui';

type TaskStatus = 'open' | 'in_progress' | 'done' | 'cancelled';
interface Task {
  id: string;
  title: string;
  details: string;
  dueOn: string | null;
  priority: 'low' | 'normal' | 'high';
  status: TaskStatus;
  assignedTo: string;
  assignedName: string;
  createdByName: string | null;
  isMine: boolean;
  comments: number;
}
interface TaskList {
  myId: string;
  items: Task[];
  canAssign: boolean;
  staff: Array<{ membershipId: string; name: string }>;
}
const STATUS_LABEL: Record<TaskStatus, string> = {
  open: 'To do',
  in_progress: 'Doing',
  done: 'Done',
  cancelled: 'Cancelled',
};
const STATUS_TONE = {
  open: 'neutral',
  in_progress: 'blue',
  done: 'green',
  cancelled: 'neutral',
} as const;

export default function TasksPage() {
  const { campus, picker } = useCampus();
  const [scope, setScope] = useState<'mine' | 'given' | 'all'>('mine');
  const [status, setStatus] = useState<'active' | 'done' | 'all'>('active');
  const list = useApi<TaskList>(
    campus ? `/staff/tasks?campusId=${campus.id}&scope=${scope}&status=${status}` : null,
  );
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const d = list.data;
  const today = localToday();

  return (
    <>
      <PageHeader
        title="Tasks"
        description="Work given to staff, with due dates and comments. You can also keep your own to-dos."
        actions={
          <div className="flex flex-wrap items-end gap-3">
            {picker}
            <Button onClick={() => setAdding(true)} disabled={!campus}>
              New task
            </Button>
          </div>
        }
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div role="tablist" className="flex gap-1 border-b border-slate-200">
          {(
            [
              ['mine', 'My tasks'],
              ['given', 'Given by me'],
              ...(d?.canAssign ? ([['all', 'Everyone']] as const) : []),
            ] as Array<readonly ['mine' | 'given' | 'all', string]>
          ).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={scope === k}
              onClick={() => setScope(k)}
              className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
                scope === k
                  ? 'border-brand-600 text-brand-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="w-40">
          <SelectField
            label="Show"
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
          >
            <option value="active">Open</option>
            <option value="done">Finished</option>
            <option value="all">All</option>
          </SelectField>
        </div>
      </div>
      {list.error && <Alert>{list.error.message}</Alert>}
      {!d ? (
        !list.error && <Skeleton rows={5} />
      ) : !d.items.length ? (
        <EmptyState title={scope === 'mine' ? 'Nothing on your list' : 'No tasks here'} />
      ) : (
        <ul className="flex flex-col gap-2">
          {d.items.map((t) => {
            const overdue =
              t.dueOn && t.dueOn < today && (t.status === 'open' || t.status === 'in_progress');
            return (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => setOpen(t.id)}
                  className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-brand-300 focus-visible:outline-2 focus-visible:outline-brand-600"
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      {t.priority === 'high' && <Badge tone="red">High</Badge>}
                      <span
                        className={`font-medium ${t.status === 'done' ? 'text-slate-500 line-through' : ''}`}
                      >
                        {t.title}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-sm text-slate-600">
                      {scope === 'mine'
                        ? `From ${t.createdByName ?? 'someone'}`
                        : `For ${t.assignedName}`}
                      {t.dueOn && (
                        <span className={overdue ? 'font-medium text-red-700' : ''}>
                          {' '}
                          · due {formatDate(t.dueOn)}
                        </span>
                      )}
                      {t.comments > 0 && ` · ${t.comments} comment${t.comments === 1 ? '' : 's'}`}
                    </span>
                  </span>
                  <Badge tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Badge>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {adding && campus && d && (
        <NewTask
          campusId={campus.id}
          list={d}
          myId={d.myId}
          onClose={() => setAdding(false)}
          onDone={async () => {
            setAdding(false);
            await list.reload();
          }}
        />
      )}
      {open && (
        <TaskDetail id={open} onClose={() => setOpen(null)} onChanged={() => void list.reload()} />
      )}
    </>
  );
}

function NewTask({
  campusId,
  list,
  myId,
  onClose,
  onDone,
}: {
  campusId: string;
  list: TaskList;
  myId: string;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [f, setF] = useState({
    title: '',
    details: '',
    assignedTo: myId,
    dueOn: '',
    priority: 'normal' as 'low' | 'normal' | 'high',
  });
  const act = useAction();
  const err = act.error?.fields ?? {};
  return (
    <Modal
      open
      onClose={onClose}
      title="New task"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            disabled={f.title.trim().length < 3 || !f.assignedTo}
            onClick={async () => {
              if (
                await act.run(() =>
                  post('/staff/tasks', { campusId, ...f, dueOn: f.dueOn || null }),
                )
              ) {
                toast.success('Task added');
                await onDone();
              }
            }}
          >
            Add task
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field
          label="What needs doing"
          value={f.title}
          maxLength={120}
          error={err.title}
          onChange={(e) => setF({ ...f, title: e.target.value })}
        />
        <TextareaField
          label="Details (optional)"
          rows={3}
          maxLength={2000}
          value={f.details}
          onChange={(e) => setF({ ...f, details: e.target.value })}
        />
        {list.canAssign && (
          <SelectField
            label="For"
            value={f.assignedTo}
            onChange={(e) => setF({ ...f, assignedTo: e.target.value })}
          >
            {list.staff.map((s) => (
              <option key={s.membershipId} value={s.membershipId}>
                {s.membershipId === myId ? `${s.name} (me)` : s.name}
              </option>
            ))}
          </SelectField>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Due (optional)"
            type="date"
            value={f.dueOn}
            onChange={(e) => setF({ ...f, dueOn: e.target.value })}
          />
          <SelectField
            label="Priority"
            value={f.priority}
            onChange={(e) => setF({ ...f, priority: e.target.value as typeof f.priority })}
          >
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
          </SelectField>
        </div>
        {act.error && !Object.keys(err).length && <Alert>{act.error.message}</Alert>}
      </div>
    </Modal>
  );
}

function TaskDetail({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const d = useApi<{
    task: Task & { createdAt: string };
    canEdit: boolean;
    canMove: boolean;
    comments: Array<{ id: string; body: string; createdAt: string; author: string | null }>;
  }>(`/staff/tasks/${id}`);
  const act = useAction();
  const [comment, setComment] = useState('');
  const t = d.data?.task;
  const setStatus = async (status: TaskStatus) => {
    if (await act.run(() => patch(`/staff/tasks/${id}`, { status }))) {
      await d.reload();
      onChanged();
    }
  };
  return (
    <Modal open onClose={onClose} title={t?.title ?? 'Task'} size="lg">
      {d.error && <Alert>{d.error.message}</Alert>}
      {!t ? (
        !d.error && <Skeleton rows={4} />
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-slate-600">
            <Badge tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Badge>
            {t.dueOn && <span className="ml-2">Due {formatDate(t.dueOn)}</span>}
            <span className="ml-2">Priority {t.priority}</span>
          </p>
          {t.details && <p className="text-sm whitespace-pre-line text-slate-800">{t.details}</p>}
          {d.data!.canMove && (
            <div className="flex flex-wrap gap-2">
              {t.status !== 'in_progress' && t.status !== 'done' && (
                <Button size="sm" variant="secondary" onClick={() => void setStatus('in_progress')}>
                  Start
                </Button>
              )}
              {t.status !== 'done' && t.status !== 'cancelled' && (
                <Button size="sm" onClick={() => void setStatus('done')}>
                  Mark done
                </Button>
              )}
              {(t.status === 'done' || t.status === 'cancelled') && (
                <Button size="sm" variant="secondary" onClick={() => void setStatus('open')}>
                  Reopen
                </Button>
              )}
              {d.data!.canEdit && t.status !== 'cancelled' && t.status !== 'done' && (
                <Button size="sm" variant="ghost" onClick={() => void setStatus('cancelled')}>
                  Cancel task
                </Button>
              )}
            </div>
          )}
          {act.error && <Alert>{act.error.message}</Alert>}
          <section>
            <h3 className="text-sm font-semibold">Comments</h3>
            {!d.data!.comments.length ? (
              <p className="mt-1 text-sm text-slate-500">No comments yet.</p>
            ) : (
              <ul className="mt-2 flex flex-col gap-2">
                {d.data!.comments.map((c) => (
                  <li key={c.id} className="rounded-lg bg-slate-50 p-3 text-sm">
                    <p className="text-xs text-slate-500">
                      {c.author ?? 'Someone'},{' '}
                      {new Date(c.createdAt).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </p>
                    <p className="mt-1 whitespace-pre-line">{c.body}</p>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="mt-3 flex flex-col gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (
                  await act.run(() => post(`/staff/tasks/${id}/comments`, { body: comment.trim() }))
                ) {
                  setComment('');
                  await d.reload();
                  onChanged();
                }
              }}
            >
              <TextareaField
                label="Add a comment"
                rows={2}
                maxLength={1000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
              <div>
                <Button type="submit" size="sm" disabled={!comment.trim()} loading={act.pending}>
                  Post
                </Button>
              </div>
            </form>
          </section>
        </div>
      )}
    </Modal>
  );
}
