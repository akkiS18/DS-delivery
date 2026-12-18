/**
 * Option 3 restaurant ordering (owner decision 2026-12-17):
 * replaces the alphabetical tie-break + 1-rating monopoly with a fair, personalized order:
 *  1. Favorite boost from the customer's completed orders at each restaurant (plus a recency nudge);
 *  2. Proximity to the customer's saved address (`CustomerAddress.lat/lng` -> `Restaurant.pickupLat/pickupLng`),
 *     with neutral fallback when either point is missing;
 *  3. Mature rating bonus only once a restaurant has enough public ratings (`count >= minPublic`, default 5);
 *  4. Deterministic 3-hour fair rotation per customer key so every open restaurant surfaces near the top across the day.
 */
export const ROTATION_BUCKET_MS = 3 * 60 * 60_000;
const DAY_MS = 86_400_000;
const EARTH_RADIUS_KM = 6371;

export interface RestaurantOrderInput {
  id: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
}

export interface OrderHistoryStat {
  count: number;
  lastAt: Date | null;
}

export interface RestaurantOrderContext {
  customerKey: string;
  customerCoords?: { lat: number; lng: number } | null;
  orderCounts?: ReadonlyMap<string, OrderHistoryStat>;
  matureRatings?: ReadonlyMap<string, number>;
  priorMean?: number;
  now?: Date;
}

/** Pure great-circle distance in km between two WGS-84 points. */
export function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const h = s1 * s1 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * s2 * s2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Deterministic FNV-1a 32-bit hash in [0, 0.45), stable within a 3-hour window and rotating across windows. */
export function rotationScore(seedKey: string, restaurantId: string, now: Date): number {
  const bucket = Math.floor(now.getTime() / ROTATION_BUCKET_MS);
  const input = `${seedKey}:${bucket}:${restaurantId}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) / 0x1_0000_0000) * 0.45;
}

function favoriteScore(stat: OrderHistoryStat | undefined, now: Date): number {
  if (!stat || stat.count <= 0) return 0;
  const base = Math.min(1.2, 0.55 + 0.25 * Math.log2(stat.count));
  const recent = stat.lastAt && now.getTime() - stat.lastAt.getTime() <= 14 * DAY_MS ? 0.15 : 0;
  return base + recent;
}

function proximityScore(item: RestaurantOrderInput, customerCoords: { lat: number; lng: number } | null | undefined): number {
  if (!customerCoords || item.pickupLat == null || item.pickupLng == null) return 0.5;
  const km = haversineKm(customerCoords.lat, customerCoords.lng, item.pickupLat, item.pickupLng);
  return 1 / (1 + km / 2);
}

/** Pure. Returns a newly sorted array of restaurants without mutating the input. */
export function orderRestaurants<T extends RestaurantOrderInput>(items: readonly T[], ctx: RestaurantOrderContext): T[] {
  const now = ctx.now ?? new Date();
  const prior = ctx.priorMean ?? 4.3;
  return items
    .map(item => {
      const fav = favoriteScore(ctx.orderCounts?.get(item.id), now);
      const prox = proximityScore(item, ctx.customerCoords);
      const mature = ctx.matureRatings?.get(item.id);
      const rating = mature !== undefined ? (mature - prior) * 0.5 : 0;
      const rot = rotationScore(ctx.customerKey, item.id, now);
      return { item, score: fav + prox + rating + rot, rot };
    })
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.rot - a.rot))
    .map(x => x.item);
}
