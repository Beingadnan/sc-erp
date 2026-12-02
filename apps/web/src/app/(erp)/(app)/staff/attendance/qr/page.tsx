'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useCampus } from '@/components/academic/campus-picker';
import { QrImage } from '@/components/qr-image';
import { Alert, Skeleton } from '@/components/ui';

/** Shown on a screen or tablet at reception. The code changes every 30 seconds. */
export default function ReceptionQrPage() {
  const { campus } = useCampus();
  const [qr, setQr] = useState<{ code: string; url: string; expiresInMs: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!campus) return;
    let timer: ReturnType<typeof setTimeout>;
    let live = true;
    const load = async () => {
      try {
        const r = await api<{ code: string; url: string; expiresInMs: number }>(
          `/staff/attendance/qr?campusId=${campus.id}`,
        );
        if (!live) return;
        setQr(r);
        setError(null);
        timer = setTimeout(load, Math.max(1000, r.expiresInMs + 300));
      } catch (e) {
        if (!live) return;
        setError(e instanceof Error ? e.message : 'Could not load the code');
        timer = setTimeout(load, 10_000);
      }
    };
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [campus?.id]);

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-6 text-center">
      <h1 className="text-2xl font-semibold">Staff check-in</h1>
      <p className="text-slate-600">Scan with your phone camera to check in or out.</p>
      {error && <Alert>{error}</Alert>}
      {qr ? (
        <>
          <QrImage value={qr.url} size={300} label="Staff check-in code" className="size-[300px]" />
          <p className="font-mono text-lg tracking-widest text-slate-500">{qr.code}</p>
        </>
      ) : (
        !error && <Skeleton rows={6} />
      )}
      <Link href="/staff/attendance" className="text-sm text-brand-700 underline">
        Back to staff attendance
      </Link>
    </div>
  );
}
