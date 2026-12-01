import { Body, Controller, Get, HttpCode, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  classPeriodsSchema,
  generateTimetableSchema,
  timetableSettingsSchema,
  unavailabilitySchema,
} from '@school-erp/validation';
import { zod } from '../common/zod.pipe.js';
import type { TenantAccess } from '../auth/access.js';
import { CurrentAccess, RequirePermission } from '../auth/decorators.js';
import { TimetableGenService } from './timetable-gen.service.js';

type Of<T extends z.ZodType> = z.infer<T>;
const campusQuery = z.object({ campusId: z.uuid() });

/** Timetable generator. Campus scope is checked in the service. */
@ApiTags('timetable')
@Controller({ path: 'timetable', version: '1' })
export class TimetableGenController {
  constructor(private readonly gen: TimetableGenService) {}

  @Get('setup')
  @RequirePermission('timetable.manage')
  setup(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.gen.setup(a, q.campusId);
  }

  @Put('settings')
  @RequirePermission('timetable.manage')
  settings(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(campusQuery)) q: Of<typeof campusQuery>,
    @Body(zod(timetableSettingsSchema)) b: Of<typeof timetableSettingsSchema>,
  ) {
    return this.gen.putSettings(a, q.campusId, b);
  }

  @Put('class-periods')
  @RequirePermission('timetable.manage')
  periods(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(classPeriodsSchema)) b: Of<typeof classPeriodsSchema>,
  ) {
    return this.gen.putClassPeriods(a, b);
  }

  @Put('unavailability')
  @RequirePermission('timetable.manage')
  unavailability(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(unavailabilitySchema)) b: Of<typeof unavailabilitySchema>,
  ) {
    return this.gen.putUnavailability(a, b);
  }

  @Post('generate')
  @HttpCode(200)
  @RequirePermission('timetable.manage')
  preview(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(generateTimetableSchema)) b: Of<typeof generateTimetableSchema>,
  ) {
    return this.gen.preview(a, b);
  }

  @Post('generate/apply')
  @HttpCode(200)
  @RequirePermission('timetable.manage')
  apply(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(generateTimetableSchema)) b: Of<typeof generateTimetableSchema>,
  ) {
    return this.gen.apply(a, b);
  }
}
