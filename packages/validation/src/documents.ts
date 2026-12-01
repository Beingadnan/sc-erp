import { z } from 'zod';

/* ------------------------------------------ theme ------------------------------------------ */

export const documentThemeSchema = z.object({
  accent: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^#[0-9a-f]{6}$/, 'Pick a colour'),
  /** e.g. "Affiliated to CBSE, New Delhi. Affiliation No. 1730123" */
  headerLine: z.string().trim().max(120).default(''),
  footerText: z.string().trim().max(160).default(''),
  principalName: z.string().trim().max(80).default(''),
});
export type DocumentThemeInput = z.infer<typeof documentThemeSchema>;

export const THEME_IMAGES = ['logo', 'signature'] as const;
export type ThemeImage = (typeof THEME_IMAGES)[number];

/* --------------------------------------- certificates --------------------------------------- */

export const CERTIFICATE_KINDS = ['bonafide', 'character', 'fee'] as const;
export type CertificateKind = (typeof CERTIFICATE_KINDS)[number];
export const CERTIFICATE_LABEL: Record<CertificateKind, string> = {
  bonafide: 'Bonafide certificate',
  character: 'Character certificate',
  fee: 'Fee certificate',
};
/** Serial number prefixes, e.g. BON/2026-27/0001. */
export const CERTIFICATE_PREFIX: Record<CertificateKind, string> = {
  bonafide: 'BON',
  character: 'CHR',
  fee: 'FEE',
};

/** "2025-26": the Indian financial year 1 April 2025 to 31 March 2026. */
export const financialYearSchema = z
  .string()
  .regex(/^20\d{2}-\d{2}$/, 'Like 2025-26')
  .refine((v) => (Number(v.slice(2, 4)) + 1) % 100 === Number(v.slice(5)), 'Like 2025-26');
export const financialYearRange = (fy: string) => {
  const y = Number(fy.slice(0, 4));
  return { from: `${y}-04-01`, to: `${y + 1}-03-31` };
};
/** The financial year a date falls in. */
export const financialYearOf = (iso: string) => {
  const y = Number(iso.slice(0, 4));
  const start = Number(iso.slice(5, 7)) >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
};

export const certificateIssueSchema = z
  .object({
    studentId: z.uuid(),
    kind: z.enum(CERTIFICATE_KINDS),
    /** Printed on bonafide certificates: "for opening a bank account". */
    purpose: z.string().trim().max(200).default(''),
    /** Character certificates: the conduct line. */
    conduct: z.enum(['excellent', 'very_good', 'good', 'satisfactory']).default('good'),
    /** Fee certificates: which financial year. */
    financialYear: financialYearSchema.optional(),
  })
  .refine((c) => c.kind !== 'fee' || !!c.financialYear, {
    message: 'Choose the financial year',
    path: ['financialYear'],
  });
export type CertificateIssueInput = z.infer<typeof certificateIssueSchema>;

export const certificateCancelSchema = z.object({
  reason: z.string().trim().min(3).max(200),
});

export const certificatesQuerySchema = z.object({
  campusId: z.uuid(),
  kind: z.enum(CERTIFICATE_KINDS).optional(),
  studentId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

/* ----------------------------------------- ID cards ----------------------------------------- */

export const idCardPrintSchema = z
  .object({
    campusId: z.uuid(),
    holderKind: z.enum(['student', 'staff']),
    /** Students: a whole section, or chosen students. */
    sectionId: z.uuid().optional(),
    studentIds: z.array(z.uuid()).max(500).optional(),
    /** Staff: chosen members; empty means every active staff member of the campus. */
    membershipIds: z.array(z.uuid()).max(500).optional(),
    validUntil: z.iso.date(),
  })
  .refine((c) => c.holderKind !== 'student' || !!c.sectionId || !!c.studentIds?.length, {
    message: 'Choose a class or students',
    path: ['sectionId'],
  });
export type IdCardPrintInput = z.infer<typeof idCardPrintSchema>;
