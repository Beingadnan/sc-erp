import { z } from 'zod';

const phone = z
  .string()
  .trim()
  .regex(/^([0-9]{10})?$/, 'A 10-digit mobile number')
  .default('');
const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const VISITOR_PURPOSE_LABEL = {
  admission: 'Admission enquiry',
  parent_meeting: 'Parent meeting',
  fees: 'Fees',
  interview: 'Job interview',
  vendor: 'Vendor / delivery',
  official: 'Official visit',
  other: 'Other',
} as const;
export type VisitorPurpose = keyof typeof VISITOR_PURPOSE_LABEL;

export const visitorSchema = z.object({
  campusId: z.uuid(),
  name: text(2, 80),
  phone,
  purpose: z.enum(Object.keys(VISITOR_PURPOSE_LABEL) as [VisitorPurpose, ...VisitorPurpose[]]),
  toMeet: z.string().trim().max(80).default(''),
  people: z.number().int().min(1).max(50).default(1),
  note: z.string().trim().max(300).default(''),
});
export type VisitorInput = z.infer<typeof visitorSchema>;

export const gatePassSchema = z.object({
  campusId: z.uuid(),
  studentId: z.uuid(),
  reason: text(3, 200),
  pickedBy: text(2, 80),
  relation: text(2, 40),
  phone,
  note: z.string().trim().max(300).default(''),
});
export type GatePassInput = z.infer<typeof gatePassSchema>;

export const DESK_LOG_LABEL = {
  call_in: 'Call received',
  call_out: 'Call made',
  post_in: 'Post received',
  post_out: 'Post sent',
} as const;
export type DeskLogKind = keyof typeof DESK_LOG_LABEL;

export const deskLogSchema = z
  .object({
    campusId: z.uuid(),
    kind: z.enum(Object.keys(DESK_LOG_LABEL) as [DeskLogKind, ...DeskLogKind[]]),
    onDate: z.iso.date(),
    party: text(2, 80),
    phone,
    subject: text(2, 200),
    reference: z.string().trim().max(60).default(''),
    note: z.string().trim().max(500).default(''),
    followUpOn: z.iso.date().nullable().default(null),
  })
  .refine((d) => !d.followUpOn || d.followUpOn >= d.onDate, {
    message: 'Follow up on or after the date',
    path: ['followUpOn'],
  });
export type DeskLogInput = z.infer<typeof deskLogSchema>;

export const deskLogUpdateSchema = z.object({
  done: z.boolean().optional(),
  followUpOn: z.iso.date().nullable().optional(),
  note: z.string().trim().max(500).optional(),
});

export const COMPLAINT_CATEGORY_LABEL = {
  academics: 'Studies',
  fees: 'Fees',
  transport: 'Transport',
  facilities: 'Building & facilities',
  staff: 'Staff behaviour',
  safety: 'Safety',
  other: 'Other',
} as const;
export type ComplaintCategory = keyof typeof COMPLAINT_CATEGORY_LABEL;
const category = z.enum(
  Object.keys(COMPLAINT_CATEGORY_LABEL) as [ComplaintCategory, ...ComplaintCategory[]],
);

export const COMPLAINT_STATUS_LABEL = {
  open: 'Open',
  in_progress: 'Being looked into',
  resolved: 'Resolved',
} as const;
export type ComplaintStatus = keyof typeof COMPLAINT_STATUS_LABEL;

/** Taken at the front desk. */
export const deskComplaintSchema = z.object({
  campusId: z.uuid(),
  fromName: text(2, 80),
  phone,
  studentId: z.uuid().nullable().default(null),
  category,
  description: text(10, 2000),
});

/** Raised by a parent in the app, about one of their children. */
export const parentComplaintSchema = z.object({
  studentId: z.uuid(),
  category,
  description: text(10, 2000),
});

export const complaintUpdateSchema = z
  .object({
    status: z.enum(['open', 'in_progress', 'resolved']).optional(),
    assignedTo: z.uuid().nullable().optional(),
    category: category.optional(),
    resolution: z.string().trim().max(1000).optional(),
  })
  .refine((u) => u.status !== 'resolved' || (u.resolution ?? '').length >= 5, {
    message: 'Say how it was resolved',
    path: ['resolution'],
  });
export type ComplaintUpdateInput = z.infer<typeof complaintUpdateSchema>;
