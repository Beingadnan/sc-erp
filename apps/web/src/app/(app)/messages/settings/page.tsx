'use client';

import { useEffect, useState } from 'react';
import { put } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import type { MessagingSettings } from '@/components/messages/labels';
import { Alert, Button, Card, Field, PageHeader, Skeleton, Switch, toast } from '@/components/ui';

export default function MessagingSettingsPage() {
  const data = useApi<MessagingSettings>('/messages/settings');
  const act = useAction();
  const [form, setForm] = useState<MessagingSettings | null>(null);
  useEffect(() => {
    if (data.data) setForm(data.data);
  }, [data.data]);
  const s = form;
  const f = act.error?.fields ?? {};

  const save = async () => {
    if (!s) return;
    const ok = await act.run(() =>
      put('/messages/settings', {
        smsEnabled: s.smsEnabled,
        whatsappEnabled: s.whatsappEnabled,
        emailEnabled: s.emailEnabled,
        monthlySmsLimit: Number(s.monthlySmsLimit),
      }),
    );
    if (ok) {
      toast.success('Messaging settings saved');
      await data.reload();
    }
  };

  return (
    <>
      <PageHeader
        title="Messaging settings"
        description="Which channels the school uses, and a monthly cap on paid messages."
      />
      {data.error && <Alert>{data.error.message}</Alert>}
      {!s ? (
        !data.error && <Skeleton rows={5} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Card>
            <fieldset disabled={!s.canConfigure} className="flex max-w-xl flex-col gap-5">
              <Switch
                label="App notifications"
                description="The bell in the staff and parent app. Always on and free."
                checked
                disabled
                onChange={() => undefined}
              />
              <Switch
                label="SMS"
                description="Needs a DLT-registered sender and templates (India)."
                checked={s.smsEnabled}
                disabled={!s.canConfigure}
                onChange={(v) => setForm({ ...s, smsEnabled: v })}
              />
              <Switch
                label="WhatsApp"
                description="Needs a WhatsApp Business number and approved templates."
                checked={s.whatsappEnabled}
                disabled={!s.canConfigure}
                onChange={(v) => setForm({ ...s, whatsappEnabled: v })}
              />
              <Switch
                label="Email"
                description={
                  s.provider === 'dev'
                    ? 'Written to the development log for now.'
                    : 'No email provider is connected yet; email deliveries will be marked failed.'
                }
                checked={s.emailEnabled}
                disabled={!s.canConfigure}
                onChange={(v) => setForm({ ...s, emailEnabled: v })}
              />
              <Field
                label="Monthly limit for SMS + WhatsApp"
                type="number"
                min={0}
                max={1000000}
                value={s.monthlySmsLimit}
                onChange={(e) => setForm({ ...s, monthlySmsLimit: Number(e.target.value) })}
                error={f.monthlySmsLimit}
                hint="Sending stops at this number each calendar month, so a mistake cannot run up a large bill."
              />
              {act.error && !Object.keys(f).length && <Alert>{act.error.message}</Alert>}
              {s.canConfigure && (
                <div>
                  <Button onClick={save} disabled={act.pending}>
                    Save settings
                  </Button>
                </div>
              )}
            </fieldset>
          </Card>
          <Card title="This month">
            <p className="text-2xl font-semibold tabular-nums">
              {s.usedThisMonth.toLocaleString('en-IN')}
              <span className="text-base font-normal text-slate-500">
                {' '}
                / {s.monthlySmsLimit.toLocaleString('en-IN')}
              </span>
            </p>
            <p className="text-sm text-slate-600">SMS and WhatsApp messages queued or sent</p>
            <p className="mt-4 text-sm text-slate-600">
              Sending service:{' '}
              <strong>{s.provider === 'msg91' ? 'MSG91' : 'Development (not delivered)'}</strong>
            </p>
            {s.provider === 'dev' && (
              <p className="mt-1 text-xs text-slate-500">
                Messages are written to .dev-mail/messages.log by the worker. The platform team
                switches to MSG91 with MESSAGING_PROVIDER=msg91.
              </p>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
