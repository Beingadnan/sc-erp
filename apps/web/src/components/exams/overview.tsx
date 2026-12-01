'use client';

import Link from 'next/link';
import { useApi } from '@/lib/use-api';
import { Alert, Card, EmptyState, Skeleton, Table, Td } from '@/components/ui';

interface Overview {
  exam: { id: string; name: string };
  sections: Array<{
    sectionId: string;
    className: string;
    sectionName: string;
    students: number;
    complete: number;
    passed: number;
    average: number | null;
    topper: { name: string; percent: number | null } | null;
  }>;
  subjects: Array<{
    subjectName: string;
    sat: number;
    passRate: number;
    average: number;
    highest: number;
  }>;
  grades: Array<{ grade: string; count: number }>;
}

const pct = (v: number | null) => (v === null ? '-' : `${v}%`);

/** The office's view of one exam: how each class did and which subjects need attention. */
export function ExamOverview({ examId }: { examId: string }) {
  const o = useApi<Overview>(`/exams/${examId}/overview`);
  if (o.error) return <Alert>{o.error.message}</Alert>;
  if (!o.data) return <Skeleton rows={6} />;
  const d = o.data;
  if (!d.sections.length)
    return <EmptyState title="Nothing to show yet">No class has marks in this exam.</EmptyState>;
  const gradeTotal = d.grades.reduce((n, g) => n + g.count, 0);
  return (
    <div className="flex flex-col gap-4">
      <Card title="Classes" flush>
        <Table head={['Class', 'Students', 'Complete', 'Passed all', 'Average', 'Top scorer', '']}>
          {d.sections.map((s) => (
            <tr key={s.sectionId}>
              <Td className="font-medium">
                {s.className} {s.sectionName}
              </Td>
              <Td>{s.students}</Td>
              <Td>{s.complete}</Td>
              <Td>
                {s.passed}
                {s.complete > 0 && (
                  <span className="ml-1 text-xs text-slate-500">
                    ({Math.round((s.passed / s.complete) * 100)}%)
                  </span>
                )}
              </Td>
              <Td>{pct(s.average)}</Td>
              <Td>{s.topper ? `${s.topper.name}, ${pct(s.topper.percent)}` : '-'}</Td>
              <Td className="text-right">
                <Link
                  href={`/exams/${examId}/results/${s.sectionId}`}
                  className="text-sm font-medium text-brand-700 hover:underline"
                >
                  Result
                </Link>
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card
        title="Subjects"
        description="Weakest average first. Pass rate counts students who sat the paper."
        flush
      >
        <Table head={['Subject', 'Sat', 'Pass rate', 'Average', 'Highest']}>
          {d.subjects.map((s) => (
            <tr key={s.subjectName}>
              <Td className="font-medium">{s.subjectName}</Td>
              <Td>{s.sat}</Td>
              <Td className={s.passRate < 75 ? 'font-semibold text-red-700' : undefined}>
                {s.passRate}%
              </Td>
              <Td>{s.average}%</Td>
              <Td>{s.highest}%</Td>
            </tr>
          ))}
        </Table>
      </Card>
      {gradeTotal > 0 && (
        <Card title="Overall grades" description={`${gradeTotal} complete results`}>
          <ul className="flex flex-col gap-2">
            {d.grades
              .sort((a, b) => a.grade.localeCompare(b.grade))
              .map((g) => (
                <li
                  key={g.grade}
                  className="grid grid-cols-[3rem_1fr_3rem] items-center gap-3 text-sm"
                >
                  <span className="font-medium">{g.grade}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <span
                      className="block h-full rounded-full bg-brand-600"
                      style={{ width: `${(g.count / gradeTotal) * 100}%` }}
                    />
                  </span>
                  <span className="text-right text-slate-600">{g.count}</span>
                </li>
              ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
