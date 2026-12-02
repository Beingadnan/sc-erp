'use client';

import { useMemo, useState } from 'react';
import { post } from '@/lib/api';
import type { AcademicYear, GradeLevel, Section } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { QrImage } from '@/components/qr-image';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  SelectField,
  Skeleton,
  Table,
  Td,
  confirmAction,
} from '@/components/ui';

type HolderKind = 'student' | 'staff';
interface Sheet {
  school: { name: string; address: string; phone: string | null };
  theme: {
    accent: string;
    headerLine: string;
    principalName: string;
    logoUrl: string | null;
    signatureUrl: string | null;
  };
  validUntil: string;
  holderKind: HolderKind;
  cards: Array<{
    cardId: string;
    name: string;
    line1: string;
    line2: string;
    bloodGroup: string | null;
    phone: string | null;
    address: string | null;
    photoUrl: string | null;
    verifyUrl: string;
  }>;
}
interface RegisterRow {
  id: string;
  name: string;
  admissionNumber: string | null;
  validUntil: string;
  issuedAt: string;
  revokedAt: string | null;
}

export default function IdCardsPage() {
  const { campus, picker } = useCampus();
  const { can } = useSession();
  const kinds = (['student', 'staff'] as const).filter((k) =>
    campus ? can(k === 'student' ? 'students.manage' : 'members.manage', campus.id) : false,
  );
  const [kind, setKind] = useState<HolderKind | null>(null);
  const holder = kind ?? kinds[0] ?? 'student';
  const years = useApi<AcademicYear[]>(campus ? `/academic-years?campusId=${campus.id}` : null);
  const year = years.data?.find((y) => y.isCurrent) ?? null;
  const sections = useApi<Section[]>(year ? `/sections?academicYearId=${year.id}` : null);
  const classes = useApi<GradeLevel[]>(campus ? `/classes?campusId=${campus.id}` : null);
  const [sectionId, setSectionId] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const act = useAction();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const register = useApi<{ items: RegisterRow[] }>(
    campus && kinds.length ? `/id-cards?campusId=${campus.id}&holderKind=${holder}` : null,
  );

  const options = useMemo(() => {
    const names = new Map((classes.data ?? []).map((c) => [c.id, c]));
    return (sections.data ?? [])
      .map((s) => ({
        id: s.id,
        label: `${names.get(s.gradeLevelId)?.name ?? ''} ${s.name}`,
        sort: names.get(s.gradeLevelId)?.sortOrder ?? 0,
      }))
      .sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label));
  }, [sections.data, classes.data]);
  const until = validUntil || year?.endsOn || '';

  if (sheet) return <PrintSheet sheet={sheet} onBack={() => setSheet(null)} />;

  return (
    <>
      <PageHeader
        title="ID cards"
        description="Print ID cards eight to an A4 sheet. Each card has a QR code that shows whether it is still valid."
        actions={picker}
      />
      {campus && !kinds.length && <Alert>You do not have permission to print ID cards.</Alert>}
      {kinds.length > 0 && (
        <Card title="Print cards" className="mb-6">
          <div className="flex flex-wrap items-end gap-3">
            {kinds.length > 1 && (
              <SelectField
                label="For"
                value={holder}
                onChange={(e) => setKind(e.target.value as HolderKind)}
              >
                <option value="student">Students</option>
                <option value="staff">Staff</option>
              </SelectField>
            )}
            {holder === 'student' && (
              <SelectField
                label="Class"
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
              >
                <option value="">Choose a class</option>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </SelectField>
            )}
            <Field
              label="Valid until"
              type="date"
              value={until}
              onChange={(e) => setValidUntil(e.target.value)}
            />
            <Button
              loading={act.pending}
              disabled={!campus || !until || (holder === 'student' && !sectionId)}
              onClick={async () => {
                const r = await act.run(() =>
                  post<Sheet>('/id-cards/print', {
                    campusId: campus!.id,
                    holderKind: holder,
                    ...(holder === 'student' ? { sectionId } : {}),
                    validUntil: until,
                  }),
                );
                if (r) {
                  setSheet(r as Sheet);
                  void register.reload();
                }
              }}
            >
              Make cards
            </Button>
          </div>
          {holder === 'staff' && (
            <p className="mt-2 text-sm text-slate-600">
              Cards are made for every active staff member.
            </p>
          )}
          {act.error && (
            <div className="mt-3">
              <Alert>{act.error.message}</Alert>
            </div>
          )}
        </Card>
      )}
      {kinds.length > 0 && (
        <Card title="Cards issued" flush>
          {!register.data ? (
            <div className="p-4">
              <Skeleton rows={4} />
            </div>
          ) : !register.data.items.length ? (
            <div className="p-4">
              <EmptyState title="No cards yet" />
            </div>
          ) : (
            <Table head={['Name', 'Issued', 'Valid until', 'Status', '']}>
              {register.data.items.map((c) => (
                <tr key={c.id}>
                  <Td className="font-medium">
                    {c.name}
                    {c.admissionNumber && (
                      <span className="block text-xs font-normal text-slate-500">
                        Adm. no. {c.admissionNumber}
                      </span>
                    )}
                  </Td>
                  <Td>{formatDate(c.issuedAt.slice(0, 10))}</Td>
                  <Td>{formatDate(c.validUntil)}</Td>
                  <Td>
                    {c.revokedAt ? (
                      <Badge tone="red">Cancelled</Badge>
                    ) : (
                      <Badge tone="green">Active</Badge>
                    )}
                  </Td>
                  <Td className="text-right">
                    {!c.revokedAt && (
                      <button
                        type="button"
                        className="text-sm text-slate-500 hover:text-red-700"
                        onClick={async () => {
                          const yes = await confirmAction({
                            title: `Cancel ${c.name}'s card?`,
                            message:
                              'Its QR code will show "not valid". Use this for a lost card; printing again makes a new one.',
                            confirmLabel: 'Cancel card',
                            tone: 'danger',
                          });
                          if (yes && (await act.run(() => post(`/id-cards/${c.id}/revoke`, {}))))
                            await register.reload();
                        }}
                      >
                        Cancel card
                      </button>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
    </>
  );
}

/** The cards as they print: CR80 size (85.6 × 54 mm), eight to an A4 page. */
function PrintSheet({ sheet, onBack }: { sheet: Sheet; onBack: () => void }) {
  const accent = sheet.theme.accent;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-semibold">
            {sheet.cards.length} {sheet.holderKind === 'student' ? 'student' : 'staff'} card
            {sheet.cards.length === 1 ? '' : 's'}
          </h1>
          <p className="text-sm text-slate-600">
            Print on A4 at 100% scale (turn off &ldquo;fit to page&rdquo;), then cut along the
            borders.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onBack}>
            Back
          </Button>
          <Button onClick={() => window.print()}>Print</Button>
        </div>
      </div>
      <style>{`@media print { @page { size: A4; margin: 10mm; } body { background: white; } }`}</style>
      <div className="id-sheet grid grid-cols-[repeat(auto-fill,85.6mm)] justify-center gap-[4mm] print:grid-cols-[85.6mm_85.6mm]">
        {sheet.cards.map((c) => (
          <article
            key={c.cardId}
            className="relative flex h-[54mm] w-[85.6mm] break-inside-avoid flex-col overflow-hidden rounded-[3mm] border border-slate-300 bg-white text-slate-900"
          >
            <header
              className="flex items-center gap-[2mm] px-[3mm] py-[1.6mm] text-white"
              style={{ background: accent }}
            >
              {sheet.theme.logoUrl && (
                <img
                  src={sheet.theme.logoUrl}
                  alt=""
                  className="size-[8mm] rounded-sm bg-white object-contain p-[0.4mm]"
                />
              )}
              <div className="min-w-0">
                <p className="truncate text-[9pt] leading-tight font-semibold">
                  {sheet.school.name}
                </p>
                <p className="truncate text-[6pt] leading-tight opacity-90">
                  {sheet.school.address}
                </p>
              </div>
            </header>
            <div className="flex flex-1 gap-[2.5mm] px-[3mm] pt-[2mm]">
              <div className="flex h-[24mm] w-[19mm] shrink-0 items-center justify-center overflow-hidden rounded-sm border border-slate-200 bg-slate-50 text-[6pt] text-slate-400">
                {c.photoUrl ? (
                  <img src={c.photoUrl} alt="" className="size-full object-cover" />
                ) : (
                  'Paste photo'
                )}
              </div>
              <div className="min-w-0 flex-1 text-[7pt] leading-snug">
                <p className="text-[9pt] leading-tight font-semibold">{c.name}</p>
                <p className="font-medium" style={{ color: accent }}>
                  {c.line1}
                </p>
                {c.line2 && <p>{c.line2}</p>}
                {c.bloodGroup && <p>Blood group: {c.bloodGroup}</p>}
                {c.phone && <p>Phone: {c.phone}</p>}
              </div>
              <QrImage
                value={c.verifyUrl}
                size={68}
                label="Check this card"
                className="size-[17mm] shrink-0"
              />
            </div>
            <footer className="flex items-end justify-between px-[3mm] pb-[1.6mm] text-[6pt] text-slate-600">
              <span>Valid until {formatDate(sheet.validUntil)}</span>
              <span className="text-right">
                {sheet.theme.signatureUrl && (
                  <img
                    src={sheet.theme.signatureUrl}
                    alt=""
                    className="ml-auto h-[4mm] object-contain"
                  />
                )}
                Principal
              </span>
            </footer>
          </article>
        ))}
      </div>
    </>
  );
}
