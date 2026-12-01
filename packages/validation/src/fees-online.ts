import { z } from 'zod';
import { isoDateSchema } from './academic.js';

/* ------------------------------------------------------------------------------------
 * Phase 14 — online payments, settlements, advance-payment discounts, defaulters.
 * Amounts are whole paise.
 * ---------------------------------------------------------------------------------- */

const paise = z.number().int().min(0).max(10_000_000_000);

export const GATEWAY_PROVIDER_OPTIONS = ['razorpay', 'mock'] as const;

/** Razorpay key ids look like rzp_test_XXXX or rzp_live_XXXX. */
export const RAZORPAY_KEY_ID = /^rzp_(test|live)_[A-Za-z0-9]{8,32}$/;

export const gatewaySettingsSchema = z
  .object({
    campusId: z.uuid(),
    provider: z.enum(GATEWAY_PROVIDER_OPTIONS),
    keyId: z.string().trim().max(64).default(''),
    /** Blank keeps the saved secret. */
    keySecret: z.string().trim().max(128).default(''),
    webhookSecret: z.string().trim().max(128).default(''),
    enabled: z.boolean(),
  })
  .refine((v) => v.provider !== 'razorpay' || RAZORPAY_KEY_ID.test(v.keyId), {
    message: 'Enter the Key Id from the Razorpay dashboard (rzp_test_… or rzp_live_…)',
    path: ['keyId'],
  });
export type GatewaySettingsInput = z.infer<typeof gatewaySettingsSchema>;

export const gatewayQuerySchema = z.object({ campusId: z.uuid() });

/** What the parent chose on the payment page. */
export const onlineOrderSchema = z.object({
  /** `link`: the amount on the link. `all`: everything due, with any advance-payment discount. */
  option: z.enum(['link', 'all']).default('link'),
});
export type OnlineOrderInput = z.infer<typeof onlineOrderSchema>;

/** Sent back by the checkout window after a successful payment. */
export const onlineVerifySchema = z.object({
  orderId: z.uuid(),
  providerOrderId: z.string().trim().min(6).max(64),
  providerPaymentId: z.string().trim().min(6).max(64),
  signature: z.string().trim().min(16).max(256),
});
export type OnlineVerifyInput = z.infer<typeof onlineVerifySchema>;

export const settlementSchema = z
  .object({
    campusId: z.uuid(),
    settledOn: isoDateSchema,
    gross: paise.min(1),
    charges: paise,
    reference: z.string().trim().min(3).max(80),
    note: z.string().trim().max(300).default(''),
  })
  .refine((v) => v.charges < v.gross, {
    message: 'Charges must be less than the amount settled',
    path: ['charges'],
  });
export type SettlementInput = z.infer<typeof settlementSchema>;

export const discountRuleSchema = z.object({
  campusId: z.uuid(),
  name: z.string().trim().min(3).max(80),
  minInstallments: z.number().int().min(2).max(24),
  /** Basis points: 500 = 5%. At most 50%. */
  percentBp: z.number().int().min(1).max(5000),
  maxDiscount: paise.min(1).nullable().default(null),
  feeHeadId: z.uuid().nullable().default(null),
  active: z.boolean().default(true),
});
export type DiscountRuleInput = z.infer<typeof discountRuleSchema>;
export const discountRuleUpdateSchema = discountRuleSchema.omit({ campusId: true });

export const discountQuoteQuerySchema = z.object({ campusId: z.uuid() });

export const defaultersQuerySchema = z.object({
  campusId: z.uuid(),
  sectionId: z.uuid().optional(),
  minAmount: paise.optional(),
  minDaysOverdue: z.coerce.number().int().min(0).max(3650).optional(),
  format: z.enum(['json', 'csv', 'xlsx']).default('json'),
});
export type DefaultersQuery = z.infer<typeof defaultersQuerySchema>;

export const defaulterReminderSchema = z.object({
  campusId: z.uuid(),
  studentIds: z.array(z.uuid()).min(1).max(1000),
});
export type DefaulterReminderInput = z.infer<typeof defaulterReminderSchema>;

/**
 * The advance-payment discount on a set of instalments: P% of their fee amount (late fees
 * excluded), capped. `eligible` are the instalments the rule counts.
 */
export const discountFor = (
  rule: { percentBp: number; maxDiscount: number | null; minInstallments: number },
  installments: Array<{ amount: number }>,
): number => {
  if (installments.length < rule.minInstallments) return 0;
  const base = installments.reduce((n, i) => n + i.amount, 0);
  const raw = Math.floor((base * rule.percentBp) / 10_000);
  return rule.maxDiscount === null ? raw : Math.min(raw, rule.maxDiscount);
};
