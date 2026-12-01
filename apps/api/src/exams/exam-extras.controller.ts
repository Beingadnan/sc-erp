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
  Put,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  coAreaSchema,
  coAreaUpdateSchema,
  coGradesSchema,
  finalResultSchema,
} from '@school-erp/validation';
import { zod } from '../common/zod.pipe.js';
import type { TenantAccess } from '../auth/access.js';
import { CurrentAccess, TenantRoute } from '../auth/decorators.js';
import { ExamExtrasService } from './exam-extras.service.js';

type Of<T extends z.ZodType> = z.infer<T>;
const campusQuery = z.object({ campusId: z.uuid() });
const id = () => new ParseUUIDPipe();

/** Permissions are checked in the service (exams.manage, the office, or the class teacher). */
@ApiTags('exams')
@Controller({ path: 'exams', version: '1' })
export class ExamExtrasController {
  constructor(private readonly x: ExamExtrasService) {}

  @Get('co-areas')
  @TenantRoute()
  areas(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.x.areas(a, q.campusId);
  }

  @Post('co-areas')
  @TenantRoute()
  createArea(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(coAreaSchema)) b: Of<typeof coAreaSchema>,
  ) {
    return this.x.createArea(a, b);
  }

  @Post('co-areas/defaults')
  @TenantRoute()
  defaults(@CurrentAccess() a: TenantAccess, @Body(zod(campusQuery)) b: Of<typeof campusQuery>) {
    return this.x.addDefaultAreas(a, b.campusId);
  }

  @Patch('co-areas/:areaId')
  @TenantRoute()
  updateArea(
    @CurrentAccess() a: TenantAccess,
    @Param('areaId', id()) areaId: string,
    @Body(zod(coAreaUpdateSchema)) b: Of<typeof coAreaUpdateSchema>,
  ) {
    return this.x.updateArea(a, areaId, b);
  }

  @Get('final-results')
  @TenantRoute()
  finals(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.x.finalList(a, q.campusId);
  }

  @Post('final-results')
  @TenantRoute()
  createFinal(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(finalResultSchema)) b: Of<typeof finalResultSchema>,
  ) {
    return this.x.finalCreate(a, b);
  }

  @Delete('final-results/:finalId')
  @TenantRoute()
  removeFinal(@CurrentAccess() a: TenantAccess, @Param('finalId', id()) finalId: string) {
    return this.x.finalRemove(a, finalId);
  }

  @Get('final-results/:finalId/sections/:sectionId')
  @TenantRoute()
  finalSection(
    @CurrentAccess() a: TenantAccess,
    @Param('finalId', id()) finalId: string,
    @Param('sectionId', id()) sectionId: string,
  ) {
    return this.x.finalSection(a, finalId, sectionId);
  }

  @Get(':id/overview')
  @TenantRoute()
  overview(@CurrentAccess() a: TenantAccess, @Param('id', id()) examId: string) {
    return this.x.overview(a, examId);
  }

  @Get(':id/sections/:sectionId/co-scholastic')
  @TenantRoute()
  coSheet(
    @CurrentAccess() a: TenantAccess,
    @Param('id', id()) examId: string,
    @Param('sectionId', id()) sectionId: string,
  ) {
    return this.x.coSheet(a, examId, sectionId);
  }

  @Put(':id/sections/:sectionId/co-scholastic')
  @TenantRoute()
  saveCo(
    @CurrentAccess() a: TenantAccess,
    @Param('id', id()) examId: string,
    @Param('sectionId', id()) sectionId: string,
    @Body(zod(coGradesSchema)) b: Of<typeof coGradesSchema>,
  ) {
    return this.x.saveCoGrades(a, examId, sectionId, b);
  }

  @Get(':id/sections/:sectionId/admit-cards')
  @TenantRoute()
  admitPreview(
    @CurrentAccess() a: TenantAccess,
    @Param('id', id()) examId: string,
    @Param('sectionId', id()) sectionId: string,
  ) {
    return this.x.admitPreview(a, examId, sectionId);
  }

  @Get(':id/sections/:sectionId/admit-cards.pdf')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  async admitCards(
    @CurrentAccess() a: TenantAccess,
    @Param('id', id()) examId: string,
    @Param('sectionId', id()) sectionId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { bytes, fileName } = await this.x.admitCards(a, examId, sectionId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
    return new StreamableFile(Buffer.from(bytes));
  }
}
