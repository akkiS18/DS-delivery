import { randomInt } from 'node:crypto';
import { drivingMeters } from '../orders/driving.js';
import { getLiveLocation, LIVE_STALE_MS } from './live-location.js';

/** A new code for every assignment, so a courier who lost the order cannot use the one he heard. */
export const newHandoverCode = (): string => String(randomInt(0, 1000)).padStart(3, '0');

/** Average town speed, metres a minute: a wrong promise costs more than a modest one, so all of them are on the slow side. */
const SPEED: Record<string, number> = { FOOT: 75, BIKE: 200, MOTO: 400, CAR: 350 };
/** Closer than this = he is at the door; GPS cannot tell more. */
export const AT_DOOR_M = 80;

export interface Arrival {
  /** Whole minutes, at least 1; 0 = at the restaurant. */
  minutes: number;
  meters: number;
  /** 0..1, how much of the way is behind; null when the start is not known. */
  progress: number | null;
}

/** Pure. */
export function arrivalOf(meters: number, startMeters: number | null, transport: string | null): Arrival {
  if (meters <= AT_DOOR_M) return { minutes: 0, meters, progress: 1 };
  const progress = startMeters !== null && startMeters > 0 ? Math.round(Math.min(1, Math.max(0, 1 - meters / startMeters)) * 100) / 100 : null;
  return { minutes: Math.max(1, Math.ceil(meters / (SPEED[transport ?? ''] ?? SPEED.CAR!))), meters, progress };
}

export interface ArrivalInput {
  courierId: string | null;
  transport: string | null;
  assignedLat: number | null;
  assignedLng: number | null;
  last: { lat: number | null; lng: number | null; at: Date | null } | null;
  restaurant: { lat: number | null; lng: number | null };
}

/** How soon the courier reaches the restaurant; null when his place is not known right now (never guessed from an old one). */
export async function courierArrival(d: ArrivalInput, now = new Date()): Promise<Arrival | null> {
  if (!d.courierId) return null;
  const stored = d.last?.at && now.getTime() - d.last.at.getTime() <= LIVE_STALE_MS ? d.last : null;
  const at = getLiveLocation(d.courierId, now.getTime()) ?? stored;
  if (!at) return null;
  const [meters, start] = await Promise.all([
    drivingMeters(at.lat, at.lng, d.restaurant.lat, d.restaurant.lng),
    drivingMeters(d.assignedLat, d.assignedLng, d.restaurant.lat, d.restaurant.lng),
  ]);
  return meters === null ? null : arrivalOf(meters, start, d.transport);
}
