import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  followUpsQuerySchema,
  followupSchema,
  funnelQuerySchema,
  inquiryCrmUpdateSchema,
} from '@school-erp/validation';
import { zod } from '../common/zod.pipe.js';
import type { TenantAccess } from '../auth/access.js';
import { CurrentAccess, RequirePermission } from '../auth/decorators.js';
import { CrmService } from './crm.service.js';

type Of<T extends z.ZodType> = z.infer<T>;
const uuid = new ParseUUIDPipe();
const assignableQuery = z.object({ campusId: z.uuid().optional() });

/** Admissions CRM. Campus scope is checked in the service against the inquiry's campus. */
@ApiTags('admissions')
@Controller({ path: 'crm', version: '1' })
export class CrmController {
  constructor(private readonly crm: CrmService) {}

  @Get('follow-ups')
  @RequirePermission('admissions.view')
  @Header('Cache-Control', 'private, no-store')
  followUps(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(followUpsQuerySchema)) q: Of<typeof followUpsQuerySchema>,
  ) {
    return this.crm.followUps(a, q);
  }

  @Get('funnel')
  @RequirePermission('admissions.view')
  funnel(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(funnelQuerySchema)) q: Of<typeof funnelQuerySchema>,
  ) {
    return this.crm.funnel(a, q);
  }

  @Get('assignable')
  @RequirePermission('admissions.manage')
  assignable(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(assignableQuery)) q: Of<typeof assignableQuery>,
  ) {
    return this.crm.assignable(a, q.campusId ?? null);
  }

  @Get('inquiries/:id')
  @RequirePermission('admissions.view')
  @Header('Cache-Control', 'private, no-store')
  detail(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.crm.detail(a, id);
  }

  @Post('inquiries/:id/follow-ups')
  @RequirePermission('admissions.manage')
  follow(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(followupSchema)) b: Of<typeof followupSchema>,
  ) {
    return this.crm.addFollowup(a, id, b);
  }

  @Patch('inquiries/:id')
  @RequirePermission('admissions.manage')
  update(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(inquiryCrmUpdateSchema)) b: Of<typeof inquiryCrmUpdateSchema>,
  ) {
    return this.crm.update(a, id, b);
  }
}
