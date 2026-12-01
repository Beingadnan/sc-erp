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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  THEME_IMAGES,
  certificateCancelSchema,
  certificateIssueSchema,
  certificatesQuerySchema,
  documentThemeSchema,
  idCardPrintSchema,
} from '@school-erp/validation';
import { zod } from '../common/zod.pipe.js';
import type { TenantAccess } from '../auth/access.js';
import {
  Client,
  CurrentAccess,
  Public,
  RequirePermission,
  TenantRoute,
} from '../auth/decorators.js';
import type { ClientInfo } from '../auth/decorators.js';
import type { UploadedFile as Upload } from '../fees/pay-to-school.service.js';
import { DocumentThemeService, MAX_THEME_IMAGE_BYTES } from './theme.service.js';
import { SchoolDocumentsService } from './documents.service.js';

type Of<T extends z.ZodType> = z.infer<T>;
const uuid = new ParseUUIDPipe();
const campusQuery = z.object({ campusId: z.uuid() });
const imageParam = z.enum(THEME_IMAGES);
const registerQuery = z.object({ campusId: z.uuid(), holderKind: z.enum(['student', 'staff']) });

@ApiTags('documents')
@Controller({ path: 'document-theme', version: '1' })
export class DocumentThemeController {
  constructor(private readonly themes: DocumentThemeService) {}

  @Get()
  @RequirePermission('settings.manage')
  get(@CurrentAccess() a: TenantAccess, @Query(zod(campusQuery)) q: Of<typeof campusQuery>) {
    return this.themes.get(a, q.campusId);
  }

  @Put()
  @RequirePermission('settings.manage')
  put(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(campusQuery)) q: Of<typeof campusQuery>,
    @Body(zod(documentThemeSchema)) b: Of<typeof documentThemeSchema>,
  ) {
    return this.themes.put(a, q.campusId, b);
  }

  @Post(':which')
  @RequirePermission('settings.manage')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_THEME_IMAGE_BYTES + 1, files: 1, fields: 5 },
    }),
  )
  upload(
    @CurrentAccess() a: TenantAccess,
    @Param('which', zod(imageParam)) which: Of<typeof imageParam>,
    @Query(zod(campusQuery)) q: Of<typeof campusQuery>,
    @UploadedFile() file: Upload | undefined,
  ) {
    return this.themes.upload(a, q.campusId, which, file);
  }

  @Delete(':which')
  @RequirePermission('settings.manage')
  remove(
    @CurrentAccess() a: TenantAccess,
    @Param('which', zod(imageParam)) which: Of<typeof imageParam>,
    @Query(zod(campusQuery)) q: Of<typeof campusQuery>,
  ) {
    return this.themes.removeImage(a, q.campusId, which);
  }
}

/** Permissions are checked in the service, per kind of certificate or card. */
@ApiTags('documents')
@Controller({ version: '1' })
export class SchoolDocumentsController {
  constructor(private readonly docs: SchoolDocumentsService) {}

  @Post('certificates')
  @TenantRoute()
  issue(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(certificateIssueSchema)) b: Of<typeof certificateIssueSchema>,
  ) {
    return this.docs.issue(a, b);
  }

  @Get('certificates')
  @TenantRoute()
  list(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(certificatesQuerySchema)) q: Of<typeof certificatesQuerySchema>,
  ) {
    return this.docs.list(a, q);
  }

  @Get('certificates/:id/pdf')
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  async pdf(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { bytes, fileName } = await this.docs.pdf(a, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
    return new StreamableFile(Buffer.from(bytes));
  }

  @Post('certificates/:id/cancel')
  @HttpCode(200)
  @TenantRoute()
  cancel(
    @CurrentAccess() a: TenantAccess,
    @Param('id', uuid) id: string,
    @Body(zod(certificateCancelSchema)) b: Of<typeof certificateCancelSchema>,
  ) {
    return this.docs.cancel(a, id, b.reason);
  }

  @Post('id-cards/print')
  @HttpCode(200)
  @TenantRoute()
  @Header('Cache-Control', 'private, no-store')
  print(
    @CurrentAccess() a: TenantAccess,
    @Body(zod(idCardPrintSchema)) b: Of<typeof idCardPrintSchema>,
  ) {
    return this.docs.idCards(a, b);
  }

  @Get('id-cards')
  @TenantRoute()
  register(
    @CurrentAccess() a: TenantAccess,
    @Query(zod(registerQuery)) q: Of<typeof registerQuery>,
  ) {
    return this.docs.idCardRegister(a, q.campusId, q.holderKind);
  }

  @Post('id-cards/:id/revoke')
  @HttpCode(200)
  @TenantRoute()
  revoke(@CurrentAccess() a: TenantAccess, @Param('id', uuid) id: string) {
    return this.docs.revokeCard(a, id);
  }
}

/** The page behind a certificate's link or an ID card's QR code. No sign-in. */
@ApiTags('public')
@Controller({ path: 'public/verify', version: '1' })
export class PublicVerifyController {
  constructor(private readonly docs: SchoolDocumentsService) {}

  @Public()
  @Get(':token')
  @Header('Cache-Control', 'no-store')
  verify(@Param('token') token: string, @Client() client: ClientInfo) {
    return this.docs.verify(token, client);
  }
}
