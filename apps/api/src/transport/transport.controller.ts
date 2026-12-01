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
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  routeSchema,
  routeUpdateSchema,
  transportAssignSchema,
  transportEndSchema,
  vehicleSchema,
  vehicleUpdateSchema,
} from '@school-erp/validation';
import { zod } from '../common/zod.pipe.js';
import type { TenantAccess } from '../auth/access.js';
import { CurrentAccess, RequirePermission, TenantRoute } from '../auth/decorators.js';
import { toCsv, toXlsx } from '../common/tabular.js';
import { TransportService } from './transport.service.js';

type Of<T extends z.ZodType> = z.infer<T>;
const uuid = new ParseUUIDPipe();
const campusQuery = z.object({ campusId: z.uuid() });
const formatQuery = z.object({ format: z.enum(['csv', 'xlsx']).default('xlsx') });

/** School transport. Campus scope (transport.manage) is checked in the service. */
@ApiTags('transport')
@Controller({ version: '1' })
export class TransportController {
  constructor(private readonly t: TransportService) {}

  @Get('transport/overview')
  @TenantRoute()
  overview(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.t.overview(a, q.campusId);
  }

  @Post('transport/vehicles')
  @TenantRoute()
  addVehicle(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(vehicleSchema)) b: Of<typeof vehicleSchema>,
  ) {
    return this.t.addVehicle(a, b);
  }

  @Patch('transport/vehicles/:id')
  @TenantRoute()
  updateVehicle(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(vehicleUpdateSchema)) b: Of<typeof vehicleUpdateSchema>,
  ) {
    return this.t.updateVehicle(a, id, b);
  }

  @Get('transport/routes')
  @TenantRoute()
  routes(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.t.routes(a, q.campusId);
  }

  @Post('transport/routes')
  @TenantRoute()
  addRoute(@CurrentAccess() a: TenantAccess, @Body(zod(routeSchema)) b: Of<typeof routeSchema>) {
    return this.t.addRoute(a, b);
  }

  @Patch('transport/routes/:id')
  @TenantRoute()
  updateRoute(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(routeUpdateSchema)) b: Of<typeof routeUpdateSchema>,
  ) {
    return this.t.updateRoute(a, id, b);
  }

  @Get('transport/routes/:id/students')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  roster(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.t.roster(a, id);
  }

  @Get('transport/routes/:id/students/sheet')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  async sheet(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Query(zod(formatQuery)) q: Of<typeof formatQuery>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { name, table } = await this.t.rosterSheet(a, id);
    const file = `route-${name.replace(/[^A-Za-z0-9-]+/g, '-').slice(0, 40)}`;
    if (q.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${file}.csv"`);
      return toCsv(table);
    }
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${file}.xlsx"`);
    return new StreamableFile(await toXlsx(table));
  }

  @Post('transport/assignments')
  @TenantRoute()
  assign(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(transportAssignSchema)) b: Of<typeof transportAssignSchema>,
  ) {
    return this.t.assign(a, b);
  }

  @Post('transport/assignments/:id/end')
  @HttpCode(200)
  @TenantRoute()
  end(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(transportEndSchema)) b: Of<typeof transportEndSchema>,
  ) {
    return this.t.end(a, id, b);
  }

  @Get('transport/students/:id')
  @TenantRoute()
  student(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.t.student(a, id);
  }

  @Get('family/children/:id/transport')
  @RequirePermission('family.portal')
  child(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.t.child(a, id);
  }
}
