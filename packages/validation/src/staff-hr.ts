import { z } from 'zod';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Like 08:00');

/* ----------------------------------------- attendance ----------------------------------------- */

export const STAFF_STATUSES = ['present', 'late', 'half_day', 'absent', 'on_leave'] as const;
export type StaffStatus = (typeof STAFF_STATUSES)[number];
export const STAFF_STATUS_LABEL: Record<StaffStatus, string> = {
  present: 'Present',
  late: 'Late',
  half_day: 'Half day',
  absent: 'Absent',
  on_leave: 'On leave',
};

export const staffAttendanceSettingsSchema = z
  .object({
    startsAt: hhmm,
    lateAfterMinutes: z.number().int().min(0).max(240),
    halfDayAfter: hhmm.nullable(),
    selfCheckIn: z.boolean(),
    requireQr: z.boolean(),
    geoLat: z.number().min(-90).max(90).nullable(),
    geoLng: z.number().min(-180).max(180).nullable(),
    geoRadiusM: z.number().int().min(25).max(5000).nullable(),
  })
  .refine((s) => s.geoRadiusM === null || (s.geoLat !== null && s.geoLng !== null), {
    message: 'Set the school location for the distance check',
    path: ['geoLat'],
  })
  .refine((s) => !s.halfDayAfter || s.halfDayAfter > s.startsAt, {
    message: 'Must be after the start time',
    path: ['halfDayAfter'],
  });
export type StaffAttendanceSettingsInput = z.infer<typeof staffAttendanceSettingsSchema>;

/** The office marks the day for many staff at once. */
export const staffMarkSchema = z.object({
  campusId: z.uuid(),
  onDate: z.iso.date(),
  marks: z
    .array(
      z.object({
        membershipId: z.uuid(),
        status: z.enum(['present', 'late', 'half_day', 'absent']).nullable(),
        note: z.string().trim().max(200).default(''),
      }),
    )
    .min(1)
    .max(500),
});
export type StaffMarkInput = z.infer<typeof staffMarkSchema>;

export const staffCheckInSchema = z.object({
  campusId: z.uuid(),
  /** The code from the reception QR, when the campus asks for it. */
  code: z
    .string()
    .regex(/^[A-Z2-7]{8}$/)
    .optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});
export type StaffCheckInInput = z.infer<typeof staffCheckInSchema>;

/** Straight-line distance in metres between two points (haversine). */
export const metresBetween = (lat1: number, lng1: number, lat2: number, lng2: number) => {
  const r = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return Math.round(2 * r * Math.asin(Math.sqrt(a)));
};

/** Present, late or half day from the check-in clock time (HH:MM at the campus). */
export const checkInStatus = (
  at: string,
  rules: { startsAt: string; lateAfterMinutes: number; halfDayAfter: string | null },
): 'present' | 'late' | 'half_day' => {
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  if (rules.halfDayAfter && mins(at) >= mins(rules.halfDayAfter)) return 'half_day';
  return mins(at) > mins(rules.startsAt) + rules.lateAfterMinutes ? 'late' : 'present';
};

/* -------------------------------------------- leave -------------------------------------------- */

export const leaveTypeSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9]{0,5}$/, 'Up to 6 letters, like CL'),
  name: z.string().trim().min(2).max(40),
  paid: z.boolean().default(true),
  daysPerYear: z.number().min(0).max(365).multipleOf(0.5),
  carryForwardMax: z.number().min(0).max(365).multipleOf(0.5).default(0),
  sortOrder: z.number().int().min(0).max(100).default(0),
});
export const leaveTypeUpdateSchema = leaveTypeSchema
  .omit({ code: true })
  .partial()
  .extend({ active: z.boolean().optional() });

/** The usual Indian school leave types, offered when a school has none. */
export const DEFAULT_LEAVE_TYPES = [
  { code: 'CL', name: 'Casual leave', paid: true, daysPerYear: 12, carryForwardMax: 0 },
  { code: 'SL', name: 'Sick leave', paid: true, daysPerYear: 10, carryForwardMax: 0 },
  { code: 'EL', name: 'Earned leave', paid: true, daysPerYear: 15, carryForwardMax: 5 },
  { code: 'LWP', name: 'Leave without pay', paid: false, daysPerYear: 0, carryForwardMax: 0 },
] as const;

export const staffLeaveApplySchema = z
  .object({
    campusId: z.uuid(),
    leaveTypeId: z.uuid(),
    fromDate: z.iso.date(),
    toDate: z.iso.date(),
    halfDay: z.boolean().default(false),
    reason: z.string().trim().min(3).max(500),
    /** Office applying for someone else (e.g. a phone call); otherwise the applicant. */
    membershipId: z.uuid().optional(),
  })
  .refine((l) => l.toDate >= l.fromDate, { message: 'Ends before it starts', path: ['toDate'] })
  .refine((l) => !l.halfDay || l.toDate === l.fromDate, {
    message: 'A half day is one day',
    path: ['halfDay'],
  });
export type StaffLeaveApplyInput = z.infer<typeof staffLeaveApplySchema>;

export const staffLeaveDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  note: z.string().trim().max(300).default(''),
});

export const leaveAdjustSchema = z.object({
  membershipId: z.uuid(),
  leaveTypeId: z.uuid(),
  academicYearId: z.uuid(),
  adjusted: z.number().min(-365).max(365).multipleOf(0.5),
  reason: z.string().trim().min(3).max(200),
});

/* -------------------------------------------- tasks -------------------------------------------- */

export const TASK_STATUSES = ['open', 'in_progress', 'done', 'cancelled'] as const;
export const TASK_PRIORITIES = ['low', 'normal', 'high'] as const;

export const taskCreateSchema = z.object({
  campusId: z.uuid(),
  title: z.string().trim().min(3).max(120),
  details: z.string().trim().max(2000).default(''),
  assignedTo: z.uuid(),
  dueOn: z.iso.date().nullable().default(null),
  priority: z.enum(TASK_PRIORITIES).default('normal'),
});
export const taskUpdateSchema = z.object({
  title: z.string().trim().min(3).max(120).optional(),
  details: z.string().trim().max(2000).optional(),
  assignedTo: z.uuid().optional(),
  dueOn: z.iso.date().nullable().optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  status: z.enum(TASK_STATUSES).optional(),
});
export const taskCommentSchema = z.object({ body: z.string().trim().min(1).max(1000) });
export const tasksQuerySchema = z.object({
  campusId: z.uuid(),
  scope: z.enum(['mine', 'given', 'all']).default('mine'),
  status: z.enum(['active', 'done', 'all']).default('active'),
});
