import { zoneOf, type LatLng, type ZoneShape } from './geo.js';

/**
 * DS Kuryer K0: the courier delivery price and DS's share of it (pure, no database).
 * Owner decisions 2026-11-29: price = zone-to-zone table (restaurant's zone -> customer's zone); DS share = a percent (default 15),
 * rounded to the NEAREST 1 000 so'm, 500 rounds up (8 000 -> 1 200 -> 1 000; 12 000 -> 1 800 -> 2 000).
 */
export const SHARE_PERCENT_MIN = 0;
export const SHARE_PERCENT_MAX = 50;

/** DS's share in so'm. Integer arithmetic only (no 0.15 floats): share = round(price * percent / 100 / 1000) * 1000, half up; never above the price. */
export function dsShareSom(priceSom: number, percent: number): number {
  if (!Number.isSafeInteger(priceSom) || priceSom < 0) throw new Error('NARX_NOTOGRI');
  if (!Number.isInteger(percent) || percent < SHARE_PERCENT_MIN || percent > SHARE_PERCENT_MAX) throw new Error('ULUSH_NOTOGRI');
  const raw = priceSom * percent; // so'm x 100
  const thousands = Math.floor((raw + 50_000) / 100_000);
  return Math.min(priceSom, thousands * 1000);
}

/** What the courier keeps from one delivery fee. */
export const courierEarningSom = (priceSom: number, percent: number): number => priceSom - dsShareSom(priceSom, percent);

export interface PriceRow { fromZoneId: string; toZoneId: string; priceSom: number }

export type CourierQuote =
  | { ok: true; priceSom: number; fromZoneId: string | null; toZoneId: string | null; dsShareSom: number; courierSom: number;
    /** By kilometres: the customer pays it at the door, never by card (door-fare.ts). */
    atDoor?: true }
  | { ok: false; reason: 'RESTAURANT_NO_POINT' | 'RESTAURANT_OUTSIDE' | 'RESTAURANT_AMBIGUOUS' | 'CUSTOMER_OUTSIDE' | 'CUSTOMER_AMBIGUOUS' | 'NO_PRICE'
    /** By kilometres (km-tariff.ts): no car road is known there / further than a DS courier goes. */
    | 'NO_ROAD' | 'TOO_FAR' };

/**
 * The courier price for a delivery from the restaurant's point to the customer's point. Any doubt (no point, outside every zone, inside
 * two zones, no price for the pair) = no courier price: the caller then falls back to what exists today, never a guessed number.
 */
export function quoteCourier(input: { restaurant: LatLng | null; customer: LatLng; zones: readonly ZoneShape[]; prices: readonly PriceRow[]; sharePercent: number }): CourierQuote {
  if (!input.restaurant) return { ok: false, reason: 'RESTAURANT_NO_POINT' };
  const from = zoneOf(input.restaurant, input.zones);
  if (from.result === 'NONE') return { ok: false, reason: 'RESTAURANT_OUTSIDE' };
  if (from.result === 'AMBIGUOUS') return { ok: false, reason: 'RESTAURANT_AMBIGUOUS' };
  const to = zoneOf(input.customer, input.zones);
  if (to.result === 'NONE') return { ok: false, reason: 'CUSTOMER_OUTSIDE' };
  if (to.result === 'AMBIGUOUS') return { ok: false, reason: 'CUSTOMER_AMBIGUOUS' };
  const row = input.prices.find(p => p.fromZoneId === from.zoneId && p.toZoneId === to.zoneId);
  if (!row) return { ok: false, reason: 'NO_PRICE' };
  const share = dsShareSom(row.priceSom, input.sharePercent);
  return { ok: true, priceSom: row.priceSom, fromZoneId: from.zoneId, toZoneId: to.zoneId, dsShareSom: share, courierSom: row.priceSom - share };
}
