import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { DatabaseHandle, Transaction } from '@school-erp/db';
import { schema, withTenant } from '@school-erp/db';
import { AppError, newId } from '@school-erp/shared';
import type { DocumentThemeInput, ThemeImage } from '@school-erp/validation';
import { DB_HANDLE } from '../database/database.module.js';
import type { TenantAccess } from '../auth/access.js';
import { AuditService } from '../tenancy/audit.service.js';
import { assertCampus } from '../academic/campus-check.js';
import { FILE_STORAGE, safeFileName, sniffType } from '../storage/file-storage.js';
import type { FileStorage } from '../storage/file-storage.js';
import type { UploadedFile } from '../fees/pay-to-school.service.js';
import { PLAIN_BRAND } from './pdf-brand.js';
import type { Brand } from './pdf-brand.js';

const th = schema.documentThemes;
/** Logos and signatures are drawn into every PDF, so they are kept small. */
export const MAX_THEME_IMAGE_BYTES = 1024 * 1024;
const LINK_TTL = 300;

/**
 * The school's document theme per campus, and the images it uses. Storage keys are never reused
 * (a new upload gets a new key), so image bytes can be cached by key.
 */
@Injectable()
export class DocumentThemeService {
  private readonly cache = new Map<string, Buffer>();

  constructor(
    @Inject(DB_HANDLE) private readonly handle: DatabaseHandle,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    private readonly audit: AuditService,
  ) {}

  private async row(tx: Transaction, campusId: string) {
    const [r] = await tx.select().from(th).where(eq(th.campusId, campusId));
    return r ?? null;
  }

  private async image(key: string | null, type: string | null) {
    if (!key || !type) return null;
    let bytes = this.cache.get(key);
    if (!bytes) {
      bytes = (await this.storage.getBytes(key, MAX_THEME_IMAGE_BYTES)) ?? undefined;
      if (!bytes) return null;
      if (this.cache.size > 100) this.cache.clear();
      this.cache.set(key, bytes);
    }
    return { bytes, type };
  }

  /** The brand for one campus's documents; plain when the school has not set a theme. */
  async brandFor(tx: Transaction, campusId: string): Promise<Brand> {
    const r = await this.row(tx, campusId);
    if (!r) return PLAIN_BRAND;
    return {
      accent: r.accent,
      headerLine: r.headerLine,
      footerText: r.footerText,
      principalName: r.principalName,
      logo: await this.image(r.logoKey, r.logoType),
      signature: await this.image(r.signatureKey, r.signatureType),
    };
  }

  /** The theme with short-lived image links, for pages the browser prints (ID cards). */
  async view(tx: Transaction, campusId: string) {
    const r = await this.row(tx, campusId);
    return {
      accent: r?.accent ?? PLAIN_BRAND.accent,
      headerLine: r?.headerLine ?? '',
      footerText: r?.footerText ?? '',
      principalName: r?.principalName ?? '',
      logoUrl: r?.logoKey ? await this.storage.signedDownloadUrl(r.logoKey, LINK_TTL) : null,
      signatureUrl: r?.signatureKey
        ? await this.storage.signedDownloadUrl(r.signatureKey, LINK_TTL)
        : null,
    };
  }

  get(access: TenantAccess, campusId: string) {
    return withTenant(
      this.handle.db,
      access.ctx,
      async (tx) => {
        await assertCampus(tx, access, campusId, 'settings.manage');
        return this.view(tx, campusId);
      },
      { readOnly: true },
    );
  }

  put(access: TenantAccess, campusId: string, input: DocumentThemeInput) {
    return withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, campusId, 'settings.manage');
      await tx
        .insert(th)
        .values({ tenantId: access.tenantId, campusId, ...input, updatedBy: access.userId })
        .onConflictDoUpdate({
          target: [th.tenantId, th.campusId],
          set: { ...input, updatedBy: access.userId, updatedAt: new Date() },
        });
      await this.audit.record(tx, access, {
        action: 'documents.theme_updated',
        entity: 'campus',
        entityId: campusId,
        campusId,
        diff: input,
      });
      return { saved: true };
    });
  }

  async upload(
    access: TenantAccess,
    campusId: string,
    which: ThemeImage,
    file: UploadedFile | undefined,
  ) {
    if (!file?.buffer?.length) {
      throw new AppError('VALIDATION_FAILED', 'Choose an image', { fields: { file: 'Required' } });
    }
    if (file.buffer.length > MAX_THEME_IMAGE_BYTES) {
      throw new AppError('VALIDATION_FAILED', 'The image must be 1 MB or smaller', {
        fields: { file: 'Too large' },
      });
    }
    // PDFs can only embed PNG and JPEG; the browser's claimed type is ignored.
    const type = sniffType(file.buffer);
    if (type !== 'image/png' && type !== 'image/jpeg') {
      throw new AppError('VALIDATION_FAILED', 'Use a PNG or JPEG image', {
        fields: { file: 'PNG or JPEG' },
      });
    }
    await withTenant(
      this.handle.db,
      access.ctx,
      (tx) => assertCampus(tx, access, campusId, 'settings.manage'),
      { readOnly: true },
    );
    const key = `t/${access.tenantId}/d/${newId()}/${safeFileName(file.originalname, type)}`;
    await this.storage.put(key, file.buffer, type);
    const old = await withTenant(this.handle.db, access.ctx, async (tx) => {
      const before = await this.row(tx, campusId);
      const set =
        which === 'logo'
          ? { logoKey: key, logoType: type }
          : { signatureKey: key, signatureType: type };
      await tx
        .insert(th)
        .values({ tenantId: access.tenantId, campusId, ...set, updatedBy: access.userId })
        .onConflictDoUpdate({
          target: [th.tenantId, th.campusId],
          set: { ...set, updatedBy: access.userId, updatedAt: new Date() },
        });
      await this.audit.record(tx, access, {
        action: `documents.${which}_uploaded`,
        entity: 'campus',
        entityId: campusId,
        campusId,
        diff: { [which]: 'uploaded' },
      });
      return which === 'logo' ? before?.logoKey : before?.signatureKey;
    });
    if (old) await this.storage.delete(old).catch(() => undefined);
    return { saved: true };
  }

  async removeImage(access: TenantAccess, campusId: string, which: ThemeImage) {
    const old = await withTenant(this.handle.db, access.ctx, async (tx) => {
      await assertCampus(tx, access, campusId, 'settings.manage');
      const before = await this.row(tx, campusId);
      if (!before) return null;
      await tx
        .update(th)
        .set(
          which === 'logo'
            ? { logoKey: null, logoType: null, updatedBy: access.userId, updatedAt: new Date() }
            : {
                signatureKey: null,
                signatureType: null,
                updatedBy: access.userId,
                updatedAt: new Date(),
              },
        )
        .where(and(eq(th.tenantId, access.tenantId), eq(th.campusId, campusId)));
      await this.audit.record(tx, access, {
        action: `documents.${which}_removed`,
        entity: 'campus',
        entityId: campusId,
        campusId,
        diff: { [which]: 'removed' },
      });
      return which === 'logo' ? before.logoKey : before.signatureKey;
    });
    if (old) await this.storage.delete(old).catch(() => undefined);
    return { saved: true };
  }
}
