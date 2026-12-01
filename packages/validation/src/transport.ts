import { z } from 'zod';

const phone = z
  .string()
  .trim()
  .regex(/^([0-9]{10})?$/, 'A 10-digit mobile number')
  .default('');
const day = z.iso.date().nullable().default(null);
const hhmm = z
  .string()
  .regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Use a time like 07:20')
  .nullable()
  .default(null);

export const VEHICLE_KIND_LABEL = { bus: 'Bus', van: 'Van', auto: 'Auto', other: 'Other' } as const;

export const vehicleSchema = z.object({
  campusId: z.uuid(),
  number: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9 -]{4,15}$/, 'A registration number like RJ14 PB 1234'),
  kind: z.enum(['bus', 'van', 'auto', 'other']).default('bus'),
  capacity: z.number().int().min(1).max(100),
  driverName: z.string().trim().max(80).default(''),
  driverPhone: phone,
  attendantName: z.string().trim().max(80).default(''),
  attendantPhone: phone,
  insuranceUntil: day,
  fitnessUntil: day,
  permitUntil: day,
  pucUntil: day,
});
export type VehicleInput = z.infer<typeof vehicleSchema>;
export const vehicleUpdateSchema = vehicleSchema
  .omit({ campusId: true, number: true })
  .extend({ status: z.enum(['active', 'retired']).default('active') });
export type VehicleUpdate = z.infer<typeof vehicleUpdateSchema>;

export const routeSchema = z.object({
  campusId: z.uuid(),
  name: z.string().trim().min(2).max(60),
  vehicleId: z.uuid().nullable().default(null),
  feeStructureId: z.uuid().nullable().default(null),
  stops: z
    .array(
      z.object({
        id: z.uuid().optional(),
        name: z.string().trim().min(2).max(80),
        pickupAt: hhmm,
        dropAt: hhmm,
        feeStructureId: z.uuid().nullable().default(null),
      }),
    )
    .min(1)
    .max(100),
});
export type RouteInput = z.infer<typeof routeSchema>;
export const routeUpdateSchema = routeSchema.omit({ campusId: true }).extend({
  status: z.enum(['active', 'archived']).default('active'),
});
export type RouteUpdate = z.infer<typeof routeUpdateSchema>;

export const transportAssignSchema = z.object({
  studentId: z.uuid(),
  stopId: z.uuid(),
  direction: z.enum(['both', 'pickup', 'drop']).default('both'),
  startsOn: z.iso.date(),
  /** Also put the student on the stop's (or route's) transport fee. */
  addFee: z.boolean().default(true),
});
export type TransportAssignInput = z.infer<typeof transportAssignSchema>;

export const transportEndSchema = z.object({
  endsOn: z.iso.date(),
  /** Also take the student off the transport fee (future bills only). */
  removeFee: z.boolean().default(true),
});
