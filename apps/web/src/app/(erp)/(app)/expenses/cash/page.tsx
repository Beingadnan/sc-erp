'use client';

import { useState } from 'react';
import { post } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useAction, useApi } from '@/lib/use-api';
import { useCampus } from '@/components/academic/campus-picker';
import { localToday } from '@/components/attendance/status';
import { RupeeField, inr } from '@/components/fees/money';
import {
  Alert,
  Button,
  Card,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  Skeleton,
  Table,
  Td,
  toast,
} from '@/components/ui';

interface Wallet {
  myUserId: string;
  mine: number;
  people: Array<{ userId: string; name: string; balance: number }>;
  transfers: Array<{
    id: string;
    kind: 'handover' | 'deposit';
    amount: number;
    onDate: string;
    reference: string;
    note: string;
    fromName: string;
    toName: string | null;
  }>;
  canReceive: boolean;
  canDeposit: boolean;
}

/** Who holds how much of the school's cash, and moving it on: to a colleague or into the bank. */
export default function CashPage() {
  const { campus, picker } = useCampus();
  const w = useApi<Wallet>(campus ? `/cash/wallet?campusId=${campus.id}` : null);
  const [receiving, setReceiving] = useState<{
    userId: string;
    name: string;
    balance: number;
  } | null>(null);
  const [depositing, setDepositing] = useState(false);
  const d = w.data;
  return (
    <>
      <PageHeader
        title="Cash in hand"
        description="Fee cash each person has collected, less cash expenses they paid and cash they handed over or deposited."
        actions={picker}
      />
      {w.error && <Alert>{w.error.message}</Alert>}
      {!d ? (
        !w.error && <Skeleton rows={5} />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
            <div>
              <p className="text-sm text-slate-600">Cash you are holding</p>
              <p className="mt-1 text-3xl font-semibold tabular-nums">{inr(d.mine)}</p>
            </div>
            {d.canDeposit && d.mine > 0 && (
              <Button onClick={() => setDepositing(true)}>Deposit in bank</Button>
            )}
          </div>
          {d.people.some((p) => p.userId !== d.myUserId) ? (
            <Card title="Everyone holding cash" flush>
              <Table head={['Name', 'Holding', '']}>
                {d.people.map((p) => (
                  <tr key={p.userId}>
                    <Td className="font-medium">{p.name}</Td>
                    <Td className={`tabular-nums ${p.balance < 0 ? 'text-red-700' : ''}`}>
                      {inr(p.balance)}
                    </Td>
                    <Td className="text-right">
                      {d.canReceive && p.balance > 0 && p.userId !== d.myUserId && (
                        <Button size="sm" variant="secondary" onClick={() => setReceiving(p)}>
                          I received cash
                        </Button>
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            </Card>
          ) : null}
          <Card title="Handovers and deposits" flush>
            {!d.transfers.length ? (
              <div className="p-4">
                <EmptyState title="Nothing yet" />
              </div>
            ) : (
              <Table head={['Date', 'What', 'Amount']}>
                {d.transfers.map((t) => (
                  <tr key={t.id}>
                    <Td>{formatDate(t.onDate)}</Td>
                    <Td>
                      {t.kind === 'deposit'
                        ? `${t.fromName} deposited in the bank (ref. ${t.reference})`
                        : `${t.fromName} handed to ${t.toName}`}
                      {t.note && <span className="block text-xs text-slate-500">{t.note}</span>}
                    </Td>
                    <Td className="tabular-nums">{inr(t.amount)}</Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      )}
      {receiving && campus && (
        <MoveModal
          title={`Cash received from ${receiving.name}`}
          description={`They hold ${inr(receiving.balance)}. Count it before you save.`}
          max={receiving.balance}
          withReference={false}
          onClose={() => setReceiving(null)}
          onSave={(b) =>
            post('/cash/handovers', { campusId: campus.id, fromUserId: receiving.userId, ...b })
          }
          onDone={async () => {
            setReceiving(null);
            toast.success('Handover recorded');
            await w.reload();
          }}
        />
      )}
      {depositing && campus && d && (
        <MoveModal
          title="Deposit cash in the bank"
          description="Enters cash → bank in the accounts."
          max={d.mine}
          withReference
          onClose={() => setDepositing(false)}
          onSave={(b) => post('/cash/deposits', { campusId: campus.id, ...b })}
          onDone={async () => {
            setDepositing(false);
            toast.success('Deposit recorded');
            await w.reload();
          }}
        />
      )}
    </>
  );
}

function MoveModal({
  title,
  description,
  max,
  withReference,
  onClose,
  onSave,
  onDone,
}: {
  title: string;
  description: string;
  max: number;
  withReference: boolean;
  onClose: () => void;
  onSave: (b: {
    amount: number;
    onDate: string;
    reference?: string;
    note: string;
  }) => Promise<unknown>;
  onDone: () => Promise<void>;
}) {
  const [amount, setAmount] = useState<number | null>(max);
  const [onDate, setOnDate] = useState(localToday());
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const act = useAction();
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={act.pending}
            disabled={!amount || amount > max || (withReference && reference.trim().length < 2)}
            onClick={async () => {
              if (
                await act.run(() =>
                  onSave({
                    amount: amount!,
                    onDate,
                    note: note.trim(),
                    ...(withReference ? { reference: reference.trim() } : {}),
                  }),
                )
              )
                await onDone();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <RupeeField
          label="Amount"
          value={amount}
          onChange={setAmount}
          error={amount && amount > max ? `More than ${inr(max)}` : undefined}
        />
        <Field
          label="Date"
          type="date"
          max={localToday()}
          value={onDate}
          onChange={(e) => setOnDate(e.target.value)}
        />
        {withReference && (
          <Field
            label="Deposit slip / reference"
            value={reference}
            maxLength={60}
            onChange={(e) => setReference(e.target.value)}
          />
        )}
        <Field
          label="Note (optional)"
          value={note}
          maxLength={200}
          onChange={(e) => setNote(e.target.value)}
        />
        {act.error && (
          <div className="sm:col-span-2">
            <Alert>{act.error.message}</Alert>
          </div>
        )}
      </div>
    </Modal>
  );
}
