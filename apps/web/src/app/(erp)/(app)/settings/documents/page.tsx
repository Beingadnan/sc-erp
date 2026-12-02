'use client';

import { useEffect, useRef, useState } from 'react';
import { del, put, upload } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { Alert, Button, Card, Field, PageHeader, Skeleton, toast } from '@/components/ui';

interface Theme {
  accent: string;
  headerLine: string;
  footerText: string;
  principalName: string;
  logoUrl: string | null;
  signatureUrl: string | null;
}

const SWATCHES = ['#1f3a8a', '#0f766e', '#9a3412', '#7c2d12', '#6b21a8', '#be123c', '#334155'];

/** The look of every printed document: receipts, TCs, report cards, admit cards, certificates, ID cards. */
export default function DocumentDesignPage() {
  const { campus, picker } = useCampus();
  const theme = useApi<Theme>(campus ? `/document-theme?campusId=${campus.id}` : null);
  const save = useAction();
  const [form, setForm] = useState<Omit<Theme, 'logoUrl' | 'signatureUrl'> | null>(null);
  const t = theme.data;

  useEffect(() => {
    if (t) {
      const { logoUrl: _l, signatureUrl: _s, ...rest } = t;
      setForm(rest);
    }
  }, [t]);

  const err = save.error?.fields ?? {};
  return (
    <>
      <PageHeader
        title="Document design"
        description="Your logo, colour and principal's signature on receipts, TCs, report cards, admit cards, certificates and ID cards."
        actions={picker}
      />
      {theme.error && <Alert>{theme.error.message}</Alert>}
      {!t || !form || !campus ? (
        !theme.error && <Skeleton rows={6} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <Card title="Letterhead" className="self-start">
            <form
              className="flex flex-col gap-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await save.run(() => put(`/document-theme?campusId=${campus.id}`, form))) {
                  toast.success('Saved. New documents use this design.');
                  await theme.reload();
                }
              }}
            >
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-semibold text-slate-800">Colour</legend>
                <div className="flex flex-wrap items-center gap-2">
                  {SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Use colour ${c}`}
                      aria-pressed={form.accent === c}
                      onClick={() => setForm({ ...form, accent: c })}
                      className={`size-8 rounded-full border-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${
                        form.accent === c ? 'border-slate-900' : 'border-white shadow'
                      }`}
                      style={{ background: c }}
                    />
                  ))}
                  <label className="ml-2 flex items-center gap-2 text-sm text-slate-600">
                    Other
                    <input
                      type="color"
                      value={form.accent}
                      onChange={(e) => setForm({ ...form, accent: e.target.value.toLowerCase() })}
                      className="h-8 w-12 cursor-pointer rounded border border-slate-300"
                    />
                  </label>
                </div>
              </fieldset>
              <Field
                label="Line under the address"
                value={form.headerLine}
                maxLength={120}
                placeholder="Affiliated to CBSE, New Delhi. Affiliation No. …"
                hint="Printed under the school's address."
                error={err.headerLine}
                onChange={(e) => setForm({ ...form, headerLine: e.target.value })}
              />
              <Field
                label="Footer"
                value={form.footerText}
                maxLength={160}
                placeholder="Phone, email and website"
                error={err.footerText}
                onChange={(e) => setForm({ ...form, footerText: e.target.value })}
              />
              <Field
                label="Principal's name"
                value={form.principalName}
                maxLength={80}
                hint="Printed under the signature on certificates, report cards and admit cards."
                error={err.principalName}
                onChange={(e) => setForm({ ...form, principalName: e.target.value })}
              />
              {save.error && !Object.keys(err).length && <Alert>{save.error.message}</Alert>}
              <div>
                <Button type="submit" loading={save.pending}>
                  Save design
                </Button>
              </div>
            </form>
          </Card>
          <div className="flex flex-col gap-6">
            <ImageCard
              campusId={campus.id}
              which="logo"
              title="School logo"
              url={t.logoUrl}
              onDone={() => void theme.reload()}
            />
            <ImageCard
              campusId={campus.id}
              which="signature"
              title="Principal's signature"
              url={t.signatureUrl}
              onDone={() => void theme.reload()}
            />
            <Card title="Preview">
              <Preview theme={{ ...t, ...form }} />
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

function ImageCard({
  campusId,
  which,
  title,
  url,
  onDone,
}: {
  campusId: string;
  which: 'logo' | 'signature';
  title: string;
  url: string | null;
  onDone: () => void;
}) {
  const act = useAction();
  const file = useRef<HTMLInputElement>(null);
  return (
    <Card
      title={title}
      description={
        which === 'logo'
          ? 'PNG or JPEG, up to 1 MB. A square logo on a white or clear background prints best.'
          : 'A clear scan on white paper, PNG or JPEG, up to 1 MB.'
      }
    >
      <div className="flex flex-col gap-3">
        {url ? (
          <img
            src={url}
            alt={title}
            className="max-h-24 self-start rounded border border-slate-200 bg-white p-2"
          />
        ) : (
          <p className="text-sm text-slate-500">Not added yet.</p>
        )}
        {act.error && <Alert>{act.error.message}</Alert>}
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg"
          className="sr-only"
          aria-label={`Choose ${title.toLowerCase()}`}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const form = new FormData();
            form.append('file', f);
            if (
              await act.run(() => upload(`/document-theme/${which}?campusId=${campusId}`, form))
            ) {
              toast.success(`${title} saved`);
              onDone();
            }
          }}
        />
        <div className="flex gap-2">
          <Button variant="secondary" loading={act.pending} onClick={() => file.current?.click()}>
            {url ? 'Replace' : 'Upload'}
          </Button>
          {url && (
            <Button
              variant="ghost"
              disabled={act.pending}
              onClick={async () => {
                if (await act.run(() => del(`/document-theme/${which}?campusId=${campusId}`)))
                  onDone();
              }}
            >
              Remove
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

/** A small, approximate letterhead preview (the real one is the PDF). */
function Preview({ theme }: { theme: Theme }) {
  return (
    <div className="rounded border border-slate-200 bg-white p-4 text-center">
      <div className="flex items-center gap-3">
        {theme.logoUrl && <img src={theme.logoUrl} alt="" className="size-10 object-contain" />}
        <div className="flex-1">
          <p className="font-semibold" style={{ color: theme.accent }}>
            Your school name
          </p>
          <p className="text-[11px] text-slate-500">Campus address</p>
          {theme.headerLine && <p className="text-[11px] text-slate-500">{theme.headerLine}</p>}
        </div>
      </div>
      <div className="my-2 h-0.5" style={{ background: theme.accent }} />
      <p className="text-xs font-semibold" style={{ color: theme.accent }}>
        BONAFIDE CERTIFICATE
      </p>
      <div className="mt-4 flex justify-end">
        <div className="text-left text-[11px] text-slate-600">
          {theme.signatureUrl && (
            <img src={theme.signatureUrl} alt="" className="h-6 object-contain" />
          )}
          <p>{theme.principalName || 'Principal'}</p>
        </div>
      </div>
      {theme.footerText && <p className="mt-3 text-[10px] text-slate-500">{theme.footerText}</p>}
    </div>
  );
}
