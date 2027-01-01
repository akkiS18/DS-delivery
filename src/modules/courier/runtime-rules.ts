import { distanceMeters, type LatLng } from './geo.js';

/**
 * DS Kuryer K2: pure courier runtime rules (no database).
 * Owner decisions 2026-11-29 (docs/PLAN_COURIER_APP.md):
 *  - A courier goes offline automatically after 2 minutes of silence.
 *  - An offer gives 40 seconds to answer.
 *  - One courier may carry at most 2 orders, only from the same restaurant, and the second only before pressing "Taomni oldim".
 *  - "Yetkazildi" > 300 m from the customer point is allowed but flagged as suspicious for the admin.
 *  - "Mijoz olmadi" requires arriving first, waiting 10 minutes, and being within 300 m of the customer point.
 */
export const COURIER_STALE_MS = 120_000;
export const OFFER_TIMEOUT_SECONDS = 40;
export const MAX_CONCURRENT_DELIVERIES = 2;
export const SUSPICIOUS_DISTANCE_M = 300;
export const NO_SHOW_WAIT_SECONDS = 600;
export const NO_SHOW_MAX_DISTANCE_M = 300;

export interface OnlineCheckInput {
  isActive: boolean;
  isOnline: boolean;
  lastLocationAt: Date | null;
}

/** True when the courier is active, switched "Ishdaman" on, and pinged within the last 2 minutes. */
export function isCourierOnline(c: OnlineCheckInput, now = new Date()): boolean {
  if (!c.isActive || !c.isOnline || !c.lastLocationAt) return false;
  const ageMs = now.getTime() - c.lastLocationAt.getTime();
  return ageMs <= COURIER_STALE_MS;
}

/** A courier without an order may stand indoors where no satellite is seen: with GPS switched on he is believed to stand still this long. */
export const STILL_HERE_MS = 10 * 60_000;
/** A button pressed with an older point proves nothing about where he stands. */
export const STALE_FIX_MS = 5 * 60_000;

/**
 * When the courier was really at the point he sends. `ageMs` = how long ago the phone measured it, by the phone's own stopwatch, so a wrong clock
 * does not matter; an app before 2027-01 does not say and is believed. null = too old: nothing is written, and after 2 minutes he is silent.
 */
export function fixTime(i: { now: Date; ageMs?: number | null | undefined; gpsOn?: boolean | undefined; carrying?: boolean | undefined }): Date | null {
  const age = i.ageMs ?? 0;
  if (age <= COURIER_STALE_MS) return new Date(i.now.getTime() - age);
  // Shown as a minute old, never as "now".
  return i.gpsOn === true && i.carrying === false && age <= STILL_HERE_MS ? new Date(i.now.getTime() - COURIER_STALE_MS / 2) : null;
}
export const isStaleFix = (ageMs: number | null | undefined): boolean => (ageMs ?? 0) > STALE_FIX_MS;

/** "Yetib keldim" pressed on the way: the waiting does not count until he is really near. Without a point of the tap or of the customer the button is believed. */
export function arrivedFar(arrivedPoint: LatLng | null, customerPoint: LatLng | null): boolean {
  return arrivedPoint !== null && customerPoint !== null && distanceMeters(arrivedPoint, customerPoint) > NO_SHOW_MAX_DISTANCE_M;
}

export interface ActiveDeliverySummary {
  restaurantId: string;
  status: string;
  /** The next order lies on this one's way (same-way.ts). */
  sameWay: boolean;
}

/**
 * Whether this courier can accept one more delivery from `nextRestaurantId`.
 * Decision 20: at most 2 active orders, from the SAME restaurant, and only before pressing "Taomni oldim" (ASSIGNED).
 * Since 2026-12-27 also only when both customers are on one way.
 */
export function canTakeAnotherDelivery(active: readonly ActiveDeliverySummary[], nextRestaurantId: string): boolean {
  if (active.length === 0) return true;
  if (active.length >= MAX_CONCURRENT_DELIVERIES) return false;
  return active.every(d => d.restaurantId === nextRestaurantId && d.status === 'ASSIGNED' && d.sameWay);
}

export interface GpsAssessment {
  distanceM: number | null;
  suspicious: boolean;
}

/** Distance from courier GPS to customer point; > 300 m flags `suspicious` without blocking completion. */
export function deliveryGpsAssessment(courierPoint: LatLng, customerPoint: LatLng | null): GpsAssessment {
  if (!customerPoint) return { distanceM: null, suspicious: false };
  const distanceM = Math.round(distanceMeters(courierPoint, customerPoint));
  return { distanceM, suspicious: distanceM > SUSPICIOUS_DISTANCE_M };
}

export type NoShowCheck =
  | { ok: true; distanceM: number | null }
  | { ok: false; reason: 'NOT_ARRIVED' }
  /** He is at the door now, but "Yetib keldim" was pressed far away: the 10 minutes start now. */
  | { ok: false; reason: 'ARRIVED_FAR' }
  | { ok: false; reason: 'WAIT_NOT_OVER'; remainingSeconds: number }
  | { ok: false; reason: 'TOO_FAR'; distanceM: number };

/** Checks the 3 conditions for "Mijoz olmadi": arrived at address, waited >= 10 minutes, and within 300 m. */
export function noShowEligibility(input: {
  arrivedAt: Date | null;
  now: Date;
  courierPoint: LatLng;
  customerPoint: LatLng | null;
  arrivedPoint?: LatLng | null;
  waitSeconds?: number;
}): NoShowCheck {
  if (!input.arrivedAt) return { ok: false, reason: 'NOT_ARRIVED' };
  if (arrivedFar(input.arrivedPoint ?? null, input.customerPoint)) {
    const m = Math.round(distanceMeters(input.courierPoint, input.customerPoint!));
    return m > NO_SHOW_MAX_DISTANCE_M ? { ok: false, reason: 'TOO_FAR', distanceM: m } : { ok: false, reason: 'ARRIVED_FAR' };
  }
  const waitSeconds = input.waitSeconds ?? NO_SHOW_WAIT_SECONDS;
  const elapsedSeconds = Math.floor((input.now.getTime() - input.arrivedAt.getTime()) / 1000);
  if (elapsedSeconds < waitSeconds) {
    return { ok: false, reason: 'WAIT_NOT_OVER', remainingSeconds: waitSeconds - elapsedSeconds };
  }
  if (!input.customerPoint) return { ok: true, distanceM: null };
  const distanceM = Math.round(distanceMeters(input.courierPoint, input.customerPoint));
  if (distanceM > NO_SHOW_MAX_DISTANCE_M) return { ok: false, reason: 'TOO_FAR', distanceM };
  return { ok: true, distanceM };
}

export interface BalanceDeliveryInput {
  status: string;
  deliveryFeeSom: number;
  dsShareSom: number;
  foodCashSom: number;
  feeCashSom: number;
  completedAt: Date | null;
}

export interface CourierBalanceSummary {
  /** The courier's account with DS; below zero = he owes DS (ledger-rules.ts). */
  balanceSom: number;
  earnedTodaySom: number;
  cashFoodHeldSom: number;
  dsShareDebtSom: number;
  cashHeldTotalSom: number;
  cardEarningDueSom: number;
  netPayoutDueSom: number;
  cashLimitSom: number;
  cashBlocked: boolean;
}

/**
 * K2 balance snapshot (before K5 persistent settlements/handovers are added):
 *  - `earnedTodaySom`: courier's net delivery earnings (`deliveryFeeSom - dsShareSom`) for DELIVERED/NO_SHOW since `todayStart`.
 *  - `cashFoodHeldSom`: food cash collected on DELIVERED cash orders (held for DS).
 *  - `dsShareDebtSom`: DS's share on DELIVERED cash-fee orders (`feeCashSom > 0`).
 *  - `cashHeldTotalSom`: total cash the courier holds (`cashFoodHeldSom + dsShareDebtSom`).
 *  - `cardEarningDueSom`: net earnings on card-fee DELIVERED orders (`feeCashSom === 0`) + NO_SHOW orders.
 *  - `netPayoutDueSom`: `max(0, cardEarningDueSom - dsShareDebtSom)`.
 *  - `cashBlocked`: true when `cashHeldTotalSom >= cashLimitSom`.
 */
export function summarizeCourierBalance(input: {
  deliveries: readonly BalanceDeliveryInput[];
  todayStart: Date;
  cashLimitSom: number;
}): Omit<CourierBalanceSummary, 'balanceSom'> {
  let earnedTodaySom = 0;
  let cashFoodHeldSom = 0;
  let dsShareDebtSom = 0;
  let cardEarningDueSom = 0;

  for (const d of input.deliveries) {
    if (d.status !== 'DELIVERED' && d.status !== 'NO_SHOW') continue;
    const courierNet = Math.max(0, d.deliveryFeeSom - d.dsShareSom);
    if (d.completedAt && d.completedAt >= input.todayStart) {
      earnedTodaySom += courierNet;
    }
    if (d.status === 'DELIVERED') {
      if (d.feeCashSom > 0) {
        const dueSom = d.deliveryFeeSom - d.dsShareSom - d.feeCashSom; // as in ledger-rules.ts
        cardEarningDueSom += Math.max(0, dueSom);
        dsShareDebtSom += Math.max(0, -dueSom);
      } else {
        cardEarningDueSom += courierNet;
      }
    } else if (d.status === 'NO_SHOW') {
      // Decision 9: on no-show, food is returned on cash orders (no food cash held) and DS pays the courier's delivery fee.
      cardEarningDueSom += courierNet;
    }
  }

  const cashHeldTotalSom = cashFoodHeldSom + dsShareDebtSom;
  const netPayoutDueSom = Math.max(0, cardEarningDueSom - dsShareDebtSom);
  return {
    earnedTodaySom,
    cashFoodHeldSom,
    dsShareDebtSom,
    cashHeldTotalSom,
    cardEarningDueSom,
    netPayoutDueSom,
    cashLimitSom: input.cashLimitSom,
    cashBlocked: false,
  };
}
