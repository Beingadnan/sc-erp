'use client';

import Link from 'next/link';
import { use, useEffect, useRef, useState } from 'react';
import { post, put } from '@/lib/api';
import type { MarkStatus, MarksSheet } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAction, useApi } from '@/lib/use-api';
import { fmtMarks } from '@/components/exams/labels';
import { Alert, Badge, Button, Card, PageHeader, Skeleton } from '@/components/ui';

interface Draft {
  status: MarkStatus;
  value: string;
  /** For a split paper: what is typed for each part, by part key. */
  parts: Record<string, string>;
}
const STATUS_OPTIONS: Array<[MarkStatus, string]> = [
  ['present', 'Marks'],
  ['absent', 'Absent'],
  ['medical', 'Medical'],
  ['exempt', 'Exempt'],
];

/**
 * The marks register for one subject in one class. Type a mark and press Enter to go to the next
 * student; type "a" for absent. Saves as you go. A split paper (Theory + Internal…) has a box per
 * part, and Enter moves down the same part, so one part can be entered for the whole class first.
 */
export default function MarksSheetPage({
  params,
}: {
  params: Promise<{ paperId: string; sectionId: string }>;
}) {
  const { paperId, sectionId } = use(params);
  const path = `/exams/papers/${paperId}/sections/${sectionId}`;
  const sheet = useApi<MarksSheet>(path);
  const act = useAction();
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const latest = useRef(draft);
  latest.current = draft;
  const d = sheet.data;

  useEffect(() => {
    if (!d) return;
    setDraft(
      Object.fromEntries(
        d.students.map((s) => [
          s.enrollmentId,
          {
            status: s.status ?? 'present',
            value: fmtMarks(s.marks),
            parts: Object.fromEntries(
              Object.entries(s.parts ?? {}).map(([k, v]) => [k, fmtMarks(v)]),
            ),
          },
        ]),
      ),
    );
    setDirty(new Set());
  }, [d]);

  if (sheet.error) return <Alert>{sheet.error.message}</Alert>;
  if (!d) return <Skeleton rows={10} />;
  const max = d.paper.maxMarks;
  const comps = d.paper.components;
  const split = comps.length > 0;

  const check = (value: string, limit: number) => {
    if (value === '') return null;
    const v = Number(value);
    if (Number.isNaN(v) || v < 0) return 'Not a number';
    if (v > limit) return `More than ${limit}`;
    if (Math.round(v * 2) !== v * 2) return 'Use whole or half marks';
    return null;
  };
  const problem = (x: Draft | undefined) => {
    if (!x || x.status !== 'present') return null;
    if (!split) return check(x.value, max);
    for (const c of comps) {
      const err = check(x.parts[c.key] ?? '', c.max);
      if (err) return `${c.label}: ${err.toLowerCase()}`;
    }
    return null;
  };
  /** The typed total: the single mark, or the sum of the parts typed so far. */
  const totalOf = (x: Draft | undefined): number | null => {
    if (!x || x.status !== 'present') return null;
    if (!split) return x.value === '' ? null : Number(x.value);
    const typed = comps.filter((c) => (x.parts[c.key] ?? '') !== '');
    return typed.length ? typed.reduce((n, c) => n + Number(x.parts[c.key]), 0) : null;
  };
  const complete = (x: Draft | undefined) =>
    !!x &&
    !problem(x) &&
    (x.status !== 'present' ||
      (split ? comps.every((c) => (x.parts[c.key] ?? '') !== '') : x.value !== ''));
  const focusFrom = (row: number, col: number, step: 1 | -1) => {
    const width = Math.max(comps.length, 1);
    for (let r = row + step; r >= 0 && r < d.students.length; r += step) {
      const el = inputs.current[r * width + col];
      if (el && !el.disabled) return el.focus();
    }
  };
  const edit = (id: string, patch: Partial<Draft>) => {
    setDraft((m) => ({ ...m, [id]: { ...m[id]!, ...patch } }));
    setDirty((s) => new Set(s).add(id));
  };
  const rows = d.students.map((s) => ({ ...s, draft: draft[s.enrollmentId] }));
  const filled = rows.filter((r) => complete(r.draft)).length;
  const bad = rows.some((r) => problem(r.draft));

  const save = async () => {
    if (!dirty.size || bad) return !bad;
    const marks = [...dirty].map((id) => {
      const x = draft[id]!;
      if (split) {
        const parts = Object.fromEntries(
          comps
            .filter((c) => (x.parts[c.key] ?? '') !== '')
            .map((c) => [c.key, Number(x.parts[c.key])]),
        );
        return {
          enrollmentId: id,
          status: x.status,
          marks: null,
          parts: x.status === 'present' && Object.keys(parts).length ? parts : null,
        };
      }
      return {
        enrollmentId: id,
        status: x.status,
        marks: x.status === 'present' && x.value !== '' ? Number(x.value) : null,
      };
    });
    const sent = Object.fromEntries([...dirty].map((id) => [id, draft[id]]));
    const ok = await act.run(() => put(path, { marks }));
    if (ok) {
      // Keep anything typed while this save was on its way; it goes with the next save.
      setDirty((now) => {
        const next = new Set(now);
        for (const id of Object.keys(sent)) if (latest.current[id] === sent[id]) next.delete(id);
        return next;
      });
      setSavedAt(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
    }
    return !!ok;
  };
  const handIn = async () => {
    if (!(await save())) return;
    if (await act.run(() => post(`${path}/submit`, {}))) void sheet.reload();
  };
  const reopen = async () => {
    if (await act.run(() => post(`${path}/reopen`, {}))) void sheet.reload();
  };

  const average = (() => {
    const v = rows
      .filter((r) => complete(r.draft) && r.draft?.status === 'present')
      .map((r) => totalOf(r.draft) ?? 0);
    return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null;
  })();

  return (
    <>
      <PageHeader
        title={`${d.section.className} ${d.section.name} · ${d.paper.subjectName}`}
        description={`${d.exam.name}${d.paper.examDate ? ` · ${formatDate(d.paper.examDate)}` : ''} · out of ${max}${split ? ` (${comps.map((c) => `${c.label} ${c.max}`).join(' + ')})` : ''}, pass ${d.paper.passMarks}`}
        actions={
          <Link href="/marks" className="text-sm text-brand-700 hover:underline">
            ← All my classes
          </Link>
        }
      />
      {act.error && (
        <div className="mb-4">
          <Alert>{act.error.message}</Alert>
        </div>
      )}
      {d.submission ? (
        <div className="mb-4">
          <Alert tone="success">
            Handed in{d.submission.by ? ` by ${d.submission.by}` : ''}. Marks are locked
            {d.canReopen
              ? '; you can reopen them for corrections.'
              : '. Ask the exam in-charge to reopen them for a correction.'}
          </Alert>
        </div>
      ) : d.exam.status !== 'open' ? (
        <div className="mb-4">
          <Alert tone="info">
            {d.exam.status === 'draft'
              ? 'Marks entry has not started for this exam yet.'
              : 'Results are published; marks are locked.'}
          </Alert>
        </div>
      ) : !d.canEdit ? (
        <div className="mb-4">
          <Alert tone="info">Only the subject teacher can enter these marks.</Alert>
        </div>
      ) : null}

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-slate-600">
            {filled} of {rows.length} done{average ? ` · class average ${average}` : ''}
          </span>
          {d.canEdit && (
            <span className="text-xs text-slate-500">
              Enter → next student · type <b>a</b> for absent
              {savedAt && !dirty.size
                ? ` · saved ${savedAt}`
                : dirty.size
                  ? ' · not saved yet'
                  : ''}
            </span>
          )}
        </div>
        <ul className="divide-y divide-slate-100">
          {rows.map((r, i) => {
            const x = r.draft;
            const err = problem(x);
            const total = totalOf(x);
            const fail = complete(x) && total !== null && total < d.paper.passMarks;
            return (
              <li key={r.enrollmentId} className="flex flex-wrap items-center gap-3 py-2">
                <span className="w-8 text-right text-sm text-slate-400 tabular-nums">
                  {r.rollNumber ?? '–'}
                </span>
                <span className="min-w-40 flex-1">
                  <span className="font-medium">{r.name}</span>
                  <span className="block text-xs text-slate-500">{r.admissionNumber}</span>
                </span>
                {d.canEdit ? (
                  <>
                    <select
                      aria-label={`${r.name} status`}
                      value={x?.status ?? 'present'}
                      onChange={(e) => {
                        const status = e.target.value as MarkStatus;
                        edit(r.enrollmentId, {
                          status,
                          value: status === 'present' ? (x?.value ?? '') : '',
                          parts: status === 'present' ? (x?.parts ?? {}) : {},
                        });
                      }}
                      className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm"
                    >
                      {STATUS_OPTIONS.map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                    {split ? (
                      <span className="flex flex-wrap items-center gap-2">
                        {comps.map((c, k) => (
                          <label
                            key={c.key}
                            className="flex items-center gap-1 text-xs text-slate-500"
                          >
                            {c.label}
                            <input
                              ref={(el) => {
                                inputs.current[i * comps.length + k] = el;
                              }}
                              aria-label={`${r.name} ${c.label}`}
                              inputMode="decimal"
                              disabled={x?.status !== 'present'}
                              value={x?.status === 'present' ? (x?.parts[c.key] ?? '') : ''}
                              placeholder={x?.status === 'present' ? `/${c.max}` : '—'}
                              onChange={(e) => {
                                const v = e.target.value.trim();
                                if (/^a$/i.test(v)) {
                                  edit(r.enrollmentId, { status: 'absent', value: '', parts: {} });
                                  focusFrom(i, k, 1);
                                  return;
                                }
                                edit(r.enrollmentId, {
                                  parts: { ...(x?.parts ?? {}), [c.key]: v.replace(/[^\d.]/g, '') },
                                });
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === 'ArrowDown') {
                                  e.preventDefault();
                                  focusFrom(i, k, 1);
                                } else if (e.key === 'ArrowUp') {
                                  e.preventDefault();
                                  focusFrom(i, k, -1);
                                }
                              }}
                              onBlur={() => void save()}
                              className={`h-9 w-16 rounded-lg border px-2 text-right text-sm text-slate-900 tabular-nums ${
                                check(x?.parts[c.key] ?? '', c.max)
                                  ? 'border-red-400 bg-red-50'
                                  : 'border-slate-300'
                              }`}
                            />
                          </label>
                        ))}
                        <span
                          className={`w-14 text-right text-sm font-medium tabular-nums ${fail ? 'text-red-700' : 'text-slate-900'}`}
                        >
                          {total === null ? '' : `= ${fmtMarks(total)}`}
                        </span>
                      </span>
                    ) : (
                      <input
                        ref={(el) => {
                          inputs.current[i] = el;
                        }}
                        aria-label={`${r.name} marks`}
                        inputMode="decimal"
                        disabled={x?.status !== 'present'}
                        value={x?.status === 'present' ? (x?.value ?? '') : ''}
                        placeholder={x?.status === 'present' ? `/${max}` : '—'}
                        onChange={(e) => {
                          const v = e.target.value.trim();
                          if (/^a$/i.test(v)) {
                            edit(r.enrollmentId, { status: 'absent', value: '', parts: {} });
                            focusFrom(i, 0, 1);
                            return;
                          }
                          edit(r.enrollmentId, { value: v.replace(/[^\d.]/g, '') });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'ArrowDown') {
                            e.preventDefault();
                            focusFrom(i, 0, 1);
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            focusFrom(i, 0, -1);
                          }
                        }}
                        onBlur={() => void save()}
                        className={`h-9 w-24 rounded-lg border px-3 text-right text-sm tabular-nums ${
                          err
                            ? 'border-red-400 bg-red-50'
                            : fail
                              ? 'border-amber-300 text-red-700'
                              : 'border-slate-300'
                        }`}
                      />
                    )}
                    <span className="w-28 text-xs text-red-600">
                      {err ?? (fail ? 'Below pass' : '')}
                    </span>
                  </>
                ) : (
                  <span className="w-28 text-right text-sm tabular-nums">
                    {r.status && r.status !== 'present' ? (
                      <Badge tone="neutral">
                        {STATUS_OPTIONS.find(([v]) => v === r.status)?.[1]}
                      </Badge>
                    ) : (
                      fmtMarks(r.marks) || '—'
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {(d.canEdit || d.canReopen) && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            {d.canEdit && (
              <>
                <Button
                  variant="secondary"
                  onClick={() => void save()}
                  loading={act.pending}
                  disabled={!dirty.size || bad}
                >
                  Save
                </Button>
                <Button onClick={handIn} disabled={act.pending || bad || filled < rows.length}>
                  Hand in marks
                </Button>
                {filled < rows.length && (
                  <span className="text-xs text-slate-500">
                    Enter every student (or mark them absent) to hand in.
                  </span>
                )}
              </>
            )}
            {d.canReopen && (
              <Button variant="secondary" onClick={reopen} loading={act.pending}>
                Reopen for correction
              </Button>
            )}
          </div>
        )}
      </Card>
    </>
  );
}
