import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, newId, notFound } from '@school-erp/shared';
import { DEFAULT_EXPENSE_CATEGORIES, financialYearOf } from '@school-erp/validation';
import type { ClaimCreateInput, ExpenseCreateInput, ExpenseMode } from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { assertCampus } from '../academic/campus-check.js';
import { ensureFeeBooks, postJournals, reverseJournals } from '../fees/ledger.js';
import { FILE_STORAGE, safeFileName, sniffType } from '../storage/file-storage.js';
import type { FileStorage } from '../storage/file-storage.js';
import type { UploadedFile } from '../fees/pay-to-school.service.js';
import type { Table } from '../common/tabular.js';
import { campusToday, isStaffOf, yearOn } from '../staff/staff-common.js';

const ex = schema.expenses;
const cat = schema.expenseCategories;
const vd = schema.vendors;
export const MAX_BILL_BYTES = 5 * 1024 * 1024;
const unique = (e: unknown) =>
  String((e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code) ===
  '23505';
const mask = (n: string) => (n ? `••••${n.slice(-4)}` : '');

type Row = typeof ex.$inferSelect;

/**
 * Money the school spends: expenses entered by the office and claims from staff who paid out of
 * pocket. Above the campus limit an expense waits for someone else's approval; paying posts it to
 * the ledger (the category's expense account against cash or bank).
 */
@Injectable()
export class ExpensesService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    private readonly audit: AuditService,
  ) {}

  private manage(access: TenantAccess, campusId?: string) {
    if (!access.has('expenses.manage', campusId))
      throw new AppError('FORBIDDEN', 'Only the accounts office can do this');
  }

  /* -------------------------------------------- categories -------------------------------------------- */

  private async expenseAccount(tx: Transaction, tenantId: string, name: string) {
    const [{ next }] = (
      await tx.execute(sql`
        select coalesce(max(code::int), 6000) + 1 as next from ledger_accounts
        where code ~ '^[0-9]+$' and code::int between 6001 and 6999`)
    ).rows as [{ next: number }];
    if (next > 6999) throw new AppError('CONFLICT', 'No more expense account codes');
    const [row] = await tx
      .insert(schema.ledgerAccounts)
      .values({ tenantId, code: String(next), name: `${name} expenses`, type: 'expense' })
      .returning({ id: schema.ledgerAccounts.id });
    return row!.id;
  }

  categories(access: TenantAccess) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => ({
        items: await tx
          .select({
            id: cat.id,
            name: cat.name,
            description: cat.description,
            active: cat.active,
          })
          .from(cat)
          .orderBy(cat.name),
        canManage: access.has('expenses.manage'),
      }),
      { readOnly: true },
    );
  }

  createCategory(access: TenantAccess, input: { name: string; description: string }) {
    this.manage(access);
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const id = newId();
      try {
        await tx.insert(cat).values({
          id,
          tenantId: access.tenantId,
          ...input,
          accountId: await this.expenseAccount(tx, access.tenantId, input.name),
        });
      } catch (e) {
        if (unique(e)) throw new AppError('CONFLICT', `"${input.name}" is already a category`);
        throw e;
      }
      await this.audit.record(tx, access, {
        action: 'expenses.category_created',
        entity: 'expense_category',
        entityId: id,
        diff: input,
      });
      return { id };
    });
  }

  addDefaultCategories(access: TenantAccess) {
    this.manage(access);
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [{ n }] = (await tx.execute(sql`select count(*)::int as n from expense_categories`))
        .rows as [{ n: number }];
      if (n) throw new AppError('CONFLICT', 'Categories are already set up');
      for (const name of DEFAULT_EXPENSE_CATEGORIES) {
        await tx.insert(cat).values({
          tenantId: access.tenantId,
          name,
          accountId: await this.expenseAccount(tx, access.tenantId, name),
        });
      }
      await this.audit.record(tx, access, {
        action: 'expenses.categories_defaults_added',
        entity: 'tenant',
        entityId: access.tenantId,
        diff: { categories: DEFAULT_EXPENSE_CATEGORIES.length },
      });
      return { added: DEFAULT_EXPENSE_CATEGORIES.length };
    });
  }

  updateCategory(
    access: TenantAccess,
    id: string,
    input: { name?: string; description?: string; active?: boolean },
  ) {
    this.manage(access);
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [c] = await tx.select({ id: cat.id }).from(cat).where(eq(cat.id, id));
      if (!c) throw notFound('Category');
      try {
        await tx.update(cat).set(input).where(eq(cat.id, id));
      } catch (e) {
        if (unique(e)) throw new AppError('CONFLICT', `"${input.name}" is already a category`);
        throw e;
      }
      await this.audit.record(tx, access, {
        action: 'expenses.category_updated',
        entity: 'expense_category',
        entityId: id,
        diff: input,
      });
      return { id };
    });
  }

  /* ---------------------------------------------- vendors ---------------------------------------------- */

  vendors(access: TenantAccess) {
    this.manage(access);
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => ({
        items: (await tx.select().from(vd).orderBy(vd.name)).map((v) => ({
          ...v,
          accountNumber: mask(v.accountNumber),
        })),
      }),
      { readOnly: true },
    );
  }

  saveVendor(access: TenantAccess, id: string | null, input: Record<string, unknown>) {
    this.manage(access);
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const vid = id ?? newId();
      try {
        if (id) {
          const [v] = await tx.select({ id: vd.id }).from(vd).where(eq(vd.id, id));
          if (!v) throw notFound('Vendor');
          await tx.update(vd).set(input).where(eq(vd.id, id));
        } else {
          await tx
            .insert(vd)
            .values({ id: vid, tenantId: access.tenantId, ...(input as { name: string }) });
        }
      } catch (e) {
        if (unique(e)) throw new AppError('CONFLICT', 'There is already a vendor with this name');
        throw e;
      }
      const { accountNumber: _a, ...safe } = input;
      await this.audit.record(tx, access, {
        action: id ? 'expenses.vendor_updated' : 'expenses.vendor_created',
        entity: 'vendor',
        entityId: vid,
        diff: {
          ...safe,
          ...(input.accountNumber !== undefined ? { accountNumber: 'changed' } : {}),
        },
      });
      return { id: vid };
    });
  }

  /* --------------------------------------------- settings --------------------------------------------- */

  private async limitOf(tx: Transaction, campusId: string) {
    const [s] = await tx
      .select({ v: schema.expenseSettings.approvalAbove })
      .from(schema.expenseSettings)
      .where(eq(schema.expenseSettings.campusId, campusId));
    return s?.v ?? 0;
  }

  settings(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, 'expenses.manage');
        return { approvalAbove: await this.limitOf(tx, campusId) };
      },
      { readOnly: true },
    );
  }

  putSettings(access: TenantAccess, campusId: string, approvalAbove: number) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      // Raising the limit lets more spending go unreviewed, so it needs approval rights too.
      await assertCampus(tx, access, campusId, 'expenses.approve');
      await assertCampus(tx, access, campusId, 'expenses.manage');
      const st = schema.expenseSettings;
      const before = await this.limitOf(tx, campusId);
      await tx
        .insert(st)
        .values({ tenantId: access.tenantId, campusId, approvalAbove, updatedBy: access.userId })
        .onConflictDoUpdate({
          target: [st.tenantId, st.campusId],
          set: { approvalAbove, updatedBy: access.userId, updatedAt: new Date() },
        });
      await this.audit.record(tx, access, {
        action: 'expenses.settings_updated',
        entity: 'campus',
        entityId: campusId,
        campusId,
        diff: { approvalAbove: { from: before, to: approvalAbove } },
      });
      return { approvalAbove };
    });
  }

  /* --------------------------------------------- expenses --------------------------------------------- */

  private async nextNumber(tx: Transaction, tenantId: string, key: string, prefix: string) {
    const [{ n }] = (
      await tx.execute(sql`
        insert into number_counters (tenant_id, counter_key, last_value) values (${tenantId}, ${key}, 1)
        on conflict (tenant_id, counter_key) do update set last_value = number_counters.last_value + 1
        returning last_value as n`)
    ).rows as [{ n: number }];
    return `${prefix}${String(n).padStart(4, '0')}`;
  }

  private async checkRefs(tx: Transaction, categoryId: string, vendorId: string | null) {
    const [c] = await tx.select({ active: cat.active }).from(cat).where(eq(cat.id, categoryId));
    if (!c?.active) throw notFound('Category');
    if (vendorId) {
      const [v] = await tx.select({ active: vd.active }).from(vd).where(eq(vd.id, vendorId));
      if (!v?.active) throw notFound('Vendor');
    }
  }

  create(access: TenantAccess, input: ExpenseCreateInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, 'expenses.manage');
      await this.checkRefs(tx, input.categoryId, input.vendorId);
      const today = await campusToday(tx, input.campusId);
      if (input.spentOn > today)
        throw new AppError('VALIDATION_FAILED', 'The date is in the future', {
          fields: { spentOn: 'In the future' },
        });
      const needsApproval = input.amount > (await this.limitOf(tx, input.campusId));
      if (needsApproval && input.paid) {
        throw new AppError(
          'CONFLICT',
          'This is above the approval limit. Save it for approval, then pay it once approved.',
        );
      }
      const fy = financialYearOf(input.spentOn);
      const id = newId();
      const number = await this.nextNumber(tx, access.tenantId, `expense:${fy}`, `EXP/${fy}/`);
      await tx.insert(ex).values({
        id,
        tenantId: access.tenantId,
        campusId: input.campusId,
        kind: 'expense',
        number,
        spentOn: input.spentOn,
        categoryId: input.categoryId,
        vendorId: input.vendorId,
        amount: input.amount,
        description: input.description,
        status: needsApproval ? 'pending' : 'approved',
        createdBy: access.userId,
        ...(needsApproval ? {} : { decidedAt: new Date(), note: 'Within the approval limit' }),
      });
      await this.audit.record(tx, access, {
        action: 'expenses.created',
        entity: 'expense',
        entityId: id,
        campusId: input.campusId,
        diff: { number, amount: input.amount, needsApproval },
      });
      if (input.paid) await this.payInTx(tx, access, id, { ...input.paid, paidOn: input.spentOn });
      return { id, number, status: input.paid ? 'paid' : needsApproval ? 'pending' : 'approved' };
    });
  }

  claim(access: TenantAccess, input: ClaimCreateInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      if (!(await isStaffOf(tx, access.membershipId, input.campusId))) throw notFound('Campus');
      await this.checkRefs(tx, input.categoryId, null);
      if (input.spentOn > (await campusToday(tx, input.campusId)))
        throw new AppError('VALIDATION_FAILED', 'The date is in the future', {
          fields: { spentOn: 'In the future' },
        });
      const ym = input.spentOn.slice(0, 7).replace('-', '');
      const id = newId();
      const number = await this.nextNumber(tx, access.tenantId, `claim:${ym}`, `RMB-${ym}-`);
      await tx.insert(ex).values({
        id,
        tenantId: access.tenantId,
        campusId: input.campusId,
        kind: 'claim',
        number,
        spentOn: input.spentOn,
        categoryId: input.categoryId,
        claimantId: access.membershipId,
        amount: input.amount,
        description: input.description,
        status: 'pending',
        createdBy: access.userId,
      });
      await this.audit.record(tx, access, {
        action: 'expenses.claim_submitted',
        entity: 'expense',
        entityId: id,
        campusId: input.campusId,
        diff: { number, amount: input.amount },
      });
      return { id, number };
    });
  }

  private async row(tx: Transaction, id: string): Promise<Row> {
    const [r] = await tx.select().from(ex).where(eq(ex.id, id));
    if (!r) throw notFound('Expense');
    return r;
  }

  private canSee(access: TenantAccess, r: Row) {
    return (
      access.has('expenses.manage', r.campusId) ||
      access.has('expenses.approve', r.campusId) ||
      r.claimantId === access.membershipId
    );
  }

  update(access: TenantAccess, id: string, input: Record<string, unknown>) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const r = await this.row(tx, id);
      if (!this.canSee(access, r)) throw notFound('Expense');
      const own = r.kind === 'claim' && r.claimantId === access.membershipId;
      if (!access.has('expenses.manage', r.campusId) && !own)
        throw new AppError('FORBIDDEN', 'Only the accounts office can change expenses');
      // Changing an approved expense sends it back for approval when it needs one.
      if (
        r.status !== 'pending' &&
        !(r.status === 'approved' && access.has('expenses.manage', r.campusId))
      )
        throw new AppError('CONFLICT', 'Only expenses not yet paid can be changed');
      if (input.categoryId || input.vendorId)
        await this.checkRefs(
          tx,
          (input.categoryId as string) ?? r.categoryId,
          (input.vendorId as string | null | undefined) ?? null,
        );
      const amount = (input.amount as number | undefined) ?? r.amount;
      const needs = r.kind === 'claim' || amount > (await this.limitOf(tx, r.campusId));
      if (r.status === 'approved' && needs && amount !== r.amount) {
        throw new AppError(
          'CONFLICT',
          'The new amount needs approval again: cancel this one and enter it afresh',
        );
      }
      await tx.update(ex).set(input).where(eq(ex.id, id));
      await this.audit.record(tx, access, {
        action: 'expenses.updated',
        entity: 'expense',
        entityId: id,
        campusId: r.campusId,
        diff: input,
      });
      return { id };
    });
  }

  decide(access: TenantAccess, id: string, decision: 'approved' | 'rejected', note: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const r = await this.row(tx, id);
      if (!access.has('expenses.approve', r.campusId)) throw notFound('Expense');
      if (r.createdBy === access.userId || r.claimantId === access.membershipId) {
        throw new AppError('FORBIDDEN', 'Someone else must approve what you entered');
      }
      if (r.status !== 'pending') throw new AppError('CONFLICT', 'This was already decided');
      await tx
        .update(ex)
        .set({ status: decision, decidedBy: access.userId, decidedAt: new Date(), note })
        .where(eq(ex.id, id));
      await this.audit.record(tx, access, {
        action: `expenses.${decision}`,
        entity: 'expense',
        entityId: id,
        campusId: r.campusId,
        diff: { number: r.number, note },
      });
      return { id, status: decision };
    });
  }

  private async payInTx(
    tx: Transaction,
    access: TenantAccess,
    id: string,
    pay: { mode: ExpenseMode; reference: string; paidOn: string },
  ) {
    const r = await this.row(tx, id);
    if (!access.has('expenses.manage', r.campusId)) throw notFound('Expense');
    if (r.status !== 'approved')
      throw new AppError(
        'CONFLICT',
        r.status === 'pending' ? 'Waiting for approval' : 'Not payable',
      );
    if (pay.paidOn > (await campusToday(tx, r.campusId)))
      throw new AppError('VALIDATION_FAILED', 'The payment date is in the future', {
        fields: { paidOn: 'In the future' },
      });
    const books = await ensureFeeBooks(tx, access.tenantId);
    const [c] = await tx
      .select({ accountId: cat.accountId })
      .from(cat)
      .where(eq(cat.id, r.categoryId));
    const [journalId] = await postJournals(
      tx,
      { tenantId: access.tenantId, userId: access.userId },
      [
        {
          campusId: r.campusId,
          postedOn: pay.paidOn,
          sourceType: r.kind === 'claim' ? 'expense_claim' : 'expense',
          sourceId: r.id,
          memo: `${r.number}: ${r.description}`.slice(0, 200),
          entries: [
            { accountId: c!.accountId, debit: r.amount },
            {
              accountId: pay.mode === 'cash' ? books.accounts.cash : books.accounts.bank,
              credit: r.amount,
            },
          ],
        },
      ],
    );
    await tx
      .update(ex)
      .set({
        status: 'paid',
        mode: pay.mode,
        reference: pay.reference,
        paidOn: pay.paidOn,
        paidBy: access.userId,
        journalId,
      })
      .where(eq(ex.id, id));
    await this.audit.record(tx, access, {
      action: 'expenses.paid',
      entity: 'expense',
      entityId: id,
      campusId: r.campusId,
      diff: { number: r.number, mode: pay.mode, amount: r.amount },
    });
    return { id, status: 'paid' as const };
  }

  pay(
    access: TenantAccess,
    id: string,
    pay: { mode: ExpenseMode; reference: string; paidOn: string },
  ) {
    return withTenant(this.handle.db, access.ctx, (tx) => this.payInTx(tx, access, id, pay));
  }

  cancel(access: TenantAccess, id: string, note: string) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const r = await this.row(tx, id);
      if (!this.canSee(access, r)) throw notFound('Expense');
      const manager = access.has('expenses.manage', r.campusId);
      const ownPendingClaim =
        r.kind === 'claim' && r.claimantId === access.membershipId && r.status === 'pending';
      if (!manager && !ownPendingClaim)
        throw new AppError('FORBIDDEN', 'Only the accounts office can cancel this');
      if (r.status === 'cancelled' || r.status === 'rejected')
        throw new AppError('CONFLICT', 'This is already closed');
      if (r.status === 'paid') {
        await reverseJournals(
          tx,
          { tenantId: access.tenantId, userId: access.userId },
          [r.journalId!],
          await campusToday(tx, r.campusId),
          `Cancelled ${r.number}: ${note}`.slice(0, 200),
        );
      }
      await tx
        .update(ex)
        .set({ status: 'cancelled', decidedBy: access.userId, decidedAt: new Date(), note })
        .where(eq(ex.id, id));
      await this.audit.record(tx, access, {
        action: 'expenses.cancelled',
        entity: 'expense',
        entityId: id,
        campusId: r.campusId,
        diff: { number: r.number, was: r.status, note },
      });
      return { id, status: 'cancelled' };
    });
  }

  /* ------------------------------------------------ bills ------------------------------------------------ */

  async attachBill(access: TenantAccess, id: string, file: UploadedFile | undefined) {
    if (!file?.buffer?.length)
      throw new AppError('VALIDATION_FAILED', 'Choose a file', { fields: { file: 'Required' } });
    if (file.buffer.length > MAX_BILL_BYTES)
      throw new AppError('VALIDATION_FAILED', 'The bill must be 5 MB or smaller', {
        fields: { file: 'Too large' },
      });
    const type = sniffType(file.buffer);
    if (type !== 'application/pdf' && type !== 'image/jpeg' && type !== 'image/png')
      throw new AppError('VALIDATION_FAILED', 'Use a PDF, JPEG or PNG', {
        fields: { file: 'Type' },
      });
    const r = await withTenant(this.handle.db, access.ctx, (tx) => this.row(tx, id), {
      readOnly: true,
    });
    const own = r.kind === 'claim' && r.claimantId === access.membershipId;
    if (!access.has('expenses.manage', r.campusId) && !own) throw notFound('Expense');
    const key = `t/${access.tenantId}/d/${newId()}/${safeFileName(file.originalname, type)}`;
    await this.storage.put(key, file.buffer, type);
    const old = await withTenant(this.handle.db, access.ctx, async (tx) => {
      const cur = await this.row(tx, id);
      await tx
        .update(ex)
        .set({ billKey: key, billType: type, billName: safeFileName(file.originalname, type) })
        .where(eq(ex.id, id));
      await this.audit.record(tx, access, {
        action: 'expenses.bill_attached',
        entity: 'expense',
        entityId: id,
        campusId: cur.campusId,
        diff: { number: cur.number },
      });
      return cur.billKey;
    });
    if (old) await this.storage.delete(old).catch(() => undefined);
    return { attached: true };
  }

  billLink(access: TenantAccess, id: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const r = await this.row(tx, id);
        if (!this.canSee(access, r) || !r.billKey) throw notFound('Bill');
        return { url: await this.storage.signedDownloadUrl(r.billKey, 300) };
      },
      { readOnly: true },
    );
  }

  /* ------------------------------------------------- lists ------------------------------------------------- */

  list(
    access: TenantAccess,
    q: {
      campusId: string;
      kind: 'expense' | 'claim' | 'all';
      status: string;
      categoryId?: string;
      vendorId?: string;
      from?: string;
      to?: string;
      mine: boolean;
      page: number;
    },
  ) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const office =
          access.has('expenses.manage', q.campusId) || access.has('expenses.approve', q.campusId);
        if (!office && !(await isStaffOf(tx, access.membershipId, q.campusId)))
          throw notFound('Campus');
        const onlyMine = q.mine || !office;
        const limit = 50;
        const rows = (
          await tx.execute(sql`
            select e.id, e.kind, e.number, e.spent_on::text as "spentOn", e.amount, e.description, e.status,
              e.mode, e.paid_on::text as "paidOn", e.note, e.bill_key is not null as "hasBill",
              c.name as category, v.name as vendor, cu.full_name as "createdByName",
              e.created_by = ${access.userId} as "createdByMe",
              (select u.full_name from tenant_memberships m join users u on u.id = m.user_id
                 where m.tenant_id = e.tenant_id and m.id = e.claimant_id) as claimant,
              e.claimant_id = ${access.membershipId} as "isMyClaim"
            from expenses e
            join expense_categories c on c.tenant_id = e.tenant_id and c.id = e.category_id
            left join vendors v on v.tenant_id = e.tenant_id and v.id = e.vendor_id
            left join users cu on cu.id = e.created_by
            where e.campus_id = ${q.campusId}
              ${onlyMine ? sql`and e.claimant_id = ${access.membershipId}` : sql``}
              ${q.kind === 'all' ? sql`` : sql`and e.kind = ${q.kind}`}
              ${
                q.status === 'all'
                  ? sql``
                  : q.status === 'open'
                    ? sql`and e.status in ('pending', 'approved')`
                    : sql`and e.status = ${q.status}`
              }
              ${q.categoryId ? sql`and e.category_id = ${q.categoryId}` : sql``}
              ${q.vendorId ? sql`and e.vendor_id = ${q.vendorId}` : sql``}
              ${q.from ? sql`and e.spent_on >= ${q.from}` : sql``}
              ${q.to ? sql`and e.spent_on <= ${q.to}` : sql``}
            order by (e.status = 'pending') desc, e.spent_on desc, e.created_at desc
            limit ${limit + 1} offset ${(q.page - 1) * limit}`)
        ).rows as Array<Record<string, unknown>>;
        const [totals] = office
          ? ((
              await tx.execute(sql`
                select
                  coalesce(sum(amount) filter (where status = 'pending'), 0)::bigint as pending,
                  count(*) filter (where status = 'pending')::int as "pendingCount",
                  coalesce(sum(amount) filter (where status = 'approved'), 0)::bigint as unpaid,
                  coalesce(sum(amount) filter (where status = 'paid'
                    and date_trunc('month', paid_on) = date_trunc('month', ${await campusToday(tx, q.campusId)}::date)), 0)::bigint as "paidThisMonth"
                from expenses where campus_id = ${q.campusId}`)
            ).rows as Array<Record<string, string>>)
          : [null];
        return {
          items: rows.slice(0, limit).map((r) => ({ ...r, amount: Number(r.amount) })),
          more: rows.length > limit,
          totals: totals
            ? {
                pending: Number(totals.pending),
                pendingCount: Number(totals.pendingCount),
                unpaid: Number(totals.unpaid),
                paidThisMonth: Number(totals.paidThisMonth),
              }
            : null,
          canManage: access.has('expenses.manage', q.campusId),
          canApprove: access.has('expenses.approve', q.campusId),
          approvalAbove: await this.limitOf(tx, q.campusId),
        };
      },
      { readOnly: true },
    );
  }

  /* ------------------------------------------------ budgets ------------------------------------------------ */

  setBudget(
    access: TenantAccess,
    input: {
      campusId: string;
      categoryId: string;
      academicYearId: string;
      month: string | null;
      amount: number;
    },
  ) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, 'expenses.manage');
      const [y] = await tx
        .select({
          campusId: schema.academicYears.campusId,
          startsOn: schema.academicYears.startsOn,
          endsOn: schema.academicYears.endsOn,
        })
        .from(schema.academicYears)
        .where(eq(schema.academicYears.id, input.academicYearId));
      if (!y || y.campusId !== input.campusId) throw notFound('Academic year');
      if (input.month && (`${input.month}-01` > y.endsOn || `${input.month}-31` < y.startsOn))
        throw new AppError('VALIDATION_FAILED', 'That month is outside the year', {
          fields: { month: 'Outside' },
        });
      await this.checkRefs(tx, input.categoryId, null);
      const b = schema.expenseBudgets;
      if (input.amount === 0) {
        await tx.execute(sql`
          delete from expense_budgets where campus_id = ${input.campusId} and category_id = ${input.categoryId}
            and academic_year_id = ${input.academicYearId} and month is not distinct from ${input.month}`);
      } else {
        await tx
          .insert(b)
          .values({ tenantId: access.tenantId, ...input, updatedBy: access.userId })
          .onConflictDoUpdate({
            target: [b.tenantId, b.campusId, b.categoryId, b.academicYearId, b.month],
            set: { amount: input.amount, updatedBy: access.userId, updatedAt: new Date() },
          });
      }
      await this.audit.record(tx, access, {
        action: 'expenses.budget_set',
        entity: 'expense_category',
        entityId: input.categoryId,
        campusId: input.campusId,
        diff: { month: input.month, amount: input.amount },
      });
      return { saved: true };
    });
  }

  /** Spending by category, vendor, mode and month between two dates, with the year's budgets. */
  report(access: TenantAccess, campusId: string, from: string, to: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        if (!access.has('expenses.manage', campusId) && !access.has('expenses.approve', campusId))
          throw notFound('Campus');
        await assertCampus(
          tx,
          access,
          campusId,
          access.has('expenses.manage', campusId) ? 'expenses.manage' : 'expenses.approve',
        );
        const paid = sql`e.campus_id = ${campusId} and e.status = 'paid' and e.paid_on between ${from} and ${to}`;
        const q = async (by: ReturnType<typeof sql>, label: ReturnType<typeof sql>) =>
          (
            (
              await tx.execute(sql`
                select ${label} as label, count(*)::int as count, sum(e.amount)::bigint as amount
                from expenses e
                join expense_categories c on c.tenant_id = e.tenant_id and c.id = e.category_id
                left join vendors v on v.tenant_id = e.tenant_id and v.id = e.vendor_id
                where ${paid} group by ${by} order by amount desc`)
            ).rows as Array<{ label: string | null; count: number; amount: string }>
          ).map((r) => ({
            label: r.label ?? 'No vendor',
            count: r.count,
            amount: Number(r.amount),
          }));
        const byCategory = await q(sql`c.name`, sql`c.name`);
        const byVendor = await q(sql`v.name`, sql`v.name`);
        const byMode = await q(sql`e.mode`, sql`e.mode`);
        const byMonth = (
          await q(sql`to_char(e.paid_on, 'YYYY-MM')`, sql`to_char(e.paid_on, 'YYYY-MM')`)
        ).sort((a, b) => a.label.localeCompare(b.label));
        const year = await yearOn(tx, campusId, from).catch(() => null);
        const budgets = year
          ? (
              (
                await tx.execute(sql`
                  select c.name as category, b.amount as budget,
                    coalesce((select sum(e.amount) from expenses e where e.category_id = c.id and e.campus_id = ${campusId}
                       and e.status = 'paid' and e.paid_on between ${year.startsOn} and ${year.endsOn}), 0)::bigint as spent
                  from expense_budgets b join expense_categories c on c.tenant_id = b.tenant_id and c.id = b.category_id
                  where b.campus_id = ${campusId} and b.academic_year_id = ${year.id} and b.month is null
                  order by c.name`)
              ).rows as Array<{ category: string; budget: string; spent: string }>
            ).map((r) => ({
              category: r.category,
              budget: Number(r.budget),
              spent: Number(r.spent),
            }))
          : [];
        const total = byCategory.reduce((n, r) => n + r.amount, 0);
        const table: Table = {
          title: 'Expenses by category',
          columns: [
            { key: 'label', label: 'Category' },
            { key: 'count', label: 'Entries', width: 10 },
            { key: 'amount', label: 'Amount (Rs.)', money: true },
          ],
          rows: byCategory,
          totals: {
            label: 'Total',
            count: byCategory.reduce((n, r) => n + r.count, 0),
            amount: total,
          },
        };
        return {
          data: { from, to, total, byCategory, byVendor, byMode, byMonth, year, budgets },
          table,
        };
      },
      { readOnly: true },
    );
  }
}
