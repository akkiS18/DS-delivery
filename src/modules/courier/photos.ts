import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { db } from '../../lib/db.js';
import { MAX_INPUT_PIXELS } from '../images/variants.js';
import { sniffImage } from '../refunds/receipts.js';
import { isSupportAdmin } from '../support/service.js';

export type CourierPhotoKind = 'DRIVER' | 'VEHICLE';
export const COURIER_PHOTO_MIN_BYTES = 256;
export const COURIER_PHOTO_MAX_BYTES = 3 * 1024 * 1024;

export function parsePhotoKind(raw: string): CourierPhotoKind | null {
  const k = raw.trim().toLowerCase();
  if (k === 'driver') return 'DRIVER';
  if (k === 'vehicle') return 'VEHICLE';
  return null;
}

export function courierPhotoUrl(courierId: string, kind: 'driver' | 'vehicle', version: number | undefined): string | null {
  return version === undefined ? null : `/api/v1/miniapp/couriers/${courierId}/photo/${kind}?v=${version}`;
}

/** Shrinks uploaded courier photo directly to compact WebP (~15-65 KB) before storing in PostgreSQL. */
export async function compressCourierPhoto(kind: CourierPhotoKind, buf: unknown): Promise<{ mime: 'image/webp'; data: Buffer; sha256: string }> {
  if (!Buffer.isBuffer(buf) || buf.length < COURIER_PHOTO_MIN_BYTES || buf.length > COURIER_PHOTO_MAX_BYTES) {
    throw new Error('RASM_NOTOGRI');
  }
  if (!sniffImage(buf)) throw new Error('RASM_NOTOGRI');
  try {
    const pipeline = sharp(buf, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' }).rotate();
    const out = await (kind === 'DRIVER'
      ? pipeline.resize(320, 320, { fit: 'cover', position: 'attention' }).webp({ quality: 76, effort: 4 })
      : pipeline.resize(640, 400, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 74, effort: 4 })
    ).toBuffer();
    return { mime: 'image/webp', data: out, sha256: createHash('sha256').update(out).digest('hex') };
  } catch {
    throw new Error('RASM_NOTOGRI');
  }
}

export async function setCourierPhoto(input: { adminId: string; courierId: string; kind: CourierPhotoKind; bytes: Buffer }): Promise<{ version: number; bytes: number } | null> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const compressed = await compressCourierPhoto(input.kind, input.bytes);
  return db.$transaction(async tx => {
    const courier = await tx.courier.findUnique({ where: { id: input.courierId }, select: { id: true } });
    if (!courier) return null;
    const prev = await tx.courierPhoto.findUnique({
      where: { courierId_kind: { courierId: courier.id, kind: input.kind } },
      select: { version: true },
    });
    const version = (prev?.version ?? 0) + 1;
    const data = Uint8Array.from(compressed.data);
    await tx.courierPhoto.upsert({
      where: { courierId_kind: { courierId: courier.id, kind: input.kind } },
      create: { courierId: courier.id, kind: input.kind, mime: compressed.mime, data, sha256: compressed.sha256, version },
      update: { mime: compressed.mime, data, sha256: compressed.sha256, version },
    });
    await tx.adminAuditEvent.create({
      data: { actorId: input.adminId, action: 'COURIER_PHOTO_UPDATED', targetType: 'Courier', targetId: courier.id, details: { kind: input.kind, bytes: compressed.data.length, version } },
    });
    return { version, bytes: compressed.data.length };
  });
}

export async function deleteCourierPhoto(input: { adminId: string; courierId: string; kind: CourierPhotoKind }): Promise<boolean> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  return db.$transaction(async tx => {
    const courier = await tx.courier.findUnique({ where: { id: input.courierId }, select: { id: true } });
    if (!courier) return false;
    const deleted = await tx.courierPhoto.deleteMany({ where: { courierId: courier.id, kind: input.kind } });
    if (deleted.count > 0) {
      await tx.adminAuditEvent.create({
        data: { actorId: input.adminId, action: 'COURIER_PHOTO_DELETED', targetType: 'Courier', targetId: courier.id, details: { kind: input.kind } },
      });
    }
    return true;
  });
}

export async function readCourierPhoto(courierId: string, kind: CourierPhotoKind): Promise<{ mime: string; data: Buffer; sha256: string } | null> {
  const row = await db.courierPhoto.findFirst({
    where: { courierId, kind, courier: { isActive: true } },
    select: { mime: true, data: true, sha256: true },
  });
  return row ? { mime: row.mime, data: Buffer.from(row.data), sha256: row.sha256 } : null;
}
