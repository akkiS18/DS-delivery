import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { isSupportAdmin } from '../support/service.js';
import { SHARE_PERCENT_MAX, SHARE_PERCENT_MIN } from './pricing.js';

type Tx = Prisma.TransactionClient | typeof db;

/**
 * DS Kuryer settings (owner decisions 2026-11-29), stored in PlatformSetting and changed only by an administrator in the admin app.
 * Defaults keep today's behaviour: courier mode OFF. Nothing outside the courier module reads these in K0.
 */
export type OfferAt = 'ACCEPTED' | 'READY';
export interface CourierSettings {
  /** The global switch (decision 23/30): OFF until the owner turns it on. */
  modeEnabled: boolean;
  /** "Taksi zaxira" (decision 28): with courier mode on, an order nobody takes may fall back to taxi. Default OFF. */
  taxiBackup: boolean;
  /** DS share of the courier fee, percent (decision 14). */
  sharePercent: number;
  /** When a courier is offered the order (decision 15): at "Qabul qildim" (default) or at "Tayyor". */
  offerAt: OfferAt;
  /** Cash a courier may hold when no personal limit is set (decision 21). */
  defaultCashLimitSom: number;
}

export const COURIER_DEFAULTS: CourierSettings = { modeEnabled: false, taxiBackup: false, sharePercent: 15, offerAt: 'ACCEPTED', defaultCashLimitSom: 300_000 };
export const CASH_LIMIT_MAX_SOM = 10_000_000;

const KEYS: Record<keyof CourierSettings, string> = {
  modeEnabled: 'courier_mode_enabled',
  taxiBackup: 'courier_taxi_backup',
  sharePercent: 'courier_share_percent',
  offerAt: 'courier_offer_at',
  defaultCashLimitSom: 'courier_default_cash_limit_som',
};

const validInt = (n: number, min: number, max: number): boolean => Number.isInteger(n) && n >= min && n <= max;

function parse(key: keyof CourierSettings, raw: string | undefined): CourierSettings[typeof key] {
  const fallback = COURIER_DEFAULTS[key];
  if (raw === undefined) return fallback;
  switch (key) {
    case 'modeEnabled':
    case 'taxiBackup':
      return raw === 'true' ? true : raw === 'false' ? false : fallback;
    case 'sharePercent': { const n = Number(raw); return validInt(n, SHARE_PERCENT_MIN, SHARE_PERCENT_MAX) ? n : fallback; }
    case 'defaultCashLimitSom': { const n = Number(raw); return validInt(n, 0, CASH_LIMIT_MAX_SOM) ? n : fallback; }
    case 'offerAt': return raw === 'ACCEPTED' || raw === 'READY' ? raw : fallback;
  }
}

export async function loadCourierSettings(tx: Tx = db): Promise<CourierSettings> {
  const rows = await tx.platformSetting.findMany({ where: { key: { in: Object.values(KEYS) } }, select: { key: true, value: true } });
  const byKey = new Map(rows.map(r => [r.key, r.value]));
  const out = { ...COURIER_DEFAULTS } as Record<keyof CourierSettings, unknown>;
  for (const k of Object.keys(KEYS) as Array<keyof CourierSettings>) out[k] = parse(k, byKey.get(KEYS[k]));
  return out as unknown as CourierSettings;
}

/** Throws on the first invalid value; nothing is written then. */
function validatePatch(patch: Partial<CourierSettings>): void {
  if (patch.modeEnabled !== undefined && typeof patch.modeEnabled !== 'boolean') throw new Error('SOZLAMA_NOTOGRI');
  if (patch.taxiBackup !== undefined && typeof patch.taxiBackup !== 'boolean') throw new Error('SOZLAMA_NOTOGRI');
  if (patch.sharePercent !== undefined && !validInt(patch.sharePercent, SHARE_PERCENT_MIN, SHARE_PERCENT_MAX)) throw new Error('ULUSH_NOTOGRI');
  if (patch.defaultCashLimitSom !== undefined && !validInt(patch.defaultCashLimitSom, 0, CASH_LIMIT_MAX_SOM)) throw new Error('NAQD_LIMIT_NOTOGRI');
  if (patch.offerAt !== undefined && patch.offerAt !== 'ACCEPTED' && patch.offerAt !== 'READY') throw new Error('SOZLAMA_NOTOGRI');
}

/**
 * Applies the changed values in one transaction (serialized by an advisory lock) and writes one AdminAuditEvent per changed key with the
 * previous and the new value. Returns the settings after the change and the list of keys that really changed (a repeat changes nothing).
 */
export async function setCourierSettings(input: { adminId: string; patch: Partial<CourierSettings> }): Promise<{ settings: CourierSettings; changed: Array<keyof CourierSettings> }> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  validatePatch(input.patch);
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7050, hashtext('courier-settings'))`;
    const before = await loadCourierSettings(tx);
    const changed: Array<keyof CourierSettings> = [];
    for (const k of Object.keys(KEYS) as Array<keyof CourierSettings>) {
      const next = input.patch[k];
      if (next === undefined || next === before[k]) continue;
      const key = KEYS[k];
      const value = String(next);
      await tx.platformSetting.upsert({ where: { key }, create: { key, value, updatedBy: input.adminId }, update: { value, updatedBy: input.adminId } });
      await tx.adminAuditEvent.create({ data: { actorId: input.adminId, action: 'COURIER_SETTING_CHANGED', targetType: 'PlatformSetting', targetId: key, details: { previous: before[k], next } } });
      changed.push(k);
    }
    return { settings: { ...before, ...Object.fromEntries(changed.map(k => [k, input.patch[k]])) } as CourierSettings, changed };
  });
}
