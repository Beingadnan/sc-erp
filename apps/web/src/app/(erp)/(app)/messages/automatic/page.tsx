'use client';

import { useState } from 'react';
import { put } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { CHANNELS, CHANNEL_LABEL, channelOn } from '@/components/messages/labels';
import type { Channel, MessageTemplate, MessagingSettings } from '@/components/messages/labels';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  PageHeader,
  SelectField,
  Skeleton,
  Switch,
  toast,
} from '@/components/ui';

interface Rule {
  event: string;
  label: string;
  to: string;
  enabled: boolean;
  channels: Channel[];
  templateId: string | null;
  isDefault: boolean;
}

function RuleCard({
  rule,
  settings,
  templates,
  onSaved,
}: {
  rule: Rule;
  settings: MessagingSettings;
  templates: MessageTemplate[];
  onSaved: () => void;
}) {
  const [r, setR] = useState(rule);
  const act = useAction();
  const dirty = JSON.stringify(r) !== JSON.stringify(rule);
  const paid = r.channels.some((c) => c === 'sms' || c === 'whatsapp');
  const save = async () => {
    const ok = await act.run(() =>
      put(`/messages/rules/${r.event}`, {
        enabled: r.enabled,
        channels: r.channels,
        templateId: r.templateId,
      }),
    );
    if (ok) {
      toast.success(`${r.label}: saved`);
      onSaved();
    }
  };
  return (
    <Card>
      <fieldset disabled={!settings.canConfigure} className="flex flex-col gap-4">
        <Switch
          label={
            <span className="flex items-center gap-2">
              {r.label} {rule.isDefault && <Badge>Default</Badge>}
            </span>
          }
          description={`To: ${r.to}`}
          checked={r.enabled}
          disabled={!settings.canConfigure}
          onChange={(v) => setR({ ...r, enabled: v })}
        />
        {r.enabled && (
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {CHANNELS.map((c) => (
              <Checkbox
                key={c}
                label={CHANNEL_LABEL[c]}
                description={channelOn(settings, c) ? undefined : 'Off in settings'}
                checked={r.channels.includes(c)}
                onChange={(e) =>
                  setR({
                    ...r,
                    channels: e.target.checked
                      ? [...r.channels, c]
                      : r.channels.filter((x) => x !== c),
                  })
                }
              />
            ))}
          </div>
        )}
        {r.enabled && paid && (
          <SelectField
            label="Provider template for SMS / WhatsApp"
            value={r.templateId ?? ''}
            onChange={(e) => setR({ ...r, templateId: e.target.value || null })}
            hint={
              settings.needsTemplates
                ? 'Required: MSG91 sends SMS and WhatsApp only through registered templates.'
                : 'Optional while messages go to the development log.'
            }
          >
            <option value="">None</option>
            {templates
              .filter((t) => t.status === 'active')
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </SelectField>
        )}
        {act.error && <Alert>{act.error.message}</Alert>}
        {settings.canConfigure && dirty && (
          <div>
            <Button
              size="sm"
              onClick={save}
              disabled={act.pending || (r.enabled && !r.channels.length)}
            >
              Save
            </Button>
          </div>
        )}
      </fieldset>
    </Card>
  );
}

export default function AutomaticMessagesPage() {
  const rules = useApi<Rule[]>('/messages/rules');
  const settings = useApi<MessagingSettings>('/messages/settings');
  const templates = useApi<MessageTemplate[]>('/messages/templates');
  return (
    <>
      <PageHeader
        title="Automatic messages"
        description="Sent by the system when something happens. Absences are sent only for today's register."
      />
      {(rules.error ?? settings.error) && <Alert>{(rules.error ?? settings.error)!.message}</Alert>}
      {!rules.data || !settings.data ? (
        !(rules.error ?? settings.error) && <Skeleton rows={6} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {rules.data.map((r) => (
            <RuleCard
              key={`${r.event}:${JSON.stringify(r)}`}
              rule={r}
              settings={settings.data!}
              templates={templates.data ?? []}
              onSaved={() => void rules.reload()}
            />
          ))}
        </div>
      )}
    </>
  );
}
