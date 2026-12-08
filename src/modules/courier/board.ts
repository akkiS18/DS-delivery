import { db } from '../../lib/db.js';
import { isSupportAdmin } from '../support/service.js';
import { boardPosition, boardState, boardTotals, sortBoard, type BoardMoney, type BoardPoint, type BoardState } from './board-rules.js';
import type { LatLng } from './geo.js';
import { loadBalancesForCouriers } from './ledger.js';
import { getLiveLocation } from './live-location.js';
import { isCourierOnline } from './runtime-rules.js';
import { loadCourierSettings } from './settings.js';
import { isBlocked } from './watchdog-rules.js';

export interface BoardCourier {
  id: string; name: string; phone: string; transport: string; isActive: boolean;
  state: BoardState;
  dutyOffReason: string | null;
  blockedUntil: string | null;
  position: BoardPoint | null;
  active: Array<{ deliveryId: string; orderCode: string; status: string; restaurantName: string }>;
  activeCount: number;
  money: BoardMoney;
}

/**
 * K8 (owner 2026-12-05): the admin "Kuryerlar xaritasi": every courier with where he is, what he carries, the money on his account
 * (card earnings DS owes him), DS's share he owes, and the net payout. Polled by the admin app every 10 seconds.
 */
export async function adminCourierBoard(adminId: string, now = new Date()) {
  if (!isSupportAdmin(adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const [settings, couriers, active, zones] = await Promise.all([
    loadCourierSettings(),
    db.courier.findMany({
      select: {
        id: true, name: true, phone: true, transport: true, isActive: true, isOnline: true, lastLat: true, lastLng: true, lastLocationAt: true,
        blockedUntil: true, dutyOffReason: true, cashLimitSom: true,
      },
    }),
    db.courierDelivery.findMany({
      where: { status: { in: ['ASSIGNED', 'PICKED_UP'] }, courierId: { not: null } },
      orderBy: { assignedAt: 'asc' },
      select: { id: true, courierId: true, status: true, order: { select: { code: true, restaurant: { select: { name: true } } } } },
    }),
    db.deliveryZone.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, polygon: true } }),
  ]);
  const balances = await loadBalancesForCouriers(
    db,
    couriers.map(c => ({ id: c.id, cashLimitSom: c.cashLimitSom ?? settings.defaultCashLimitSom })),
    now,
  );
  const nowMs = now.getTime();
  const rows: BoardCourier[] = [];
  for (const c of couriers) {
    const mine = active.filter(d => d.courierId === c.id);
    const b = balances.get(c.id);
    const money: BoardMoney = {
      cardEarningDueSom: b?.cardEarningDueSom ?? 0, dsShareDebtSom: b?.dsShareDebtSom ?? 0, netPayoutDueSom: b?.netPayoutDueSom ?? 0,
      cashFoodHeldSom: b?.cashFoodHeldSom ?? 0, earnedTodaySom: b?.earnedTodaySom ?? 0,
    };
    const hasMoney = money.cardEarningDueSom > 0 || money.dsShareDebtSom > 0 || money.cashFoodHeldSom > 0;
    if (!c.isActive && mine.length === 0 && !hasMoney) continue; // switched off and settled: nothing to watch
    const live = getLiveLocation(c.id, nowMs);
    const liveAtMs = live ? Date.parse(live.updatedAt) : null;
    const freshestAt = liveAtMs !== null && (!c.lastLocationAt || liveAtMs > c.lastLocationAt.getTime()) ? new Date(liveAtMs) : c.lastLocationAt;
    const blocked = isBlocked(c.blockedUntil, now);
    const state = boardState({
      isOnline: c.isOnline,
      effectiveOnline: isCourierOnline({ isActive: c.isActive, isOnline: c.isOnline, lastLocationAt: freshestAt }, now),
      blocked,
      activeCount: mine.length,
    });
    rows.push({
      id: c.id, name: c.name, phone: c.phone, transport: c.transport, isActive: c.isActive,
      state,
      dutyOffReason: c.isOnline ? null : c.dutyOffReason,
      blockedUntil: blocked ? c.blockedUntil!.toISOString() : null,
      position: boardPosition({
        onDutyOrCarrying: c.isOnline || mine.length > 0,
        live: live && liveAtMs !== null ? { lat: live.lat, lng: live.lng, atMs: liveAtMs } : null,
        stored: { lat: c.lastLat, lng: c.lastLng, at: c.lastLocationAt },
        nowMs,
      }),
      active: mine.map(d => ({ deliveryId: d.id, orderCode: d.order.code, status: d.status, restaurantName: d.order.restaurant.name })),
      activeCount: mine.length,
      money,
    });
  }
  const sorted = sortBoard(rows);
  return {
    serverNow: now.toISOString(),
    totals: boardTotals(sorted),
    couriers: sorted,
    zones: zones.map(z => ({ id: z.id, name: z.name, polygon: (Array.isArray(z.polygon) ? z.polygon : []) as unknown as LatLng[] })),
  };
}
