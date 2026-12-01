import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  homeworkChecksSchema,
  onlineClassSchema,
  syllabusQuerySchema,
  syllabusSchema,
  topicCoverSchema,
} from '@school-erp/validation';
import { zod } from '../common/zod.pipe.js';
import type { TenantAccess } from '../auth/access.js';
import { CurrentAccess, RequirePermission, TenantRoute } from '../auth/decorators.js';
import { ClassworkService } from './classwork.service.js';

type Of<T extends z.ZodType> = z.infer<T>;
const uuid = new ParseUUIDPipe();
const campusQuery = z.object({ campusId: z.uuid() });

/** Homework checking, syllabus and online classes. Section access is checked in the service. */
@ApiTags('classwork')
@Controller({ version: '1' })
export class ClassworkController {
  constructor(private readonly cw: ClassworkService) {}

  @Get('homework/:id/checks')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  checks(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.cw.homeworkChecks(a, id);
  }

  @Put('homework/:id/checks')
  @TenantRoute()
  saveChecks(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(homeworkChecksSchema)) b: Of<typeof homeworkChecksSchema>,
  ) {
    return this.cw.saveHomeworkChecks(a, id, b.marks);
  }

  @Get('syllabus')
  @TenantRoute()
  syllabus(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(syllabusQuerySchema)) q: Of<typeof syllabusQuerySchema>,
  ) {
    return this.cw.syllabus(a, q.gradeLevelId, q.subjectId);
  }

  @Put('syllabus')
  @TenantRoute()
  saveSyllabus(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(syllabusSchema)) b: Of<typeof syllabusSchema>,
  ) {
    return this.cw.saveSyllabus(a, b);
  }

  @Get('syllabus/progress')
  @TenantRoute()
  progress(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.cw.progressReport(a, q.campusId);
  }

  @Get('syllabus/sections/:id')
  @TenantRoute()
  sectionSyllabus(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.cw.sectionSyllabus(a, id);
  }

  @Put('syllabus/sections/:id/topics/:topicId')
  @TenantRoute()
  cover(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Param('topicId', uuid) topicId: string,
    @Body(zod(topicCoverSchema)) b: Of<typeof topicCoverSchema>,
  ) {
    return this.cw.coverTopic(a, id, topicId, b);
  }

  @Post('online-classes')
  @TenantRoute()
  schedule(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(onlineClassSchema)) b: Of<typeof onlineClassSchema>,
  ) {
    return this.cw.scheduleClass(a, b);
  }

  @Get('online-classes/sections/:id')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  sectionClasses(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.cw.sectionClasses(a, id);
  }

  @Post('online-classes/:id/cancel')
  @HttpCode(200)
  @TenantRoute()
  cancel(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.cw.cancelClass(a, id);
  }

  @Get('online-classes/:id/joins')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  joins(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.cw.classJoins(a, id);
  }

  /* parent app */
  @Get('family/children/:id/homework-checks')
  @RequirePermission('family.portal')
  childChecks(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.cw.childHomework(a, id);
  }

  @Get('family/children/:id/syllabus')
  @RequirePermission('family.portal')
  childSyllabus(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.cw.childSyllabus(a, id);
  }

  @Get('family/children/:id/online-classes')
  @RequirePermission('family.portal')
  @Header('Cache-Control', 'private, no-store')
  childClasses(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.cw.childClasses(a, id);
  }

  @Post('family/children/:id/online-classes/:classId/join')
  @HttpCode(200)
  @RequirePermission('family.portal')
  join(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Param('classId', uuid) classId: string,
  ) {
    return this.cw.joinClass(a, id, classId);
  }
}
