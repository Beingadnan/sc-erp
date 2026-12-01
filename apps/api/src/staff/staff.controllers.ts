import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  leaveAdjustSchema,
  leaveTypeSchema,
  leaveTypeUpdateSchema,
  staffAttendanceSettingsSchema,
  staffCheckInSchema,
  staffLeaveApplySchema,
  staffLeaveDecisionSchema,
  staffMarkSchema,
  taskCommentSchema,
  taskCreateSchema,
  taskUpdateSchema,
  tasksQuerySchema,
} from '@school-erp/validation';
import { zod } from '../common/zod.pipe.js';
import type { TenantAccess } from '../auth/access.js';
import { CurrentAccess, TenantRoute } from '../auth/decorators.js';
import { StaffAttendanceService } from './staff-attendance.service.js';
import { StaffLeaveService } from './staff-leave.service.js';
import { StaffTasksService } from './staff-tasks.service.js';

type Of<T extends z.ZodType> = z.infer<T>;
const uuid = new ParseUUIDPipe();
const campusQuery = z.object({ campusId: z.uuid() });
const dayQuery = z.object({ campusId: z.uuid(), onDate: z.iso.date() });
const monthQuery = z.object({
  campusId: z.uuid(),
  month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/),
});
const leaveListQuery = z.object({
  campusId: z.uuid(),
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled', 'all']).default('pending'),
});
const carrySchema = z.object({ fromYearId: z.uuid(), toYearId: z.uuid() });

/** Permissions are checked in the services (staff.attendance, staff.leave, tasks.manage, or self). */
@ApiTags('staff')
@Controller({ path: 'staff', version: '1' })
export class StaffController {
  constructor(
    private readonly att: StaffAttendanceService,
    private readonly leave: StaffLeaveService,
    private readonly tasks: StaffTasksService,
  ) {}

  /* attendance */
  @Get('attendance/settings')
  @TenantRoute()
  settings(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.att.settings(a, q.campusId);
  }

  @Put('attendance/settings')
  @TenantRoute()
  putSettings(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(campusQuery)) q: Of<typeof campusQuery>,
    @Body(zod(staffAttendanceSettingsSchema)) b: Of<typeof staffAttendanceSettingsSchema>,
  ) {
    return this.att.putSettings(a, q.campusId, b);
  }

  @Get('attendance/qr')
  @TenantRoute()
  @Header('Cache-Control', 'no-store')
  qr(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.att.qr(a, q.campusId);
  }

  @Get('attendance/day')
  @TenantRoute()
  day(@CurrentAccess() a: TenantAccess, @Query(zod(dayQuery)) q: Of<typeof dayQuery>) {
    return this.att.day(a, q.campusId, q.onDate);
  }

  @Put('attendance/day')
  @TenantRoute()
  mark(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(staffMarkSchema)) b: Of<typeof staffMarkSchema>,
  ) {
    return this.att.mark(a, b);
  }

  @Get('attendance/month')
  @TenantRoute()
  month(@CurrentAccess() a: TenantAccess, @Query(zod(monthQuery)) q: Of<typeof monthQuery>) {
    return this.att.month(a, q.campusId, q.month);
  }

  @Get('attendance/me')
  @TenantRoute()
  me(@CurrentAccess() a: TenantAccess) {
    return this.att.me(a);
  }

  @Post('attendance/check-in')
  @HttpCode(200)
  @TenantRoute()
  checkIn(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(staffCheckInSchema)) b: Of<typeof staffCheckInSchema>,
  ) {
    return this.att.checkIn(a, b);
  }

  /* leave */
  @Get('leave/types')
  @TenantRoute()
  types(@CurrentAccess() a: TenantAccess) {
    return this.leave.types(a);
  }

  @Post('leave/types')
  @TenantRoute()
  createType(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(leaveTypeSchema)) b: Of<typeof leaveTypeSchema>,
  ) {
    return this.leave.createType(a, b);
  }

  @Post('leave/types/defaults')
  @TenantRoute()
  defaults(@CurrentAccess() a: TenantAccess) {
    return this.leave.addDefaultTypes(a);
  }

  @Patch('leave/types/:id')
  @TenantRoute()
  updateType(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(leaveTypeUpdateSchema)) b: Of<typeof leaveTypeUpdateSchema>,
  ) {
    return this.leave.updateType(a, id, b);
  }

  @Get('leave/me')
  @TenantRoute()
  myLeave(@CurrentAccess() a: TenantAccess) {
    return this.leave.mine(a);
  }

  @Get('leave/balances')
  @TenantRoute()
  balances(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.leave.campusBalances(a, q.campusId);
  }

  @Put('leave/balances')
  @TenantRoute()
  adjust(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(campusQuery)) q: Of<typeof campusQuery>,
    @Body(zod(leaveAdjustSchema)) b: Of<typeof leaveAdjustSchema>,
  ) {
    return this.leave.adjust(a, q.campusId, b);
  }

  @Post('leave/carry-forward')
  @HttpCode(200)
  @TenantRoute()
  carry(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(campusQuery)) q: Of<typeof campusQuery>,
    @Body(zod(carrySchema)) b: Of<typeof carrySchema>,
  ) {
    return this.leave.carryForward(a, q.campusId, b.fromYearId, b.toYearId);
  }

  @Get('leave/requests')
  @TenantRoute()
  requests(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(leaveListQuery)) q: Of<typeof leaveListQuery>,
  ) {
    return this.leave.list(a, q.campusId, q.status);
  }

  @Post('leave/requests')
  @TenantRoute()
  apply(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(staffLeaveApplySchema)) b: Of<typeof staffLeaveApplySchema>,
  ) {
    return this.leave.apply(a, b);
  }

  @Post('leave/requests/:id/decide')
  @HttpCode(200)
  @TenantRoute()
  decide(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(staffLeaveDecisionSchema)) b: Of<typeof staffLeaveDecisionSchema>,
  ) {
    return this.leave.decide(a, id, b.decision, b.note);
  }

  @Post('leave/requests/:id/cancel')
  @HttpCode(200)
  @TenantRoute()
  cancel(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.leave.cancel(a, id);
  }

  /* tasks */
  @Get('tasks')
  @TenantRoute()
  listTasks(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(tasksQuerySchema)) q: Of<typeof tasksQuerySchema>,
  ) {
    return this.tasks.list(a, q);
  }

  @Post('tasks')
  @TenantRoute()
  createTask(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(taskCreateSchema)) b: Of<typeof taskCreateSchema>,
  ) {
    return this.tasks.create(a, b);
  }

  @Get('tasks/:id')
  @TenantRoute()
  task(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.tasks.detail(a, id);
  }

  @Patch('tasks/:id')
  @TenantRoute()
  updateTask(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(taskUpdateSchema)) b: Of<typeof taskUpdateSchema>,
  ) {
    return this.tasks.update(a, id, b);
  }

  @Post('tasks/:id/comments')
  @TenantRoute()
  comment(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(taskCommentSchema)) b: Of<typeof taskCommentSchema>,
  ) {
    return this.tasks.comment(a, id, b.body);
  }
}
