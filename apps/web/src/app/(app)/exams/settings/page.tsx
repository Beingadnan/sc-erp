'use client';

import { useState } from 'react';
import { put } from '@/lib/api';
import { onSubmitForm, useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { Alert, Button, Card, PageHeader, SelectField, Skeleton } from '@/components/ui';

interface ExamSettings {
  rankRule: 'passed_only' | 'everyone';
  canManage: boolean;
}

export default function ExamSettingsPage() {
  const { campus, picker } = useCampus();
  const data = useApi<ExamSettings>(campus ? `/exams/settings?campusId=${campus.id}` : null);
  const action = useAction();
  const [saved, setSaved] = useState(false);
  const s = data.data;

  return (
    <>
      <PageHeader
        title="Exam rules"
        description="How results are worked out on this campus. Changes apply to every exam, including published ones."
        actions={picker}
      />
      {data.error && <Alert>{data.error.message}</Alert>}
      {!s ? (
        !data.error && <Skeleton rows={3} />
      ) : (
        <Card>
          <form
            key={campus?.id}
            className="flex max-w-xl flex-col gap-5"
            onSubmit={onSubmitForm(async (form) => {
              setSaved(false);
              const ok = await action.run(() =>
                put(`/exams/settings?campusId=${campus!.id}`, { rankRule: form.get('rankRule') }),
              );
              if (ok) {
                setSaved(true);
                await data.reload();
              }
            })}
          >
            <fieldset disabled={!s.canManage} className="flex flex-col gap-5">
              <SelectField
                label="Class rank"
                name="rankRule"
                defaultValue={s.rankRule}
                hint="Common practice: a student below pass marks in any subject is not ranked."
              >
                <option value="passed_only">Rank only students who passed every subject</option>
                <option value="everyone">Rank every student by percentage</option>
              </SelectField>
              {action.error && <Alert>{action.error.message}</Alert>}
              {saved && <Alert tone="success">Saved.</Alert>}
              {s.canManage && (
                <div>
                  <Button type="submit" disabled={action.pending}>
                    Save rules
                  </Button>
                </div>
              )}
            </fieldset>
          </form>
        </Card>
      )}
    </>
  );
}
