import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { campuses, tenants, users } from './platform.js';
import { students } from './students.js';
import { feeAssignments, feeStructures } from './fees.js';
import { idColumn } from './types.js';

const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' });
const byUser = (name: string) => uuid(name).references(() => users.id, { onDelete: 'set null' });
const at = (name: string) => timestamp(name, { withTimezone: true });
const phoneChk = (c: unknown) => sql`${c} ~ '^([0-9]{10})?$'`;

/** A school bus or van, with the papers that must stay valid. */
export const transportVehicles = pgTable(
  'transport_vehicles',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    number: text('number').notNull(),
    kind: text('kind').notNull().default('bus'),
    capacity: smallint('capacity').notNull(),
    driverName: text('driver_name').notNull().default(''),
    driverPhone: text('driver_phone').notNull().default(''),
    attendantName: text('attendant_name').notNull().default(''),
    attendantPhone: text('attendant_phone').notNull().default(''),
    insuranceUntil: date('insurance_until'),
    fitnessUntil: date('fitness_until'),
    permitUntil: date('permit_until'),
    pucUntil: date('puc_until'),
    status: text('status').notNull().default('active'),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('transport_vehicles_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('transport_vehicles_number_uq').on(t.tenantId, t.number),
    foreignKey({
      name: 'transport_vehicles_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }).onDelete('cascade'),
    check('transport_vehicles_number_chk', sql`${t.number} ~ '^[A-Z0-9 -]{4,15}$'`),
    check('transport_vehicles_kind_chk', sql`${t.kind} in ('bus', 'van', 'auto', 'other')`),
    check('transport_vehicles_capacity_chk', sql`${t.capacity} between 1 and 100`),
    check('transport_vehicles_driver_phone_chk', phoneChk(t.driverPhone)),
    check('transport_vehicles_attendant_phone_chk', phoneChk(t.attendantPhone)),
    check(
      'transport_vehicles_names_chk',
      sql`char_length(${t.driverName}) <= 80 and char_length(${t.attendantName}) <= 80`,
    ),
    check('transport_vehicles_status_chk', sql`${t.status} in ('active', 'retired')`),
  ],
);

/** A route, run by one vehicle; its fare can come from an optional fee structure. */
export const transportRoutes = pgTable(
  'transport_routes',
  {
    id: idColumn(),
    tenantId: tenantId(),
    campusId: uuid('campus_id').notNull(),
    name: text('name').notNull(),
    vehicleId: uuid('vehicle_id'),
    feeStructureId: uuid('fee_structure_id'),
    status: text('status').notNull().default('active'),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    unique('transport_routes_tenant_id_id_uq').on(t.tenantId, t.id),
    unique('transport_routes_name_uq').on(t.tenantId, t.campusId, t.name),
    foreignKey({
      name: 'transport_routes_campus_fk',
      columns: [t.tenantId, t.campusId],
      foreignColumns: [campuses.tenantId, campuses.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'transport_routes_vehicle_fk',
      columns: [t.tenantId, t.vehicleId],
      foreignColumns: [transportVehicles.tenantId, transportVehicles.id],
    }),
    foreignKey({
      name: 'transport_routes_fee_fk',
      columns: [t.tenantId, t.feeStructureId],
      foreignColumns: [feeStructures.tenantId, feeStructures.id],
    }),
    check('transport_routes_name_chk', sql`char_length(${t.name}) between 2 and 60`),
    check('transport_routes_status_chk', sql`${t.status} in ('active', 'archived')`),
  ],
);

/** A stop on a route, in order, with pick-up and drop times. A stop may have its own fare. */
export const transportStops = pgTable(
  'transport_stops',
  {
    id: idColumn(),
    tenantId: tenantId(),
    routeId: uuid('route_id').notNull(),
    seq: smallint('seq').notNull(),
    name: text('name').notNull(),
    pickupAt: time('pickup_at'),
    dropAt: time('drop_at'),
    feeStructureId: uuid('fee_structure_id'),
  },
  (t) => [
    unique('transport_stops_tenant_id_id_uq').on(t.tenantId, t.id),
    index('transport_stops_route_idx').on(t.tenantId, t.routeId, t.seq),
    foreignKey({
      name: 'transport_stops_route_fk',
      columns: [t.tenantId, t.routeId],
      foreignColumns: [transportRoutes.tenantId, transportRoutes.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'transport_stops_fee_fk',
      columns: [t.tenantId, t.feeStructureId],
      foreignColumns: [feeStructures.tenantId, feeStructures.id],
    }),
    check('transport_stops_name_chk', sql`char_length(${t.name}) between 2 and 80`),
    check('transport_stops_seq_chk', sql`${t.seq} between 1 and 100`),
  ],
);

/** A student's place on a route. Ended, never deleted, so the history stays. */
export const transportAssignments = pgTable(
  'transport_assignments',
  {
    id: idColumn(),
    tenantId: tenantId(),
    studentId: uuid('student_id').notNull(),
    routeId: uuid('route_id').notNull(),
    stopId: uuid('stop_id').notNull(),
    /** both | pickup | drop */
    direction: text('direction').notNull().default('both'),
    startsOn: date('starts_on').notNull(),
    endsOn: date('ends_on'),
    feeAssignmentId: uuid('fee_assignment_id'),
    assignedBy: byUser('assigned_by'),
    endedBy: byUser('ended_by'),
    createdAt: at('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('transport_assignments_tenant_id_id_uq').on(t.tenantId, t.id),
    uniqueIndex('transport_assignments_active_uq')
      .on(t.tenantId, t.studentId)
      .where(sql`${t.endsOn} is null`),
    index('transport_assignments_route_idx').on(t.tenantId, t.routeId),
    foreignKey({
      name: 'transport_assignments_student_fk',
      columns: [t.tenantId, t.studentId],
      foreignColumns: [students.tenantId, students.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'transport_assignments_route_fk',
      columns: [t.tenantId, t.routeId],
      foreignColumns: [transportRoutes.tenantId, transportRoutes.id],
    }),
    foreignKey({
      name: 'transport_assignments_stop_fk',
      columns: [t.tenantId, t.stopId],
      foreignColumns: [transportStops.tenantId, transportStops.id],
    }),
    foreignKey({
      name: 'transport_assignments_fee_fk',
      columns: [t.tenantId, t.feeAssignmentId],
      foreignColumns: [feeAssignments.tenantId, feeAssignments.id],
    }),
    check('transport_assignments_direction_chk', sql`${t.direction} in ('both', 'pickup', 'drop')`),
    check('transport_assignments_dates_chk', sql`${t.endsOn} is null or ${t.endsOn} >= ${t.startsOn}`),
  ],
);
