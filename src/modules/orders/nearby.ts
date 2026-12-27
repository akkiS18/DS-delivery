import type { WalkingMap } from './walking.js';
import { walkingMap } from './walking-map.js';

/**
 * "The restaurant is next door" (owner 2026-12-12: an order from 170 m away went by taxi). Measured along the streets, the way a person walks.
 * The app then offers only walking and pickup, no courier.
 */
export const NEARBY_METERS = 300;
const WALK_METERS_PER_MINUTE = 75;

export interface Nearby { meters: number; walkMinutes: number }
interface RestaurantPoint { pickupLat: number | null; pickupLng: number | null }
interface CustomerPoint { lat?: number | undefined; lng?: number | undefined }

/** Set only when both points are known and the walk is at most NEARBY_METERS. The limit lives on the server, so it can change without a new app. */
export function nearbyOn(map: WalkingMap, restaurant: RestaurantPoint, customer: CustomerPoint): Nearby | null {
  if (restaurant.pickupLat === null || restaurant.pickupLng === null || customer.lat === undefined || customer.lng === undefined) return null;
  const m = map.distance({ lat: restaurant.pickupLat, lng: restaurant.pickupLng }, { lat: customer.lat, lng: customer.lng }, NEARBY_METERS);
  return m === null ? null : { meters: Math.max(10, Math.round(m / 10) * 10), walkMinutes: Math.max(1, Math.ceil(m / WALK_METERS_PER_MINUTE)) };
}

export async function nearbyOf(restaurant: RestaurantPoint, customer: CustomerPoint): Promise<Nearby | null> {
  if (restaurant.pickupLat === null || customer.lat === undefined) return null; // nothing to measure: do not load the map for it
  const map = await walkingMap();
  return map && nearbyOn(map, restaurant, customer);
}

/**
 * "Restoran olib keladi" (free, on foot) is a promise only next door (owner 2026-12-28): from 500 m and more nobody ever walked, a courier came and was paid.
 * An unknown distance (no point of the restaurant or of the customer) is not a promise either.
 */
export const walkingOffered = (restaurant: { walkingDeliveryEnabled: boolean }, nearby: Nearby | null): boolean => restaurant.walkingDeliveryEnabled && nearby !== null;
