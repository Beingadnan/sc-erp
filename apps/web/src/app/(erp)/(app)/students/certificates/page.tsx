'use client';

import { useState } from 'react';
import { CERTIFICATE_LABEL, financialYearOf } from '@school-erp/validation';
import type { CertificateKind } from '@school-erp/validation';
import { post } from '@/lib/api';
import type { StudentListItem } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { StudentPicker } from '@/components/students/student-picker';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  SelectField,
  Skeleton,
  Table,
  Td,
  buttonStyles,
  toast,
} from '@/components/ui';

interface Register {
  items: Array<{
    id: string;
    kind: CertificateKind;
    serialNo: string;
    issuedOn: string;
    purpose: string;
    cancelledAt: string | null;
    cancelReason: string | null;
    studentName: string;
    className: string | null;
    issuedBy: string | null;
  }>;
  more: boolean;
  kinds: CertificateKind[];
  canIssue: CertificateKind[];
}

/** Financial years a fee certificate is usually asked for: this one and the two before. */
const recentYears = () => {
  const now = financialYearOf(new Date().toISOString().slice(0, 10));
  const y = Number(now.slice(0, 4));
  return [0, 1, 2].map((k) => `${y - k}-${String((y - k + 1) % 100).padStart(2, '0')}`);
};

export default function CertificatesPage() {
  const { campus, picker } = useCampus();
  const [kind, setKind] = useState<CertificateKind | ''>('');
  const [page, setPage] = useState(1);
  const reg = useApi<Register>(
    campus
      ? `/certificates?campusId=${campus.id}&page=${page}${kind ? `&kind=${kind}` : ''}`
      : null,
  );
  const [issuing, setIssuing] = useState(false);
  const [cancelling, setCancelling] = useState<Register['items'][number] | null>(null);
  const d = reg.data;

  return (
    <>
      <PageHeader
        title="Certificates"
        description="Bonafide, character and fee certificates, numbered in a register. Each one prints a link anyone can use to check it."
        actions={
          <div className="flex flex-wrap items-end gap-3">
            {picker}
            {d && d.canIssue.length > 0 && (
              <Button onClick={() => setIssuing(true)}>Issue certificate</Button>
            )}
          </div>
        }
      />
      {reg.error && <Alert>{reg.error.message}</Alert>}
      {!d ? (
        !reg.error && <Skeleton rows={6} />
      ) : (
        <>
          {d.kinds.length > 1 && (
            <div className="mb-3 w-56">
              <SelectField
                label="Show"
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as CertificateKind | '');
                  setPage(1);
                }}
              >
                <option value="">All certificates</option>
                {d.kinds.map((k) => (
                  <option key={k} value={k}>
                    {CERTIFICATE_LABEL[k]}
                  </option>
                ))}
              </SelectField>
            </div>
          )}
          {!d.items.length ? (
            <EmptyState title="No certificates yet">
              Issued certificates are listed here with their numbers.
            </EmptyState>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white">
              <Table head={['Number', 'Certificate', 'Student', 'Issued', 'Status', '']}>
                {d.items.map((c) => (
                  <tr key={c.id}>
                    <Td className="font-medium whitespace-nowrap">{c.serialNo}</Td>
                    <Td>
                      {CERTIFICATE_LABEL[c.kind]}
                      {c.purpose && (
                        <span className="block text-xs text-slate-500">for {c.purpose}</span>
                      )}
                    </Td>
                    <Td>
                      {c.studentName}
                      {c.className && (
                        <span className="block text-xs text-slate-500">{c.className}</span>
                      )}
                    </Td>
                    <Td className="whitespace-nowrap">
                      {formatDate(c.issuedOn)}
                      {c.issuedBy && (
                        <span className="block text-xs text-slate-500">{c.issuedBy}</span>
                      )}
                    </Td>
                    <Td>
                      {c.cancelledAt ? (
                        <span title={c.cancelReason ?? ''}>
                          <Badge tone="red">Cancelled</Badge>
                        </span>
                      ) : (
                        <Badge tone="green">Valid</Badge>
                      )}
                    </Td>
                    <Td className="text-right whitespace-nowrap">
                      <a
                        href={`/api/v1/certificates/${c.id}/pdf`}
                        target="_blank"
                        rel="noopener"
                        className="text-sm font-medium text-brand-700 hover:underline"
                      >
                        Print
                      </a>
                      {!c.cancelledAt && d.canIssue.includes(c.kind) && (
                        <button
                          type="button"
                          onClick={() => setCancelling(c)}
                          className="ml-3 text-sm text-slate-500 hover:text-red-700"
                        >
                          Cancel
                        </button>
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            </div>
          )}
          {(page > 1 || d.more) && (
            <div className="mt-3 flex gap-2">
              <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
                Newer
              </Button>
              <Button variant="secondary" disabled={!d.more} onClick={() => setPage(page + 1)}>
                Older
              </Button>
            </div>
          )}
        </>
      )}
      {d && issuing && (
        <IssueModal
          kinds={d.canIssue}
          onClose={() => setIssuing(false)}
          onIssued={async () => {
            setIssuing(false);
            await reg.reload();
          }}
        />
      )}
      {cancelling && (
        <CancelModal
          cert={cancelling}
          onClose={() => setCancelling(null)}
          onDone={async () => {
            setCancelling(null);
            await reg.reload();
          }}
        />
      )}
    </>
  );
}

function IssueModal({
  kinds,
  onClose,
  onIssued,
}: {
  kinds: CertificateKind[];
  onClose: () => void;
  onIssued: () => Promise<void>;
}) {
  const [kind, setKind] = useState<CertificateKind>(kinds[0]!);
  const [student, setStudent] = useState<StudentListItem | null>(null);
  const [purpose, setPurpose] = useState('');
  const [conduct, setConduct] = useState('good');
  const years = recentYears();
  const [fy, setFy] = useState(years[1]!);
  const act = useAction();
  const [issued, setIssued] = useState<{ id: string; serialNo: string } | null>(null);
  const err = act.error?.fields ?? {};

  return (
    <Modal
      open
      onClose={onClose}
      title={issued ? `Issued ${issued.serialNo}` : 'Issue a certificate'}
      footer={
        issued ? (
          <>
            <Button variant="ghost" onClick={() => void onIssued()}>
              Done
            </Button>
            <a
              href={`/api/v1/certificates/${issued.id}/pdf`}
              target="_blank"
              rel="noopener"
              className={buttonStyles('primary')}
            >
              Print it
            </a>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              loading={act.pending}
              disabled={!student}
              onClick={async () => {
                const r = await act.run(() =>
                  post<{ id: string; serialNo: string }>('/certificates', {
                    studentId: student!.id,
                    kind,
                    purpose: purpose.trim(),
                    ...(kind === 'character' ? { conduct } : {}),
                    ...(kind === 'fee' ? { financialYear: fy } : {}),
                  }),
                );
                if (r) {
                  setIssued(r as { id: string; serialNo: string });
                  toast.success('Certificate issued');
                }
              }}
            >
              Issue
            </Button>
          </>
        )
      }
    >
      {issued ? (
        <p className="text-sm text-slate-700">
          The certificate is in the register. It prints on plain A4 with your letterhead, logo and
          signature.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <SelectField
            label="Certificate"
            value={kind}
            onChange={(e) => setKind(e.target.value as CertificateKind)}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {CERTIFICATE_LABEL[k]}
              </option>
            ))}
          </SelectField>
          <StudentPicker value={student} onChange={setStudent} includeLeft={kind !== 'bonafide'} />
          {kind === 'fee' ? (
            <SelectField
              label="Financial year"
              value={fy}
              hint="1 April to 31 March. Lists the fees received in that year, less refunds."
              onChange={(e) => setFy(e.target.value)}
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </SelectField>
          ) : (
            <Field
              label="Purpose (optional)"
              value={purpose}
              maxLength={200}
              placeholder="e.g. opening a bank account"
              error={err.purpose}
              onChange={(e) => setPurpose(e.target.value)}
            />
          )}
          {kind === 'character' && (
            <SelectField
              label="Conduct"
              value={conduct}
              onChange={(e) => setConduct(e.target.value)}
            >
              <option value="excellent">Excellent</option>
              <option value="very_good">Very good</option>
              <option value="good">Good</option>
              <option value="satisfactory">Satisfactory</option>
            </SelectField>
          )}
          {act.error && <Alert>{act.error.message}</Alert>}
        </div>
      )}
    </Modal>
  );
}

function CancelModal({
  cert,
  onClose,
  onDone,
}: {
  cert: Register['items'][number];
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const act = useAction();
  return (
    <Modal
      open
      onClose={onClose}
      title={`Cancel ${cert.serialNo}?`}
      description="The number stays in the register, and its check link will say it was cancelled."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep it
          </Button>
          <Button
            variant="danger"
            loading={act.pending}
            disabled={reason.trim().length < 3}
            onClick={async () => {
              if (
                await act.run(() =>
                  post(`/certificates/${cert.id}/cancel`, { reason: reason.trim() }),
                )
              )
                await onDone();
            }}
          >
            Cancel certificate
          </Button>
        </>
      }
    >
      <Field
        label="Reason"
        value={reason}
        maxLength={200}
        onChange={(e) => setReason(e.target.value)}
      />
      {act.error && (
        <div className="mt-3">
          <Alert>{act.error.message}</Alert>
        </div>
      )}
    </Modal>
  );
}
