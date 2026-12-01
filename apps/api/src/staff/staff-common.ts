import { and, eq, gte, isNull, lte, or } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import type { Transaction } from '@school-erp/db';
import { schema } from '@school-erp/db';
import { AppError, notFound } from '@school-erp/shared';
import { describeRange } from '../academic/working-days.js';
import { todayIn } from '../attendance/attendance.service.js';

/** Role keys that are family, not staff. */
const FAMILY = sql`('parent', 'student')`;

/**
 * Is this membership active staff on the campus? (A staff role assigned school-wide, or on that
 * campus.)
 */
export async function isStaffOf(tx: Transaction, membershipId: string, campusId: string) {
  const r = await tx.execute(sql`
    select 1 from tenant_memberships m
    where m.id = ${membershipId} and m.status = 'active'
      and exists (select 1 from campuses c where c.id = ${campusId} and c.status = 'active')
      and exists (select 1 from membership_roles mr join roles r on r.tenant_id = mr.tenant_id and r.id = mr.role_id
                   where mr.tenant_id = m.tenant_id and mr.membership_id = m.id
                     and (mr.campus_id is null or mr.campus_id = ${campusId})
                     and r.key not in ${FAMILY})`);
  return r.rows.length > 0;
}

export async function assertStaffOf(tx: Transaction, membershipId: string, campusId: string) {
  if (!(await isStaffOf(tx, membershipId, campusId))) throw notFound('Staff member');
}

/** The campuses where this membership works (for "my" pages). */
export async function myCampuses(tx: Transaction, membershipId: string) {
  return (
    await tx.execute(sql`
      select c.id, c.name, c.timezone as tz from campuses c
      where c.status = 'active' and exists (
        select 1 from membership_roles mr join roles r on r.tenant_id = mr.tenant_id and r.id = mr.role_id
        join tenant_memberships m on m.tenant_id = mr.tenant_id and m.id = mr.membership_id and m.status = 'active'
        where mr.membership_id = ${membershipId} and (mr.campus_id is null or mr.campus_id = c.id)
          and r.key not in ${FAMILY})
      order by c.name`)
  ).rows as Array<{ id: string; name: string; tz: string }>;
}

/** Active staff of a campus with what the office needs to recognise them. */
export async function staffOf(tx: Transaction, campusId: string) {
  return (
    await tx.execute(sql`
      select m.id as "membershipId", u.full_name as name,
        coalesce(nullif(sp.designation, ''), (select string_agg(distinct r.name, ', ') from membership_roles mr
           join roles r on r.tenant_id = mr.tenant_id and r.id = mr.role_id
           where mr.tenant_id = m.tenant_id and mr.membership_id = m.id)) as designation,
        sp.employee_code as "employeeCode"
      from tenant_memberships m
      join users u on u.id = m.user_id
      left join staff_profiles sp on sp.tenant_id = m.tenant_id and sp.membership_id = m.id
      where m.status = 'active' and exists (
        select 1 from membership_roles mr join roles r on r.tenant_id = mr.tenant_id and r.id = mr.role_id
        where mr.tenant_id = m.tenant_id and mr.membership_id = m.id
          and (mr.campus_id is null or mr.campus_id = ${campusId}) and r.key not in ${FAMILY})
      order by u.full_name`)
  ).rows as Array<{
    membershipId: string;
    name: string;
    designation: string | null;
    employeeCode: string | null;
  }>;
}

export async function campusTz(tx: Transaction, campusId: string) {
  const [c] = await tx
    .select({ tz: schema.campuses.timezone })
    .from(schema.campuses)
    .where(eq(schema.campuses.id, campusId));
  if (!c) throw notFound('Campus');
  return c.tz;
}

export const campusToday = async (tx: Transaction, campusId: string) =>
  todayIn(await campusTz(tx, campusId));

/** The academic year a date falls in on this campus. */
export async function yearOn(tx: Transaction, campusId: string, date: string) {
  const y = schema.academicYears;
  const [row] = await tx
    .select({ id: y.id, name: y.name, startsOn: y.startsOn, endsOn: y.endsOn })
    .from(y)
    .where(and(eq(y.campusId, campusId), lte(y.startsOn, date), gte(y.endsOn, date)));
  if (!row) throw new AppError('CONFLICT', 'No academic year covers that date');
  return row;
}

/** Working days in a range, using the campus calendar (weekly offs and holidays left out). */
export async function workingDates(tx: Transaction, campusId: string, from: string, to: string) {
  const y = schema.academicYears;
  const e = schema.calendarEvents;
  const years = await tx
    .select({
      id: y.id,
      name: y.name,
      startsOn: y.startsOn,
      endsOn: y.endsOn,
      weeklyOffDays: y.weeklyOffDays,
      saturdayOffWeeks: y.saturdayOffWeeks,
    })
    .from(y)
    .where(and(eq(y.campusId, campusId), lte(y.startsOn, to), gte(y.endsOn, from)));
  const events = await tx
    .select({ title: e.title, kind: e.kind, startsOn: e.startsOn, endsOn: e.endsOn })
    .from(e)
    .where(
      and(
        or(eq(e.campusId, campusId), isNull(e.campusId)),
        lte(e.startsOn, to),
        gte(e.endsOn, from),
      ),
    );
  return describeRange(from, to, years, events)
    .days.filter((d) => d.working)
    .map((d) => d.date);
}
