import { distanceMeters, isUnmarked } from '../landmarks/geo.js';
import { drivingMeters } from '../orders/driving.js';

/**
 * May one courier carry both orders? Same restaurant alone is not enough (owner 2026-12-27): on 2026-12-05...27 two customers 5 km apart could get one
 * courier. The second order may lengthen his way by a kilometre at most; two orders of one customer to one address always go together.
 */
export const MAX_DETOUR_M = 1000;
/** Without a road between the pins the straight line is taken this much longer. */
const ROAD_FACTOR = 1.4;

export interface WayOrder { customerId: string; addressText: string; deliveryLat: number | null; deliveryLng: number | null }
export interface WayStart { pickupLat: number | null; pickupLng: number | null }
type Road = typeof drivingMeters;

const sameText = (a: string, b: string): boolean => {
  const plain = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return plain(a) === plain(b);
};

/** How much longer the better of the two rounds is than going to the farther customer only; null when a pin or a road is not known. */
async function detourMeters(r: WayStart, a: WayOrder, b: WayOrder, road: Road): Promise<number | null> {
  const [ra, rb, ab, ba] = await Promise.all([
    road(r.pickupLat, r.pickupLng, a.deliveryLat, a.deliveryLng),
    road(r.pickupLat, r.pickupLng, b.deliveryLat, b.deliveryLng),
    road(a.deliveryLat, a.deliveryLng, b.deliveryLat, b.deliveryLng),
    road(b.deliveryLat, b.deliveryLng, a.deliveryLat, a.deliveryLng),
  ]);
  if (ra === null || rb === null || ab === null || ba === null) return null;
  return Math.max(0, Math.min(ra + ab, rb + ba) - Math.max(ra, rb));
}

export async function isSameWay(restaurant: WayStart, a: WayOrder, b: WayOrder, road: Road = drivingMeters): Promise<boolean> {
  if (a.customerId === b.customerId && sameText(a.addressText, b.addressText)) return true;
  // A pin left in the middle of the town says nothing about where the house is.
  if (a.deliveryLat === null || a.deliveryLng === null || b.deliveryLat === null || b.deliveryLng === null) return false;
  if (isUnmarked(a.deliveryLat, a.deliveryLng) || isUnmarked(b.deliveryLat, b.deliveryLng)) return false;
  const more = await detourMeters(restaurant, a, b, road)
    ?? ROAD_FACTOR * distanceMeters({ lat: a.deliveryLat, lng: a.deliveryLng }, { lat: b.deliveryLat, lng: b.deliveryLng });
  return more <= MAX_DETOUR_M;
}
