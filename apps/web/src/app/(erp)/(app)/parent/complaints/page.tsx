'use client';

import Link from 'next/link';
import { useState } from 'react';
import { COMPLAINT_CATEGORY_LABEL, COMPLAINT_STATUS_LABEL } from '@school-erp/validation';
import type { ComplaintCategory, ComplaintStatus } from '@school-erp/validation';
import type { FamilyChild } from '@/lib/api';
import { post } from '@/lib/api';
import { useAction, useApi } from '@/lib/use-api';
import { STATUS_TONE } from '@/components/front-office/complaints-board';
import { shortDate } from '@/components/front-office/time';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  SelectField,
  Skeleton,
  TextareaField,
  toast,
} from '@/components/ui';

interface MyComplaint {
  id: string;
  number: number;
  category: ComplaintCategory;
  description: string;
  status: ComplaintStatus;
  resolution: string;
  createdAt: string;
  resolvedAt: string | null;
  studentName: string | null;
}

/** A parent's complaints to the school, and the school's reply. */
export default function ParentComplaintsPage() {
  const home = useApi<{ children: FamilyChild[] }>('/family');
  const list = useApi<{ items: MyComplaint[] }>('/front-office/my-complaints');
  const kids = home.data?.children ?? [];
  const [f, setF] = useState({
    studentId: '',
    category: 'academics' as ComplaintCategory,
    description: '',
  });
  const act = useAction();
  const err = act.error?.fields ?? {};
  const studentId = f.studentId || kids[0]?.id || '';

  return (
    <>
      <Link href="/parent" className="mb-2 inline-block text-sm text-brand-700">
        Back to my children
      </Link>
      <PageHeader
        title="Complaints"
        description="Tell the school about a problem. The office passes it to the right person and you can follow it here."
      />
      <Card title="New complaint" className="mb-6">
        {!home.data ? (
          <Skeleton rows={3} />
        ) : !kids.length ? (
          <Alert tone="info">No children are linked to your account.</Alert>
        ) : (
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await act.run(() =>
                post<{ number: number }>('/front-office/my-complaints', {
                  studentId,
                  category: f.category,
                  description: f.description.trim(),
                }),
              );
              if (!r) return;
              toast.success(`Sent. Your complaint number is ${(r as { number: number }).number}`);
              setF({ ...f, description: '' });
              await list.reload();
            }}
          >
            {kids.length > 1 && (
              <SelectField
                label="About"
                value={studentId}
                onChange={(e) => setF({ ...f, studentId: e.target.value })}
              >
                {kids.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.firstName} {k.lastName}
                  </option>
                ))}
              </SelectField>
            )}
            <SelectField
              label="Topic"
              value={f.category}
              onChange={(e) => setF({ ...f, category: e.target.value as ComplaintCategory })}
            >
              {Object.entries(COMPLAINT_CATEGORY_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </SelectField>
            <div className="sm:col-span-2">
              <TextareaField
                label="What happened"
                rows={4}
                maxLength={2000}
                hint="At least 10 characters"
                value={f.description}
                error={err.description}
                onChange={(e) => setF({ ...f, description: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              {act.error && !Object.keys(err).length && (
                <Alert className="mb-3">{act.error.message}</Alert>
              )}
              <Button
                type="submit"
                loading={act.pending}
                disabled={!studentId || f.description.trim().length < 10}
              >
                Send to the school
              </Button>
            </div>
          </form>
        )}
      </Card>
      {list.error && <Alert>{list.error.message}</Alert>}
      {!list.data ? (
        !list.error && <Skeleton rows={3} />
      ) : !list.data.items.length ? (
        <EmptyState title="No complaints sent" />
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.items.map((c) => (
            <li key={c.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">No. {c.number}</span>
                <Badge tone={STATUS_TONE[c.status]}>{COMPLAINT_STATUS_LABEL[c.status]}</Badge>
                <Badge>{COMPLAINT_CATEGORY_LABEL[c.category]}</Badge>
                <span className="ml-auto text-xs text-slate-500">{shortDate(c.createdAt)}</span>
              </div>
              {c.studentName && (
                <p className="mt-1 text-xs text-slate-500">About {c.studentName}</p>
              )}
              <p className="mt-2 whitespace-pre-wrap text-sm">{c.description}</p>
              {c.status === 'resolved' && c.resolution && (
                <p className="mt-3 rounded-lg bg-[#f1faf1] p-3 text-sm">
                  <span className="font-semibold">The school: </span>
                  {c.resolution}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
