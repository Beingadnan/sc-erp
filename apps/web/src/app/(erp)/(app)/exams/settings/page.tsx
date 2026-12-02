'use client';

import { useState } from 'react';
import { post, put, patch } from '@/lib/api';
import { onSubmitForm, useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  PageHeader,
  SelectField,
  Skeleton,
  toast,
} from '@/components/ui';

interface ExamSettings {
  rankRule: 'passed_only' | 'everyone';
  admitCardBlockDues: boolean;
  canManage: boolean;
}
interface Areas {
  canManage: boolean;
  items: Array<{ id: string; name: string; sortOrder: number; active: boolean }>;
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
                put(`/exams/settings?campusId=${campus!.id}`, {
                  rankRule: form.get('rankRule'),
                  admitCardBlockDues: form.get('admitCardBlockDues') === 'on',
                }),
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
              <Checkbox
                name="admitCardBlockDues"
                defaultChecked={s.admitCardBlockDues}
                label="Hold back admit cards of students with overdue fees"
                description="Their cards are left out of the printout until the fees are paid."
              />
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
      {campus && <CoAreas campusId={campus.id} />}
    </>
  );
}

/** The co-scholastic areas graded A–E on report cards. */
function CoAreas({ campusId }: { campusId: string }) {
  const areas = useApi<Areas>(`/exams/co-areas?campusId=${campusId}`);
  const act = useAction();
  const [name, setName] = useState('');
  const d = areas.data;
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    if (await act.run(fn)) {
      if (done) toast.success(done);
      await areas.reload();
      return true;
    }
    return false;
  };
  return (
    <Card
      title="Co-scholastic areas"
      description="Graded A to E by the class teacher and printed on report cards. Leave empty if your school does not grade them."
      className="mt-6"
    >
      {areas.error && <Alert>{areas.error.message}</Alert>}
      {act.error && (
        <div className="mb-3">
          <Alert>{act.error.message}</Alert>
        </div>
      )}
      {!d ? (
        !areas.error && <Skeleton rows={3} />
      ) : (
        <div className="flex max-w-xl flex-col gap-3">
          {!d.items.length ? (
            <p className="text-sm text-slate-600">No areas yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {d.items.map((a) => (
                <li
                  key={a.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                >
                  <span className={a.active ? '' : 'text-slate-400 line-through'}>{a.name}</span>
                  {d.canManage && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        void run(() => patch(`/exams/co-areas/${a.id}`, { active: !a.active }))
                      }
                    >
                      {a.active ? 'Stop using' : 'Use again'}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {d.canManage && (
            <div className="flex flex-wrap items-end gap-2">
              {!d.items.length && (
                <Button
                  variant="secondary"
                  loading={act.pending}
                  onClick={() =>
                    void run(
                      () => post('/exams/co-areas/defaults', { campusId }),
                      'CBSE areas added',
                    )
                  }
                >
                  Add the four CBSE areas
                </Button>
              )}
              <label className="flex flex-col gap-1 text-sm font-medium text-slate-800">
                New area
                <input
                  value={name}
                  maxLength={60}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Music"
                  className="h-9 w-56 rounded-lg border border-slate-300 px-3 text-sm font-normal"
                />
              </label>
              <Button
                disabled={name.trim().length < 2 || act.pending}
                onClick={async () => {
                  if (
                    await run(
                      () =>
                        post('/exams/co-areas', {
                          campusId,
                          name: name.trim(),
                          sortOrder: d.items.length,
                        }),
                      'Area added',
                    )
                  )
                    setName('');
                }}
              >
                Add area
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
