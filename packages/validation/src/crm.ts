import { z } from 'zod';

export const INTEREST_LABEL = { hot: 'Very keen', warm: 'Interested', cold: 'Not keen' } as const;
export type Interest = keyof typeof INTEREST_LABEL;

export const LOST_REASON_LABEL = {
  admitted: 'Took admission here',
  joined_other_school: 'Joined another school',
  fees: 'Fees too high',
  distance: 'Too far / transport',
  no_seat: 'No seat in the class',
  not_reachable: 'Could not reach them',
  not_interested: 'No longer interested',
  other: 'Other',
} as const;
export type LostReason = keyof typeof LOST_REASON_LABEL;

export const FOLLOWUP_KIND_LABEL = {
  call: 'Phone call',
  visit: 'School visit',
  message: 'Message',
  note: 'Note',
} as const;
export type FollowupKind = keyof typeof FOLLOWUP_KIND_LABEL;

const keys = <T extends Record<string, string>>(o: T) =>
  Object.keys(o) as [keyof T & string, ...Array<keyof T & string>];

export const followupSchema = z.object({
  kind: z.enum(keys(FOLLOWUP_KIND_LABEL)),
  outcome: z.string().trim().min(2).max(1000),
  nextFollowUpOn: z.iso.date().nullable().default(null),
  interest: z.enum(keys(INTEREST_LABEL)).optional(),
});
export type FollowupInput = z.infer<typeof followupSchema>;

export const inquiryCrmUpdateSchema = z
  .object({
    assignedTo: z.uuid().nullable().optional(),
    interest: z.enum(keys(INTEREST_LABEL)).optional(),
    nextFollowUpOn: z.iso.date().nullable().optional(),
    /** Close the inquiry with a reason, or reopen it with `null`. */
    close: z.enum(keys(LOST_REASON_LABEL)).nullable().optional(),
  })
  .refine((u) => Object.keys(u).length > 0, { message: 'Nothing to change' });
export type InquiryCrmUpdate = z.infer<typeof inquiryCrmUpdateSchema>;

export const followUpsQuerySchema = z.object({
  campusId: z.uuid().optional(),
  mine: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const funnelQuerySchema = z
  .object({
    campusId: z.uuid().optional(),
    from: z.iso.date(),
    to: z.iso.date(),
  })
  .refine(
    (q) =>
      q.from <= q.to &&
      Date.parse(`${q.to}T00:00:00Z`) - Date.parse(`${q.from}T00:00:00Z`) <= 731 * 86_400_000,
    { message: 'Choose up to two years, from before to', path: ['to'] },
  );
