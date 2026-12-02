'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { post, put } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Field,
  PageHeader,
  SelectField,
  Skeleton,
  Table,
  Td,
  confirmAction,
  toast,
} from '@/components/ui';

const DAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface Slot {
  id: string;
  label: string;
  startsAt: string;
  isBreak: boolean;
}
interface ClassSubject {
  subjectId: string;
  name: string;
  periodsPerWeek: number | null;
  maxPerDay: number;
  preferMorning: boolean;
  isOptional: boolean;
}
interface Setup {
  settings: { days: number[]; teacherMaxPerDay: number };
  year: { id: string; name: string } | null;
  slots: Slot[];
  classes: Array<{ id: string; name: string; subjects: ClassSubject[] }>;
  sections: Array<{
    id: string;
    name: string;
    gradeLevelId: string;
    needed: number;
    noTeacher: number;
    filled: number;
  }>;
  teachers: Array<{
    membershipId: string;
    name: string;
    load: number;
    unavailable: Array<{ weekday: number; slotId: string }>;
  }>;
  capacity: { perSection: number; perTeacher: number };
}
interface Preview {
  seed: number;
  days: number[];
  slots: string[];
  placed: number;
  wanted: number;
  sections: Array<{ id: string; name: string; lessons: number }>;
  cells: Array<{
    sectionId: string;
    day: number;
    slot: string;
    subjectName: string;
    teacherName: string | null;
    kept: boolean;
  }>;
  unplaced: Array<{
    section: string;
    subjectName: string;
    teacherName: string | null;
    missing: number;
  }>;
  capacity: {
    sections: Array<{ name: string; needed: number; available: number }>;
    teachers: Array<{ name: string; needed: number; available: number }>;
  };
}

/** Builds whole-week timetables from periods a week, teachers and their free periods. */
export default function TimetableGeneratorPage() {
  const { campus, picker } = useCampus();
  const d = useApi<Setup>(campus ? `/timetable/setup?campusId=${campus.id}` : null);

  return (
    <>
      <Link href="/academics/timetable" className="mb-2 inline-block text-sm text-brand-700">
        Timetable
      </Link>
      <PageHeader
        title="Timetable generator"
        description="Set how many periods each subject gets in a week, then let the school's timetable be worked out. You see it before anything is saved."
        actions={picker}
      />
      {d.error && <Alert>{d.error.message}</Alert>}
      {!d.data || !campus ? (
        !d.error && <Skeleton rows={8} />
      ) : !d.data.slots.some((s) => !s.isBreak) ? (
        <EmptyState
          title="Set up the school bell first"
          description={
            <>
              Add the periods of the day on the{' '}
              <Link className="underline" href="/academics/timetable">
                timetable page
              </Link>
              .
            </>
          }
        />
      ) : (
        <div className="flex flex-col gap-6">
          <SettingsCard campusId={campus.id} setup={d.data} onSaved={d.reload} />
          <PeriodsCard setup={d.data} onSaved={d.reload} />
          <TeachersCard campusId={campus.id} setup={d.data} onSaved={d.reload} />
          <GenerateCard campusId={campus.id} setup={d.data} onSaved={d.reload} />
        </div>
      )}
    </>
  );
}

function SettingsCard({
  campusId,
  setup,
  onSaved,
}: {
  campusId: string;
  setup: Setup;
  onSaved: () => Promise<unknown>;
}) {
  const [days, setDays] = useState(setup.settings.days);
  const [max, setMax] = useState(setup.settings.teacherMaxPerDay);
  const act = useAction();
  return (
    <Card title="1. School days">
      <div className="flex flex-wrap items-end gap-6">
        <fieldset className="flex flex-wrap gap-4">
          <legend className="mb-2 text-sm font-medium">Days with lessons</legend>
          {[1, 2, 3, 4, 5, 6].map((d) => (
            <Checkbox
              key={d}
              label={DAY[d]}
              checked={days.includes(d)}
              onChange={(e) =>
                setDays(e.target.checked ? [...days, d].sort() : days.filter((x) => x !== d))
              }
            />
          ))}
        </fieldset>
        <div className="w-56">
          <Field
            label="Most periods a teacher takes a day"
            type="number"
            min={1}
            max={12}
            value={String(max)}
            onChange={(e) => setMax(Math.min(12, Math.max(1, Number(e.target.value) || 1)))}
          />
        </div>
        <Button
          variant="secondary"
          loading={act.pending}
          disabled={!days.length}
          onClick={async () => {
            if (
              await act.run(() =>
                put(`/timetable/settings?campusId=${campusId}`, { days, teacherMaxPerDay: max }),
              )
            ) {
              toast.success('Saved');
              await onSaved();
            }
          }}
        >
          Save
        </Button>
      </div>
      {act.error && <Alert className="mt-3">{act.error.message}</Alert>}
      <p className="mt-3 text-sm text-slate-600">
        Room in a week: {setup.capacity.perSection} periods for each section,{' '}
        {setup.capacity.perTeacher} for each teacher.
      </p>
    </Card>
  );
}

function PeriodsCard({ setup, onSaved }: { setup: Setup; onSaved: () => Promise<unknown> }) {
  const [classId, setClassId] = useState(setup.classes[0]?.id ?? '');
  const cls = setup.classes.find((c) => c.id === classId);
  const [rows, setRows] = useState<ClassSubject[]>(cls?.subjects ?? []);
  useEffect(() => setRows(cls?.subjects ?? []), [cls]);
  const act = useAction();
  const total = rows.reduce((n, r) => n + (r.periodsPerWeek ?? 0), 0);
  const set = (i: number, p: Partial<ClassSubject>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));

  return (
    <Card title="2. Periods a week">
      {!setup.classes.length ? (
        <p className="text-sm text-slate-600">Add classes and their subjects first.</p>
      ) : (
        <>
          <div className="mb-3 w-56">
            <SelectField label="Class" value={classId} onChange={(e) => setClassId(e.target.value)}>
              {setup.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
          </div>
          {!rows.length ? (
            <p className="text-sm text-slate-600">This class has no subjects yet.</p>
          ) : (
            <Table head={['Subject', 'Periods a week', 'Most in a day', 'Early in the day']}>
              {rows.map((r, i) => (
                <tr key={r.subjectId}>
                  <Td className="font-medium">
                    {r.name}
                    {r.isOptional && (
                      <span className="ml-1 text-xs text-slate-500">(optional)</span>
                    )}
                  </Td>
                  <Td>
                    <input
                      aria-label={`${r.name} periods a week`}
                      className="ui-control h-9 w-24"
                      type="number"
                      min={0}
                      max={40}
                      value={r.periodsPerWeek ?? ''}
                      placeholder="None"
                      onChange={(e) =>
                        set(i, {
                          periodsPerWeek: e.target.value
                            ? Math.min(40, Math.max(0, Number(e.target.value))) || null
                            : null,
                        })
                      }
                    />
                  </Td>
                  <Td>
                    <input
                      aria-label={`${r.name} most periods in a day`}
                      className="ui-control h-9 w-20"
                      type="number"
                      min={1}
                      max={8}
                      value={r.maxPerDay}
                      onChange={(e) =>
                        set(i, { maxPerDay: Math.min(8, Math.max(1, Number(e.target.value) || 1)) })
                      }
                    />
                  </Td>
                  <Td>
                    <input
                      aria-label={`${r.name} early in the day`}
                      type="checkbox"
                      className="size-4"
                      checked={r.preferMorning}
                      onChange={(e) => set(i, { preferMorning: e.target.checked })}
                    />
                  </Td>
                </tr>
              ))}
            </Table>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button
              loading={act.pending}
              disabled={!rows.length}
              onClick={async () => {
                if (
                  await act.run(() =>
                    put('/timetable/class-periods', {
                      gradeLevelId: classId,
                      subjects: rows.map((r) => ({
                        subjectId: r.subjectId,
                        periodsPerWeek: r.periodsPerWeek,
                        maxPerDay: Math.min(r.maxPerDay, r.periodsPerWeek ?? r.maxPerDay),
                        preferMorning: r.preferMorning,
                      })),
                    }),
                  )
                ) {
                  toast.success(`Saved for ${cls?.name}`);
                  await onSaved();
                }
              }}
            >
              Save periods
            </Button>
            <span
              className={`text-sm ${total > setup.capacity.perSection ? 'text-red-700' : 'text-slate-600'}`}
            >
              {total} of {setup.capacity.perSection} periods a week used
            </span>
          </div>
          {act.error && <Alert className="mt-3">{act.error.message}</Alert>}
        </>
      )}
    </Card>
  );
}

function TeachersCard({
  campusId,
  setup,
  onSaved,
}: {
  campusId: string;
  setup: Setup;
  onSaved: () => Promise<unknown>;
}) {
  const [who, setWho] = useState('');
  const teacher = setup.teachers.find((t) => t.membershipId === who);
  const teaching = setup.slots.filter((s) => !s.isBreak);
  const [off, setOff] = useState<Set<string>>(new Set());
  useEffect(
    () => setOff(new Set((teacher?.unavailable ?? []).map((u) => `${u.weekday}|${u.slotId}`))),
    [teacher],
  );
  const act = useAction();
  return (
    <Card title="3. Teachers">
      {!setup.teachers.length ? (
        <p className="text-sm text-slate-600">
          No teacher has periods yet. Set periods a week above, and assign teachers on{' '}
          <Link className="underline" href="/academics/teaching">
            who teaches what
          </Link>
          .
        </p>
      ) : (
        <>
          <Table head={['Teacher', 'Periods a week', 'Periods they cannot take']}>
            {setup.teachers.map((t) => (
              <tr key={t.membershipId}>
                <Td className="font-medium">{t.name}</Td>
                <Td className="tabular-nums">
                  <span className={t.load > setup.capacity.perTeacher ? 'text-red-700' : undefined}>
                    {t.load}
                  </span>{' '}
                  <span className="text-xs text-slate-500">of {setup.capacity.perTeacher}</span>
                </Td>
                <Td>
                  <Button size="sm" variant="ghost" onClick={() => setWho(t.membershipId)}>
                    {t.unavailable.length ? `${t.unavailable.length} marked` : 'None'}, change
                  </Button>
                </Td>
              </tr>
            ))}
          </Table>
          {teacher && (
            <div className="mt-4 rounded-lg border border-slate-200 p-4">
              <p className="mb-3 text-sm font-medium">
                Periods {teacher.name} cannot take (tap to mark)
              </p>
              <div className="overflow-x-auto">
                <table className="text-sm">
                  <thead>
                    <tr>
                      <th />
                      {setup.settings.days.map((d) => (
                        <th key={d} className="px-2 py-1 font-medium">
                          {DAY[d]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {teaching.map((s) => (
                      <tr key={s.id}>
                        <th className="pr-3 text-left font-normal text-slate-600">{s.label}</th>
                        {setup.settings.days.map((d) => {
                          const k = `${d}|${s.id}`;
                          const on = off.has(k);
                          return (
                            <td key={d} className="p-1">
                              <button
                                type="button"
                                aria-pressed={on}
                                aria-label={`${DAY[d]} ${s.label}`}
                                onClick={() => {
                                  const n = new Set(off);
                                  if (on) n.delete(k);
                                  else n.add(k);
                                  setOff(n);
                                }}
                                className={`size-9 rounded border ${on ? 'border-red-300 bg-red-100 text-red-800' : 'border-slate-200 bg-white'}`}
                              >
                                {on ? '×' : ''}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex gap-2">
                <Button
                  loading={act.pending}
                  onClick={async () => {
                    if (
                      await act.run(() =>
                        put('/timetable/unavailability', {
                          campusId,
                          membershipId: teacher.membershipId,
                          cells: [...off].map((k) => {
                            const [weekday, slotId] = k.split('|');
                            return { weekday: Number(weekday), slotId };
                          }),
                        }),
                      )
                    ) {
                      toast.success('Saved');
                      setWho('');
                      await onSaved();
                    }
                  }}
                >
                  Save
                </Button>
                <Button variant="secondary" onClick={() => setWho('')}>
                  Close
                </Button>
              </div>
              {act.error && <Alert className="mt-3">{act.error.message}</Alert>}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function GenerateCard({
  campusId,
  setup,
  onSaved,
}: {
  campusId: string;
  setup: Setup;
  onSaved: () => Promise<unknown>;
}) {
  // Start with sections that have periods set and no timetable yet.
  const [picked, setPicked] = useState<Set<string>>(
    new Set(setup.sections.filter((s) => s.needed > 0 && !s.filled).map((s) => s.id)),
  );
  const [keep, setKeep] = useState(false);
  const [seed, setSeed] = useState(1);
  const [pv, setPv] = useState<Preview | null>(null);
  const [show, setShow] = useState('');
  const act = useAction();
  const slotLabel = useMemo(
    () => Object.fromEntries(setup.slots.map((s) => [s.id, s.label])),
    [setup.slots],
  );
  const body = { campusId, sectionIds: [...picked], keepExisting: keep, seed };

  const run = async (nextSeed: number) => {
    const r = await act.run(() =>
      post<Preview>('/timetable/generate', { ...body, seed: nextSeed }),
    );
    if (r) {
      const p = r as Preview;
      setSeed(nextSeed);
      setPv(p);
      setShow(p.sections[0]?.id ?? '');
    }
  };

  return (
    <Card title="4. Make the timetable">
      {!setup.sections.length ? (
        <p className="text-sm text-slate-600">No sections in {setup.year?.name ?? 'this year'}.</p>
      ) : (
        <>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Sections</legend>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {setup.sections.map((s) => (
                <Checkbox
                  key={s.id}
                  label={s.name}
                  description={
                    s.needed === 0
                      ? 'No periods set for this class'
                      : `${s.needed} periods${s.noTeacher ? `, ${s.noTeacher} subject${s.noTeacher > 1 ? 's' : ''} without a teacher` : ''}${s.filled ? `, ${s.filled} filled now` : ''}`
                  }
                  checked={picked.has(s.id)}
                  onChange={(e) => {
                    const n = new Set(picked);
                    if (e.target.checked) n.add(s.id);
                    else n.delete(s.id);
                    setPicked(n);
                    setPv(null);
                  }}
                />
              ))}
            </div>
          </fieldset>
          <div className="mt-4">
            <Checkbox
              label="Keep the periods already filled in and fill only the empty ones"
              checked={keep}
              onChange={(e) => {
                setKeep(e.target.checked);
                setPv(null);
              }}
            />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button loading={act.pending} disabled={!picked.size} onClick={() => run(seed)}>
              {pv ? 'Work it out again' : 'Work out the timetable'}
            </Button>
            {pv && (
              <>
                <Button
                  variant="secondary"
                  loading={act.pending}
                  onClick={() => run((seed % 999_983) + 1)}
                >
                  Try another arrangement
                </Button>
                <Button
                  loading={act.pending}
                  onClick={async () => {
                    if (
                      !(await confirmAction({
                        title: `Save the timetable for ${pv.sections.length} section${pv.sections.length > 1 ? 's' : ''}?`,
                        message: keep
                          ? 'The empty periods are filled in. Periods already filled stay as they are.'
                          : 'Their current timetables, and any substitutions on them, are replaced.',
                        confirmLabel: 'Save timetable',
                        tone: 'primary',
                      }))
                    )
                      return;
                    const r = await act.run(() => post('/timetable/generate/apply', body));
                    if (r) {
                      toast.success('Timetable saved');
                      setPv(null);
                      await onSaved();
                    }
                  }}
                >
                  Save this timetable
                </Button>
              </>
            )}
          </div>
          {act.error && <Alert className="mt-3">{act.error.message}</Alert>}
          {pv && (
            <div className="mt-5 flex flex-col gap-4">
              <p className="text-sm">
                <Badge tone={pv.placed === pv.wanted ? 'green' : 'amber'}>
                  {pv.placed} of {pv.wanted} periods placed
                </Badge>
              </p>
              {(pv.capacity.sections.length > 0 || pv.capacity.teachers.length > 0) && (
                <Alert>
                  Too many periods for the week:{' '}
                  {[...pv.capacity.sections, ...pv.capacity.teachers]
                    .map((c) => `${c.name} needs ${c.needed}, room for ${c.available}`)
                    .join('; ')}
                  .
                </Alert>
              )}
              {pv.unplaced.length > 0 && (
                <Alert tone="warning">
                  Could not place:{' '}
                  {pv.unplaced
                    .map(
                      (u) =>
                        `${u.section} ${u.subjectName} (${u.missing}${u.teacherName ? `, ${u.teacherName}` : ''})`,
                    )
                    .join('; ')}
                  . Lower the periods, free the teacher, or fill these by hand after saving.
                </Alert>
              )}
              <div className="w-64">
                <SelectField label="Show" value={show} onChange={(e) => setShow(e.target.value)}>
                  {pv.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </SelectField>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[40rem] border-collapse text-sm">
                  <thead>
                    <tr>
                      <th className="w-20" />
                      {pv.days.map((d) => (
                        <th
                          key={d}
                          className="border-b border-slate-200 px-2 py-2 text-left font-medium"
                        >
                          {DAY[d]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pv.slots.map((slot) => (
                      <tr key={slot}>
                        <th className="border-b border-slate-100 pr-2 text-left font-normal text-slate-600">
                          {slotLabel[slot]}
                        </th>
                        {pv.days.map((d) => {
                          const c = pv.cells.find(
                            (x) => x.sectionId === show && x.day === d && x.slot === slot,
                          );
                          return (
                            <td key={d} className="border-b border-slate-100 px-2 py-1.5 align-top">
                              {c ? (
                                <>
                                  <span className={c.kept ? 'text-slate-500' : 'font-medium'}>
                                    {c.subjectName}
                                  </span>
                                  {c.teacherName && (
                                    <span className="block text-xs text-slate-500">
                                      {c.teacherName}
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
