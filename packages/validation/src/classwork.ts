import { z } from 'zod';

export const HOMEWORK_CHECK_LABEL = {
  done: 'Done',
  late: 'Done late',
  not_done: 'Not done',
} as const;
export type HomeworkCheck = keyof typeof HOMEWORK_CHECK_LABEL;

export const homeworkChecksSchema = z.object({
  marks: z
    .array(
      z.object({
        studentId: z.uuid(),
        status: z.enum(['done', 'late', 'not_done']),
      }),
    )
    .min(1)
    .max(120),
});

export const syllabusSchema = z.object({
  gradeLevelId: z.uuid(),
  subjectId: z.uuid(),
  topics: z
    .array(
      z.object({
        id: z.uuid().optional(),
        title: z.string().trim().min(2).max(200),
        plannedMonth: z.number().int().min(1).max(12).nullable(),
      }),
    )
    .max(200),
});
export type SyllabusInput = z.infer<typeof syllabusSchema>;

export const syllabusQuerySchema = z.object({ gradeLevelId: z.uuid(), subjectId: z.uuid() });

export const topicCoverSchema = z.object({
  covered: z.boolean(),
  coveredOn: z.iso.date().optional(),
  note: z.string().trim().max(300).default(''),
});

/** Hosts a live-class link may point to. Anything else is refused, so a link can't be a lookalike page. */
export const ONLINE_CLASS_HOSTS = [
  'meet.google.com',
  'zoom.us',
  'teams.microsoft.com',
  'teams.live.com',
  'meet.jit.si',
] as const;

export function onlineClassHostOk(link: string) {
  try {
    const u = new URL(link);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    const h = u.hostname.toLowerCase();
    return ONLINE_CLASS_HOSTS.some((x) => h === x || h.endsWith(`.${x}`));
  } catch {
    return false;
  }
}

export const onlineClassSchema = z.object({
  sectionId: z.uuid(),
  subjectId: z.uuid(),
  title: z.string().trim().min(2).max(120),
  startsAt: z.iso.datetime({ offset: true }),
  minutes: z.number().int().min(10).max(240),
  link: z
    .string()
    .trim()
    .max(500)
    .refine(onlineClassHostOk, 'Use a Google Meet, Zoom, Microsoft Teams or Jitsi link'),
});
export type OnlineClassInput = z.infer<typeof onlineClassSchema>;
