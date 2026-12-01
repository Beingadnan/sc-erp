'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { STAFF_STATUS_LABEL } from '@school-erp/validation';
import type { StaffStatus } from '@school-erp/validation';
import { ApiError, post } from '@/lib/api';
import { getLocation } from '@/components/staff/labels';
import { Alert, Button, Skeleton } from '@/components/ui';

/** Opened by scanning the reception QR code with a phone camera. */
function CheckIn() {
  const q = useSearchParams();
  const campusId = q.get('campus') ?? '';
  const code = q.get('code') ?? '';
  const [state, setState] = useState<
    | { kind: 'working' }
    | { kind: 'done'; action: 'in' | 'out'; status: StaffStatus }
    | { kind: 'error'; message: string }
  >({ kind: 'working' });
  const started = useRef(false);

  const run = async () => {
    setState({ kind: 'working' });
    const loc = await getLocation();
    try {
      const r = await post<{ action: 'in' | 'out'; status: StaffStatus }>(
        '/staff/attendance/check-in',
        { campusId, code, ...(loc ?? {}) },
      );
      setState({ kind: 'done', ...r });
    } catch (e) {
      setState({
        kind: 'error',
        message: e instanceof ApiError ? e.message : 'Could not check in. Try again.',
      });
    }
  };
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
  }, []);

  return (
    <div className="mx-auto max-w-sm py-10 text-center">
      {state.kind === 'working' ? (
        <>
          <h1 className="text-lg font-semibold">Checking you in…</h1>
          <p className="mt-2 text-sm text-slate-600">
            If your phone asks, allow location so the school can see you are there.
          </p>
          <div className="mt-6">
            <Skeleton rows={2} />
          </div>
        </>
      ) : state.kind === 'done' ? (
        <div role="status">
          <h1 className="text-2xl font-semibold text-emerald-800">
            {state.action === 'in' ? 'Checked in' : 'Checked out'}
          </h1>
          <p className="mt-2 text-slate-700">
            {new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
            {state.action === 'in' && ` · ${STAFF_STATUS_LABEL[state.status]}`}
          </p>
          <Link href="/staff/me" className="mt-6 inline-block text-sm text-brand-700 underline">
            See my attendance
          </Link>
        </div>
      ) : (
        <>
          <Alert>{state.message}</Alert>
          <div className="mt-4 flex justify-center gap-2">
            <Button onClick={() => void run()}>Try again</Button>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            The code at reception changes every 30 seconds; scan it again if it has changed.
          </p>
        </>
      )}
    </div>
  );
}

export default function CheckInPage() {
  return (
    <Suspense fallback={<Skeleton rows={3} />}>
      <CheckIn />
    </Suspense>
  );
}
