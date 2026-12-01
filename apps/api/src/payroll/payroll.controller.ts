import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  overtimeSchema,
  payrollMonthSchema,
  payrollPaySchema,
  payrollSettingsSchema,
  payslipAdjustSchema,
  salaryStructureSchema,
  staffBankSchema,
} from '@school-erp/validation';
import { zod } from '../common/zod.pipe.js';
import type { TenantAccess } from '../auth/access.js';
import { CurrentAccess, TenantRoute } from '../auth/decorators.js';
import { toCsv, toXlsx } from '../common/tabular.js';
import { PayrollService } from './payroll.service.js';

type Of<T extends z.ZodType> = z.infer<T>;
const uuid = new ParseUUIDPipe();
const campusQuery = z.object({ campusId: z.uuid() });
const reportQuery = z.object({ campusId: z.uuid(), membershipId: z.uuid().optional() });
const sheetQuery = z.object({ format: z.enum(['csv', 'xlsx']).default('xlsx') });
const decision = z.object({ decision: z.enum(['approved', 'rejected']) });

/** Salary data: permissions are checked in the service (payroll.manage / payroll.approve / own slip). */
@ApiTags('payroll')
@Controller({ path: 'payroll', version: '1' })
export class PayrollController {
  constructor(private readonly payroll: PayrollService) {}

  @Get('settings')
  @TenantRoute()
  settings(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.payroll.settings(a, q.campusId);
  }

  @Put('settings')
  @TenantRoute()
  putSettings(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(campusQuery)) q: Of<typeof campusQuery>,
    @Body(zod(payrollSettingsSchema)) b: Of<typeof payrollSettingsSchema>,
  ) {
    return this.payroll.putSettings(a, q.campusId, b);
  }

  @Get('staff')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  staff(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.payroll.staff(a, q.campusId);
  }

  @Put('staff/:membershipId')
  @TenantRoute()
  saveStaff(
    @CurrentAccess() a: TenantAccess,
    @Param('membershipId', uuid) membershipId: string,
    @Query(zod(campusQuery)) q: Of<typeof campusQuery>,
    @Body(zod(staffBankSchema)) b: Of<typeof staffBankSchema>,
  ) {
    return this.payroll.saveBank(a, q.campusId, membershipId, b);
  }

  @Get('staff/:membershipId/structures')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  structures(
    @CurrentAccess() a: TenantAccess,
    @Param('membershipId', uuid) membershipId: string,
    @Query(zod(campusQuery)) q: Of<typeof campusQuery>,
  ) {
    return this.payroll.structures(a, q.campusId, membershipId);
  }

  @Post('structures')
  @TenantRoute()
  createStructure(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(campusQuery)) q: Of<typeof campusQuery>,
    @Body(zod(salaryStructureSchema)) b: Of<typeof salaryStructureSchema>,
  ) {
    return this.payroll.createStructure(a, q.campusId, b);
  }

  @Get('overtime')
  @TenantRoute()
  overtime(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(payrollMonthSchema)) q: Of<typeof payrollMonthSchema>,
  ) {
    return this.payroll.overtime(a, q.campusId, q.month);
  }

  @Post('overtime')
  @TenantRoute()
  submitOvertime(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(overtimeSchema)) b: Of<typeof overtimeSchema>,
  ) {
    return this.payroll.submitOvertime(a, b);
  }

  @Post('overtime/:id/decide')
  @HttpCode(200)
  @TenantRoute()
  decideOvertime(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(decision)) b: Of<typeof decision>,
  ) {
    return this.payroll.decideOvertime(a, id, b.decision);
  }

  @Get('runs')
  @TenantRoute()
  runs(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.payroll.runsList(a, q.campusId);
  }

  @Post('runs')
  @HttpCode(200)
  @TenantRoute()
  generate(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(payrollMonthSchema)) b: Of<typeof payrollMonthSchema>,
  ) {
    return this.payroll.generate(a, b.campusId, b.month);
  }

  @Get('runs/:id')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  run(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.payroll.run(a, id);
  }

  @Delete('runs/:id')
  @TenantRoute()
  remove(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.payroll.removeDraft(a, id);
  }

  @Post('runs/:id/approve')
  @HttpCode(200)
  @TenantRoute()
  approve(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.payroll.approve(a, id);
  }

  @Post('runs/:id/pay')
  @HttpCode(200)
  @TenantRoute()
  pay(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(payrollPaySchema)) b: Of<typeof payrollPaySchema>,
  ) {
    return this.payroll.pay(a, id, b);
  }

  @Get('runs/:id/bank-sheet')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  async sheet(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Query(zod(sheetQuery)) q: Of<typeof sheetQuery>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.payroll.bankSheet(a, id);
    const name = `salaries-${out.month}`;
    if (q.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
      return toCsv(out.table);
    }
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
    return new StreamableFile(await toXlsx(out.table));
  }

  @Put('slips/:id/adjustments')
  @TenantRoute()
  adjust(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(payslipAdjustSchema)) b: Of<typeof payslipAdjustSchema>,
  ) {
    return this.payroll.adjust(a, id, b.adjustments);
  }

  @Get('slips/mine')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  mine(@CurrentAccess() a: TenantAccess) {
    return this.payroll.mySlips(a);
  }

  @Get('slips/:id/pdf')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  async slip(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { bytes, fileName } = await this.payroll.slipPdf(a, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
    return new StreamableFile(Buffer.from(bytes));
  }

  @Get('report')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  report(@CurrentAccess() a: TenantAccess, @Query(zod(reportQuery)) q: Of<typeof reportQuery>) {
    return this.payroll.report(a, q.campusId, q.membershipId);
  }
}
