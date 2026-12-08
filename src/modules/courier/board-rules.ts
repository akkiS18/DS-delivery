/**
 * DS Kuryer K8 (owner 2026-12-05): pure rules of the admin "Kuryerlar xaritasi" board: who is where, what he carries, what is on his account
 * and what he owes DS. No database here, so it is unit-tested.
 */

export type BoardState = 'DELIVERING' | 'ONLINE' | 'GPS_STALE' | 'OFF' | 'BLOCKED';

/** Order of the list: carrying food first, then free couriers on duty, then the rest. */
export const BOARD_ORDER: readonly BoardState[] = ['DELIVERING', 'ONLINE', 'GPS_STALE', 'OFF', 'BLOCKED'];

export function boardState(c: { isOnline: boolean; effectiveOnline: boolean; blocked: boolean; activeCount: number }): BoardState {
  if (c.activeCount > 0) return 'DELIVERING';
  if (c.blocked) return 'BLOCKED';
  if (!c.isOnline) return 'OFF';
  return c.effectiveOnline ? 'ONLINE' : 'GPS_STALE';
}

export interface BoardPoint { lat: number; lng: number; at: string; ageSec: number }

/**
 * Where to draw the courier: the fresher of the in-memory live fix and the stored one. Only while he is on duty or carries an order;
 * an off-duty courier's last place is not shown (the privacy policy promises idle time is not tracked).
 */
export function boardPosition(input: {
  onDutyOrCarrying: boolean;
  live: { lat: number; lng: number; atMs: number } | null;
  stored: { lat: number | null; lng: number | null; at: Date | null };
  nowMs: number;
}): BoardPoint | null {
  if (!input.onDutyOrCarrying) return null;
  const stored = input.stored.lat !== null && input.stored.lng !== null && input.stored.at
    ? { lat: input.stored.lat, lng: input.stored.lng, atMs: input.stored.at.getTime() }
    : null;
  const best = input.live && (!stored || input.live.atMs >= stored.atMs) ? input.live : stored;
  if (!best) return null;
  return { lat: best.lat, lng: best.lng, at: new Date(best.atMs).toISOString(), ageSec: Math.max(0, Math.round((input.nowMs - best.atMs) / 1000)) };
}

export interface BoardMoney { cardEarningDueSom: number; dsShareDebtSom: number; netPayoutDueSom: number; cashFoodHeldSom: number; earnedTodaySom: number }

export function boardTotals(rows: ReadonlyArray<{ state: BoardState; activeCount: number; money: BoardMoney }>) {
  return {
    couriers: rows.length,
    onDuty: rows.filter(r => r.state === 'DELIVERING' || r.state === 'ONLINE' || r.state === 'GPS_STALE').length,
    delivering: rows.filter(r => r.state === 'DELIVERING').length,
    activeOrders: rows.reduce((s, r) => s + r.activeCount, 0),
    cardEarningDueSom: rows.reduce((s, r) => s + r.money.cardEarningDueSom, 0),
    dsShareDebtSom: rows.reduce((s, r) => s + r.money.dsShareDebtSom, 0),
    netPayoutDueSom: rows.reduce((s, r) => s + r.money.netPayoutDueSom, 0),
    earnedTodaySom: rows.reduce((s, r) => s + r.money.earnedTodaySom, 0),
  };
}

export function sortBoard<T extends { state: BoardState; name: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => BOARD_ORDER.indexOf(a.state) - BOARD_ORDER.indexOf(b.state) || a.name.localeCompare(b.name));
}
