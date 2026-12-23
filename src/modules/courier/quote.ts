import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { drivingMeters } from '../orders/driving.js';
import type { LatLng, ZoneShape } from './geo.js';
import { courierQuoteOf, fareOf, loadKmTariff, type Fare, type KmTariff } from './km-tariff.js';
import { quoteCourier, type CourierQuote, type PriceRow } from './pricing.js';
import { loadSurge, type SurgeReason } from './surge.js';

type Tx = Prisma.TransactionClient | typeof db;
export interface RestaurantPoint { pickupLat: number | null; pickupLng: number | null }

interface CustomerPoint { lat?: number | null | undefined; lng?: number | null | undefined }

export const asPolygon = (json: Prisma.JsonValue): LatLng[] => (Array.isArray(json) ? json : []) as unknown as LatLng[];

/** Active zones and the whole price table, as the quote uses them. */
export async function loadZoneData(tx: Tx = db): Promise<{ zones: ZoneShape[]; prices: PriceRow[] }> {
  const [zones, prices] = await Promise.all([
    tx.deliveryZone.findMany({ where: { isActive: true }, select: { id: true, polygon: true } }),
    tx.zonePrice.findMany({ where: { fromZone: { isActive: true }, toZone: { isActive: true } }, select: { fromZoneId: true, toZoneId: true, priceSom: true } }),
  ]);
  return { zones: zones.map(z => ({ id: z.id, polygon: asPolygon(z.polygon) })), prices };
}

async function measure(tx: Tx, tariff: KmTariff, restaurant: LatLng, customer: LatLng, zones: readonly ZoneShape[]): Promise<Fare | null> {
  const roadM = await drivingMeters(restaurant[0], restaurant[1], customer[0], customer[1]);
  return roadM === null ? null : fareOf(tariff, roadM, customer, zones, await loadSurge(tx));
}

/** The one place a delivery price comes from: by kilometres when the administrator switched that on, otherwise the zone table as before. */
export async function priceDelivery(tx: Tx, input: { restaurant: RestaurantPoint; customer: LatLng; sharePercent: number; anyDistance?: boolean }): Promise<CourierQuote> {
  const { pickupLat, pickupLng } = input.restaurant;
  const restaurant: LatLng | null = pickupLat !== null && pickupLng !== null ? [pickupLat, pickupLng] : null;
  const tariff = await loadKmTariff(tx);
  const { zones, prices } = await loadZoneData(tx);
  if (!tariff.enabled) return quoteCourier({ restaurant, customer: input.customer, zones, prices, sharePercent: input.sharePercent });
  if (!restaurant) return { ok: false, reason: 'RESTAURANT_NO_POINT' };
  const fare = await measure(tx, tariff, restaurant, input.customer, zones);
  return fare ? courierQuoteOf(tariff, fare, input.sharePercent, input.anyDistance) : { ok: false, reason: 'NO_ROAD' };
}

/** What the customer pays a taxi driver for this way; null = switched off, a point is missing, or no car road is known there. */
export async function taxiFareSom(tx: Tx, restaurant: RestaurantPoint, customer: CustomerPoint): Promise<number | null> {
  return (await kmFare(tx, restaurant, customer))?.som ?? null;
}

/** The whole measurement (road, inside the centre or not) behind that price. */
export async function kmFare(tx: Tx, restaurant: RestaurantPoint, customer: CustomerPoint): Promise<Fare | null> {
  if (restaurant.pickupLat === null || restaurant.pickupLng === null || customer.lat == null || customer.lng == null) return null;
  const tariff = await loadKmTariff(tx);
  if (!tariff.enabled) return null;
  const { zones } = await loadZoneData(tx);
  return measure(tx, tariff, [restaurant.pickupLat, restaurant.pickupLng], [customer.lat, customer.lng], zones);
}

/** The price of the way as the customer's app shows it before ordering: what it is made of, or why there is none. null = the km tariff is off. */
export type PublicFare =
  | { ok: true; som: number; baseSom: number; surchargeSom: number; roadM: number; reason: SurgeReason | null;
    /** A card payment includes it (the restaurant's orders are paid onto the platform's card); false = always handed over at the door. */
    onCard: boolean }
  | { ok: false; reason: 'NO_POINT' | 'NO_ROAD' };
export async function publicFare(tx: Tx, restaurant: RestaurantPoint & { collectsToPlatform: boolean }, customer: CustomerPoint): Promise<PublicFare | null> {
  const f = await kmFare(tx, restaurant, customer);
  if (f) return { ok: true, som: f.som, baseSom: f.baseSom, surchargeSom: f.surchargeSom, roadM: f.roadM, reason: f.reason, onCard: restaurant.collectsToPlatform };
  if (!(await loadKmTariff(tx)).enabled) return null;
  return { ok: false, reason: customer.lat == null || customer.lng == null ? 'NO_POINT' : 'NO_ROAD' };
}

/** An extra stretch of road driven after the first address: the same rate and surcharge, but no minimum (the first way already had it). */
export async function kmLeg(tx: Tx, from: LatLng, to: LatLng): Promise<Fare | null> {
  const tariff = await loadKmTariff(tx);
  if (!tariff.enabled) return null;
  const { zones } = await loadZoneData(tx);
  return measure(tx, { ...tariff, minSom: 0 }, from, to, zones);
}
