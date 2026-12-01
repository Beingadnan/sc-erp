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
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  budgetSchema,
  cashDepositSchema,
  cashHandoverSchema,
  claimCreateSchema,
  dayBookQuerySchema,
  expenseCancelSchema,
  expenseCategorySchema,
  expenseCategoryUpdateSchema,
  expenseCreateSchema,
  expenseDecisionSchema,
  expensePaySchema,
  expenseReportQuerySchema,
  expenseSettingsSchema,
  expenseUpdateSchema,
  expensesQuerySchema,
  vendorSchema,
  vendorUpdateSchema,
} from '@school-erp/validation';
import { zod } from '../common/zod.pipe.js';
import type { TenantAccess } from '../auth/access.js';
import { CurrentAccess, TenantRoute } from '../auth/decorators.js';
import type { UploadedFile as Upload } from '../fees/pay-to-school.service.js';
import { toCsv, toXlsx } from '../common/tabular.js';
import type { Table } from '../common/tabular.js';
import { ExpensesService, MAX_BILL_BYTES } from './expenses.service.js';
import { CashService } from './cash.service.js';

type Of<T extends z.ZodType> = z.infer<T>;
const uuid = new ParseUUIDPipe();
const campusQuery = z.object({ campusId: z.uuid() });
const reportQuery = expenseReportQuerySchema.extend({
  format: z.enum(['json', 'csv', 'xlsx']).default('json'),
});

async function send<T>(
  res: Response,
  format: string,
  name: string,
  out: { data: T; table: Table },
) {
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
    return toCsv(out.table);
  }
  if (format === 'xlsx') {
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
    return new StreamableFile(await toXlsx(out.table));
  }
  return out.data;
}

/** Permissions are checked in the services (expenses.manage / expenses.approve / staff claims). */
@ApiTags('expenses')
@Controller({ version: '1' })
export class ExpensesController {
  constructor(
    private readonly expenses: ExpensesService,
    private readonly cash: CashService,
  ) {}

  @Get('expense-categories')
  @TenantRoute()
  categories(@CurrentAccess() a: TenantAccess) {
    return this.expenses.categories(a);
  }

  @Post('expense-categories')
  @TenantRoute()
  createCategory(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(expenseCategorySchema)) b: Of<typeof expenseCategorySchema>,
  ) {
    return this.expenses.createCategory(a, b);
  }

  @Post('expense-categories/defaults')
  @TenantRoute()
  defaults(@CurrentAccess() a: TenantAccess) {
    return this.expenses.addDefaultCategories(a);
  }

  @Patch('expense-categories/:id')
  @TenantRoute()
  updateCategory(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(expenseCategoryUpdateSchema)) b: Of<typeof expenseCategoryUpdateSchema>,
  ) {
    return this.expenses.updateCategory(a, id, b);
  }

  @Get('vendors')
  @TenantRoute()
  vendors(@CurrentAccess() a: TenantAccess) {
    return this.expenses.vendors(a);
  }

  @Post('vendors')
  @TenantRoute()
  createVendor(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(vendorSchema)) b: Of<typeof vendorSchema>,
  ) {
    return this.expenses.saveVendor(a, null, b);
  }

  @Patch('vendors/:id')
  @TenantRoute()
  updateVendor(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(vendorUpdateSchema)) b: Of<typeof vendorUpdateSchema>,
  ) {
    return this.expenses.saveVendor(a, id, b);
  }

  @Get('expenses/settings')
  @TenantRoute()
  settings(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.expenses.settings(a, q.campusId);
  }

  @Put('expenses/settings')
  @TenantRoute()
  putSettings(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(campusQuery)) q: Of<typeof campusQuery>,
    @Body(zod(expenseSettingsSchema)) b: Of<typeof expenseSettingsSchema>,
  ) {
    return this.expenses.putSettings(a, q.campusId, b.approvalAbove);
  }

  @Get('expenses/report')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  async report(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(reportQuery)) q: Of<typeof reportQuery>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return send(
      res,
      q.format,
      `expenses-${q.from}-${q.to}`,
      await this.expenses.report(a, q.campusId, q.from, q.to),
    );
  }

  @Put('expenses/budgets')
  @TenantRoute()
  budget(@CurrentAccess() a: TenantAccess, @Body(zod(budgetSchema)) b: Of<typeof budgetSchema>) {
    return this.expenses.setBudget(a, b);
  }

  @Get('expenses')
  @TenantRoute()
  list(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(expensesQuerySchema)) q: Of<typeof expensesQuerySchema>,
  ) {
    return this.expenses.list(a, q);
  }

  @Post('expenses')
  @TenantRoute()
  create(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(expenseCreateSchema)) b: Of<typeof expenseCreateSchema>,
  ) {
    return this.expenses.create(a, b);
  }

  @Post('expenses/claims')
  @TenantRoute()
  claim(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(claimCreateSchema)) b: Of<typeof claimCreateSchema>,
  ) {
    return this.expenses.claim(a, b);
  }

  @Patch('expenses/:id')
  @TenantRoute()
  update(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(expenseUpdateSchema)) b: Of<typeof expenseUpdateSchema>,
  ) {
    return this.expenses.update(a, id, b);
  }

  @Post('expenses/:id/decide')
  @HttpCode(200)
  @TenantRoute()
  decide(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(expenseDecisionSchema)) b: Of<typeof expenseDecisionSchema>,
  ) {
    return this.expenses.decide(a, id, b.decision, b.note);
  }

  @Post('expenses/:id/pay')
  @HttpCode(200)
  @TenantRoute()
  pay(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(expensePaySchema)) b: Of<typeof expensePaySchema>,
  ) {
    return this.expenses.pay(a, id, b);
  }

  @Post('expenses/:id/cancel')
  @HttpCode(200)
  @TenantRoute()
  cancel(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(expenseCancelSchema)) b: Of<typeof expenseCancelSchema>,
  ) {
    return this.expenses.cancel(a, id, b.note);
  }

  @Post('expenses/:id/bill')
  @TenantRoute()
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_BILL_BYTES + 1, files: 1, fields: 5 } }),
  )
  bill(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @UploadedFile() file: Upload | undefined,
  ) {
    return this.expenses.attachBill(a, id, file);
  }

  @Get('expenses/:id/bill')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  billLink(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.expenses.billLink(a, id);
  }

  /* cash */
  @Get('cash/wallet')
  @TenantRoute()
  wallet(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.cash.wallet(a, q.campusId);
  }

  @Post('cash/handovers')
  @TenantRoute()
  handover(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(cashHandoverSchema)) b: Of<typeof cashHandoverSchema>,
  ) {
    return this.cash.handover(a, b);
  }

  @Post('cash/deposits')
  @TenantRoute()
  deposit(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(cashDepositSchema)) b: Of<typeof cashDepositSchema>,
  ) {
    return this.cash.deposit(a, b);
  }

  @Get('day-book')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  async dayBook(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(dayBookQuerySchema)) q: Of<typeof dayBookQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (q.format === 'pdf') {
      const bytes = await this.cash.dayBookPdf(a, q.campusId, q.date);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="day-book-${q.date}.pdf"`);
      return new StreamableFile(Buffer.from(bytes));
    }
    return send(
      res,
      q.format,
      `day-book-${q.date}`,
      await this.cash.dayBook(a, q.campusId, q.date),
    );
  }
}
