'use client';

import { useEffect, useState } from 'react';
import { HOMEWORK_CHECK_LABEL } from '@school-erp/validation';
import type { HomeworkCheck } from '@school-erp/validation';
import { post, put } from '@/lib/api';
import type { HomeworkItem } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAction, useApi } from '@/lib/use-api';
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  Modal,
  SelectField,
  Skeleton,
  toast,
} from '@/components/ui';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

/* ------------------------------------------- homework ------------------------------------------- */

interface ChecksData {
  homework: { title: string };
  students: Array<{
    id: string;
    name: string;
    rollNumber: number | null;
    status: HomeworkCheck | null;
  }>;
}

/** Teacher marks each student's homework as done, done late, or not done. */
export function HomeworkCheckModal({
  homework,
  onClose,
}: {
  homework: HomeworkItem;
  onClose: () => void;
}) {
  const d = useApi<ChecksData>(`/homework/${homework.id}/checks`);
  const [marks, setMarks] = useState<Record<string, HomeworkCheck>>({});
  useEffect(() => {
    if (d.data)
      setMarks(
        Object.fromEntries(
          d.data.students.filter((s) => s.status).map((s) => [s.id, s.status as HomeworkCheck]),
        ),
      );
  }, [d.data]);
  const act = useAction();
  const allDone = () =>
    setMarks(Object.fromEntries((d.data?.students ?? []).map((s) => [s.id, 'done' as const])));
  return (
    <Modal
      open
      size="lg"
      title={`Mark homework: ${homework.title}`}
      description="Parents see the mark for their child."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button
            loading={act.pending}
            disabled={!Object.keys(marks).length}
            onClick={async () => {
              if (
                await act.run(() =>
                  put(`/homework/${homework.id}/checks`, {
                    marks: Object.entries(marks).map(([studentId, status]) => ({
                      studentId,
                      status,
                    })),
                  }),
                )
              ) {
                toast.success('Marks saved');
                onClose();
              }
            }}
          >
            Save marks
          </Button>
        </>
      }
    >
      {d.error ? (
        <Alert>{d.error.message}</Alert>
      ) : !d.data ? (
        <Skeleton rows={5} />
      ) : (
        <div className="flex flex-col gap-3">
          <div>
            <Button size="sm" variant="secondary" onClick={allDone}>
              Everyone did it
            </Button>
          </div>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {d.data.students.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <span className="w-8 tabular-nums text-slate-500">{s.rollNumber ?? ''}</span>
                <span className="min-w-32 flex-1">{s.name}</span>
                <span className="flex gap-1" role="group" aria-label={`Homework of ${s.name}`}>
                  {(['done', 'late', 'not_done'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={marks[s.id] === k}
                      onClick={() => setMarks({ ...marks, [s.id]: k })}
                      className={`rounded-md border px-2.5 py-1 text-xs ${
                        marks[s.id] === k
                          ? k === 'done'
                            ? 'border-green-600 bg-green-50 text-green-800'
                            : k === 'late'
                              ? 'border-amber-500 bg-amber-50 text-amber-800'
                              : 'border-red-500 bg-red-50 text-red-800'
                          : 'border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      {HOMEWORK_CHECK_LABEL[k]}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          {act.error && <Alert>{act.error.message}</Alert>}
        </div>
      )}
    </Modal>
  );
}

/* ------------------------------------------- syllabus ------------------------------------------- */

interface SyllabusSubject {
  subjectId: string;
  subjectName: string;
  total: number;
  covered: number;
  behind: number;
  canMark?: boolean;
  topics: Array<{
    id?: string;
    title: string;
    coveredOn: string | null;
    plannedMonth?: number | null;
  }>;
}

export const MONTH = [
  '',
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function Progress({ covered, total }: { covered: number; total: number }) {
  const pct = total ? Math.round((covered / total) * 100) : 0;
  return (
    <span className="inline-flex items-center gap-2 text-xs text-slate-600">
      <span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200" aria-hidden>
        <span className="block h-full bg-brand-600" style={{ width: `${pct}%` }} />
      </span>
      {covered} of {total} done
    </span>
  );
}

/** Teacher side: tick topics as they are finished in this section. */
export function SyllabusPanel({ sectionId }: { sectionId: string }) {
  const d = useApi<{ subjects: SyllabusSubject[] }>(`/syllabus/sections/${sectionId}`);
  const act = useAction();
  const [open, setOpen] = useState<string | null>(null);
  if (d.error) return null;
  return (
    <Card
      title="Syllabus"
      description="Tick a chapter when it is finished. Parents see how far the class has got."
    >
      {!d.data ? (
        <Skeleton rows={3} />
      ) : !d.data.subjects.length ? (
        <p className="text-sm text-slate-500">
          The school has not set the syllabus for this class yet.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {d.data.subjects.map((s) => (
            <li key={s.subjectId} className="py-2">
              <button
                type="button"
                className="flex w-full flex-wrap items-center gap-3 text-left text-sm"
                aria-expanded={open === s.subjectId}
                onClick={() => setOpen(open === s.subjectId ? null : s.subjectId)}
              >
                <span className="w-32 font-medium">{s.subjectName}</span>
                <Progress covered={s.covered} total={s.total} />
                {s.behind > 0 && <Badge tone="amber">{s.behind} behind plan</Badge>}
              </button>
              {open === s.subjectId && (
                <ul className="mt-2 flex flex-col gap-1.5 pl-2">
                  {s.topics.map((t) => (
                    <li key={t.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4"
                        aria-label={t.title}
                        checked={!!t.coveredOn}
                        disabled={!s.canMark || act.pending}
                        onChange={async (e) => {
                          if (
                            await act.run(() =>
                              put(`/syllabus/sections/${sectionId}/topics/${t.id}`, {
                                covered: e.target.checked,
                              }),
                            )
                          )
                            await d.reload();
                        }}
                      />
                      <span className="flex-1">{t.title}</span>
                      <span className="text-xs text-slate-500">
                        {t.coveredOn
                          ? `Done ${formatDate(t.coveredOn)}`
                          : t.plannedMonth
                            ? `Planned ${MONTH[t.plannedMonth]}`
                            : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {act.error && <Alert className="mt-3">{act.error.message}</Alert>}
    </Card>
  );
}

/** Parent side: how far each subject has got. */
export function ChildSyllabus({ studentId }: { studentId: string }) {
  const d = useApi<{ subjects: SyllabusSubject[] }>(`/family/children/${studentId}/syllabus`);
  const [open, setOpen] = useState<string | null>(null);
  if (d.error) return <Alert>{d.error.message}</Alert>;
  if (!d.data) return <Skeleton rows={4} />;
  if (!d.data.subjects.length)
    return <p className="text-sm text-slate-600">The school has not shared the syllabus yet.</p>;
  return (
    <ul className="flex flex-col gap-2">
      {d.data.subjects.map((s) => (
        <li key={s.subjectId} className="rounded-xl border border-slate-200 bg-white p-3">
          <button
            type="button"
            className="flex w-full flex-wrap items-center gap-3 text-left text-sm"
            aria-expanded={open === s.subjectId}
            onClick={() => setOpen(open === s.subjectId ? null : s.subjectId)}
          >
            <span className="flex-1 font-medium">{s.subjectName}</span>
            <Progress covered={s.covered} total={s.total} />
          </button>
          {open === s.subjectId && (
            <ol className="mt-2 flex flex-col gap-1 pl-1 text-sm">
              {s.topics.map((t, i) => (
                <li key={i} className={t.coveredOn ? '' : 'text-slate-500'}>
                  {t.coveredOn ? '✓ ' : '○ '}
                  {t.title}
                </li>
              ))}
            </ol>
          )}
        </li>
      ))}
    </ul>
  );
}

/* ---------------------------------------- online classes ---------------------------------------- */

interface ClassRow {
  id: string;
  title: string;
  startsAt: string;
  minutes: number;
  link: string;
  status: 'scheduled' | 'cancelled';
  subjectId: string;
  subjectName: string;
  teacherName: string | null;
  joined: number;
  students: number;
  canCancel: boolean;
}

const localInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** Teacher side: schedule live classes for a section and see who joined. */
export function OnlineClassesPanel({
  sectionId,
  subjects,
}: {
  sectionId: string;
  subjects: Array<{ id: string; name: string }>;
}) {
  const d = useApi<{ items: ClassRow[]; subjects: string[] | null }>(
    `/online-classes/sections/${sectionId}`,
  );
  const mine = d.data?.subjects
    ? subjects.filter((s) => d.data!.subjects!.includes(s.id))
    : subjects;
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    subjectId: '',
    title: '',
    startsAt: localInput(new Date(Date.now() + 3600_000)),
    minutes: 40,
    link: '',
  });
  const [joins, setJoins] = useState<ClassRow | null>(null);
  const act = useAction();
  const err = act.error?.fields ?? {};
  const subjectId = f.subjectId || (mine.length === 1 ? mine[0]!.id : '');
  const now = Date.now();

  return (
    <Card
      title="Online classes"
      description="Google Meet, Zoom, Teams or Jitsi. Parents get a message and join from their app."
      actions={!open && <Button onClick={() => setOpen(true)}>Schedule a class</Button>}
    >
      {open && (
        <form
          className="mb-5 grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await act.run(() =>
              post('/online-classes', {
                sectionId,
                subjectId,
                title: f.title.trim(),
                startsAt: new Date(f.startsAt).toISOString(),
                minutes: f.minutes,
                link: f.link.trim(),
              }),
            );
            if (r) {
              toast.success('Class scheduled; parents are told');
              setOpen(false);
              setF({ ...f, title: '', link: '' });
              await d.reload();
            }
          }}
        >
          <SelectField
            label="Subject"
            value={subjectId}
            onChange={(e) => setF({ ...f, subjectId: e.target.value })}
          >
            <option value="">Choose…</option>
            {mine.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SelectField>
          <Field
            label="Topic"
            maxLength={120}
            value={f.title}
            error={err.title}
            onChange={(e) => setF({ ...f, title: e.target.value })}
          />
          <Field
            label="Starts"
            type="datetime-local"
            value={f.startsAt}
            error={err.startsAt}
            onChange={(e) => setF({ ...f, startsAt: e.target.value })}
          />
          <SelectField
            label="Length"
            value={String(f.minutes)}
            onChange={(e) => setF({ ...f, minutes: Number(e.target.value) })}
          >
            {[30, 40, 45, 60, 90].map((m) => (
              <option key={m} value={m}>
                {m} minutes
              </option>
            ))}
          </SelectField>
          <div className="sm:col-span-2">
            <Field
              label="Meeting link"
              type="url"
              placeholder="https://meet.google.com/…"
              maxLength={500}
              value={f.link}
              error={err.link}
              onChange={(e) => setF({ ...f, link: e.target.value })}
            />
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <Button
              type="submit"
              loading={act.pending}
              disabled={!subjectId || f.title.trim().length < 2 || !f.link.trim()}
            >
              Schedule
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {act.error && !Object.keys(err).length && <Alert className="mb-3">{act.error.message}</Alert>}
      {!d.data ? (
        <Skeleton rows={2} />
      ) : !d.data.items.length ? (
        <p className="text-sm text-slate-500">No online classes in the last month.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {d.data.items.map((c) => {
            const start = Date.parse(c.startsAt);
            const live =
              c.status === 'scheduled' &&
              now >= start - 15 * 60_000 &&
              now <= start + c.minutes * 60_000;
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                <span className="w-20 shrink-0 font-medium text-brand-700">{c.subjectName}</span>
                <span className="min-w-40 flex-1">
                  <span className="font-medium">{c.title}</span>
                  <span className="block text-xs text-slate-500">
                    {when(c.startsAt)}, {c.minutes} min
                    {c.teacherName ? `, ${c.teacherName}` : ''}
                  </span>
                </span>
                {c.status === 'cancelled' ? (
                  <Badge>Cancelled</Badge>
                ) : (
                  <>
                    {live && <Badge tone="green">On now</Badge>}
                    <button
                      type="button"
                      className="text-xs text-brand-700 hover:underline"
                      onClick={() => setJoins(c)}
                    >
                      {c.joined} of {c.students} joined
                    </button>
                    <a
                      className="text-xs text-brand-700 hover:underline"
                      href={c.link}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open
                    </a>
                    {c.canCancel && start > now && (
                      <button
                        type="button"
                        className="text-xs text-red-600 hover:underline"
                        onClick={async () => {
                          if (await act.run(() => post(`/online-classes/${c.id}/cancel`, {})))
                            await d.reload();
                        }}
                      >
                        Cancel
                      </button>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {joins && <JoinsModal c={joins} onClose={() => setJoins(null)} />}
    </Card>
  );
}

function JoinsModal({ c, onClose }: { c: ClassRow; onClose: () => void }) {
  const d = useApi<{
    students: Array<{
      id: string;
      name: string;
      rollNumber: number | null;
      joinedAt: string | null;
    }>;
  }>(`/online-classes/${c.id}/joins`);
  return (
    <Modal
      open
      title={`Who joined: ${c.title}`}
      description="From the parent app."
      onClose={onClose}
    >
      {!d.data ? (
        <Skeleton rows={4} />
      ) : (
        <ul className="divide-y divide-slate-100 text-sm">
          {d.data.students.map((s) => (
            <li key={s.id} className="flex justify-between gap-3 py-1.5">
              <span>
                <span className="mr-2 tabular-nums text-slate-500">{s.rollNumber ?? ''}</span>
                {s.name}
              </span>
              {s.joinedAt ? (
                <span className="text-xs text-green-700">
                  {new Date(s.joinedAt).toLocaleTimeString('en-IN', {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </span>
              ) : (
                <span className="text-xs text-slate-400">Not joined</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/** Parent side: upcoming live classes with a Join button in the window. */
export function ChildOnlineClasses({ studentId }: { studentId: string }) {
  const d = useApi<{
    items: Array<{
      id: string;
      title: string;
      startsAt: string;
      minutes: number;
      status: string;
      subjectName: string;
      teacherName: string | null;
      joinedAt: string | null;
      canJoin: boolean;
    }>;
  }>(`/family/children/${studentId}/online-classes`);
  const act = useAction();
  if (d.error) return <Alert>{d.error.message}</Alert>;
  if (!d.data) return <Skeleton rows={3} />;
  if (!d.data.items.length)
    return <p className="text-sm text-slate-600">No online classes this fortnight.</p>;
  return (
    <>
      {act.error && <Alert className="mb-3">{act.error.message}</Alert>}
      <ul className="flex flex-col gap-2">
        {d.data.items.map((c) => (
          <li
            key={c.id}
            className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-sm"
          >
            <span className="min-w-40 flex-1">
              <span className="font-medium">
                {c.subjectName}: {c.title}
              </span>
              <span className="block text-xs text-slate-500">
                {when(c.startsAt)}, {c.minutes} min{c.teacherName ? `, ${c.teacherName}` : ''}
              </span>
            </span>
            {c.status === 'cancelled' ? (
              <Badge>Cancelled</Badge>
            ) : c.canJoin ? (
              <Button
                size="sm"
                loading={act.pending}
                onClick={async () => {
                  // Open the tab first (pop-up blockers), then point it at the class.
                  const tab = window.open('about:blank', '_blank');
                  if (tab) tab.opener = null;
                  const r = await act.run(() =>
                    post<{ link: string }>(
                      `/family/children/${studentId}/online-classes/${c.id}/join`,
                      {},
                    ),
                  );
                  const link = (r as { link: string } | null)?.link;
                  if (link && tab) tab.location.href = link;
                  else if (link) window.location.href = link;
                  else tab?.close();
                  await d.reload();
                }}
              >
                Join
              </Button>
            ) : c.joinedAt ? (
              <Badge tone="green">Joined</Badge>
            ) : Date.parse(c.startsAt) > Date.now() ? (
              <span className="text-xs text-slate-500">Join opens 15 min before</span>
            ) : (
              <Badge>Over</Badge>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
