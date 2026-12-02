'use client';

import { useEffect, useState } from 'react';
import { put } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { MONTH } from '@/components/classroom/classwork';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  SelectField,
  Skeleton,
  Table,
  Td,
  toast,
} from '@/components/ui';

interface Topic {
  id?: string;
  title: string;
  plannedMonth: number | null;
}

interface Progress {
  items: Array<{
    sectionId: string;
    name: string;
    subjects: Array<{
      subjectId: string;
      subjectName: string;
      total: number;
      covered: number;
      behind: number;
    }>;
  }>;
}

const SCHOOL_MONTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];

/** The academic office writes each subject's syllabus and watches how far every section has got. */
export default function SyllabusPage() {
  const { campus, picker } = useCampus();
  const classes = useApi<Array<{ id: string; name: string }>>(
    campus ? `/classes?campusId=${campus.id}` : null,
  );
  const progress = useApi<Progress>(campus ? `/syllabus/progress?campusId=${campus.id}` : null);
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const cls = classes.data?.find((c) => c.id === classId) ?? classes.data?.[0];
  const subjects = useApi<Array<{ subjectId: string; name: string }>>(
    cls ? `/classes/${cls.id}/subjects` : null,
  );
  const subject = subjects.data?.find((s) => s.subjectId === subjectId) ?? subjects.data?.[0];
  const topics = useApi<{ topics: Topic[]; canManage: boolean }>(
    cls && subject ? `/syllabus?gradeLevelId=${cls.id}&subjectId=${subject.subjectId}` : null,
  );
  const [rows, setRows] = useState<Topic[]>([]);
  useEffect(() => setRows(topics.data?.topics.map((t) => ({ ...t })) ?? []), [topics.data]);
  const act = useAction();
  const set = (i: number, p: Partial<Topic>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const move = (i: number, d: -1 | 1) => {
    const n = [...rows];
    const [x] = n.splice(i, 1);
    n.splice(i + d, 0, x!);
    setRows(n);
  };

  return (
    <>
      <PageHeader
        title="Syllabus"
        description="Chapters of each subject, in order, with the month they are planned for. Teachers tick them off for their sections."
        actions={picker}
      />
      {classes.error && <Alert>{classes.error.message}</Alert>}
      {!classes.data ? (
        !classes.error && <Skeleton rows={6} />
      ) : !classes.data.length ? (
        <EmptyState title="No classes yet" />
      ) : (
        <div className="flex flex-col gap-6">
          <Card title="Chapters">
            <div className="mb-4 flex flex-wrap gap-3">
              <div className="w-48">
                <SelectField
                  label="Class"
                  value={cls?.id ?? ''}
                  onChange={(e) => {
                    setClassId(e.target.value);
                    setSubjectId('');
                  }}
                >
                  {classes.data.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SelectField>
              </div>
              <div className="w-56">
                <SelectField
                  label="Subject"
                  value={subject?.subjectId ?? ''}
                  onChange={(e) => setSubjectId(e.target.value)}
                >
                  {(subjects.data ?? []).map((s) => (
                    <option key={s.subjectId} value={s.subjectId}>
                      {s.name}
                    </option>
                  ))}
                </SelectField>
              </div>
            </div>
            {!subject ? (
              <p className="text-sm text-slate-600">This class has no subjects.</p>
            ) : !topics.data ? (
              <Skeleton rows={4} />
            ) : (
              <>
                <ol className="flex flex-col gap-2">
                  {rows.map((r, i) => (
                    <li key={r.id ?? `new-${i}`} className="flex flex-wrap items-center gap-2">
                      <span className="w-6 text-right text-sm tabular-nums text-slate-500">
                        {i + 1}
                      </span>
                      <input
                        aria-label={`Chapter ${i + 1}`}
                        className="ui-control h-9 min-w-48 flex-1"
                        maxLength={200}
                        value={r.title}
                        disabled={!topics.data!.canManage}
                        onChange={(e) => set(i, { title: e.target.value })}
                      />
                      <select
                        aria-label={`Month for chapter ${i + 1}`}
                        className="ui-control h-9 w-28"
                        value={r.plannedMonth ?? ''}
                        disabled={!topics.data!.canManage}
                        onChange={(e) =>
                          set(i, { plannedMonth: e.target.value ? Number(e.target.value) : null })
                        }
                      >
                        <option value="">Any month</option>
                        {SCHOOL_MONTHS.map((m) => (
                          <option key={m} value={m}>
                            {MONTH[m]}
                          </option>
                        ))}
                      </select>
                      {topics.data!.canManage && (
                        <span className="flex gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={i === 0}
                            onClick={() => move(i, -1)}
                            aria-label="Move up"
                          >
                            Up
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={i === rows.length - 1}
                            onClick={() => move(i, 1)}
                            aria-label="Move down"
                          >
                            Down
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setRows(rows.filter((_, j) => j !== i))}
                          >
                            Remove
                          </Button>
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
                {!rows.length && <p className="text-sm text-slate-600">No chapters yet.</p>}
                {topics.data.canManage && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      disabled={rows.length >= 200}
                      onClick={() => setRows([...rows, { title: '', plannedMonth: null }])}
                    >
                      Add a chapter
                    </Button>
                    <Button
                      loading={act.pending}
                      disabled={rows.some((r) => r.title.trim().length < 2)}
                      onClick={async () => {
                        const removed =
                          (topics.data?.topics.length ?? 0) - rows.filter((r) => r.id).length;
                        if (
                          removed > 0 &&
                          !window.confirm(
                            `${removed} chapter(s) removed. Their ticks in every section go too. Save?`,
                          )
                        )
                          return;
                        if (
                          await act.run(() =>
                            put('/syllabus', {
                              gradeLevelId: cls!.id,
                              subjectId: subject.subjectId,
                              topics: rows.map((r) => ({ ...r, title: r.title.trim() })),
                            }),
                          )
                        ) {
                          toast.success('Syllabus saved');
                          await Promise.all([topics.reload(), progress.reload()]);
                        }
                      }}
                    >
                      Save syllabus
                    </Button>
                  </div>
                )}
                {act.error && <Alert className="mt-3">{act.error.message}</Alert>}
              </>
            )}
          </Card>
          <Card title="How far each section has got" flush>
            {!progress.data ? (
              <Skeleton rows={4} />
            ) : !progress.data.items.length ? (
              <p className="p-4 text-sm text-slate-600">
                Write a syllabus above to see progress here.
              </p>
            ) : (
              <Table head={['Section', 'Subject', 'Done', 'Behind plan']}>
                {progress.data.items.flatMap((s) =>
                  s.subjects.map((x, i) => (
                    <tr key={`${s.sectionId}-${x.subjectId}`}>
                      <Td className="font-medium">{i === 0 ? s.name : ''}</Td>
                      <Td>{x.subjectName}</Td>
                      <Td className="tabular-nums">
                        {x.covered} of {x.total}
                      </Td>
                      <Td>{x.behind ? <Badge tone="amber">{x.behind}</Badge> : '—'}</Td>
                    </tr>
                  )),
                )}
              </Table>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
