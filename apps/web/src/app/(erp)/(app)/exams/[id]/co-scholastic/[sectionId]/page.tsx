'use client';

import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { put } from '@/lib/api';
import type { ExamStatus } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { Alert, Button, Card, EmptyState, PageHeader, Skeleton, toast } from '@/components/ui';

interface CoSheet {
  exam: { id: string; name: string; status: ExamStatus };
  section: { id: string; name: string; className: string };
  canEdit: boolean;
  areas: Array<{ id: string; name: string }>;
  students: Array<{
    enrollmentId: string;
    rollNumber: number | null;
    name: string;
    grades: Record<string, string>;
  }>;
}

const GRADES = ['A', 'B', 'C', 'D', 'E'] as const;

export default function CoScholasticPage({
  params,
}: {
  params: Promise<{ id: string; sectionId: string }>;
}) {
  const { id, sectionId } = use(params);
  const sheet = useApi<CoSheet>(`/exams/${id}/sections/${sectionId}/co-scholastic`);
  const act = useAction();
  const [grades, setGrades] = useState<Record<string, Record<string, string>>>({});
  const [changed, setChanged] = useState(false);
  const d = sheet.data;

  useEffect(() => {
    if (d) {
      setGrades(Object.fromEntries(d.students.map((s) => [s.enrollmentId, { ...s.grades }])));
      setChanged(false);
    }
  }, [d]);

  const back = (
    <Link href={`/exams/${id}`} className="text-sm text-brand-700 hover:underline">
      Back to the exam
    </Link>
  );
  if (sheet.error)
    return (
      <>
        <Alert>
          {sheet.error.status === 403 || sheet.error.status === 404
            ? 'Co-scholastic grades are given by the class teacher and the exam office.'
            : sheet.error.message}
        </Alert>
        <p className="mt-4">{back}</p>
      </>
    );
  if (!d) return <Skeleton rows={8} />;

  const set = (enrollmentId: string, areaId: string, grade: string) => {
    setGrades((g) => ({ ...g, [enrollmentId]: { ...g[enrollmentId], [areaId]: grade } }));
    setChanged(true);
  };
  /** Give every student without a grade in this area the same grade. */
  const fillArea = (areaId: string, grade: string) => {
    setGrades((g) =>
      Object.fromEntries(
        Object.entries(g).map(([e, row]) => [e, row[areaId] ? row : { ...row, [areaId]: grade }]),
      ),
    );
    setChanged(true);
  };
  const save = async () => {
    const ok = await act.run(() =>
      put(`/exams/${id}/sections/${sectionId}/co-scholastic`, {
        grades: d.students.flatMap((s) =>
          d.areas.map((a) => ({
            enrollmentId: s.enrollmentId,
            areaId: a.id,
            grade: grades[s.enrollmentId]?.[a.id] || null,
          })),
        ),
      }),
    );
    if (ok) {
      setChanged(false);
      toast.success('Grades saved');
    }
  };

  return (
    <>
      <PageHeader
        title={`Co-scholastic · ${d.section.className} ${d.section.name}`}
        description={`${d.exam.name}. Grades A to E are printed on the report card.`}
        actions={
          <div className="flex items-center gap-3">
            {back}
            {d.canEdit && (
              <Button onClick={save} loading={act.pending} disabled={!changed}>
                Save grades
              </Button>
            )}
          </div>
        }
      />
      {act.error && (
        <div className="mb-4">
          <Alert>{act.error.message}</Alert>
        </div>
      )}
      {!d.canEdit && (
        <div className="mb-4">
          <Alert tone="info">
            {d.exam.status === 'published'
              ? 'Results are published, so these grades are locked.'
              : 'Only the class teacher or the exam office can change these grades.'}
          </Alert>
        </div>
      )}
      {!d.areas.length ? (
        <EmptyState title="No co-scholastic areas yet">
          The exam office adds them in{' '}
          <Link href="/exams/settings" className="text-brand-700 underline">
            Exam rules
          </Link>
          .
        </EmptyState>
      ) : !d.students.length ? (
        <EmptyState title="No students in this class" />
      ) : (
        <Card flush>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs text-slate-600">
                  <th scope="col" className="h-9 px-3 font-semibold">
                    Student
                  </th>
                  {d.areas.map((a) => (
                    <th key={a.id} scope="col" className="px-2 py-2 font-semibold">
                      {a.name}
                      {d.canEdit && (
                        <select
                          aria-label={`Fill empty ${a.name} grades`}
                          value=""
                          onChange={(e) => e.target.value && fillArea(a.id, e.target.value)}
                          className="mt-1 block h-7 rounded border border-slate-300 px-1 text-xs font-normal"
                        >
                          <option value="">Fill empty…</option>
                          {GRADES.map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                        </select>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {d.students.map((s) => (
                  <tr key={s.enrollmentId}>
                    <td className="px-3 py-2">
                      <span className="mr-2 text-xs text-slate-500">{s.rollNumber ?? ''}</span>
                      {s.name}
                    </td>
                    {d.areas.map((a) => (
                      <td key={a.id} className="px-2 py-1.5">
                        <select
                          aria-label={`${s.name}, ${a.name}`}
                          disabled={!d.canEdit}
                          value={grades[s.enrollmentId]?.[a.id] ?? ''}
                          onChange={(e) => set(s.enrollmentId, a.id, e.target.value)}
                          className="h-8 w-16 rounded border border-slate-300 px-1.5 disabled:bg-slate-50"
                        >
                          <option value="">-</option>
                          {GRADES.map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                        </select>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
