'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { FOLLOWUP_KIND_LABEL, INTEREST_LABEL, LOST_REASON_LABEL } from '@school-erp/validation';
import type { FollowupKind, Interest, LostReason } from '@school-erp/validation';
import { patch, post } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { localToday } from '@/components/attendance/status';
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  DescriptionList,
  Field,
  PageHeader,
  SelectField,
  Skeleton,
  TextareaField,
  toast,
} from '@/components/ui';

interface Detail {
  inquiry: {
    id: string;
    campusId: string | null;
    parentName: string;
    phone: string;
    email: string | null;
    studentName: string | null;
    classSought: string | null;
    message: string;
    source: string;
    status: 'new' | 'contacted' | 'closed';
    interest: Interest;
    nextFollowUpOn: string | null;
    lostReason: LostReason | null;
    assignedTo: string | null;
    assignedName: string | null;
    createdAt: string;
  };
  history: Array<{
    id: string;
    kind: FollowupKind;
    outcome: string;
    nextFollowUpOn: string | null;
    createdAt: string;
    by: string | null;
  }>;
  applications: Array<{
    id: string;
    applicationNumber: string;
    status: string;
    studentName: string;
    className: string;
  }>;
  sameFamily: Array<{
    id: string;
    kind: 'inquiry' | 'application';
    name: string;
    studentName: string | null;
    status: string;
    createdAt: string;
  }>;
  canManage: boolean;
}

const SOURCE: Record<string, string> = {
  website: 'Website',
  walk_in: 'Walk-in',
  phone: 'Phone',
  referral: 'Referral',
  other: 'Other',
};
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

/** One family's inquiry: what was said each time, who follows it up, and when next. */
export default function InquiryDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const d = useApi<Detail>(`/crm/inquiries/${id}`);
  const staff = useApi<{ items: Array<{ membershipId: string; name: string }> }>(
    d.data?.canManage
      ? `/crm/assignable${d.data.inquiry.campusId ? `?campusId=${d.data.inquiry.campusId}` : ''}`
      : null,
  );
  const [f, setF] = useState({
    kind: 'call' as FollowupKind,
    outcome: '',
    nextFollowUpOn: '',
    interest: '' as Interest | '',
  });
  const [reason, setReason] = useState<LostReason | ''>('');
  const act = useAction();
  const err = act.error?.fields ?? {};

  if (d.error) return <Alert>{d.error.message}</Alert>;
  if (!d.data) return <Skeleton rows={6} />;
  const q = d.data.inquiry;
  const closed = q.status === 'closed';
  const change = async (body: Record<string, unknown>, msg: string) => {
    if (await act.run(() => patch(`/crm/inquiries/${id}`, body))) {
      toast.success(msg);
      await d.reload();
    }
  };

  return (
    <>
      <Link href="/admissions/inquiries" className="mb-2 inline-block text-sm text-brand-700">
        All inquiries
      </Link>
      <PageHeader
        title={q.parentName}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={closed ? 'neutral' : q.status === 'new' ? 'blue' : 'amber'}>
              {closed ? 'Closed' : q.status === 'new' ? 'New' : 'Contacted'}
            </Badge>
            {!closed && (
              <Badge
                tone={q.interest === 'hot' ? 'red' : q.interest === 'warm' ? 'amber' : 'neutral'}
              >
                {INTEREST_LABEL[q.interest]}
              </Badge>
            )}
            {q.lostReason && <span>{LOST_REASON_LABEL[q.lostReason]}</span>}
          </span>
        }
        actions={
          d.data.canManage &&
          !closed && (
            <ButtonLink
              href={`/admissions/applications/new?${new URLSearchParams({ inquiryId: q.id, parentName: q.parentName, phone: q.phone, email: q.email ?? '', studentName: q.studentName ?? '', classSought: q.classSought ?? '', message: q.message })}`}
            >
              Start application
            </ButtonLink>
          )
        }
      />
      {act.error && !Object.keys(err).length && <Alert className="mb-4">{act.error.message}</Alert>}
      <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-5">
          {d.data.canManage && !closed && (
            <Card title="Log a follow-up">
              <form
                className="grid gap-4 sm:grid-cols-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await act.run(() =>
                    post(`/crm/inquiries/${id}/follow-ups`, {
                      kind: f.kind,
                      outcome: f.outcome.trim(),
                      nextFollowUpOn: f.nextFollowUpOn || null,
                      ...(f.interest ? { interest: f.interest } : {}),
                    }),
                  );
                  if (ok) {
                    toast.success('Saved');
                    setF({ kind: f.kind, outcome: '', nextFollowUpOn: '', interest: '' });
                    await d.reload();
                  }
                }}
              >
                <SelectField
                  label="What happened"
                  value={f.kind}
                  onChange={(e) => setF({ ...f, kind: e.target.value as FollowupKind })}
                >
                  {Object.entries(FOLLOWUP_KIND_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label="How keen now"
                  value={f.interest}
                  onChange={(e) => setF({ ...f, interest: e.target.value as Interest | '' })}
                >
                  <option value="">No change</option>
                  {Object.entries(INTEREST_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </SelectField>
                <Field
                  label="Next follow-up"
                  type="date"
                  min={localToday()}
                  value={f.nextFollowUpOn}
                  error={err.nextFollowUpOn}
                  onChange={(e) => setF({ ...f, nextFollowUpOn: e.target.value })}
                />
                <div className="sm:col-span-3">
                  <TextareaField
                    label="What was said"
                    rows={3}
                    maxLength={1000}
                    value={f.outcome}
                    error={err.outcome}
                    onChange={(e) => setF({ ...f, outcome: e.target.value })}
                  />
                </div>
                <div>
                  <Button
                    type="submit"
                    loading={act.pending}
                    disabled={f.outcome.trim().length < 2}
                  >
                    Save follow-up
                  </Button>
                </div>
              </form>
            </Card>
          )}
          <Card title="History" flush>
            {!d.data.history.length ? (
              <p className="p-4 text-sm text-slate-600">
                Nobody has contacted this family yet. Received {when(q.createdAt)} from{' '}
                {SOURCE[q.source] ?? q.source}.
              </p>
            ) : (
              <ol className="divide-y divide-slate-200">
                {d.data.history.map((h) => (
                  <li key={h.id} className="px-4 py-3 text-sm">
                    <p className="flex flex-wrap justify-between gap-2">
                      <span className="font-semibold">{FOLLOWUP_KIND_LABEL[h.kind]}</span>
                      <span className="text-xs text-slate-500">
                        {when(h.createdAt)}
                        {h.by ? `, ${h.by}` : ''}
                      </span>
                    </p>
                    <p className="mt-1 whitespace-pre-wrap">{h.outcome}</p>
                    {h.nextFollowUpOn && (
                      <p className="mt-1 text-xs text-slate-500">Next: {h.nextFollowUpOn}</p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
        <div className="flex flex-col gap-5">
          <Card title="Family">
            <DescriptionList
              columns={1}
              items={[
                {
                  label: 'Mobile',
                  value: (
                    <a className="text-brand-700 hover:underline" href={`tel:${q.phone}`}>
                      {q.phone}
                    </a>
                  ),
                },
                { label: 'Email', value: q.email },
                { label: 'Child', value: q.studentName },
                { label: 'Class sought', value: q.classSought },
                { label: 'How they reached us', value: SOURCE[q.source] ?? q.source },
                { label: 'Received', value: when(q.createdAt) },
                { label: 'Message', value: q.message || null },
              ]}
            />
          </Card>
          {d.data.canManage && (
            <Card title="Follow-up">
              <div className="flex flex-col gap-3">
                <SelectField
                  label="Followed up by"
                  value={q.assignedTo ?? ''}
                  onChange={(e) => change({ assignedTo: e.target.value || null }, 'Assigned')}
                >
                  <option value="">Nobody</option>
                  {(staff.data?.items ?? []).map((s) => (
                    <option key={s.membershipId} value={s.membershipId}>
                      {s.name}
                    </option>
                  ))}
                </SelectField>
                {!closed && (
                  <Field
                    label="Next follow-up"
                    type="date"
                    min={localToday()}
                    value={q.nextFollowUpOn ?? ''}
                    onChange={(e) =>
                      change({ nextFollowUpOn: e.target.value || null }, 'Follow-up date changed')
                    }
                  />
                )}
                {closed ? (
                  <Button
                    variant="secondary"
                    loading={act.pending}
                    onClick={() => change({ close: null }, 'Opened again')}
                  >
                    Open again
                  </Button>
                ) : (
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <SelectField
                        label="Close because"
                        value={reason}
                        onChange={(e) => setReason(e.target.value as LostReason | '')}
                      >
                        <option value="">Choose</option>
                        {Object.entries(LOST_REASON_LABEL)
                          .filter(([k]) => k !== 'admitted')
                          .map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                      </SelectField>
                    </div>
                    <Button
                      variant="secondary"
                      disabled={!reason}
                      loading={act.pending}
                      onClick={() => change({ close: reason }, 'Inquiry closed')}
                    >
                      Close
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          )}
          {d.data.applications.length > 0 && (
            <Card title="Applications">
              <ul className="flex flex-col gap-2 text-sm">
                {d.data.applications.map((a) => (
                  <li key={a.id}>
                    <Link
                      className="text-brand-700 hover:underline"
                      href={`/admissions/applications/${a.id}`}
                    >
                      {a.applicationNumber}
                    </Link>{' '}
                    {a.studentName}, {a.className} ({a.status.replace('_', ' ')})
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {d.data.sameFamily.length > 0 && (
            <Card
              title="Same mobile number"
              description="Probably the same family; check before calling twice."
            >
              <ul className="flex flex-col gap-2 text-sm">
                {d.data.sameFamily.map((s) => (
                  <li key={s.id}>
                    <Link
                      className="text-brand-700 hover:underline"
                      href={
                        s.kind === 'inquiry'
                          ? `/admissions/inquiries/${s.id}`
                          : `/admissions/applications/${s.id}`
                      }
                    >
                      {s.kind === 'inquiry' ? 'Inquiry' : 'Application'}
                    </Link>{' '}
                    {s.studentName ? `for ${s.studentName}` : s.name}, {s.status.replace('_', ' ')}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
