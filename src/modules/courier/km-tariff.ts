import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { isSupportAdmin } from '../support/service.js';
import { pointInPolygon, type LatLng, type ZoneShape } from './geo.js';
import { dsShareSom, type CourierQuote } from './pricing.js';
import { surgeExtraSom, type Surge, type SurgeReason } from './surge.js';

type Tx = Prisma.TransactionClient | typeof db;

/**
 * Delivery price by car-road kilometres (owner decision 2026-12-23): the customer's place decides the rate. Inside the centre (any active
 * zone) the whole way costs `insideSom` per km, outside it `outsideSom` per km; rounded to 500 so'm, never below `minSom`. "Ortiqcha
 * yuklama" (surge.ts) is added on top and goes to the driver in full. One tariff for DS couriers and for the taxi. Off by default: until an
 * administrator switches it on, prices work exactly as before (zone table for couriers, no price for the taxi).
 */
export interface KmTariff {
  enabled: boolean;
  insideSom: number;
  outsideSom: number;
  minSom: number;
  /** A DS courier is offered only up to this many metres of road; further = taxi. 0 = no limit. */
  courierMaxM: number;
}
export const KM_TARIFF_DEFAULTS: KmTariff = { enabled: false, insideSom: 3_500, outsideSom: 4_500, minSom: 10_000, courierMaxM: 0 };

export const FARE_STEP_SOM = 500;
const LIMITS = { insideSom: [500, 50_000], outsideSom: [500, 50_000], minSom: [0, 100_000], courierMaxM: [0, 100_000] } as const;
type NumberKey = keyof typeof LIMITS;
const KEYS: Record<keyof KmTariff, string> = {
  enabled: 'km_tariff_enabled', insideSom: 'km_tariff_inside_som', outsideSom: 'km_tariff_outside_som', minSom: 'km_tariff_min_som',
  courierMaxM: 'km_tariff_courier_max_m',
};
const FIELDS = Object.keys(KEYS) as Array<keyof KmTariff>;

function valid(key: keyof KmTariff, v: unknown): boolean {
  if (key === 'enabled') return typeof v === 'boolean';
  const [min, max] = LIMITS[key as NumberKey];
  return Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
}
function parse(key: keyof KmTariff, raw: string | undefined): unknown {
  if (raw === undefined || raw === '') return KM_TARIFF_DEFAULTS[key];
  const v = key === 'enabled' ? (raw === 'true' ? true : raw === 'false' ? false : null) : Number(raw);
  return valid(key, v) ? v : KM_TARIFF_DEFAULTS[key];
}

export async function loadKmTariff(tx: Tx = db): Promise<KmTariff> {
  const rows = await tx.platformSetting.findMany({ where: { key: { in: Object.values(KEYS) } }, select: { key: true, value: true } });
  const byKey = new Map(rows.map(r => [r.key, r.value]));
  return Object.fromEntries(FIELDS.map(k => [k, parse(k, byKey.get(KEYS[k]))])) as unknown as KmTariff;
}

/** Writes the changed values in one transaction with one audit row per value. Any wrong value = nothing is written. */
export async function setKmTariff(input: { adminId: string; patch: Partial<KmTariff> }): Promise<{ tariff: KmTariff; changed: Array<keyof KmTariff> }> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  for (const k of FIELDS) if (input.patch[k] !== undefined && !valid(k, input.patch[k])) throw new Error('NARX_NOTOGRI');
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7050, hashtext('km-tariff'))`;
    const before = await loadKmTariff(tx);
    const changed = FIELDS.filter(k => input.patch[k] !== undefined && input.patch[k] !== before[k]);
    // Without a centre every address would silently cost the outside rate.
    if (changed.includes('enabled') && input.patch.enabled && (await tx.deliveryZone.count({ where: { isActive: true } })) === 0) throw new Error('MARKAZ_YOQ');
    for (const k of changed) {
      const key = KEYS[k], value = String(input.patch[k]);
      await tx.platformSetting.upsert({ where: { key }, create: { key, value, updatedBy: input.adminId }, update: { value, updatedBy: input.adminId } });
      await tx.adminAuditEvent.create({ data: { actorId: input.adminId, action: 'KM_TARIFF_CHANGED', targetType: 'PlatformSetting', targetId: key, details: { previous: before[k], next: input.patch[k]! } } });
    }
    return { tariff: { ...before, ...Object.fromEntries(changed.map(k => [k, input.patch[k]])) } as KmTariff, changed };
  });
}

/** som = baseSom + surchargeSom; reason = why there is a surcharge now. */
export interface Fare { som: number; baseSom: number; surchargeSom: number; reason: SurgeReason | null; roadM: number; inside: boolean; zoneId: string | null }

/** The fare for `roadM` metres of road to `customer`. Pure. */
export function fareOf(t: KmTariff, roadM: number, customer: LatLng, centre: readonly ZoneShape[], surge: Surge | null = null): Fare {
  if (!Number.isFinite(roadM) || roadM < 0) throw new Error('MASOFA_NOTOGRI');
  const zone = centre.find(z => pointInPolygon(customer, z.polygon));
  // metres x so'm/km = so'm x 1000: whole numbers until the one rounding, half up.
  const raw = Math.round(roadM) * (zone ? t.insideSom : t.outsideSom);
  const rounded = Math.floor((raw + FARE_STEP_SOM * 500) / (FARE_STEP_SOM * 1000)) * FARE_STEP_SOM;
  const baseSom = Math.max(t.minSom, rounded), extra = surgeExtraSom(baseSom, surge);
  return { som: baseSom + extra, baseSom, surchargeSom: extra, reason: extra > 0 ? surge!.reason : null, roadM: Math.round(roadM), inside: zone !== undefined, zoneId: zone?.id ?? null };
}

/** The same fare as a DS courier quote: DS takes its share from the way, never from the surcharge. */
export function courierQuoteOf(t: KmTariff, fare: Fare, sharePercent: number, anyDistance = false): CourierQuote {
  if (!anyDistance && t.courierMaxM > 0 && fare.roadM > t.courierMaxM) return { ok: false, reason: 'TOO_FAR' };
  const share = dsShareSom(fare.baseSom, sharePercent);
  return { ok: true, priceSom: fare.som, fromZoneId: null, toZoneId: fare.zoneId, dsShareSom: share, courierSom: fare.som - share, atDoor: true };
}
