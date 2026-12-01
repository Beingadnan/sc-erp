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
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  defaulterReminderSchema,
  defaultersQuerySchema,
  discountQuoteQuerySchema,
  discountRuleSchema,
  discountRuleUpdateSchema,
  gatewayQuerySchema,
  gatewaySettingsSchema,
  onlineOrderSchema,
  onlineVerifySchema,
  reportQuerySchema,
  settlementSchema,
} from '@school-erp/validation';
import { zod } from '../common/zod.pipe.js';
import { toCsv, toXlsx } from '../common/tabular.js';
import type { Table } from '../common/tabular.js';
import type { TenantAccess } from '../auth/access.js';
import type { ClientInfo } from '../auth/decorators.js';
import { Client, CurrentAccess, Public, RequirePermission } from '../auth/decorators.js';
import { OnlinePaymentsService } from './online-payments.service.js';
import { DiscountsService } from './discounts.service.js';
import { FeeReportsService } from './fee-reports.service.js';

const uuid = new ParseUUIDPipe();
type Of<T extends z.ZodType> = z.infer<T>;
const ANY = ['fees.view', 'fees.configure', 'fees.collect', 'fees.concession.approve'];
const SETUP = ['fees.configure', 'settings.manage'];

async function send<T>(
  res: Response,
  format: 'json' | 'csv' | 'xlsx',
  name: string,
  out: { data: T; table: Table },
) {
  const stamp = `${name}-${new Date().toISOString().slice(0, 10)}`;
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${stamp}.csv"`);
    return toCsv(out.table);
  }
  if (format === 'xlsx') {
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${stamp}.xlsx"`);
    return new StreamableFile(await toXlsx(out.table));
  }
  return out.data;
}

@ApiTags('fees')
@Controller({ path: 'fees', version: '1' })
export class OnlinePaymentsController {
  constructor(
    private readonly online: OnlinePaymentsService,
    private readonly discounts: DiscountsService,
    private readonly reports: FeeReportsService,
  ) {}

  /* ------------------------------- gateway and settlements ------------------------------- */

  @Get('gateway')
  @RequirePermission(SETUP)
  @Header('Cache-Control', 'private, no-store')
  gateway(
    @CurrentAccess() access: TenantAccess,
    @Query(zod(gatewayQuerySchema)) q: Of<typeof gatewayQuerySchema>,
  ) {
    return this.online.gateway(access, q.campusId);
  }

  @Put('gateway')
  @RequirePermission(SETUP)
  saveGateway(
    @CurrentAccess() access: TenantAccess,
    @Body(zod(gatewaySettingsSchema)) body: Of<typeof gatewaySettingsSchema>,
  ) {
    return this.online.saveGateway(access, body);
  }

  @Post('gateway/settlements')
  @RequirePermission('fees.configure')
  settle(
    @CurrentAccess() access: TenantAccess,
    @Body(zod(settlementSchema)) body: Of<typeof settlementSchema>,
  ) {
    return this.online.settle(access, body);
  }

  /* ------------------------------------ discount rules ------------------------------------ */

  @Get('discount-rules')
  @RequirePermission(ANY)
  rules(
    @CurrentAccess() access: TenantAccess,
    @Query(zod(gatewayQuerySchema)) q: Of<typeof gatewayQuerySchema>,
  ) {
    return this.discounts.list(access, q.campusId);
  }

  @Post('discount-rules')
  @RequirePermission('fees.configure')
  createRule(
    @CurrentAccess() access: TenantAccess,
    @Body(zod(discountRuleSchema)) body: Of<typeof discountRuleSchema>,
  ) {
    return this.discounts.create(access, body);
  }

  @Patch('discount-rules/:id')
  @RequirePermission('fees.configure')
  updateRule(
    @CurrentAccess() access: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(discountRuleUpdateSchema)) body: Of<typeof discountRuleUpdateSchema>,
  ) {
    return this.discounts.update(access, id, body);
  }

  @Get('students/:studentId/discount-quote')
  @RequirePermission('fees.collect')
  quote(
    @CurrentAccess() access: TenantAccess,
    @Param('studentId', uuid) studentId: string,
    @Query(zod(discountQuoteQuerySchema)) q: Of<typeof discountQuoteQuerySchema>,
  ) {
    return this.discounts.quote(access, studentId, q.campusId);
  }

  /* --------------------------------------- reports --------------------------------------- */

  @Get('reports/defaulters')
  @RequirePermission(ANY)
  @Header('Cache-Control', 'private, no-store')
  async defaulters(
    @CurrentAccess() access: TenantAccess,
    @Query(zod(defaultersQuerySchema)) q: Of<typeof defaultersQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return send(res, q.format, 'fee-defaulters', await this.reports.defaulters(access, q));
  }

  @Post('defaulters/remind')
  @RequirePermission(['fees.collect', 'fees.configure'])
  remind(
    @CurrentAccess() access: TenantAccess,
    @Body(zod(defaulterReminderSchema)) body: Of<typeof defaulterReminderSchema>,
  ) {
    return this.reports.remind(access, body);
  }

  @Get('reports/cancelled')
  @RequirePermission(ANY)
  @Header('Cache-Control', 'private, no-store')
  async cancelled(
    @CurrentAccess() access: TenantAccess,
    @Query(zod(reportQuerySchema)) q: Of<typeof reportQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return send(res, q.format, 'cancelled-receipts', await this.reports.cancelled(access, q));
  }

  @Get('reports/gst')
  @RequirePermission(ANY)
  @Header('Cache-Control', 'private, no-store')
  async gst(
    @CurrentAccess() access: TenantAccess,
    @Query(zod(reportQuerySchema)) q: Of<typeof reportQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return send(res, q.format, 'fee-gst', await this.reports.gst(access, q));
  }

  @Get('reports/online')
  @RequirePermission(ANY)
  @Header('Cache-Control', 'private, no-store')
  async onlineReport(
    @CurrentAccess() access: TenantAccess,
    @Query(zod(reportQuerySchema)) q: Of<typeof reportQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return send(res, q.format, 'online-payments', await this.reports.online(access, q));
  }
}

/** Paying online from a payment link. No sign-in; the token is the key. */
@ApiTags('public')
@Controller({ path: 'public/pay', version: '1' })
export class PublicOnlinePayController {
  constructor(private readonly online: OnlinePaymentsService) {}

  @Public()
  @Get(':token/online')
  @Header('Cache-Control', 'private, no-store')
  options(@Param('token') token: string, @Client() client: ClientInfo) {
    return this.online.publicOptions(token, client);
  }

  @Public()
  @Post(':token/online/orders')
  order(
    @Param('token') token: string,
    @Body(zod(onlineOrderSchema)) body: Of<typeof onlineOrderSchema>,
    @Client() client: ClientInfo,
  ) {
    return this.online.createOrder(token, body, client);
  }

  @Public()
  @Post(':token/online/orders/:orderId/test-pay')
  testPay(
    @Param('token') token: string,
    @Param('orderId', uuid) orderId: string,
    @Client() client: ClientInfo,
  ) {
    return this.online.mockPay(token, orderId, client);
  }

  @Public()
  @Post(':token/online/verify')
  @HttpCode(200)
  verify(
    @Param('token') token: string,
    @Body(zod(onlineVerifySchema)) body: Of<typeof onlineVerifySchema>,
    @Client() client: ClientInfo,
  ) {
    return this.online.verify(token, body, client);
  }
}

/** Server-to-server notifications from the payment gateway, signed with the school's secret. */
@ApiTags('public')
@Controller({ path: 'public/gateways', version: '1' })
export class GatewayWebhookController {
  constructor(private readonly online: OnlinePaymentsService) {}

  @Public()
  @Post(':id/webhook')
  @HttpCode(200)
  webhook(
    @Param('id', uuid) id: string,
    @Req() req: Request & { rawBody?: Buffer },
    @Client() client: ClientInfo,
  ) {
    const signature = String(
      req.header('x-razorpay-signature') ?? req.header('x-mock-signature') ?? '',
    );
    return this.online.webhook(id, req.rawBody, signature, client);
  }
}
