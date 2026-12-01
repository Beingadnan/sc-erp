import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  composeMessageSchema,
  messageTemplateSchema,
  messagingSettingsSchema,
  notificationRuleSchema,
} from '@school-erp/validation';
import { zod } from '../common/zod.pipe.js';
import { FixedWindowLimiter } from '../common/rate-limiter.js';
import type { TenantAccess } from '../auth/access.js';
import { CurrentAccess, RequirePermission, TenantRoute } from '../auth/decorators.js';
import { MessagingService } from './messaging.service.js';

type Of<T extends z.ZodType> = z.infer<T>;
const listQuery = z.object({
  campusId: z.uuid(),
  kind: z.enum(['manual', 'automatic']).optional(),
});
const templateUpdate = messageTemplateSchema.extend({
  status: z.enum(['active', 'archived']).optional(),
});
const id = () => new ParseUUIDPipe();

/** 30 sends per school per 10 minutes: stops a stuck button or script from spamming parents. */
const sendLimiter = new FixedWindowLimiter();

@ApiTags('messaging')
@Controller({ path: 'messages', version: '1' })
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @Get()
  @RequirePermission('messages.send')
  list(@CurrentAccess() access: TenantAccess, @Query(zod(listQuery)) q: Of<typeof listQuery>) {
    return this.messaging.list(access, q.campusId, q.kind);
  }

  @Post('preview')
  @RequirePermission('messages.send')
  preview(
    @CurrentAccess() access: TenantAccess,
    @Body(zod(composeMessageSchema)) body: Of<typeof composeMessageSchema>,
  ) {
    return this.messaging.preview(access, body);
  }

  @Post()
  @RequirePermission('messages.send')
  send(
    @CurrentAccess() access: TenantAccess,
    @Body(zod(composeMessageSchema)) body: Of<typeof composeMessageSchema>,
  ) {
    sendLimiter.consume(`messages:${access.tenantId}`, 30, 10 * 60 * 1000);
    return this.messaging.send(access, body);
  }

  @Get('settings')
  @RequirePermission(['messages.send', 'messages.configure'])
  settings(@CurrentAccess() access: TenantAccess) {
    return this.messaging.settings(access);
  }

  @Put('settings')
  @RequirePermission('messages.configure')
  putSettings(
    @CurrentAccess() access: TenantAccess,
    @Body(zod(messagingSettingsSchema)) body: Of<typeof messagingSettingsSchema>,
  ) {
    return this.messaging.putSettings(access, body);
  }

  @Get('rules')
  @RequirePermission(['messages.send', 'messages.configure'])
  rules(@CurrentAccess() access: TenantAccess) {
    return this.messaging.rules(access);
  }

  @Put('rules/:event')
  @RequirePermission('messages.configure')
  putRule(
    @CurrentAccess() access: TenantAccess,
    @Param('event') event: string,
    @Body(zod(notificationRuleSchema)) body: Of<typeof notificationRuleSchema>,
  ) {
    return this.messaging.putRule(access, event, body);
  }

  @Get('templates')
  @RequirePermission(['messages.send', 'messages.configure'])
  templates(@CurrentAccess() access: TenantAccess) {
    return this.messaging.templates(access);
  }

  @Post('templates')
  @RequirePermission('messages.configure')
  createTemplate(
    @CurrentAccess() access: TenantAccess,
    @Body(zod(messageTemplateSchema)) body: Of<typeof messageTemplateSchema>,
  ) {
    return this.messaging.createTemplate(access, body);
  }

  @Put('templates/:id')
  @RequirePermission('messages.configure')
  updateTemplate(
    @CurrentAccess() access: TenantAccess,
    @Param('id', id()) templateId: string,
    @Body(zod(templateUpdate)) body: Of<typeof templateUpdate>,
  ) {
    return this.messaging.updateTemplate(access, templateId, body);
  }

  @Get(':id')
  @RequirePermission('messages.send')
  detail(@CurrentAccess() access: TenantAccess, @Param('id', id()) messageId: string) {
    return this.messaging.detail(access, messageId);
  }
}

/** The bell: every signed-in member (staff and parents) sees only their own notifications. */
@ApiTags('messaging')
@Controller({ path: 'notifications', version: '1' })
export class NotificationsController {
  constructor(private readonly messaging: MessagingService) {}

  @Get()
  @TenantRoute()
  inbox(@CurrentAccess() access: TenantAccess) {
    return this.messaging.inbox(access);
  }

  @Post('read-all')
  @TenantRoute()
  readAll(@CurrentAccess() access: TenantAccess) {
    return this.messaging.markRead(access, 'all');
  }

  @Post(':id/read')
  @TenantRoute()
  read(@CurrentAccess() access: TenantAccess, @Param('id', id()) notificationId: string) {
    return this.messaging.markRead(access, notificationId);
  }
}
