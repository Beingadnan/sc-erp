'use client';

import { useState } from 'react';
import { post, put } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { PLACEHOLDERS } from '@/components/messages/labels';
import type { MessageTemplate, MessagingSettings } from '@/components/messages/labels';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  Skeleton,
  TextareaField,
  toast,
} from '@/components/ui';

const blankForm = { name: '', body: '', smsTemplateId: '', whatsappTemplate: '' };

export default function MessageTemplatesPage() {
  const list = useApi<MessageTemplate[]>('/messages/templates');
  const settings = useApi<MessagingSettings>('/messages/settings');
  const act = useAction();
  const [form, setForm] = useState(blankForm);
  const [editing, setEditing] = useState<string | null>(null);
  const can = settings.data?.canConfigure ?? false;
  const f = act.error?.fields ?? {};

  const body = (extra: Record<string, unknown> = {}) => ({
    name: form.name,
    body: form.body,
    smsTemplateId: form.smsTemplateId.trim() || null,
    whatsappTemplate: form.whatsappTemplate.trim() || null,
    ...extra,
  });

  const save = async () => {
    const ok = await act.run(() =>
      editing ? put(`/messages/templates/${editing}`, body()) : post('/messages/templates', body()),
    );
    if (ok) {
      toast.success(editing ? 'Template saved' : 'Template added');
      setForm(blankForm);
      setEditing(null);
      await list.reload();
    }
  };

  const setStatus = async (t: MessageTemplate, status: 'active' | 'archived') => {
    const ok = await act.run(() =>
      put(`/messages/templates/${t.id}`, {
        name: t.name,
        body: t.body,
        smsTemplateId: t.smsTemplateId,
        whatsappTemplate: t.whatsappTemplate,
        status,
      }),
    );
    if (ok) await list.reload();
  };

  return (
    <>
      <PageHeader
        title="Message templates"
        description="Saved wording for common messages. For SMS in India each template must be registered on DLT; add the provider's template id here."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0">
          {list.error ? (
            <Alert>{list.error.message}</Alert>
          ) : !list.data ? (
            <Skeleton rows={5} />
          ) : !list.data.length ? (
            <EmptyState title="No templates yet">
              Add the messages you send often — fee reminders, holidays, PTMs.
            </EmptyState>
          ) : (
            <div className="flex flex-col gap-3">
              {list.data.map((t) => (
                <Card key={t.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {t.name} {t.status === 'archived' && <Badge>Archived</Badge>}
                      </p>
                      <p className="mt-1 text-sm whitespace-pre-wrap text-slate-700">{t.body}</p>
                      <p className="mt-2 text-xs text-slate-500">
                        SMS template id: {t.smsTemplateId ?? '—'} · WhatsApp:{' '}
                        {t.whatsappTemplate ?? '—'}
                      </p>
                    </div>
                    {can && (
                      <div className="flex shrink-0 gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditing(t.id);
                            setForm({
                              name: t.name,
                              body: t.body,
                              smsTemplateId: t.smsTemplateId ?? '',
                              whatsappTemplate: t.whatsappTemplate ?? '',
                            });
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setStatus(t, t.status === 'active' ? 'archived' : 'active')
                          }
                        >
                          {t.status === 'active' ? 'Archive' : 'Restore'}
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
        {can && (
          <Card title={editing ? 'Edit template' : 'Add a template'}>
            <div className="flex flex-col gap-4">
              <Field
                label="Name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                error={f.name}
                placeholder="Fee reminder"
              />
              <TextareaField
                label="Text"
                rows={5}
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
                error={f.body}
                hint={`Placeholders: ${PLACEHOLDERS.map((p) => p.key).join(' ')}`}
              />
              <Field
                label="MSG91 SMS template id (optional)"
                value={form.smsTemplateId}
                onChange={(e) => setForm({ ...form, smsTemplateId: e.target.value })}
                error={f.smsTemplateId}
                hint="The flow template id from MSG91, linked to your DLT template."
              />
              <Field
                label="WhatsApp template name (optional)"
                value={form.whatsappTemplate}
                onChange={(e) => setForm({ ...form, whatsappTemplate: e.target.value })}
                error={f.whatsappTemplate}
                hint="As approved by WhatsApp, e.g. fee_reminder. Body variables follow the order of placeholders above."
              />
              {act.error && !Object.keys(f).length && <Alert>{act.error.message}</Alert>}
              <div className="flex gap-2">
                <Button onClick={save} disabled={act.pending || !form.name || !form.body}>
                  {editing ? 'Save' : 'Add template'}
                </Button>
                {editing && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setEditing(null);
                      setForm(blankForm);
                    }}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </div>
          </Card>
        )}
      </div>
    </>
  );
}
