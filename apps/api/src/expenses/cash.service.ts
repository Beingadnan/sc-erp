import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, newId, notFound } from '@school-erp/shared';
import { EXPENSE_MODE_LABEL } from '@school-erp/validation';
import type { ExpenseMode } from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { assertCampus } from '../academic/campus-check.js';
import { ensureFeeBooks, postJournals } from '../fees/ledger.js';
import type { Table } from '../common/tabular.js';
import { campusToday } from '../staff/staff-common.js';
import { renderDayBookPdf } from './day-book-pdf.js';

const FEE_MODE: Record<string, string> = {
  cash: 'Cash',
  cheque: 'Cheque',
  dd: 'Demand draft',
  upi: 'UPI',
  card: 'Card',
  bank_transfer: 'Bank transfer',
  online: 'Online',
};

/**
 * Cash in collectors' hands (the "wallet"): fee cash they took, less cash expenses they paid,
 * cash they handed to someone else or deposited in the bank. And the Day Book: one day's money
 * in and out.
 */
@Injectable()
export class CashService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    private readonly audit: AuditService,
  ) {}

  private office(access: TenantAccess, campusId: string) {
    return access.has('fees.view', campusId) || access.has('expenses.manage', campusId);
  }

  /** Cash each person is holding on a campus, from the day books (nothing is stored twice). */
  async balances(tx: Transaction, campusId: string, userId?: string) {
    const rows = (
      await tx.execute(sql`
        with moves as (
          select collected_by as uid, amount as amt from fee_payments
            where campus_id = ${campusId} and mode = 'cash' and status in ('cleared', 'pending')
              and collected_by is not null
          union all
          select paid_by, -amount from expenses
            where campus_id = ${campusId} and status = 'paid' and mode = 'cash' and paid_by is not null
          union all
          select from_user, -amount from cash_transfers where campus_id = ${campusId}
          union all
          select to_user, amount from cash_transfers where campus_id = ${campusId} and kind = 'handover'
        )
        select m.uid as "userId", u.full_name as name, sum(m.amt)::bigint as balance
        from moves m join users u on u.id = m.uid
        ${userId ? sql`where m.uid = ${userId}` : sql``}
        group by m.uid, u.full_name
        having sum(m.amt) <> 0 or ${userId ? sql`true` : sql`false`}
        order by balance desc`)
    ).rows as Array<{ userId: string; name: string; balance: string }>;
    return rows.map((r) => ({ ...r, balance: Number(r.balance) }));
  }

  wallet(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const office = this.office(access, campusId);
        if (!office && !access.has('fees.collect', campusId)) throw notFound('Campus');
        await assertCampus(
          tx,
          access,
          campusId,
          office
            ? access.has('fees.view', campusId)
              ? 'fees.view'
              : 'expenses.manage'
            : 'fees.collect',
        );
        const people = office
          ? await this.balances(tx, campusId)
          : await this.balances(tx, campusId, access.userId);
        const mine = (await this.balances(tx, campusId, access.userId))[0]?.balance ?? 0;
        const transfers = (
          await tx.execute(sql`
            select t.id, t.kind, t.amount, t.on_date::text as "onDate", t.reference, t.note,
              fu.full_name as "fromName", tu.full_name as "toName"
            from cash_transfers t join users fu on fu.id = t.from_user left join users tu on tu.id = t.to_user
            where t.campus_id = ${campusId}
              ${office ? sql`` : sql`and (t.from_user = ${access.userId} or t.to_user = ${access.userId})`}
            order by t.created_at desc limit 50`)
        ).rows as Array<Record<string, unknown>>;
        return {
          myUserId: access.userId,
          mine,
          people,
          transfers: transfers.map((t) => ({ ...t, amount: Number(t.amount) })),
          canReceive:
            access.has('fees.collect', campusId) || access.has('expenses.manage', campusId),
          canDeposit: access.has('expenses.manage', campusId),
        };
      },
      { readOnly: true },
    );
  }

  /** The receiver records cash handed to them by a collector. */
  handover(
    access: TenantAccess,
    input: { campusId: string; fromUserId: string; amount: number; onDate: string; note: string },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      if (
        !access.has('fees.collect', input.campusId) &&
        !access.has('expenses.manage', input.campusId)
      )
        throw notFound('Campus');
      await assertCampus(
        tx,
        access,
        input.campusId,
        access.has('fees.collect', input.campusId) ? 'fees.collect' : 'expenses.manage',
      );
      if (input.fromUserId === access.userId)
        throw new AppError('VALIDATION_FAILED', 'Choose who gave you the cash');
      if (input.onDate > (await campusToday(tx, input.campusId)))
        throw new AppError('VALIDATION_FAILED', 'The date is in the future');
      const held = (await this.balances(tx, input.campusId, input.fromUserId))[0]?.balance ?? 0;
      if (held < input.amount)
        throw new AppError('CONFLICT', `They hold only Rs. ${(held / 100).toFixed(2)} in cash`);
      const id = newId();
      await tx.insert(schema.cashTransfers).values({
        id,
        tenantId: access.tenantId,
        campusId: input.campusId,
        kind: 'handover',
        fromUser: input.fromUserId,
        toUser: access.userId,
        amount: input.amount,
        onDate: input.onDate,
        note: input.note,
        recordedBy: access.userId,
      });
      await this.audit.record(tx, access, {
        action: 'cash.handover_received',
        entity: 'cash_transfer',
        entityId: id,
        campusId: input.campusId,
        diff: { from: input.fromUserId, amount: input.amount },
      });
      return { id };
    });
  }

  /** Cash from my hands to the bank: posts cash → bank in the ledger. */
  deposit(
    access: TenantAccess,
    input: { campusId: string; amount: number; onDate: string; reference: string; note: string },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, 'expenses.manage');
      if (input.onDate > (await campusToday(tx, input.campusId)))
        throw new AppError('VALIDATION_FAILED', 'The date is in the future');
      const held = (await this.balances(tx, input.campusId, access.userId))[0]?.balance ?? 0;
      if (held < input.amount)
        throw new AppError('CONFLICT', `You hold only Rs. ${(held / 100).toFixed(2)} in cash`);
      const books = await ensureFeeBooks(tx, access.tenantId);
      const id = newId();
      const [journalId] = await postJournals(
        tx,
        { tenantId: access.tenantId, userId: access.userId },
        [
          {
            campusId: input.campusId,
            postedOn: input.onDate,
            sourceType: 'cash_deposit',
            sourceId: id,
            memo: `Cash deposited, ref. ${input.reference}`.slice(0, 200),
            entries: [
              { accountId: books.accounts.bank, debit: input.amount },
              { accountId: books.accounts.cash, credit: input.amount },
            ],
          },
        ],
      );
      await tx.insert(schema.cashTransfers).values({
        id,
        tenantId: access.tenantId,
        campusId: input.campusId,
        kind: 'deposit',
        fromUser: access.userId,
        amount: input.amount,
        onDate: input.onDate,
        reference: input.reference,
        note: input.note,
        journalId,
        recordedBy: access.userId,
      });
      await this.audit.record(tx, access, {
        action: 'cash.deposited',
        entity: 'cash_transfer',
        entityId: id,
        campusId: input.campusId,
        diff: { amount: input.amount, reference: input.reference },
      });
      return { id };
    });
  }

  /* --------------------------------------------- day book --------------------------------------------- */

  dayBook(access: TenantAccess, campusId: string, date: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        if (!this.office(access, campusId)) throw notFound('Campus');
        await assertCampus(
          tx,
          access,
          campusId,
          access.has('fees.view', campusId) ? 'fees.view' : 'expenses.manage',
        );
        const [meta] = (
          await tx.execute(sql`
            select t.name as school, c.name as campus from campuses c join tenants t on t.id = c.tenant_id
            where c.id = ${campusId}`)
        ).rows as Array<{ school: string; campus: string }>;
        const income = (
          (
            await tx.execute(sql`
              select p.receipt_number as ref, trim(s.first_name || ' ' || s.last_name) as party,
                p.mode, p.amount, p.status, u.full_name as "by"
              from fee_payments p join students s on s.tenant_id = p.tenant_id and s.id = p.student_id
              left join users u on u.id = p.collected_by
              where p.campus_id = ${campusId} and p.received_on = ${date}
                and p.status in ('cleared', 'pending') and p.mode <> 'opening'
              order by p.created_at`)
          ).rows as Array<{
            ref: string;
            party: string;
            mode: string;
            amount: string;
            status: string;
            by: string | null;
          }>
        ).map((r) => ({ ...r, amount: Number(r.amount), kind: 'Fee' }));
        const outgo = (
          (
            await tx.execute(sql`
              select e.number as ref, coalesce(v.name, (select u2.full_name from tenant_memberships m join users u2 on u2.id = m.user_id
                 where m.tenant_id = e.tenant_id and m.id = e.claimant_id), '') as party,
                c.name as category, e.description, e.mode, e.amount, u.full_name as "by"
              from expenses e join expense_categories c on c.tenant_id = e.tenant_id and c.id = e.category_id
              left join vendors v on v.tenant_id = e.tenant_id and v.id = e.vendor_id
              left join users u on u.id = e.paid_by
              where e.campus_id = ${campusId} and e.status = 'paid' and e.paid_on = ${date}
              order by e.created_at`)
          ).rows as Array<{
            ref: string;
            party: string;
            category: string;
            description: string;
            mode: ExpenseMode;
            amount: string;
            by: string | null;
          }>
        ).map((r) => ({ ...r, amount: Number(r.amount) }));
        const deposits = (
          (
            await tx.execute(sql`
              select reference, amount from cash_transfers
              where campus_id = ${campusId} and kind = 'deposit' and on_date = ${date}`)
          ).rows as Array<{ reference: string; amount: string }>
        ).map((r) => ({ ...r, amount: Number(r.amount) }));
        const sum = (a: Array<{ amount: number }>) => a.reduce((n, r) => n + r.amount, 0);
        const cashIn = sum(income.filter((r) => r.mode === 'cash'));
        const cashOut = sum(outgo.filter((r) => r.mode === 'cash'));
        const deposited = sum(deposits);
        const byMode = Object.entries(
          income.reduce<Record<string, number>>(
            (m, r) => ({ ...m, [r.mode]: (m[r.mode] ?? 0) + r.amount }),
            {},
          ),
        ).map(([mode, amount]) => ({ mode: FEE_MODE[mode] ?? mode, amount }));
        const byCategory = Object.entries(
          outgo.reduce<Record<string, number>>(
            (m, r) => ({ ...m, [r.category]: (m[r.category] ?? 0) + r.amount }),
            {},
          ),
        ).map(([category, amount]) => ({ category, amount }));
        const data = {
          date,
          school: meta!.school,
          campus: meta!.campus,
          income,
          outgo,
          deposits,
          byMode,
          byCategory,
          totals: {
            income: sum(income),
            expense: sum(outgo),
            net: sum(income) - sum(outgo),
            cashIn,
            cashOut,
            deposited,
            cashNet: cashIn - cashOut - deposited,
            bankIn: sum(income.filter((r) => r.mode !== 'cash')) + deposited,
            bankOut: sum(outgo.filter((r) => r.mode !== 'cash')),
          },
        };
        const table: Table = {
          title: `Day book ${date}`,
          columns: [
            { key: 'type', label: 'Type', width: 10 },
            { key: 'ref', label: 'Number', width: 22 },
            { key: 'party', label: 'Student / payee', width: 26 },
            { key: 'detail', label: 'Details', width: 30 },
            { key: 'mode', label: 'Mode', width: 14 },
            { key: 'income', label: 'Received (Rs.)', money: true },
            { key: 'expense', label: 'Paid out (Rs.)', money: true },
          ],
          rows: [
            ...income.map((r) => ({
              type: 'Fee',
              ref: r.ref,
              party: r.party,
              detail: r.status === 'pending' ? 'Cheque awaiting clearance' : '',
              mode: FEE_MODE[r.mode] ?? r.mode,
              income: r.amount,
              expense: null,
            })),
            ...outgo.map((r) => ({
              type: 'Expense',
              ref: r.ref,
              party: r.party,
              detail: `${r.category}: ${r.description}`,
              mode: EXPENSE_MODE_LABEL[r.mode] ?? r.mode,
              income: null,
              expense: r.amount,
            })),
          ],
          totals: {
            type: 'Total',
            ref: '',
            party: '',
            detail: `Net ${data.totals.net >= 0 ? 'surplus' : 'deficit'}`,
            mode: '',
            income: data.totals.income,
            expense: data.totals.expense,
          },
        };
        return { data, table };
      },
      { readOnly: true },
    );
  }

  async dayBookPdf(access: TenantAccess, campusId: string, date: string) {
    const { data } = await this.dayBook(access, campusId, date);
    return renderDayBookPdf(data);
  }
}
