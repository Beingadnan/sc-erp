import { createHmac, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, newId, notFound } from '@school-erp/shared';
import { checkInStatus, metresBetween } from '@school-erp/validation';
import type {
  StaffAttendanceSettingsInput,
  StaffCheckInInput,
  StaffMarkInput,
} from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import { API_CONFIG } from '../config/api-config.js';
import type { ApiConfig } from '../config/api-config.js';
import type { TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { assertCampus } from '../academic/campus-check.js';
import { FixedWindowLimiter } from '../common/rate-limiter.js';
import {
  campusToday,
  campusTz,
  isStaffOf,
  myCampuses,
  staffOf,
  workingDates,
} from './staff-common.js';

const st = schema.staffAttendanceSettings;
const QR_WINDOW_MS = 30_000;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const DEFAULTS = {
  startsAt: '08:00',
  lateAfterMinutes: 10,
  halfDayAfter: null as string | null,
  selfCheckIn: false,
  requireQr: false,
  geoLat: null as number | null,
  geoLng: null as number | null,
  geoRadiusM: null as number | null,
};

/** HH:MM of an instant in a time zone. */
const clockIn = (tz: string, at = new Date()) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);

/** The 8-letter reception code for one 30-second window. */
export const qrCodeFor = (secret: string, campusId: string, window: number) => {
  const mac = createHmac('sha256', Buffer.from(secret, 'base64url'))
    .update(`${campusId}:${window}`)
    .digest();
  return Array.from(mac.subarray(0, 8), (b) => B32[b & 31]).join('');
};

/**
 * Staff attendance: the office marks the day, or staff check themselves in from their phone
 * (optionally only near the school and/or by scanning the rotating code at reception).
 */
@Injectable()
export class StaffAttendanceService {
  private readonly limiter: FixedWindowLimiter;

  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    private readonly audit: AuditService,
  ) {
    this.limiter = new FixedWindowLimiter(config.NODE_ENV === 'test' ? 50 : 1);
  }

  private async rules(tx: Transaction, campusId: string) {
    const [r] = await tx.select().from(st).where(eq(st.campusId, campusId));
    if (!r) return { ...DEFAULTS, secret: null as string | null };
    return {
      startsAt: r.startsAt.slice(0, 5),
      lateAfterMinutes: r.lateAfterMinutes,
      halfDayAfter: r.halfDayAfter?.slice(0, 5) ?? null,
      selfCheckIn: r.selfCheckIn,
      requireQr: r.requireQr,
      geoLat: r.geoLat === null ? null : Number(r.geoLat),
      geoLng: r.geoLng === null ? null : Number(r.geoLng),
      geoRadiusM: r.geoRadiusM,
      secret: r.qrSecret,
    };
  }

  settings(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, 'staff.attendance');
        const { secret: _s, ...rules } = await this.rules(tx, campusId);
        return rules;
      },
      { readOnly: true },
    );
  }

  putSettings(access: TenantAccess, campusId: string, input: StaffAttendanceSettingsInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, campusId, 'staff.attendance');
      const values = {
        startsAt: input.startsAt,
        lateAfterMinutes: input.lateAfterMinutes,
        halfDayAfter: input.halfDayAfter,
        selfCheckIn: input.selfCheckIn,
        requireQr: input.requireQr,
        geoLat: input.geoLat === null ? null : String(input.geoLat),
        geoLng: input.geoLng === null ? null : String(input.geoLng),
        geoRadiusM: input.geoRadiusM,
        updatedBy: access.userId,
      };
      await tx
        .insert(st)
        .values({
          tenantId: access.tenantId,
          campusId,
          qrSecret: randomBytes(32).toString('base64url'),
          ...values,
        })
        .onConflictDoUpdate({
          target: [st.tenantId, st.campusId],
          set: { ...values, updatedAt: new Date() },
        });
      await this.audit.record(tx, access, {
        action: 'staff.attendance_settings_updated',
        entity: 'campus',
        entityId: campusId,
        campusId,
        diff: { ...input },
      });
      return { saved: true };
    });
  }

  /** The current reception code (changes every 30 seconds). */
  qr(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, 'staff.attendance');
        const r = await this.rules(tx, campusId);
        if (!r.secret || !r.selfCheckIn) {
          throw new AppError('CONFLICT', 'Turn on self check-in in the attendance rules first');
        }
        const now = Date.now();
        const window = Math.floor(now / QR_WINDOW_MS);
        const code = qrCodeFor(r.secret, campusId, window);
        return {
          code,
          url: `${this.config.APP_URL}/check-in?campus=${campusId}&code=${code}`,
          expiresInMs: (window + 1) * QR_WINDOW_MS - now,
        };
      },
      { readOnly: true },
    );
  }

  /** One day's register for the office. */
  day(access: TenantAccess, campusId: string, onDate: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, 'staff.attendance');
        const tz = await campusTz(tx, campusId);
        const staff = await staffOf(tx, campusId);
        const rows = (
          await tx.execute(sql`
            select membership_id as "membershipId", status, source, note,
              check_in_at as "checkInAt", check_out_at as "checkOutAt"
            from staff_attendance where campus_id = ${campusId} and on_date = ${onDate}`)
        ).rows as Array<{ membershipId: string } & Record<string, unknown>>;
        const by = new Map(rows.map((r) => [r.membershipId, r]));
        const working = (await workingDates(tx, campusId, onDate, onDate)).length > 0;
        return {
          onDate,
          working,
          tz,
          staff: staff.map((s) => ({ ...s, record: by.get(s.membershipId) ?? null })),
        };
      },
      { readOnly: true },
    );
  }

  mark(access: TenantAccess, input: StaffMarkInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, input.campusId, 'staff.attendance');
      if (input.onDate > (await campusToday(tx, input.campusId))) {
        throw new AppError('VALIDATION_FAILED', 'Attendance cannot be marked for a future date');
      }
      let saved = 0;
      let skipped = 0;
      for (const m of input.marks) {
        if (!(await isStaffOf(tx, m.membershipId, input.campusId))) throw notFound('Staff member');
        const [cur] = (
          await tx.execute(sql`
            select id, source from staff_attendance
            where membership_id = ${m.membershipId} and on_date = ${input.onDate}`)
        ).rows as Array<{ id: string; source: string }>;
        // Approved leave owns the day; cancel the leave to change it.
        if (cur?.source === 'leave') {
          skipped++;
          continue;
        }
        if (m.status === null) {
          if (cur) await tx.execute(sql`delete from staff_attendance where id = ${cur.id}`);
          continue;
        }
        await tx.execute(sql`
          insert into staff_attendance (id, tenant_id, campus_id, membership_id, on_date, status, source, note, marked_by)
          values (${newId()}, ${access.tenantId}, ${input.campusId}, ${m.membershipId}, ${input.onDate},
            ${m.status}, 'office', ${m.note}, ${access.userId})
          on conflict (tenant_id, membership_id, on_date) do update
            set status = excluded.status, note = excluded.note, marked_by = excluded.marked_by,
                source = case when staff_attendance.source = 'self' then 'self' else 'office' end,
                updated_at = now()`);
        saved++;
      }
      await this.audit.record(tx, access, {
        action: 'staff.attendance_marked',
        entity: 'campus',
        entityId: input.campusId,
        campusId: input.campusId,
        diff: { onDate: input.onDate, saved, skipped },
      });
      return { saved, skipped };
    });
  }

  /** A month for every staff member: counts by status, for salary and reports. */
  month(access: TenantAccess, campusId: string, month: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, 'staff.attendance');
        const from = `${month}-01`;
        const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
        const to = last.toISOString().slice(0, 10);
        const working = await workingDates(tx, campusId, from, to);
        const staff = await staffOf(tx, campusId);
        const counts = (
          await tx.execute(sql`
            select membership_id as "membershipId", status, count(*)::int as n
            from staff_attendance where campus_id = ${campusId} and on_date between ${from} and ${to}
            group by 1, 2`)
        ).rows as Array<{ membershipId: string; status: string; n: number }>;
        return {
          month,
          workingDays: working.length,
          rows: staff.map((s) => {
            const mine = counts.filter((c) => c.membershipId === s.membershipId);
            const get = (k: string) => mine.find((c) => c.status === k)?.n ?? 0;
            return {
              ...s,
              present: get('present'),
              late: get('late'),
              halfDay: get('half_day'),
              absent: get('absent'),
              onLeave: get('on_leave'),
            };
          }),
        };
      },
      { readOnly: true },
    );
  }

  /** A staff member's own page: today's check-in and this month's days. */
  me(access: TenantAccess) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        const campuses = await myCampuses(tx, access.membershipId);
        const out = [];
        for (const c of campuses) {
          const r = await this.rules(tx, c.id);
          const today = (await campusToday(tx, c.id)) as string;
          const days = (
            await tx.execute(sql`
              select on_date::text as "onDate", status, check_in_at as "checkInAt", check_out_at as "checkOutAt"
              from staff_attendance where membership_id = ${access.membershipId} and campus_id = ${c.id}
                and on_date between ${`${today.slice(0, 7)}-01`} and ${today}
              order by on_date desc`)
          ).rows as Array<{ onDate: string } & Record<string, unknown>>;
          out.push({
            campusId: c.id,
            campusName: c.name,
            today,
            selfCheckIn: r.selfCheckIn,
            requireQr: r.requireQr,
            needsLocation: r.geoRadiusM !== null,
            todayRecord: days.find((d) => d.onDate === today) ?? null,
            days,
          });
        }
        return { campuses: out };
      },
      { readOnly: true },
    );
  }

  /** Self check-in (first scan of the day) or check-out (a later scan). */
  checkIn(access: TenantAccess, input: StaffCheckInInput) {
    this.limiter.consume(`staff-checkin:${access.userId}`, 10, 60_000);
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      if (!(await isStaffOf(tx, access.membershipId, input.campusId))) throw notFound('Campus');
      const r = await this.rules(tx, input.campusId);
      if (!r.selfCheckIn || !r.secret) {
        throw new AppError('FORBIDDEN', 'Self check-in is not turned on at this campus');
      }
      if (r.requireQr) {
        const w = Math.floor(Date.now() / QR_WINDOW_MS);
        const ok = [w, w - 1].some((x) => qrCodeFor(r.secret!, input.campusId, x) === input.code);
        if (!ok) {
          throw new AppError('VALIDATION_FAILED', 'Scan the code at reception again', {
            fields: { code: 'Expired or wrong' },
          });
        }
      }
      if (r.geoRadiusM !== null) {
        if (input.lat === undefined || input.lng === undefined) {
          throw new AppError(
            'VALIDATION_FAILED',
            'Allow location so the school can see you are there',
            {
              fields: { location: 'Needed' },
            },
          );
        }
        const d = metresBetween(input.lat, input.lng, r.geoLat!, r.geoLng!);
        if (d > r.geoRadiusM) {
          throw new AppError(
            'FORBIDDEN',
            `You seem to be about ${d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${d} m`} from school. Check in when you arrive.`,
          );
        }
      }
      const tz = await campusTz(tx, input.campusId);
      const today = (await campusToday(tx, input.campusId)) as string;
      const [cur] = (
        await tx.execute(sql`
          select id, status, source, check_in_at as "in", check_out_at as "out" from staff_attendance
          where membership_id = ${access.membershipId} and on_date = ${today}`)
      ).rows as Array<{
        id: string;
        status: string;
        source: string;
        in: Date | null;
        out: Date | null;
      }>;
      if (cur?.source === 'leave') {
        throw new AppError('CONFLICT', 'You are on approved leave today');
      }
      if (cur?.in) {
        if (Date.now() - new Date(cur.in).getTime() < 5 * 60_000) {
          return { action: 'in' as const, status: cur.status, at: cur.in };
        }
        await tx.execute(sql`
          update staff_attendance set check_out_at = now(), updated_at = now() where id = ${cur.id}`);
        return { action: 'out' as const, status: cur.status, at: new Date() };
      }
      const status = checkInStatus(clockIn(tz), r);
      // A day the office already marked keeps its status (unless marked absent); the time is added.
      await tx.execute(sql`
        insert into staff_attendance (id, tenant_id, campus_id, membership_id, on_date, status, check_in_at, source, marked_by)
        values (${newId()}, ${access.tenantId}, ${input.campusId}, ${access.membershipId}, ${today},
          ${status}, now(), 'self', ${access.userId})
        on conflict (tenant_id, membership_id, on_date) do update
          set check_in_at = now(), updated_at = now(),
            status = case when staff_attendance.status = 'absent' then excluded.status else staff_attendance.status end`);
      const final = cur && cur.status !== 'absent' ? cur.status : status;
      return { action: 'in' as const, status: final, at: new Date() };
    });
  }
}
