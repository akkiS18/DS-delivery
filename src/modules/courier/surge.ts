import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { isSupportAdmin } from '../support/service.js';

type Tx = Prisma.TransactionClient | typeof db;

/**
 * "Ortiqcha yuklama" (owner decision 2026-12-23): an administrator raises the delivery price by a percent for a while and says why; the customer
 * sees the new price with the reason right under it, before ordering. The whole addition goes to the driver. It switches itself off at `until`
 * (null = until an administrator does). An order that is already placed keeps the price it was placed with.
 */
export const SURGE_REASONS = ['LOAD', 'FUEL', 'WEATHER'] as const;
export type SurgeReason = typeof SURGE_REASONS[number];
export const SURGE_TERMS = ['1H', '3H', 'DAY', 'MANUAL'] as const;
export type SurgeTerm = typeof SURGE_TERMS[number];
export const SURGE_PERCENTS = [10, 20, 30, 50] as const;
export interface Surge { percent: number; reason: SurgeReason; term: SurgeTerm; since: string; until: string | null }

export const SURGE_KEY = 'delivery_surge';
const STEP_SOM = 500;
const HOUR_MS = 3_600_000;
const TASHKENT_OFFSET_MS = 5 * HOUR_MS; // no daylight saving time in Uzbekistan
const DAY_END_HOUR = 4; // restaurants work past midnight (10:30-02:30), so "today" ends at 04:00

export function surgeUntil(term: SurgeTerm, now: Date): Date | null {
  if (term === 'MANUAL') return null;
  if (term !== 'DAY') return new Date(now.getTime() + (term === '1H' ? 1 : 3) * HOUR_MS);
  const local = new Date(now.getTime() + TASHKENT_OFFSET_MS);
  const end = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + (local.getUTCHours() < DAY_END_HOUR ? 0 : 1), DAY_END_HOUR);
  return new Date(end - TASHKENT_OFFSET_MS);
}

const isIso = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));

/** The stored text -> the surge that is on at `now`. Anything unreadable, unknown or past its end = no surge: a customer is never charged more by a broken row. */
export function activeSurge(raw: string | null | undefined, now: Date): Surge | null {
  if (!raw) return null;
  let v: Partial<Surge> | null;
  try { v = JSON.parse(raw) as Partial<Surge> | null; } catch { return null; }
  if (typeof v !== 'object' || v === null) return null;
  if (!(SURGE_PERCENTS as readonly unknown[]).includes(v.percent) || !(SURGE_REASONS as readonly unknown[]).includes(v.reason) || !(SURGE_TERMS as readonly unknown[]).includes(v.term)) return null;
  if (!isIso(v.since) || !(v.until === null ? v.term === 'MANUAL' : isIso(v.until))) return null;
  if (v.until !== null && Date.parse(v.until!) <= now.getTime()) return null;
  return { percent: v.percent!, reason: v.reason!, term: v.term!, since: v.since, until: v.until! };
}

/** What the surge adds to a price: the raised price is rounded to 500 so'm, half up, and is never lower than the price itself. */
export function surgeExtraSom(priceSom: number, surge: Pick<Surge, 'percent'> | null): number {
  if (!Number.isSafeInteger(priceSom) || priceSom < 0) throw new Error('NARX_NOTOGRI');
  if (!surge) return 0;
  const raised = Math.floor((priceSom * (100 + surge.percent) + STEP_SOM * 50) / (STEP_SOM * 100)) * STEP_SOM;
  return Math.max(0, raised - priceSom);
}

export async function loadSurge(tx: Tx = db, now = new Date()): Promise<Surge | null> {
  const row = await tx.platformSetting.findUnique({ where: { key: SURGE_KEY }, select: { value: true } });
  return activeSurge(row?.value, now);
}

/** Switches the surge on (or replaces the running one), or off with null. One audit row per real change; switching off twice changes nothing. */
export async function setSurge(input: { adminId: string; surge: { percent: number; reason: SurgeReason; term: SurgeTerm } | null; now?: Date }): Promise<{ surge: Surge | null; changed: boolean }> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const now = input.now ?? new Date();
  const s = input.surge;
  if (s && (!(SURGE_PERCENTS as readonly number[]).includes(s.percent) || !SURGE_REASONS.includes(s.reason) || !SURGE_TERMS.includes(s.term))) throw new Error('SOZLAMA_NOTOGRI');
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7050, hashtext('delivery-surge'))`;
    const before = await loadSurge(tx, now);
    if (!s && !before) return { surge: null, changed: false };
    const next: Surge | null = s && { percent: s.percent, reason: s.reason, term: s.term, since: now.toISOString(), until: surgeUntil(s.term, now)?.toISOString() ?? null };
    const value = next ? JSON.stringify(next) : '';
    await tx.platformSetting.upsert({ where: { key: SURGE_KEY }, create: { key: SURGE_KEY, value, updatedBy: input.adminId }, update: { value, updatedBy: input.adminId } });
    await tx.adminAuditEvent.create({ data: {
      actorId: input.adminId, action: next ? 'DELIVERY_SURGE_ON' : 'DELIVERY_SURGE_OFF', targetType: 'PlatformSetting', targetId: SURGE_KEY,
      details: { previous: before && { ...before }, next: next && { ...next } },
    } });
    return { surge: next, changed: true };
  });
}
