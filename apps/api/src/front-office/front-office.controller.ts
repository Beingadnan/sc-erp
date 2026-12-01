import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  complaintUpdateSchema,
  deskComplaintSchema,
  deskLogSchema,
  deskLogUpdateSchema,
  gatePassSchema,
  parentComplaintSchema,
  visitorSchema,
} from '@school-erp/validation';
import { zod } from '../common/zod.pipe.js';
import type { TenantAccess } from '../auth/access.js';
import { CurrentAccess, TenantRoute } from '../auth/decorators.js';
import { toCsv, toXlsx } from '../common/tabular.js';
import { FrontOfficeService } from './front-office.service.js';

type Of<T extends z.ZodType> = z.infer<T>;
const uuid = new ParseUUIDPipe();
const flag = z
  .enum(['true', 'false'])
  .optional()
  .transform((v) => v === 'true');
const range = z
  .object({
    campusId: z.uuid(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'From is after to', path: ['to'] })
  .refine(
    (q) =>
      !q.from ||
      !q.to ||
      Date.parse(`${q.to}T00:00:00Z`) - Date.parse(`${q.from}T00:00:00Z`) <= 366 * 86_400_000,
    { message: 'At most a year at a time', path: ['to'] },
  );
const visitorsQuery = z.object({
  campusId: z.uuid(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  inside: flag,
});
const bookQuery = z
  .object({
    campusId: z.uuid(),
    from: z.iso.date(),
    to: z.iso.date(),
    format: z.enum(['csv', 'xlsx']).default('xlsx'),
  })
  .refine(
    (q) =>
      q.from <= q.to &&
      Date.parse(`${q.to}T00:00:00Z`) - Date.parse(`${q.from}T00:00:00Z`) <= 366 * 86_400_000,
    { message: 'Choose up to a year, from before to', path: ['to'] },
  );
const logsQuery = z.object({
  campusId: z.uuid(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  kind: z.string().max(20).optional(),
  followUps: flag,
});
const complaintsQuery = z.object({
  campusId: z.uuid(),
  status: z.string().max(20).optional(),
  mine: flag,
});
const campusQuery = z.object({ campusId: z.uuid() });

/** Front desk. Permissions are checked in the service (frontoffice.manage / complaints.manage / own). */
@ApiTags('front-office')
@Controller({ path: 'front-office', version: '1' })
export class FrontOfficeController {
  constructor(private readonly fo: FrontOfficeService) {}

  @Get('today')
  @TenantRoute()
  today(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.fo.today(a, q.campusId);
  }

  /* visitors */
  @Get('visitors')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  visitors(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(visitorsQuery)) q: Of<typeof visitorsQuery>,
  ) {
    return this.fo.visitorsList(a, q);
  }

  @Get('visitors/book')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  async book(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(bookQuery)) q: Of<typeof bookQuery>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const table = await this.fo.visitorBook(a, q);
    const name = `visitor-book-${q.from}-to-${q.to}`;
    if (q.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
      return toCsv(table);
    }
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
    return new StreamableFile(await toXlsx(table));
  }

  @Post('visitors')
  @TenantRoute()
  addVisitor(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(visitorSchema)) b: Of<typeof visitorSchema>,
  ) {
    return this.fo.addVisitor(a, b);
  }

  @Post('visitors/:id/out')
  @TenantRoute()
  checkOut(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.fo.checkOut(a, id);
  }

  /* gate passes */
  @Get('gate-passes')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  passes(@CurrentAccess() a: TenantAccess, @Query(zod(range)) q: Of<typeof range>) {
    return this.fo.passesList(a, q);
  }

  @Post('gate-passes')
  @TenantRoute()
  issue(@CurrentAccess() a: TenantAccess, @Body(zod(gatePassSchema)) b: Of<typeof gatePassSchema>) {
    return this.fo.issuePass(a, b);
  }

  @Post('gate-passes/:id/cancel')
  @TenantRoute()
  cancel(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.fo.cancelPass(a, id);
  }

  /* calls and post */
  @Get('logs')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  logs(@CurrentAccess() a: TenantAccess, @Query(zod(logsQuery)) q: Of<typeof logsQuery>) {
    return this.fo.logsList(a, q);
  }

  @Post('logs')
  @TenantRoute()
  addLog(@CurrentAccess() a: TenantAccess, @Body(zod(deskLogSchema)) b: Of<typeof deskLogSchema>) {
    return this.fo.addLog(a, b);
  }

  @Patch('logs/:id')
  @TenantRoute()
  updateLog(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(deskLogUpdateSchema)) b: Of<typeof deskLogUpdateSchema>,
  ) {
    return this.fo.updateLog(a, id, b);
  }

  @Delete('logs/:id')
  @TenantRoute()
  removeLog(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.fo.removeLog(a, id);
  }

  /* complaints */
  @Get('complaints')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  complaints(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(complaintsQuery)) q: Of<typeof complaintsQuery>,
  ) {
    return this.fo.complaintsList(a, q);
  }

  @Post('complaints')
  @TenantRoute()
  addComplaint(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(deskComplaintSchema)) b: Of<typeof deskComplaintSchema>,
  ) {
    return this.fo.addDeskComplaint(a, b);
  }

  @Get('complaints/assignable')
  @TenantRoute()
  assignable(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.fo.assignable(a, q.campusId);
  }

  @Patch('complaints/:id')
  @TenantRoute()
  updateComplaint(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(complaintUpdateSchema)) b: Of<typeof complaintUpdateSchema>,
  ) {
    return this.fo.updateComplaint(a, id, b);
  }

  @Get('my-complaints')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  mine(@CurrentAccess() a: TenantAccess) {
    return this.fo.myComplaints(a);
  }

  @Post('my-complaints')
  @TenantRoute()
  raise(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(parentComplaintSchema)) b: Of<typeof parentComplaintSchema>,
  ) {
    return this.fo.addParentComplaint(a, b);
  }
}
