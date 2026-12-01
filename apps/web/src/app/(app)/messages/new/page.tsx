'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { post } from '@/lib/api';
import type { AcademicYear, GradeLevel, Section } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { CHANNELS, CHANNEL_LABEL, PLACEHOLDERS, channelOn } from '@/components/messages/labels';
import type { Channel, MessageTemplate, MessagingSettings } from '@/components/messages/labels';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Field,
  PageHeader,
  SelectField,
  Skeleton,
  TextareaField,
  confirmAction,
  toast,
} from '@/components/ui';

type AudienceKind = 'sections' | 'parents' | 'staff' | 'school';
interface Preview {
  recipients: number;
  withApp: number;
  withMobile: number;
  withEmail: number;
  sample: string[];
}

const AUDIENCE: Array<{ key: AudienceKind; label: string }> = [
  { key: 'sections', label: 'Parents of chosen classes' },
  { key: 'parents', label: 'All parents' },
  { key: 'staff', label: 'All staff' },
  { key: 'school', label: 'Everyone (parents and staff)' },
];

export default function ComposeMessagePage() {
  const router = useRouter();
  const { campus, picker } = useCampus();
  const settings = useApi<MessagingSettings>('/messages/settings');
  const templates = useApi<MessageTemplate[]>('/messages/templates');
  const years = useApi<AcademicYear[]>(campus ? `/academic-years?campusId=${campus.id}` : null);
  const current = years.data?.find((y) => y.isCurrent) ?? null;
  const classes = useApi<GradeLevel[]>(campus ? `/classes?campusId=${campus.id}` : null);
  const sections = useApi<Section[]>(current ? `/sections?academicYearId=${current.id}` : null);

  const [kind, setKind] = useState<AudienceKind>('sections');
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [channels, setChannels] = useState<Channel[]>(['in_app']);
  const [templateId, setTemplateId] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const act = useAction();
  const f = act.error?.fields ?? {};
  const s = settings.data;

  const grouped = useMemo(
    () =>
      (classes.data ?? [])
        .filter((c) => c.status === 'active')
        .map((c) => ({
          ...c,
          sections: (sections.data ?? []).filter((x) => x.gradeLevelId === c.id),
        }))
        .filter((c) => c.sections.length),
    [classes.data, sections.data],
  );

  const payload = () => ({
    campusId: campus!.id,
    title,
    body,
    channels,
    templateId: templateId || null,
    audience:
      kind === 'sections'
        ? { kind: 'parents', sectionIds: picked }
        : kind === 'parents'
          ? { kind: 'parents' }
          : { kind },
  });
  const ready =
    Boolean(campus && title.trim() && body.trim() && channels.length) &&
    (kind !== 'sections' || picked.length > 0);

  const check = async () => {
    const r = await act.run(() => post<Preview>('/messages/preview', payload()));
    if (r) setPreview(r);
  };

  const send = async () => {
    const p = preview ?? (await act.run(() => post<Preview>('/messages/preview', payload())));
    if (!p) return;
    setPreview(p);
    const paid = channels.filter((c) => c === 'sms' || c === 'whatsapp');
    const ok = await confirmAction({
      title: `Send to ${p.recipients} ${p.recipients === 1 ? 'person' : 'people'}?`,
      message: paid.length
        ? `Up to ${p.withMobile * paid.length} SMS/WhatsApp messages will be sent. This cannot be undone.`
        : 'This cannot be undone.',
      confirmLabel: 'Send',
      tone: 'primary',
    });
    if (!ok) return;
    const r = await act.run(() => post<{ id: string }>('/messages', payload()));
    if (r) {
      toast.success('Message sent');
      router.push(`/messages/${r.id}`);
    }
  };

  const pickTemplate = (id: string) => {
    setTemplateId(id);
    const t = templates.data?.find((x) => x.id === id);
    if (t) setBody(t.body);
  };

  if (!s) return settings.error ? <Alert>{settings.error.message}</Alert> : <Skeleton rows={6} />;

  return (
    <>
      <PageHeader
        title="Compose a message"
        description="To parents, staff or both — in the app, by SMS, WhatsApp or email."
        actions={picker}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card title="To">
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Audience">
                {AUDIENCE.map((a) => (
                  <button
                    key={a.key}
                    type="button"
                    role="radio"
                    aria-checked={kind === a.key}
                    onClick={() => {
                      setKind(a.key);
                      setPreview(null);
                    }}
                    className={`rounded-full border px-3 py-1.5 text-sm ${
                      kind === a.key
                        ? 'border-brand-600 bg-brand-50 font-medium text-brand-800'
                        : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
              {kind === 'sections' &&
                (!current ? (
                  <p className="text-sm text-slate-600">No current academic year on this campus.</p>
                ) : !grouped.length ? (
                  <Skeleton rows={3} />
                ) : (
                  <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
                    {grouped.map((c) => {
                      const all = c.sections.every((x) => picked.includes(x.id));
                      return (
                        <div key={c.id}>
                          <Checkbox
                            label={<span className="font-medium">{c.name}</span>}
                            checked={all}
                            onChange={(e) => {
                              setPreview(null);
                              const ids = c.sections.map((x) => x.id);
                              setPicked((p) =>
                                e.target.checked
                                  ? [...new Set([...p, ...ids])]
                                  : p.filter((x) => !ids.includes(x)),
                              );
                            }}
                          />
                          {c.sections.length > 1 && (
                            <div className="mt-1 ml-6 flex flex-wrap gap-x-3">
                              {c.sections.map((x) => (
                                <Checkbox
                                  key={x.id}
                                  label={x.name}
                                  checked={picked.includes(x.id)}
                                  onChange={(e) => {
                                    setPreview(null);
                                    setPicked((p) =>
                                      e.target.checked ? [...p, x.id] : p.filter((y) => y !== x.id),
                                    );
                                  }}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              {f.audience && <Alert>{f.audience}</Alert>}
            </div>
          </Card>

          <Card title="Message">
            <div className="flex flex-col gap-4">
              {(templates.data ?? []).some((t) => t.status === 'active') && (
                <SelectField
                  label="Template"
                  value={templateId}
                  onChange={(e) => pickTemplate(e.target.value)}
                  error={f.templateId}
                  hint={
                    s.needsTemplates
                      ? 'SMS and WhatsApp must use a template registered with the provider.'
                      : undefined
                  }
                >
                  <option value="">No template — write freely</option>
                  {templates
                    .data!.filter((t) => t.status === 'active')
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                </SelectField>
              )}
              <Field
                label="Title"
                value={title}
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
                error={f.title}
                placeholder="Parent-teacher meeting on Saturday"
              />
              <TextareaField
                label="Text"
                value={body}
                rows={5}
                maxLength={1000}
                onChange={(e) => {
                  setBody(e.target.value);
                  if (templateId) setTemplateId('');
                }}
                error={f.body}
                hint={`${body.length}/1000 · one SMS is about 160 characters`}
              />
              <div className="flex flex-wrap gap-1.5">
                {PLACEHOLDERS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    title={p.help}
                    onClick={() => setBody((b) => `${b}${p.key}`)}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-700 hover:bg-slate-100"
                  >
                    {p.key}
                  </button>
                ))}
              </div>
            </div>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Card title="Send by">
            <div className="flex flex-col gap-3">
              {CHANNELS.map((c) => {
                const on = channelOn(s, c);
                return (
                  <Checkbox
                    key={c}
                    label={CHANNEL_LABEL[c]}
                    description={
                      !on
                        ? 'Switched off in Messaging settings'
                        : c === 'in_app'
                          ? 'Bell in the app — free'
                          : c === 'email'
                            ? undefined
                            : `${Math.max(0, s.monthlySmsLimit - s.usedThisMonth)} left this month`
                    }
                    disabled={!on}
                    checked={channels.includes(c)}
                    onChange={(e) => {
                      setPreview(null);
                      setChannels((x) => (e.target.checked ? [...x, c] : x.filter((y) => y !== c)));
                    }}
                  />
                );
              })}
              {f.channels && <Alert>{f.channels}</Alert>}
            </div>
          </Card>
          <Card title="Check and send">
            <div className="flex flex-col gap-3 text-sm">
              {preview && (
                <div>
                  <p className="font-semibold">
                    {preview.recipients} {preview.recipients === 1 ? 'person' : 'people'}
                  </p>
                  <p className="text-slate-600">
                    {preview.withApp} with the app · {preview.withMobile} with a mobile ·{' '}
                    {preview.withEmail} with email
                  </p>
                  {preview.sample.length > 0 && (
                    <p className="mt-1 text-xs text-slate-500">
                      {preview.sample.join(', ')}
                      {preview.recipients > preview.sample.length ? '…' : ''}
                    </p>
                  )}
                </div>
              )}
              {act.error && !Object.keys(f).length && <Alert>{act.error.message}</Alert>}
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" disabled={!ready || act.pending} onClick={check}>
                  Who gets it?
                </Button>
                <Button disabled={!ready || act.pending} onClick={send}>
                  Send
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
