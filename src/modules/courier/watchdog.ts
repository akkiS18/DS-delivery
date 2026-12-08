import { db } from '../../lib/db.js';
import { escapeHtml } from '../legal/pages.js';
import { notifyAdmins } from '../admin-platform/service.js';
import { mapLinks } from '../taxi/map-links.js';
import { clearLiveLocation, getLiveLocation } from './live-location.js';
import { computePendingDeliveryStats, purgeOldTrackPoints } from './track.js';
import {
  APP_ALIVE_MS,
  assessActiveDelivery,
  MISSED_OFFERS_LIMIT,
  missedOffersStreak,
  type WatchdogAssessment,
} from './watchdog-rules.js';

/**
 * DS Kuryer K8 watchdog (runs inside the courier worker cycle): silent couriers on an active delivery, late pickup / delivery, automatic
 * return to the search when a courier vanished before taking the food, couriers ignoring offers, route statistics and raw-point retention.
 * Every state change runs in one transaction under the Order + CourierDelivery row locks and re-checks the situation inside the lock
 * (a GPS ping that arrived meanwhile wins). Telegram messages are sent after the transaction.
 */
export interface WatchdogStats {
  silentAlerts: number;
  escalations: number;
  back: number;
  lateAlerts: number;
  statsComputed: number;
}

const minutes = (ms: number): number => Math.max(1, Math.round(ms / 60_000));

function freshestLocationAt(courierId: string, dbAt: Date | null, now: Date): Date | null {
  const live = getLiveLocation(courierId, now.getTime());
  const liveAt = live ? new Date(live.updatedAt) : null;
  if (!liveAt) return dbAt;
  if (!dbAt) return liveAt;
  return liveAt > dbAt ? liveAt : dbAt;
}

let lastPurgeMs = 0;

export async function runCourierWatchdogCycle(now = new Date()): Promise<WatchdogStats> {
  const stats: WatchdogStats = { silentAlerts: 0, escalations: 0, back: 0, lateAlerts: 0, statsComputed: 0 };
  const alerts: string[] = [];

  const active = await db.courierDelivery.findMany({
    where: { status: { in: ['ASSIGNED', 'PICKED_UP'] }, courierId: { not: null } },
    orderBy: { updatedAt: 'asc' },
    take: 200,
    select: { id: true, orderId: true },
  });

  for (const row of active) {
    const out = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${row.orderId} FOR UPDATE`;
      await tx.$queryRaw`SELECT "id" FROM "CourierDelivery" WHERE "id" = ${row.id} FOR UPDATE`;
      const d = await tx.courierDelivery.findUnique({
        where: { id: row.id },
        include: {
          courier: {
            select: {
              id: true, name: true, phone: true, lastLat: true, lastLng: true, lastLocationAt: true,
              sessions: { where: { revokedAt: null }, orderBy: { lastSeenAt: 'desc' }, take: 1, select: { lastSeenAt: true } },
            },
          },
          order: { select: { id: true, code: true, status: true, readyAt: true, restaurant: { select: { name: true } } } },
        },
      });
      if (!d || !d.courier || (d.status !== 'ASSIGNED' && d.status !== 'PICKED_UP')) return null;
      const c = d.courier;
      const a: WatchdogAssessment = assessActiveDelivery({
        status: d.status,
        assignedAt: d.assignedAt,
        pickedUpAt: d.pickedUpAt,
        arrivedAt: d.arrivedAt,
        orderReadyAt: d.order.status === 'READY' ? d.order.readyAt : null,
        lastLocationAt: freshestLocationAt(c.id, c.lastLocationAt, now),
        silentAlertedAt: d.silentAlertedAt,
        silentEscalatedAt: d.silentEscalatedAt,
        pickupLateAlertedAt: d.pickupLateAlertedAt,
        deliveryLateAlertedAt: d.deliveryLateAlertedAt,
        now,
      });
      if (a.silent === 'NONE' && !a.pickupLate && !a.deliveryLate) return null;

      const lastSeen = c.sessions[0]?.lastSeenAt ?? null;
      const appAlive = lastSeen !== null && now.getTime() - lastSeen.getTime() <= APP_ALIVE_MS;
      const where = c.lastLat !== null && c.lastLng !== null ? mapLinks(c.lastLat, c.lastLng) : null;
      const who = `${escapeHtml(c.name)} (${escapeHtml(c.phone)})`;
      const head = `#${escapeHtml(d.order.code)} (${escapeHtml(d.order.restaurant.name)})`;
      const lastPlace = where ? ` Oxirgi joy: <a href="${where.google}">xaritada</a>.` : '';
      const why = appAlive ? 'Ilova ishlayapti, lekin GPS kelmayapti.' : 'Ilova bilan aloqa yo‘q (internet yoki telefon o‘chgan).';
      const texts: string[] = [];
      const event = async (action: string, details: Record<string, unknown>) => {
        await tx.orderEvent.create({
          data: { orderId: d.orderId, actorTelegramId: 'SYSTEM', actorType: 'SYSTEM', action, fromStatus: d.order.status, toStatus: d.order.status, details: { deliveryId: d.id, courierId: c.id, ...details } as object },
        });
      };

      const data: Record<string, Date | null> = {};
      if (a.silent === 'ALERT') {
        data.silentAlertedAt = now;
        await event('COURIER_SILENT', { silentSec: Math.round(a.silentMs / 1000), appAlive });
        const phase = d.status === 'ASSIGNED' ? 'taomni hali olmagan' : 'taom uning qo‘lida';
        texts.push(`📵 Kuryer jim ${head}: ${who} ${minutes(a.silentMs)} daqiqadan beri GPS yubormayapti (${phase}). ${why}${lastPlace} Qo‘ng‘iroq qiling.`);
      } else if (a.silent === 'ESCALATE') {
        data.silentEscalatedAt = now;
        if (!d.silentAlertedAt) data.silentAlertedAt = now;
        await event('COURIER_SILENT_ESCALATED', { silentSec: Math.round(a.silentMs / 1000), appAlive });
        texts.push(d.status === 'ASSIGNED'
          ? `🚨 Kuryer ${minutes(a.silentMs)} daqiqadan beri jim ${head}: ${who}, taomni hali olmagan. ${why}${lastPlace} ` +
            'Hech narsa avtomatik o‘zgarmadi. Qaror sizda: DS Admin ilovasida „Kuryerni almashtirish“ (ogohlantirishsiz) yoki „Kuryer yo‘qoldi“ (ogohlantirish bilan).'
          : `🚨 Kuryer ${minutes(a.silentMs)} daqiqadan beri yo‘q ${head}: ${who}, taom uning qo‘lida. ${why}${lastPlace} ` +
            'Aloqa bo‘lmasa, DS Admin ilovasida „Kuryer yo‘qoldi“ni bosing (qayta yetkazish yoki pulni qaytarish).');
      } else if (a.silent === 'BACK') {
        data.silentAlertedAt = null;
        data.silentEscalatedAt = null;
        await event('COURIER_BACK', {});
        texts.push(`✅ Kuryer qaytdi ${head}: ${who} yana GPS yubormoqda.`);
      }
      if (a.pickupLate) {
        data.pickupLateAlertedAt = now;
        await event('COURIER_PICKUP_LATE', {});
        texts.push(`⏰ Taom tayyor, lekin kuryer olmayapti ${head}: ${who} 20 daqiqadan beri restoranga yetib kelmadi.${lastPlace}`);
      }
      if (a.deliveryLate) {
        data.deliveryLateAlertedAt = now;
        await event('COURIER_DELIVERY_LATE', {});
        texts.push(`⏰ Yetkazish cho‘zildi ${head}: ${who} taomni 40 daqiqa oldin olgan, hali manzilga yetmagan.${lastPlace}`);
      }
      await tx.courierDelivery.update({ where: { id: d.id }, data });
      return { texts, kind: a.silent, late: a.pickupLate || a.deliveryLate };
    });
    if (!out) continue;
    alerts.push(...out.texts);
    if (out.kind === 'ALERT') stats.silentAlerts++;
    else if (out.kind === 'ESCALATE') stats.escalations++;
    else if (out.kind === 'BACK') stats.back++;
    if ('late' in out && out.late) stats.lateAlerts++;
  }

  stats.statsComputed = await computePendingDeliveryStats(now).catch(() => 0);
  if (now.getTime() - lastPurgeMs >= 3_600_000) {
    lastPurgeMs = now.getTime();
    await purgeOldTrackPoints(now).catch(() => 0);
  }

  if (alerts.length) await Promise.all(alerts.map(t => notifyAdmins(t).catch(() => undefined)));
  return stats;
}

/**
 * Called after an offer expired: a courier who left 3 offers in a row unanswered is switched off duty (no strike: the phone may be in a
 * pocket). The app shows why, and he switches "Ishdaman" on again when he is really working.
 */
export async function switchOffIfMissedOffers(courierId: string, now = new Date()): Promise<boolean> {
  const last = await db.courierOffer.findMany({
    where: { courierId, status: { in: ['ACCEPTED', 'DECLINED', 'EXPIRED'] } },
    orderBy: { offeredAt: 'desc' },
    take: MISSED_OFFERS_LIMIT,
    select: { status: true, offeredAt: true },
  });
  if (missedOffersStreak(last.map(o => o.status)) < MISSED_OFFERS_LIMIT) return false;
  const { count } = await db.courier.updateMany({
    where: { id: courierId, isOnline: true, OR: [{ onlineSince: null }, { onlineSince: { lte: last[MISSED_OFFERS_LIMIT - 1].offeredAt } }] },
    data: { isOnline: false, onlineSince: null, dutyOffReason: 'MISSED_OFFERS' },
  });
  if (count === 1) clearLiveLocation(courierId);
  return count === 1;
}
