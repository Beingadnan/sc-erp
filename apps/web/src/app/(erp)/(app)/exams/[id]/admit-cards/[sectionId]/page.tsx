'use client';

import Link from 'next/link';
import { use } from 'react';
import { useApi } from '@/lib/use-api';
import { Alert, Card, PageHeader, Skeleton, buttonStyles } from '@/components/ui';

interface Preview {
  blockDues: boolean;
  held: string[];
}

/** Admit cards for one class, with the students held back for overdue fees (when that rule is on). */
export default function AdmitCardsPage({
  params,
}: {
  params: Promise<{ id: string; sectionId: string }>;
}) {
  const { id, sectionId } = use(params);
  const p = useApi<Preview>(`/exams/${id}/sections/${sectionId}/admit-cards`);
  const back = (
    <Link href={`/exams/${id}`} className="text-sm text-brand-700 hover:underline">
      Back to the exam
    </Link>
  );
  if (p.error)
    return (
      <>
        <Alert>
          {p.error.status === 404 ? 'Admit cards are printed by the exam office.' : p.error.message}
        </Alert>
        <p className="mt-4">{back}</p>
      </>
    );
  if (!p.data) return <Skeleton rows={4} />;
  const { blockDues, held } = p.data;
  return (
    <>
      <PageHeader
        title="Admit cards"
        description="Two cards to an A4 page, each with the class's date sheet."
        actions={back}
      />
      <Card>
        <div className="flex flex-col gap-4">
          {!blockDues ? (
            <p className="text-sm text-slate-700">
              Every student in the class gets an admit card. To hold back students with overdue
              fees, turn that on in{' '}
              <Link href="/exams/settings" className="text-brand-700 underline">
                Exam rules
              </Link>
              .
            </p>
          ) : held.length ? (
            <Alert tone="info">
              {held.length} student{held.length === 1 ? ' has' : 's have'} overdue fees and{' '}
              {held.length === 1 ? 'is' : 'are'} left out: {held.join(', ')}. Print again after they
              pay.
            </Alert>
          ) : (
            <p className="text-sm text-slate-700">No student in this class has overdue fees.</p>
          )}
          <div>
            <a
              href={`/api/v1/exams/${id}/sections/${sectionId}/admit-cards.pdf`}
              className={buttonStyles('primary')}
              target="_blank"
              rel="noopener"
            >
              Open admit cards (PDF)
            </a>
          </div>
        </div>
      </Card>
    </>
  );
}
