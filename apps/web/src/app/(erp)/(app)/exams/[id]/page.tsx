'use client';

import Link from 'next/link';
import { Fragment, use, useState } from 'react';
import { del, post, put } from '@/lib/api';
import type { ExamDetail } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAction, useApi } from '@/lib/use-api';
import { EXAM_KIND, EXAM_STATUS, partKey } from '@/components/exams/labels';
import { ExamOverview } from '@/components/exams/overview';
import { Alert, Badge, Button, Card, PageHeader, Skeleton } from '@/components/ui';

type Tab = 'datesheet' | 'marks' | 'overview';

export default function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const exam = useApi<ExamDetail>(`/exams/${id}`);
  const act = useAction();
  const [tab, setTab] = useState<Tab | null>(null);
  const e = exam.data;
  const current: Tab = tab ?? (e && e.status !== 'draft' ? 'marks' : 'datesheet');

  const setStatus = async (status: 'draft' | 'open' | 'published') => {
    if (await act.run(() => post(`/exams/${id}/status`, { status }))) void exam.reload();
  };
  const remove = async () => {
    if (await act.run(() => del(`/exams/${id}`))) window.location.href = '/exams';
  };

  if (exam.error) return <Alert>{exam.error.message}</Alert>;
  if (!e) return <Skeleton rows={8} />;
  const total = e.progress.length;
  const handedIn = e.progress.filter((p) => p.submitted).length;
  const hasPapers = e.classes.some((c) => c.papers.length);

  return (
    <>
      <PageHeader
        title={e.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={EXAM_STATUS[e.status].tone}>{EXAM_STATUS[e.status].label}</Badge>
            {e.kind !== 'other' && <span>{EXAM_KIND[e.kind]}</span>}
            {e.startsOn && (
              <span>
                {formatDate(e.startsOn)}
                {e.endsOn ? ` – ${formatDate(e.endsOn)}` : ''}
              </span>
            )}
            {e.status !== 'draft' && total > 0 && (
              <span>
                · Marks handed in {handedIn} of {total}
              </span>
            )}
          </span>
        }
        actions={
          e.canManage && (
            <div className="flex flex-wrap gap-2">
              {e.status === 'draft' && (
                <>
                  <Button variant="ghost" onClick={remove} disabled={act.pending}>
                    Delete
                  </Button>
                  <Button
                    onClick={() => setStatus('open')}
                    loading={act.pending}
                    disabled={!hasPapers}
                  >
                    Start marks entry
                  </Button>
                </>
              )}
              {e.status === 'open' && (
                <Button onClick={() => setStatus('published')} loading={act.pending}>
                  Publish results
                </Button>
              )}
              {e.status === 'published' && (
                <Button variant="secondary" onClick={() => setStatus('open')} loading={act.pending}>
                  Take back results
                </Button>
              )}
            </div>
          )
        }
      />
      {act.error && (
        <div className="mb-4">
          <Alert>{act.error.message}</Alert>
        </div>
      )}
      {e.status === 'open' && e.canManage && handedIn < total && (
        <div className="mb-4">
          <Alert tone="info">
            {total - handedIn} subject{total - handedIn === 1 ? '' : 's'} still to be handed in. You
            can publish anyway; students with missing marks show as incomplete.
          </Alert>
        </div>
      )}
      {e.status === 'published' && (
        <div className="mb-4">
          <Alert tone="success">
            Parents can see the results and download report cards in their app. To correct a mark,
            take the results back first.
          </Alert>
        </div>
      )}

      <div role="tablist" className="mb-4 flex gap-1 border-b border-slate-200">
        {(
          [
            ['datesheet', 'Date sheet'],
            ['marks', 'Marks & results'],
            ...(e.office && e.status !== 'draft' ? ([['overview', 'Overview']] as const) : []),
          ] as Array<readonly [Tab, string]>
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={current === k}
            onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
              current === k
                ? 'border-brand-600 text-brand-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {current === 'datesheet' ? (
        <div className="flex flex-col gap-4">
          {e.classes.map((c) => (
            <ClassDateSheet
              key={c.id}
              examId={id}
              cls={c}
              editable={e.canManage && e.status !== 'published'}
              office={e.office}
              onSaved={() => void exam.reload()}
            />
          ))}
        </div>
      ) : current === 'overview' ? (
        <ExamOverview examId={id} />
      ) : (
        <MarksProgress exam={e} />
      )}
    </>
  );
}

type Cls = ExamDetail['classes'][number];
interface Line {
  subjectId: string;
  name: string;
  on: boolean;
  examDate: string;
  startsAt: string;
  maxMarks: string;
  passMarks: string;
  /** Empty: not split. Otherwise the parts, whose maximums add up to the paper's maximum. */
  parts: Array<{ label: string; max: string }>;
}

function ClassDateSheet({
  examId,
  cls,
  editable,
  office,
  onSaved,
}: {
  examId: string;
  cls: Cls;
  editable: boolean;
  office: boolean;
  onSaved: () => void;
}) {
  const fresh = (): Line[] =>
    cls.subjects.map((s) => {
      const p = cls.papers.find((x) => x.subjectId === s.id);
      return {
        subjectId: s.id,
        name: s.name,
        on: !!p,
        examDate: p?.examDate ?? '',
        startsAt: p?.startsAt ?? '',
        maxMarks: String(p?.maxMarks ?? 80),
        passMarks: String(p?.passMarks ?? 27),
        parts: (p?.components ?? []).map((c) => ({ label: c.label, max: String(c.max) })),
      };
    });
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>(fresh);
  const act = useAction();
  const set = (i: number, patch: Partial<Line>) =>
    setLines((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  /** Changing a part keeps the paper's maximum (and an untouched 33% pass mark) in step. */
  const setParts = (i: number, parts: Line['parts']) => {
    const l = lines[i]!;
    if (!parts.length) return set(i, { parts });
    const max = String(parts.reduce((n, p) => n + Number(p.max || 0), 0));
    const auto = String(Math.ceil(Number(l.maxMarks || 0) * 0.33)) === l.passMarks;
    set(i, {
      parts,
      maxMarks: max,
      ...(auto ? { passMarks: String(Math.ceil(Number(max) * 0.33)) } : {}),
    });
  };

  const save = async () => {
    const ok = await act.run(() =>
      put(`/exams/${examId}/papers`, {
        gradeLevelId: cls.id,
        papers: lines
          .filter((l) => l.on)
          .sort((a, b) => (a.examDate || '9').localeCompare(b.examDate || '9'))
          .map((l) => ({
            subjectId: l.subjectId,
            examDate: l.examDate || null,
            startsAt: l.startsAt || null,
            maxMarks: Number(l.maxMarks),
            passMarks: Number(l.passMarks),
            components: l.parts.map((p, i) => ({
              key: partKey(p.label, i),
              label: p.label.trim(),
              max: Number(p.max),
            })),
          })),
      }),
    );
    if (ok) {
      setOpen(false);
      onSaved();
    }
  };

  const summary = cls.papers.length
    ? `${cls.papers.length} subject${cls.papers.length === 1 ? '' : 's'}`
    : 'Not in this exam';

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">{cls.name}</h3>
          <p className="text-xs text-slate-500">{summary}</p>
          {office && cls.papers.length > 0 && cls.sections.length > 0 && !open && (
            <p className="mt-1 flex flex-wrap gap-x-3 text-sm">
              <span className="text-slate-500">Admit cards:</span>
              {cls.sections.map((sec) => (
                <Link
                  key={sec.id}
                  href={`/exams/${examId}/admit-cards/${sec.id}`}
                  className="font-medium text-brand-700 hover:underline"
                >
                  {cls.name} {sec.name}
                </Link>
              ))}
            </p>
          )}
        </div>
        {editable && !open && (
          <Button
            variant="secondary"
            onClick={() => {
              setLines(fresh());
              setOpen(true);
            }}
          >
            {cls.papers.length ? 'Edit' : 'Add subjects'}
          </Button>
        )}
      </div>
      {act.error && (
        <div className="mt-3">
          <Alert>{act.error.message}</Alert>
        </div>
      )}
      {open ? (
        <div className="mt-3 overflow-x-auto">
          {!cls.subjects.length && (
            <Alert tone="info">This class has no subjects. Add them in Academics → Classes.</Alert>
          )}
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th className="p-1.5">Subject</th>
                <th className="p-1.5">Date</th>
                <th className="p-1.5">Time</th>
                <th className="p-1.5">Max marks</th>
                <th className="p-1.5">Pass marks</th>
                <th className="p-1.5" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <Fragment key={l.subjectId}>
                  <tr className={l.on ? '' : 'opacity-50'}>
                    <td className="p-1.5">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={l.on}
                          onChange={(e) => set(i, { on: e.target.checked })}
                        />
                        {l.name}
                      </label>
                    </td>
                    <td className="p-1.5">
                      <input
                        type="date"
                        aria-label={`${l.name} date`}
                        disabled={!l.on}
                        value={l.examDate}
                        onChange={(e) => set(i, { examDate: e.target.value })}
                        className="h-8 rounded border border-slate-300 px-1.5"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="time"
                        aria-label={`${l.name} time`}
                        disabled={!l.on}
                        value={l.startsAt}
                        onChange={(e) => set(i, { startsAt: e.target.value })}
                        className="h-8 rounded border border-slate-300 px-1.5"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        inputMode="numeric"
                        aria-label={`${l.name} max marks`}
                        disabled={!l.on}
                        readOnly={l.parts.length > 0}
                        title={l.parts.length ? 'The total of the parts' : undefined}
                        value={l.maxMarks}
                        onChange={(e) => {
                          const max = e.target.value.replace(/\D/g, '');
                          // Keep CBSE's 33% pass rule in step unless changed by hand.
                          const auto =
                            String(Math.ceil(Number(l.maxMarks || 0) * 0.33)) === l.passMarks;
                          set(i, {
                            maxMarks: max,
                            ...(auto
                              ? { passMarks: String(Math.ceil(Number(max || 0) * 0.33)) }
                              : {}),
                          });
                        }}
                        className="h-8 w-20 rounded border border-slate-300 px-2"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        inputMode="numeric"
                        aria-label={`${l.name} pass marks`}
                        disabled={!l.on}
                        value={l.passMarks}
                        onChange={(e) => set(i, { passMarks: e.target.value.replace(/\D/g, '') })}
                        className="h-8 w-20 rounded border border-slate-300 px-2"
                      />
                    </td>
                    <td className="p-1.5">
                      {l.on && !l.parts.length && (
                        <button
                          type="button"
                          onClick={() =>
                            setParts(i, [
                              {
                                label: 'Theory',
                                max: String(Math.round(Number(l.maxMarks || 100) * 0.8)),
                              },
                              {
                                label: 'Internal assessment',
                                max: String(
                                  Number(l.maxMarks || 100) -
                                    Math.round(Number(l.maxMarks || 100) * 0.8),
                                ),
                              },
                            ])
                          }
                          className="rounded px-1 text-xs font-medium text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-brand-600"
                        >
                          Split into parts
                        </button>
                      )}
                    </td>
                  </tr>
                  {l.on && l.parts.length > 0 && (
                    <tr>
                      <td />
                      <td colSpan={5} className="px-1.5 pb-3">
                        <div className="flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 p-2">
                          {l.parts.map((p, k) => (
                            <div key={k} className="flex items-end gap-1">
                              <label className="flex flex-col text-xs text-slate-500">
                                Part
                                <input
                                  value={p.label}
                                  maxLength={30}
                                  onChange={(e) =>
                                    setParts(
                                      i,
                                      l.parts.map((x, j) =>
                                        j === k ? { ...x, label: e.target.value } : x,
                                      ),
                                    )
                                  }
                                  className="h-8 w-40 rounded border border-slate-300 px-2 text-sm text-slate-900"
                                />
                              </label>
                              <label className="flex flex-col text-xs text-slate-500">
                                Out of
                                <input
                                  inputMode="numeric"
                                  value={p.max}
                                  onChange={(e) =>
                                    setParts(
                                      i,
                                      l.parts.map((x, j) =>
                                        j === k
                                          ? { ...x, max: e.target.value.replace(/\D/g, '') }
                                          : x,
                                      ),
                                    )
                                  }
                                  className="h-8 w-16 rounded border border-slate-300 px-2 text-sm text-slate-900"
                                />
                              </label>
                              {l.parts.length > 2 && (
                                <button
                                  type="button"
                                  aria-label={`Remove ${p.label || 'part'}`}
                                  onClick={() =>
                                    setParts(
                                      i,
                                      l.parts.filter((_, j) => j !== k),
                                    )
                                  }
                                  className="h-8 rounded px-1.5 text-slate-400 hover:text-red-600"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          ))}
                          {l.parts.length < 6 && (
                            <Button
                              variant="ghost"
                              onClick={() => setParts(i, [...l.parts, { label: '', max: '10' }])}
                            >
                              Add part
                            </Button>
                          )}
                          <Button variant="ghost" onClick={() => setParts(i, [])}>
                            Don&apos;t split
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex gap-2">
            <Button onClick={save} loading={act.pending}>
              Save {cls.name}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        cls.papers.length > 0 && (
          <ul className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            {cls.papers.map((p) => (
              <li key={p.id} className="flex justify-between gap-2 border-b border-slate-100 py-1">
                <span>
                  {p.subjectName}
                  <span className="ml-2 text-xs text-slate-500">
                    {p.examDate ? formatDate(p.examDate) : 'date not set'}
                    {p.startsAt ? `, ${p.startsAt}` : ''}
                  </span>
                </span>
                <span className="text-right text-xs text-slate-500">
                  {p.maxMarks} marks (pass {p.passMarks})
                  {p.components.length > 0 && (
                    <span className="block">
                      {p.components.map((c) => `${c.label} ${c.max}`).join(' + ')}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )
      )}
    </Card>
  );
}

function MarksProgress({ exam }: { exam: ExamDetail }) {
  // Teachers see only the sections they enter marks for or are class teacher of.
  const visible = (sectionId: string, canSeeResult: boolean) =>
    exam.office ||
    canSeeResult ||
    exam.progress.some((g) => g.sectionId === sectionId && g.canEnter);
  const classes = exam.classes
    .map((c) => ({ ...c, sections: c.sections.filter((s) => visible(s.id, s.canSeeResult)) }))
    .filter((c) => c.papers.length && c.sections.length);
  if (exam.status === 'draft') {
    return (
      <Alert tone="info">
        Finish the date sheet, then press <b>Start marks entry</b>. Teachers will then see the marks
        they have to enter on their Today page.
      </Alert>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {classes.map((c) => (
        <Card key={c.id} title={c.name}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="p-2">Section</th>
                  {c.papers.map((p) => (
                    <th key={p.id} className="p-2">
                      {p.subjectName}
                    </th>
                  ))}
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {c.sections.map((s) => (
                  <tr key={s.id} className="border-t border-slate-100">
                    <td className="p-2 font-medium">{s.name}</td>
                    {c.papers.map((p) => {
                      const g = exam.progress.find(
                        (x) => x.paperId === p.id && x.sectionId === s.id,
                      );
                      const done = g?.submitted;
                      const full = g && g.students > 0 && g.entered >= g.students;
                      const tone = `block rounded-md px-2 py-1 text-xs ${
                        done
                          ? 'bg-emerald-50 text-emerald-800'
                          : full
                            ? 'bg-sky-50 text-sky-800'
                            : g?.entered
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-slate-50 text-slate-500'
                      }`;
                      const body = (
                        <>
                          <span className="font-medium">
                            {done ? '✓ Handed in' : `${g?.entered ?? 0}/${g?.students ?? 0}`}
                          </span>
                          <span className="block truncate">{g?.teacher ?? 'No teacher'}</span>
                        </>
                      );
                      return (
                        <td key={p.id} className="p-1.5 align-top">
                          {g?.canEnter ? (
                            <Link
                              href={`/marks/${p.id}/${s.id}`}
                              title={g.teacher ?? 'No teacher assigned'}
                              className={tone}
                            >
                              {body}
                            </Link>
                          ) : (
                            <span className={tone}>{body}</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="p-2 text-right">
                      <div className="flex flex-col items-end gap-1 text-sm font-medium">
                        {s.canSeeResult && (
                          <Link
                            href={`/exams/${exam.id}/results/${s.id}`}
                            className="text-brand-700 hover:underline"
                          >
                            Result
                          </Link>
                        )}
                        {s.canSeeResult && (
                          <Link
                            href={`/exams/${exam.id}/co-scholastic/${s.id}`}
                            className="text-brand-700 hover:underline"
                          >
                            Co-scholastic
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ))}
    </div>
  );
}
