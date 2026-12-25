import { db } from '../../lib/db.js';
import { kmFare, loadZoneData } from '../courier/quote.js';
import { fareOf, loadKmTariff } from '../courier/km-tariff.js';
import { loadSurge } from '../courier/surge.js';
import { drivingMeters } from '../orders/driving.js';
import { nearbyOf } from '../orders/nearby.js';
import { openState } from '../restaurant-operations/hours.js';

/**
 * The real courier price for the home banner "Kuryer narxi oldindan ko‘rinadi" (owner 2026-12-25): from the restaurant nearest by road to the
 * customer's own address, by the same tariff and surcharge as checkout. A restaurant next door is skipped (no courier goes there), and an open
 * one is preferred. Without an address on the map: the lowest price a way can cost now. null = the km tariff is off, so there is nothing to promise.
 */
export type HomeFare = { som: number; exact: true; roadM: number; restaurant: string } | { som: number; exact: false };

export async function homeFare(customer: { lat: number | null; lng: number | null } | null, now = new Date()): Promise<HomeFare | null> {
  const tariff = await loadKmTariff();
  if (!tariff.enabled) return null;
  if (customer && customer.lat !== null && customer.lng !== null) {
    const at = { lat: customer.lat, lng: customer.lng };
    const rows = await db.restaurant.findMany({
      where: { isActive: true, pickupLat: { not: null }, pickupLng: { not: null } }, take: 100,
      select: { name: true, pickupLat: true, pickupLng: true, isPaused: true, workingHours: true, timezone: true },
    });
    const ways = (await Promise.all(rows.map(async r => ({ r, open: !r.isPaused && openState(r, now).open, m: await drivingMeters(r.pickupLat, r.pickupLng, at.lat, at.lng) }))))
      .filter((w): w is typeof w & { m: number } => w.m !== null)
      .sort((a, b) => Number(b.open) - Number(a.open) || a.m - b.m);
    for (const { r } of ways) {
      if (await nearbyOf(r, at)) continue;
      const f = await kmFare(db, r, at);
      if (f) return { som: f.som, exact: true, roadM: f.roadM, restaurant: r.name };
    }
  }
  const [{ zones }, surge] = await Promise.all([loadZoneData(), loadSurge()]);
  return { som: fareOf(tariff, 0, [0, 0], zones, surge).som, exact: false };
}
