'use client';

import Link from 'next/link';
import { useState } from 'react';
import { del, post } from '@/lib/api';
import type { ExamKind, ExamStatus } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { EXAM_KIND } from '@/components/exams/labels';
import {
  Alert,
  Button,
  Card,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  Skeleton,
  confirmAction,
  toast,
} from '@/components/ui';

interface Finals {
  academicYearId: string;
  canManage: boolean;
  items: Array<{
    id: string;
    name: string;
    exams: Array<{ examId: string; name: string; weight: number; status: ExamStatus }>;
  }>;
  sections: Array<{ id: string; name: string; className: string }>;
  exams: Array<{ id: string; name: string; kind: ExamKind; status: ExamStatus }>;
}

/** A sensible starting split: half-yearly 40 / annual 60, else equal shares. */
const suggest = (exams: Finals['exams']): Record<string, string> => {
  const half = exams.find((e) => e.kind === 'half_yearly');
  const annual = exams.find((e) => e.kind === 'annual');
  if (half && annual) return { [half.id]: '40', [annual.id]: '60' };
  return {};
};

export default function FinalResultsPage() {
  const { campus, picker } = useCampus();
  const list = useApi<Finals>(campus ? `/exams/final-results?campusId=${campus.id}` : null);
  const act = useAction();
  const [form, setForm] = useState<{ name: string; weights: Record<string, string> } | null>(null);
  const d = list.data;

  const total = form ? Object.values(form.weights).reduce((n, w) => n + (Number(w) || 0), 0) : 0;
  const create = async () => {
    if (!form || !campus || !d) return;
    const ok = await act.run(() =>
      post('/exams/final-results', {
        campusId: campus.id,
        academicYearId: d.academicYearId,
        name: form.name.trim(),
        exams: Object.entries(form.weights)
          .filter(([, w]) => Number(w) > 0)
          .map(([examId, w]) => ({ examId, weight: Number(w) })),
      }),
    );
    if (ok) {
      setForm(null);
      toast.success('Final result created');
      await list.reload();
    }
  };
  const remove = async (id: string, name: string) => {
    const yes = await confirmAction({
      title: `Delete "${name}"?`,
      message: 'Only the weighting is deleted. Exam marks are not touched.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (yes && (await act.run(() => del(`/exams/final-results/${id}`)))) await list.reload();
  };

  return (
    <>
      <PageHeader
        title="Final results"
        description="Combine the year's exams by weight, for example Half-yearly 40% and Annual 60%. Worked out from the marks each time you open it."
        actions={
          <div className="flex flex-wrap items-end gap-3">
            {picker}
            <Link href="/exams" className="self-center text-sm text-brand-700 hover:underline">
              Back to exams
            </Link>
            {d?.canManage && (
              <Button
                onClick={() => setForm({ name: 'Final result', weights: suggest(d.exams) })}
                disabled={!d.exams.length}
              >
                New final result
              </Button>
            )}
          </div>
        }
      />
      {(list.error || act.error) && (
        <div className="mb-4">
          <Alert>{(act.error ?? list.error)!.message}</Alert>
        </div>
      )}
      {!d ? (
        !list.error && <Skeleton rows={4} />
      ) : !d.items.length ? (
        <EmptyState title="No final results yet">
          {d.canManage
            ? 'Create one once the exams that count towards it are set up.'
            : 'The exam office has not set up a final result yet.'}
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-4">
          {d.items.map((f) => (
            <Card
              key={f.id}
              title={f.name}
              description={f.exams.map((e) => `${e.name} ${e.weight}%`).join(' + ')}
              actions={
                d.canManage && (
                  <Button variant="ghost" size="sm" onClick={() => void remove(f.id, f.name)}>
                    Delete
                  </Button>
                )
              }
            >
              {f.exams.some((e) => e.status !== 'published') && (
                <p className="mb-3 text-sm text-amber-800">
                  Provisional:{' '}
                  {f.exams
                    .filter((e) => e.status !== 'published')
                    .map((e) => e.name)
                    .join(', ')}{' '}
                  not published yet.
                </p>
              )}
              {!d.sections.length ? (
                <p className="text-sm text-slate-600">You are not class teacher of any class.</p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {d.sections.map((s) => (
                    <li key={s.id}>
                      <Link
                        href={`/exams/final-results/${f.id}/${s.id}`}
                        className="inline-flex h-8 items-center rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:border-brand-300 hover:text-brand-700"
                      >
                        {s.className} {s.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={!!form}
        onClose={() => setForm(null)}
        title="New final result"
        description="Give each exam that counts a weight. The weights must add up to 100."
        footer={
          <>
            <Button variant="ghost" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button
              onClick={create}
              loading={act.pending}
              disabled={!form || form.name.trim().length < 2 || total !== 100}
            >
              Create
            </Button>
          </>
        }
      >
        {form && d && (
          <div className="flex flex-col gap-4">
            <Field
              label="Name"
              value={form.name}
              maxLength={80}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <ul className="flex flex-col gap-2">
              {d.exams.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    {e.name}
                    {e.kind !== 'other' && (
                      <span className="ml-2 text-xs text-slate-500">{EXAM_KIND[e.kind]}</span>
                    )}
                  </span>
                  <label className="flex items-center gap-1 text-slate-500">
                    <input
                      inputMode="numeric"
                      aria-label={`${e.name} weight`}
                      value={form.weights[e.id] ?? ''}
                      placeholder="0"
                      onChange={(ev) =>
                        setForm({
                          ...form,
                          weights: { ...form.weights, [e.id]: ev.target.value.replace(/\D/g, '') },
                        })
                      }
                      className="h-8 w-16 rounded border border-slate-300 px-2 text-right text-slate-900"
                    />
                    %
                  </label>
                </li>
              ))}
            </ul>
            <p className={`text-sm ${total === 100 ? 'text-emerald-700' : 'text-slate-600'}`}>
              Total {total}% {total !== 100 && '(needs to be 100)'}
            </p>
          </div>
        )}
      </Modal>
    </>
  );
}
