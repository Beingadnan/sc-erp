import { z } from 'zod';

export const timetableSettingsSchema = z.object({
  days: z
    .array(z.number().int().min(1).max(6))
    .min(1)
    .max(6)
    .transform((d) => [...new Set(d)].sort()),
  teacherMaxPerDay: z.number().int().min(1).max(12),
});
export type TimetableSettingsInput = z.infer<typeof timetableSettingsSchema>;

export const classPeriodsSchema = z.object({
  gradeLevelId: z.uuid(),
  subjects: z
    .array(
      z.object({
        subjectId: z.uuid(),
        periodsPerWeek: z.number().int().min(1).max(40).nullable(),
        maxPerDay: z.number().int().min(1).max(8),
        preferMorning: z.boolean(),
      }),
    )
    .max(40),
});
export type ClassPeriodsInput = z.infer<typeof classPeriodsSchema>;

export const unavailabilitySchema = z.object({
  campusId: z.uuid(),
  membershipId: z.uuid(),
  cells: z.array(z.object({ weekday: z.number().int().min(1).max(6), slotId: z.uuid() })).max(80),
});
export type UnavailabilityInput = z.infer<typeof unavailabilitySchema>;

export const generateTimetableSchema = z.object({
  campusId: z.uuid(),
  sectionIds: z.array(z.uuid()).min(1).max(80),
  /** Keep cells already filled in these sections and fill only the rest. */
  keepExisting: z.boolean().default(false),
  seed: z.number().int().min(1).max(1_000_000).default(1),
});
export type GenerateTimetableInput = z.infer<typeof generateTimetableSchema>;
