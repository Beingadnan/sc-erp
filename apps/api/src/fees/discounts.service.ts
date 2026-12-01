import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, notFound } from '@school-erp/shared';
import { discountFor } from '@school-erp/validation';
import type { DiscountRuleInput } from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import type { Actor, TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { todayIn } from '../attendance/attendance.service.js';
import { ensureFeeBooks, newIds, postJournals } from './ledger.js';

const rules = schema.feeDiscountRules;
const adj = schema.feeAdjustments;

export interface DiscountQuote {
  ruleId: string;
  ruleName: string;
  percentBp: number;
  installments: number;
  base: number;
  discount: number;
  lines: Array<{ lineId: string; invoiceId: string; amount: number }>;
}

/** Splits `total` over `parts` in proportion to their amounts; the remainder goes to the largest. */
export const splitProportionally = (total: number, parts: number[]): number[] => {
  const sum = parts.reduce((n, p) => n + p, 0);
  if (!sum || total <= 0) return parts.map(() => 0);
  const out = parts.map((p) => Math.floor((total * p) / sum));
  let rest = total - out.reduce((n, p) => n + p, 0);
  const order = parts.map((p, i) => [p, i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) out[order[k]![1]]! += 1;
  return out;
};

/**
 * "Pay N instalments together, get P% off". An instalment counts when it is not yet due and
 * none of its fee lines has been paid or reduced. The discount is posted as approved
 * `discount` adjustments (Concessions and waivers ← Fees receivable), like a waiver.
 */
@Injectable()
export class DiscountsService {
  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    private readonly audit: AuditService,
  ) {}

  private async assertCampus(
    tx: Transaction,
    access: TenantAccess,
    campusId: string,
    need: string,
  ) {
    if (!access.has(need, campusId)) {
      throw new AppError('FORBIDDEN', 'You cannot manage fee rules for this campus');
    }
    // Grants may be school-wide; the campus itself must be this school's (RLS).
    const [c] = await tx
      .select({ id: schema.campuses.id })
      .from(schema.campuses)
      .where(eq(schema.campuses.id, campusId));
    if (!c) throw notFound('Campus');
  }

  list(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        if (!['fees.view', 'fees.configure', 'fees.collect'].some((p) => access.has(p, campusId)))
          throw notFound('Campus');
        const [c] = await tx
          .select({ id: schema.campuses.id })
          .from(schema.campuses)
          .where(eq(schema.campuses.id, campusId));
        if (!c) throw notFound('Campus');
        const rows = (
          await tx.execute(sql`
            select r.id, r.name, r.min_installments as "minInstallments", r.percent_bp as "percentBp",
              r.max_discount as "maxDiscount", r.fee_head_id as "feeHeadId", h.name as "feeHeadName",
              r.active, r.updated_at as "updatedAt"
            from fee_discount_rules r
            left join fee_heads h on h.tenant_id = r.tenant_id and h.id = r.fee_head_id
            where r.campus_id = ${campusId}
            order by r.active desc, r.min_installments, r.created_at`)
        ).rows as Array<Record<string, unknown>>;
        return rows.map((r) => ({
          ...r,
          maxDiscount: r.maxDiscount === null ? null : Number(r.maxDiscount),
        }));
      },
      { readOnly: true },
    );
  }

  private async checkHead(tx: Transaction, headId: string | null) {
    if (!headId) return;
    const [h] = await tx
      .select({ id: schema.feeHeads.id, category: schema.feeHeads.category })
      .from(schema.feeHeads)
      .where(eq(schema.feeHeads.id, headId));
    if (!h) throw notFound('Fee head');
    if (h.category === 'late_fee')
      throw new AppError('VALIDATION_FAILED', 'Late fees cannot be discounted', {
        fields: { feeHeadId: 'Choose another fee head' },
      });
  }

  create(access: TenantAccess, input: DiscountRuleInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await this.assertCampus(tx, access, input.campusId, 'fees.configure');
      await this.checkHead(tx, input.feeHeadId);
      const [row] = await tx
        .insert(rules)
        .values({ ...input, tenantId: access.tenantId, createdBy: access.userId })
        .returning({ id: rules.id });
      await this.audit.record(tx, access, {
        action: 'fees.discount_rule_created',
        entity: 'fee_discount_rule',
        entityId: row!.id,
        campusId: input.campusId,
        diff: input,
      });
      return { id: row!.id };
    });
  }

  update(access: TenantAccess, id: string, input: Omit<DiscountRuleInput, 'campusId'>) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      const [r] = await tx.select().from(rules).where(eq(rules.id, id));
      if (!r) throw notFound('Discount rule');
      await this.assertCampus(tx, access, r.campusId, 'fees.configure');
      await this.checkHead(tx, input.feeHeadId);
      await tx
        .update(rules)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(rules.id, id));
      await this.audit.record(tx, access, {
        action: 'fees.discount_rule_updated',
        entity: 'fee_discount_rule',
        entityId: id,
        campusId: r.campusId,
        diff: input,
      });
      return { id };
    });
  }

  /** The best active rule for paying everything due now (null when none applies). */
  async quoteInTx(
    tx: Transaction,
    studentId: string,
    campusId: string,
    onlyRuleId?: string,
  ): Promise<DiscountQuote | null> {
    const active = await tx
      .select()
      .from(rules)
      .where(and(eq(rules.campusId, campusId), eq(rules.active, true)))
      .orderBy(asc(rules.createdAt));
    const candidates = active.filter((r) => !onlyRuleId || r.id === onlyRuleId);
    if (!candidates.length) return null;
    const [c] = await tx
      .select({ timezone: schema.campuses.timezone })
      .from(schema.campuses)
      .where(eq(schema.campuses.id, campusId));
    const today = todayIn(c?.timezone ?? 'Asia/Kolkata');
    const lines = (
      await tx.execute(sql`
        select l.id as "lineId", v.id as "invoiceId", l.fee_head_id as "headId", l.kind,
          l.amount::bigint as amount, app.line_taken(l.tenant_id, l.id, null)::bigint as taken
        from fee_invoice_lines l
        join fee_invoices v on v.tenant_id = l.tenant_id and v.id = l.invoice_id
        where v.student_id = ${studentId} and v.campus_id = ${campusId} and v.status = 'active'
          and v.due_on > ${today}`)
    ).rows as Array<{
      lineId: string;
      invoiceId: string;
      headId: string;
      kind: string;
      amount: string;
      taken: string;
    }>;
    let best: DiscountQuote | null = null;
    for (const r of candidates) {
      const byInvoice = new Map<string, typeof lines>();
      for (const l of lines) {
        if (l.kind !== 'fee') continue;
        if (r.feeHeadId && l.headId !== r.feeHeadId) continue;
        byInvoice.set(l.invoiceId, [...(byInvoice.get(l.invoiceId) ?? []), l]);
      }
      // Whole instalments only: nothing on any counted line may be paid or reduced yet.
      const eligible = [...byInvoice.values()].filter((ls) =>
        ls.every((l) => Number(l.taken) === 0),
      );
      const installments = eligible.map((ls) => ({
        amount: ls.reduce((n, l) => n + Number(l.amount), 0),
      }));
      const discount = discountFor(
        {
          percentBp: r.percentBp,
          maxDiscount: r.maxDiscount ?? null,
          minInstallments: r.minInstallments,
        },
        installments,
      );
      if (discount > 0 && (!best || discount > best.discount)) {
        best = {
          ruleId: r.id,
          ruleName: r.name,
          percentBp: r.percentBp,
          installments: installments.length,
          base: installments.reduce((n, i) => n + i.amount, 0),
          discount,
          lines: eligible
            .flat()
            .map((l) => ({ lineId: l.lineId, invoiceId: l.invoiceId, amount: Number(l.amount) })),
        };
      }
    }
    return best;
  }

  /** Posts the discount of `ruleId` now. Returns what was taken (0 when it no longer applies). */
  async applyInTx(
    tx: Transaction,
    actor: Actor,
    studentId: string,
    campusId: string,
    ruleId: string,
  ): Promise<number> {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`pay:${studentId}`}, 0))`);
    const q = await this.quoteInTx(tx, studentId, campusId, ruleId);
    if (!q) return 0;
    const parts = splitProportionally(
      q.discount,
      q.lines.map((l) => l.amount),
    );
    const ids = await newIds(tx, q.lines.length);
    const books = await ensureFeeBooks(tx, actor.tenantId);
    const posted = q.lines
      .map((l, i) => ({ l, amount: parts[i]!, id: ids[i]! }))
      .filter((p) => p.amount > 0);
    const [c] = await tx
      .select({ timezone: schema.campuses.timezone })
      .from(schema.campuses)
      .where(eq(schema.campuses.id, campusId));
    const today = todayIn(c?.timezone ?? 'Asia/Kolkata');
    const journals = await postJournals(
      tx,
      { tenantId: actor.tenantId, userId: actor.userId },
      posted.map((p) => ({
        campusId,
        postedOn: today,
        sourceType: 'adjustment',
        sourceId: p.id,
        memo: `Advance payment discount: ${q.ruleName}`,
        entries: [
          { accountId: books.accounts.concessions, debit: p.amount },
          { accountId: books.accounts.receivable, studentId, credit: p.amount },
        ],
      })),
    );
    await tx.insert(adj).values(
      posted.map((p, i) => ({
        id: p.id,
        tenantId: actor.tenantId,
        invoiceId: p.l.invoiceId,
        lineId: p.l.lineId,
        kind: 'discount',
        amount: p.amount,
        reason: `Advance payment discount: ${q.ruleName}`,
        status: 'approved',
        requestedBy: actor.userId,
        decidedBy: actor.userId,
        decidedAt: new Date(),
        decisionNote: `${q.installments} instalments paid together`,
        journalId: journals[i]!,
      })),
    );
    await this.audit.record(tx, actor, {
      action: 'fees.discount_applied',
      entity: 'student',
      entityId: studentId,
      campusId,
      diff: { rule: q.ruleName, installments: q.installments, discount: q.discount },
    });
    return q.discount;
  }

  /** For the counter: what the student would save by paying all upcoming instalments now. */
  quote(access: TenantAccess, studentId: string, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        if (!access.has('fees.collect', campusId)) throw notFound('Student');
        const q = await this.quoteInTx(tx, studentId, campusId);
        return { quote: q && { ...q, lines: q.lines.length } };
      },
      { readOnly: true },
    );
  }
}
