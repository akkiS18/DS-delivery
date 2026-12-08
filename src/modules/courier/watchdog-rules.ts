/**
 * DS Kuryer K8: pure rules for courier rule breaking (no database). Owner request 2026-12-05 (docs/PLAN_COURIER_APP.md, section K8):
 *  - 3 minutes without GPS on an active delivery -> admin alert (once per silence episode; "back" when GPS returns).
 *  - 5 minutes silent after "Olaman" but before "Taomni oldim" -> stronger admin alert. Owner 2026-12-05: no automatic strike and no automatic
 *    reassignment; the admin decides ("Kuryerni almashtirish" without a strike, or "Kuryer yo'qoldi" with one).
 *  - 15 minutes silent after "Taomni oldim" -> stronger admin alert, the admin may mark the courier lost.
 *  - Food ready 20 minutes and not picked up, or picked up 40 minutes and not at the address -> one admin alert each.
 *  - 3 offers in a row left unanswered -> the courier is switched off duty (no strike).
 *  - Strikes in the last 30 days: 1 = warning, 2 = 24 h block, 3+ = block until an admin lifts it.
 */
export const SILENT_ALERT_MS = 3 * 60_000;
/** Before "Taomni oldim": the second (stronger) alert. Nothing changes automatically. */
export const SILENT_ESCALATE_ASSIGNED_MS = 5 * 60_000;
/** After "Taomni oldim" (the food is with the courier). */
export const SILENT_ESCALATE_MS = 15 * 60_000;
/** GPS counts as "back" after an alert only when it is this fresh (avoids alert/back flapping on a weak signal). */
export const BACK_FRESH_MS = 60_000;
/** The app itself still talks to the server (session seen) within this window: then only GPS is missing. */
export const APP_ALIVE_MS = 60_000;
export const PICKUP_LATE_MS = 20 * 60_000;
export const DELIVERY_LATE_MS = 40 * 60_000;
export const MISSED_OFFERS_LIMIT = 3;
export const STRIKE_WINDOW_MS = 30 * 24 * 3_600_000;
export const BLOCK_24H_MS = 24 * 3_600_000;
/** "Until an administrator lifts it": a fixed far date keeps the column a plain timestamp. */
export const BLOCK_FOREVER = new Date('2100-01-01T00:00:00.000Z');

export type SilentAction = 'NONE' | 'ALERT' | 'ESCALATE' | 'BACK';

export interface WatchdogInput {
  status: string;
  assignedAt: Date | null;
  pickedUpAt: Date | null;
  arrivedAt: Date | null;
  orderReadyAt: Date | null;
  /** The freshest GPS time known (database or the in-memory live cache). */
  lastLocationAt: Date | null;
  silentAlertedAt: Date | null;
  silentEscalatedAt: Date | null;
  pickupLateAlertedAt: Date | null;
  deliveryLateAlertedAt: Date | null;
  now: Date;
}

export interface WatchdogAssessment {
  silent: SilentAction;
  silentMs: number;
  pickupLate: boolean;
  deliveryLate: boolean;
}

const t = (d: Date | null): number => (d ? d.getTime() : Number.NEGATIVE_INFINITY);

/**
 * What the watchdog must do with one active delivery right now. Silence is counted from the later of the last GPS fix and the start of the
 * current phase (accepting or picking up), so a courier who just pressed a button is never "silent" because of an old fix.
 */
export function assessActiveDelivery(i: WatchdogInput): WatchdogAssessment {
  const none: WatchdogAssessment = { silent: 'NONE', silentMs: 0, pickupLate: false, deliveryLate: false };
  if (i.status !== 'ASSIGNED' && i.status !== 'PICKED_UP') return none;
  const now = i.now.getTime();
  const phaseStart = i.status === 'ASSIGNED' ? t(i.assignedAt) : Math.max(t(i.pickedUpAt), t(i.assignedAt));
  const ref = Math.max(t(i.lastLocationAt), phaseStart);
  const silentMs = Number.isFinite(ref) ? Math.max(0, now - ref) : 0;

  let silent: SilentAction = 'NONE';
  if (silentMs < SILENT_ALERT_MS) {
    if (i.silentAlertedAt && silentMs < BACK_FRESH_MS) silent = 'BACK';
  } else {
    const escalateAt = i.status === 'ASSIGNED' ? SILENT_ESCALATE_ASSIGNED_MS : SILENT_ESCALATE_MS;
    if (silentMs >= escalateAt && !i.silentEscalatedAt) silent = 'ESCALATE';
    else if (!i.silentAlertedAt) silent = 'ALERT';
  }

  let pickupLate = false;
  if (i.status === 'ASSIGNED' && i.orderReadyAt && !i.pickupLateAlertedAt) {
    const from = Math.max(t(i.orderReadyAt), t(i.assignedAt));
    pickupLate = now - from >= PICKUP_LATE_MS;
  }
  let deliveryLate = false;
  if (i.status === 'PICKED_UP' && i.pickedUpAt && !i.arrivedAt && !i.deliveryLateAlertedAt) {
    deliveryLate = now - i.pickedUpAt.getTime() >= DELIVERY_LATE_MS;
  }
  return { silent, silentMs, pickupLate, deliveryLate };
}

/** Leading run of EXPIRED offers, newest first: how many offers in a row the courier left unanswered. */
export function missedOffersStreak(statusesNewestFirst: readonly string[]): number {
  let n = 0;
  for (const s of statusesNewestFirst) {
    if (s !== 'EXPIRED') break;
    n++;
  }
  return n;
}

export type StrikeLevel = 'WARN' | 'BLOCK_24H' | 'BLOCK';

/** Consequence of the active (not revoked) strikes of the last 30 days, counting the new one. */
export function strikeConsequence(activeStrikes: number, now: Date): { level: StrikeLevel; blockUntil: Date | null } {
  if (activeStrikes >= 3) return { level: 'BLOCK', blockUntil: BLOCK_FOREVER };
  if (activeStrikes === 2) return { level: 'BLOCK_24H', blockUntil: new Date(now.getTime() + BLOCK_24H_MS) };
  return { level: 'WARN', blockUntil: null };
}

/** A new block never shortens a longer one already in place. */
export function laterBlock(current: Date | null, next: Date | null): Date | null {
  if (!next) return current;
  if (!current) return next;
  return next.getTime() > current.getTime() ? next : current;
}

export const isBlocked = (blockedUntil: Date | null, now: Date): boolean => blockedUntil !== null && blockedUntil.getTime() > now.getTime();

export const STRIKE_KINDS = ['SILENT_ABANDON', 'LOST_WITH_ORDER', 'LATE', 'SUSPICIOUS_DELIVERY', 'CUSTOMER_COMPLAINT', 'MOCK_GPS', 'OTHER'] as const;
export type StrikeKind = typeof STRIKE_KINDS[number];
export const isStrikeKind = (k: unknown): k is StrikeKind => typeof k === 'string' && (STRIKE_KINDS as readonly string[]).includes(k);

export const STRIKE_LABEL: Record<StrikeKind, string> = {
  SILENT_ABANDON: 'Buyurtmani olib, jim qolib ketdi',
  LOST_WITH_ORDER: 'Taom bilan yo‘qoldi',
  LATE: 'Kechikdi',
  SUSPICIOUS_DELIVERY: 'Shubhali yetkazish',
  CUSTOMER_COMPLAINT: 'Mijoz shikoyati',
  MOCK_GPS: 'Soxta GPS',
  OTHER: 'Boshqa',
};

/** Food cost written to the courier's debt when he disappears with the food: card order = the food total; cash = 0 (he paid the restaurant). */
export function defaultLostDebtSom(input: { isCash: boolean; foodTotalSom: number }): number {
  return input.isCash ? 0 : Math.max(0, input.foodTotalSom);
}
