'use client';

import { useParams } from 'next/navigation';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { Skeleton } from '@/components/ui';

interface Verified {
  type: 'certificate' | 'id_card';
  title: string;
  valid: boolean;
  reason: string | null;
  school: string;
  name: string;
  detail: string | null;
  number: string | null;
  date: string;
}

/** Opened from a certificate's link or an ID card's QR code. No sign-in. */
export default function VerifyPage() {
  const { token } = useParams<{ token: string }>();
  const r = useApi<Verified>(`/public/verify/${encodeURIComponent(token)}`);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      {r.error ? (
        <section className="rounded-xl border border-red-200 bg-white p-6" role="alert">
          <h1 className="text-lg font-semibold text-red-800">Not found</h1>
          <p className="mt-2 text-sm text-slate-700">
            {r.error.status === 429
              ? 'Too many checks from this connection. Try again in a minute.'
              : 'This link does not match any certificate or ID card. Check that it was typed correctly, or ask the school.'}
          </p>
        </section>
      ) : !r.data ? (
        <Skeleton rows={4} />
      ) : (
        <section
          className={`rounded-xl border bg-white p-6 ${r.data.valid ? 'border-emerald-300' : 'border-red-300'}`}
        >
          <p
            className={`text-sm font-semibold ${r.data.valid ? 'text-emerald-800' : 'text-red-800'}`}
            role="status"
          >
            {r.data.valid ? 'Valid' : 'Not valid'}
          </p>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">{r.data.title}</h1>
          {r.data.reason && <p className="mt-2 text-sm text-red-800">{r.data.reason}</p>}
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-slate-500">School</dt>
            <dd className="font-medium">{r.data.school}</dd>
            <dt className="text-slate-500">Name</dt>
            <dd className="font-medium">{r.data.name}</dd>
            {r.data.detail && (
              <>
                <dt className="text-slate-500">
                  {r.data.type === 'certificate' ? 'Class' : 'Details'}
                </dt>
                <dd>{r.data.detail}</dd>
              </>
            )}
            {r.data.number && (
              <>
                <dt className="text-slate-500">Number</dt>
                <dd>{r.data.number}</dd>
              </>
            )}
            <dt className="text-slate-500">
              {r.data.type === 'certificate' ? 'Issued on' : 'Valid until'}
            </dt>
            <dd>{formatDate(r.data.date)}</dd>
          </dl>
          <p className="mt-5 text-xs text-slate-500">
            This page shows the school&apos;s own record. If the paper says something different, it
            has been changed.
          </p>
        </section>
      )}
    </main>
  );
}
