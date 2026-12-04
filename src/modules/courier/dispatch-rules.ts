import { distanceMeters, type LatLng } from './geo.js';
import {
  canTakeAnotherDelivery,
  isCourierOnline,
  OFFER_TIMEOUT_SECONDS,
  type ActiveDeliverySummary,
} from './runtime-rules.js';

/**
 * DS Kuryer K3: pure dispatch rules (no database).
 * Owner decisions 2026-11-29 (docs/PLAN_COURIER_APP.md):
 *  - Offers go to the nearest online courier (straight-line distance to the restaurant).
 *  - Each courier gets 40 seconds before moving to the next nearest courier.
 *  - If nobody accepts in a round, re-offer from the beginning and alert the admin; escalate at 10 minutes.
 */
export const OFFER_TIMEOUT_MS = OFFER_TIMEOUT_SECONDS * 1000;
export const ADMIN_ESCALATION_MS = 10 * 60_000;

export interface DispatchCandidate {
  id: string;
  isActive: boolean;
  isOnline: boolean;
  lastLat: number | null;
  lastLng: number | null;
  lastLocationAt: Date | null;
  hasPendingOffer: boolean;
  activeDeliveries: readonly ActiveDeliverySummary[];
  cashBlocked: boolean;
}

export interface PickedCandidate {
  courierId: string;
  distanceM: number | null;
}

/**
 * Picks the nearest eligible online courier not yet tried in this round.
 * Couriers with a finite distance sort before those without coordinates; ties break by courier id ascending.
 */
export function pickNearestCandidate(input: {
  restaurantPoint: LatLng | null;
  restaurantId: string;
  isCashOrder: boolean;
  candidates: readonly DispatchCandidate[];
  triedInRound: ReadonlySet<string>;
  now?: Date;
}): PickedCandidate | null {
  const now = input.now ?? new Date();
  const eligible: Array<{ courierId: string; distanceM: number | null }> = [];

  for (const c of input.candidates) {
    if (!isCourierOnline(c, now)) continue;
    if (c.hasPendingOffer) continue;
    if (input.triedInRound.has(c.id)) continue;
    if (!canTakeAnotherDelivery(c.activeDeliveries, input.restaurantId)) continue;
    if (input.isCashOrder && c.cashBlocked) continue;

    const distanceM =
      input.restaurantPoint && c.lastLat !== null && c.lastLng !== null
        ? Math.round(distanceMeters(input.restaurantPoint, [c.lastLat, c.lastLng]))
        : null;
    eligible.push({ courierId: c.id, distanceM });
  }

  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    if (a.distanceM !== null && b.distanceM !== null) {
      return a.distanceM !== b.distanceM ? a.distanceM - b.distanceM : a.courierId.localeCompare(b.courierId);
    }
    if (a.distanceM !== null) return -1;
    if (b.distanceM !== null) return 1;
    return a.courierId.localeCompare(b.courierId);
  });

  return eligible[0]!;
}

/** True once search has lasted >= 10 minutes without an escalation alert yet. */
export function shouldEscalateSearch(input: {
  searchStartedAt: Date;
  adminEscalatedAt: Date | null;
  now?: Date;
}): boolean {
  if (input.adminEscalatedAt !== null) return false;
  const now = input.now ?? new Date();
  return now.getTime() - input.searchStartedAt.getTime() >= ADMIN_ESCALATION_MS;
}
