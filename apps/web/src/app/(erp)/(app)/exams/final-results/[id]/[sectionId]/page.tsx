'use client';

import Link from 'next/link';
import { use } from 'react';
import { useApi } from '@/lib/use-api';
import { Alert, Button, Card, PageHeader, Skeleton } from '@/components/ui';

interface FinalSection {
  finalResult: { id: string; name: string };
  section: { id: string; name: string; className: string };
  exams: Array<{ examId: string; name: string; weight: number; status: string }>;
  provisional: boolean;
  rows: Array<{
    enrollmentId: string;
    name: string;
    rollNumber: number | null;
    admissionNumber: string;
    exams: Array<{ examId: string; percent: number | null }>;
    missing: number;
    percent: number | null;
    grade: string | null;
    failedIn: string[];
    rank: number | null;
  }>;
}

const pct = (v: number | null) => (v === null ? '-' : `${v}%`);

export default function FinalSectionPage({
  params,
}: {
  params: Promise<{ id: string; sectionId: string }>;
}) {
  const { id, sectionId } = use(params);
  const r = useApi<FinalSection>(`/exams/final-results/${id}/sections/${sectionId}`);
  const back = (
    <Link
      href="/exams/final-results"
      className="text-sm text-brand-700 hover:underline print:hidden"
    >
      All final results
    </Link>
  );
  if (r.error)
    return (
      <>
        <Alert>
          {r.error.status === 403 || r.error.status === 404
            ? 'This result is for the class teacher and the exam office.'
            : r.error.message}
        </Alert>
        <p className="mt-4">{back}</p>
      </>
    );
  if (!r.data) return <Skeleton rows={10} />;
  const d = r.data;
  return (
    <>
      <PageHeader
        title={`${d.finalResult.name} · ${d.section.className} ${d.section.name}`}
        description={d.exams.map((e) => `${e.name} ${e.weight}%`).join(' + ')}
        actions={
          <div className="flex items-center gap-3">
            {back}
            <Button variant="secondary" onClick={() => window.print()} className="print:hidden">
              Print
            </Button>
          </div>
        }
      />
      {d.provisional && (
        <div className="mb-4">
          <Alert tone="info">
            Provisional: some of these exams are not published yet, so marks may still change.
          </Alert>
        </div>
      )}
      <Card flush>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-600">
                <th scope="col" className="h-9 px-3 font-semibold">
                  Roll
                </th>
                <th scope="col" className="px-3 font-semibold">
                  Student
                </th>
                {d.exams.map((e) => (
                  <th key={e.examId} scope="col" className="px-3 text-right font-semibold">
                    {e.name}
                    <span className="block font-normal">{e.weight}%</span>
                  </th>
                ))}
                <th scope="col" className="px-3 text-right font-semibold">
                  Final
                </th>
                <th scope="col" className="px-3 font-semibold">
                  Grade
                </th>
                <th scope="col" className="px-3 text-right font-semibold">
                  Rank
                </th>
                <th scope="col" className="px-3 font-semibold">
                  Note
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {d.rows.map((s) => (
                <tr key={s.enrollmentId}>
                  <td className="px-3 py-2 text-slate-500 tabular-nums">{s.rollNumber ?? ''}</td>
                  <td className="px-3 py-2 font-medium">{s.name}</td>
                  {s.exams.map((e) => (
                    <td key={e.examId} className="px-3 py-2 text-right tabular-nums">
                      {pct(e.percent)}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {pct(s.percent)}
                  </td>
                  <td className="px-3 py-2">{s.grade ?? '-'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.rank ?? '-'}</td>
                  <td className="px-3 py-2 text-xs">
                    {s.failedIn.length > 0 ? (
                      <span className="text-red-700">Below pass in {s.failedIn.join(', ')}</span>
                    ) : s.missing > 0 ? (
                      <span className="text-slate-500">
                        Incomplete in {s.missing} exam{s.missing === 1 ? '' : 's'}
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="mt-3 text-xs text-slate-500">
        An exam with incomplete marks is left out and the other weights are scaled up. Students
        below pass marks in the last exam, or with an incomplete exam, are not ranked.
      </p>
    </>
  );
}
