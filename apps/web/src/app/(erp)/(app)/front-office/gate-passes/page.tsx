'use client';

import { useState } from 'react';
import type { StudentListItem } from '@/lib/api';
import { post } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import { StudentPicker } from '@/components/students/student-picker';
import { timeIn } from '@/components/front-office/time';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  Skeleton,
  Table,
  Td,
  confirmAction,
  toast,
} from '@/components/ui';

interface PassRow {
  id: string;
  passNo: number;
  studentName: string;
  admissionNumber: string;
  className: string | null;
  outAt: string;
  reason: string;
  pickedBy: string;
  relation: string;
  phone: string;
  cancelledAt: string | null;
  issuedBy: string | null;
}

/** Students leaving before the end of the day, and who took them. Parents are told at once. */
export default function GatePassesPage() {
  const { campus, picker } = useCampus();
  const [day, setDay] = useState(localToday());
  const list = useApi<{ items: PassRow[]; timezone: string }>(
    campus ? `/front-office/gate-passes?campusId=${campus.id}&from=${day}&to=${day}` : null,
  );
  const [student, setStudent] = useState<StudentListItem | null>(null);
  const [f, setF] = useState({ reason: '', pickedBy: '', relation: '', phone: '' });
  const act = useAction();
  const cancel = useAction();
  const err = act.error?.fields ?? {};
  const tz = list.data?.timezone ?? 'Asia/Kolkata';

  return (
    <>
      <PageHeader
        title="Gate passes"
        description="When a student leaves early, write down who took them. The parents get a message straight away."
        actions={picker}
      />
      <Card title="New gate pass" className="mb-6">
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!campus || !student) return;
            const r = await act.run(() =>
              post<{ passNo: number }>('/front-office/gate-passes', {
                campusId: campus.id,
                studentId: student.id,
                reason: f.reason.trim(),
                pickedBy: f.pickedBy.trim(),
                relation: f.relation.trim(),
                phone: f.phone.trim(),
              }),
            );
            if (!r) return;
            toast.success(`Gate pass no. ${(r as { passNo: number }).passNo} issued`);
            setStudent(null);
            setF({ reason: '', pickedBy: '', relation: '', phone: '' });
            await list.reload();
          }}
        >
          <div className="sm:col-span-2">
            <StudentPicker value={student} onChange={setStudent} />
          </div>
          <Field
            label="Reason"
            maxLength={200}
            value={f.reason}
            error={err.reason}
            onChange={(e) => setF({ ...f, reason: e.target.value })}
          />
          <Field
            label="Taken by"
            maxLength={80}
            value={f.pickedBy}
            error={err.pickedBy}
            onChange={(e) => setF({ ...f, pickedBy: e.target.value })}
          />
          <Field
            label="Relation to the student"
            maxLength={40}
            placeholder="Father, mother, driver…"
            value={f.relation}
            error={err.relation}
            onChange={(e) => setF({ ...f, relation: e.target.value })}
          />
          <Field
            label="Their mobile"
            inputMode="numeric"
            maxLength={10}
            value={f.phone}
            error={err.phone}
            onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, '') })}
          />
          <div className="sm:col-span-2">
            {act.error && !Object.keys(err).length && (
              <Alert className="mb-3">{act.error.message}</Alert>
            )}
            <Button
              type="submit"
              loading={act.pending}
              disabled={
                !student ||
                f.reason.trim().length < 3 ||
                f.pickedBy.trim().length < 2 ||
                f.relation.trim().length < 2
              }
            >
              Issue gate pass
            </Button>
          </div>
        </form>
      </Card>
      <div className="mb-3 w-48">
        <Field
          label="Day"
          type="date"
          max={localToday()}
          value={day}
          onChange={(e) => e.target.value && setDay(e.target.value)}
        />
      </div>
      {cancel.error && <Alert className="mb-3">{cancel.error.message}</Alert>}
      {list.error && <Alert>{list.error.message}</Alert>}
      {!list.data ? (
        !list.error && <Skeleton rows={3} />
      ) : !list.data.items.length ? (
        <EmptyState title="No gate passes this day" />
      ) : (
        <Card flush>
          <Table head={['Pass', 'Student', 'Left at', 'Taken by', 'Reason', '']}>
            {list.data.items.map((p) => (
              <tr key={p.id} className={p.cancelledAt ? 'text-slate-400' : undefined}>
                <Td className="tabular-nums">{p.passNo}</Td>
                <Td>
                  <p className="font-medium">{p.studentName}</p>
                  <p className="text-xs text-slate-500">
                    {[p.className, p.admissionNumber].filter(Boolean).join(', ')}
                  </p>
                </Td>
                <Td className="whitespace-nowrap tabular-nums">{timeIn(p.outAt, tz)}</Td>
                <Td>
                  {p.pickedBy} ({p.relation})
                  {p.phone && <span className="block text-xs text-slate-500">{p.phone}</span>}
                </Td>
                <Td>{p.reason}</Td>
                <Td className="whitespace-nowrap text-right">
                  {p.cancelledAt ? (
                    <Badge>Cancelled</Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={cancel.pending}
                      onClick={async () => {
                        if (
                          !(await confirmAction({
                            title: `Cancel gate pass ${p.passNo}?`,
                            message:
                              'Use this when the pass was written by mistake. It stays in the record as cancelled.',
                            confirmLabel: 'Cancel pass',
                          }))
                        )
                          return;
                        if (
                          await cancel.run(() =>
                            post(`/front-office/gate-passes/${p.id}/cancel`, {}),
                          )
                        )
                          await list.reload();
                      }}
                    >
                      Cancel
                    </Button>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </>
  );
}
