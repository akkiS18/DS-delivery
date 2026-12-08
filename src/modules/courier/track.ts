import { db } from '../../lib/db.js';
import { escapeHtml } from '../legal/pages.js';
import { notifyAdmins } from '../admin-platform/service.js';
import { isSupportAdmin } from '../support/service.js';
import { isValidPoint } from './geo.js';
import {
  groupDeliveryStats,
  summarizeDeliveryTrack,
  TRACK_BATCH_MAX,
  TRACK_MAX_AGE_MS,
  TRACK_MAX_FUTURE_MS,
  type StatsGroup,
  type TrackPoint,
} from './track-stats.js';

/**
 * DS Kuryer K8: GPS points of deliveries (route statistics) and mock-location handling.
 * Privacy rule: a point is stored only when it falls inside one of the courier's own delivery windows (from "Olaman" to the end of the
 * delivery). Points from idle time are dropped. Raw points live 30 days; the per-delivery summary stays.
 */
export const TRACK_RETENTION_MS = 30 * 24 * 3_600_000;
/** Late uploads (offline buffer) are still matched to a delivery that ended this long ago. */
const LATE_UPLOAD_MS = 24 * 3_600_000;
/** The summary is computed this long after the delivery closed, so the phone's last buffered points can arrive first. */
export const STATS_DELAY_MS = 2 * 60_000;
const MOCK_ALERT_EVERY_MS = 3_600_000;
const ACTIVE = ['ASSIGNED', 'PICKED_UP'];

export interface IncomingTrackPoint {
  lat: number;
  lng: number;
  /** Phone time, epoch milliseconds. */
  at: number;
  accuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
  mock?: boolean;
}

interface Window { deliveryId: string; from: number; to: number }

function deliveryEnd(d: { status: string; deliveredAt: Date | null; noShowAt: Date | null; lostAt: Date | null; updatedAt: Date }): number {
  if (ACTIVE.includes(d.status)) return Number.POSITIVE_INFINITY;
  return (d.deliveredAt ?? d.noShowAt ?? d.lostAt ?? d.updatedAt).getTime();
}

/**
 * Stores a batch of points from the courier app. Idempotent: (courierId, recordedAt) is unique, a re-sent batch inserts nothing twice.
 * Returns how many points were kept, and whether a mock location was seen (the caller alerts the admins outside any transaction).
 */
export async function recordCourierTrack(input: { courierId: string; points: readonly IncomingTrackPoint[]; now?: Date }): Promise<{
  accepted: number; dropped: number; mock: boolean;
}> {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const valid = input.points.slice(0, TRACK_BATCH_MAX).filter(p =>
    isValidPoint(p.lat, p.lng) && Number.isFinite(p.at) && p.at >= nowMs - TRACK_MAX_AGE_MS && p.at <= nowMs + TRACK_MAX_FUTURE_MS);
  if (valid.length === 0) return { accepted: 0, dropped: input.points.length, mock: false };

  const minAt = Math.min(...valid.map(p => p.at));
  const deliveries = await db.courierDelivery.findMany({
    where: {
      courierId: input.courierId,
      assignedAt: { not: null, lte: new Date(Math.max(...valid.map(p => p.at))) },
      OR: [
        { status: { in: ACTIVE } },
        { deliveredAt: { gte: new Date(minAt) } },
        { noShowAt: { gte: new Date(minAt) } },
        { lostAt: { gte: new Date(minAt) } },
        { updatedAt: { gte: new Date(Math.max(minAt, nowMs - LATE_UPLOAD_MS)) } },
      ],
    },
    select: { id: true, status: true, assignedAt: true, deliveredAt: true, noShowAt: true, lostAt: true, updatedAt: true },
  });
  const windows: Window[] = deliveries.map(d => ({ deliveryId: d.id, from: d.assignedAt!.getTime(), to: deliveryEnd(d) }));
  const inWindows = (at: number): Window[] => windows.filter(w => at >= w.from && at <= w.to);

  const kept = valid.filter(p => inWindows(p.at).length > 0);
  const mockDeliveryIds = new Set<string>();
  for (const p of kept) if (p.mock) for (const w of inWindows(p.at)) mockDeliveryIds.add(w.deliveryId);

  if (kept.length) {
    await db.courierTrackPoint.createMany({
      data: kept.map(p => ({
        courierId: input.courierId,
        lat: p.lat,
        lng: p.lng,
        accuracyM: p.accuracy !== undefined && p.accuracy !== null && Number.isFinite(p.accuracy) && p.accuracy >= 0 ? p.accuracy : null,
        speedMps: p.speed !== undefined && p.speed !== null && Number.isFinite(p.speed) && p.speed >= 0 ? p.speed : null,
        heading: p.heading !== undefined && p.heading !== null && Number.isFinite(p.heading) ? p.heading : null,
        mock: p.mock === true,
        recordedAt: new Date(p.at),
      })),
      skipDuplicates: true,
    });
  }
  const anyMock = valid.some(p => p.mock === true);
  if (anyMock) await noteMockLocation({ courierId: input.courierId, now, deliveryIds: [...mockDeliveryIds] });
  return { accepted: kept.length, dropped: input.points.length - kept.length, mock: anyMock };
}

/**
 * The phone reported a fake (mock) location: remember it on the courier and on his active deliveries (their "Yetkazildi" becomes suspicious),
 * and tell the admins at most once an hour per courier. Never blocks by itself: the admin decides on a strike.
 */
export async function noteMockLocation(input: { courierId: string; now?: Date; deliveryIds?: readonly string[] }): Promise<void> {
  const now = input.now ?? new Date();
  const alert = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Courier" WHERE "id" = ${input.courierId} FOR UPDATE`;
    const c = await tx.courier.findUnique({ where: { id: input.courierId }, select: { name: true, phone: true, mockSeenAt: true } });
    if (!c) return null;
    await tx.courier.update({ where: { id: input.courierId }, data: { mockSeenAt: now } });
    await tx.courierDelivery.updateMany({
      where: {
        courierId: input.courierId,
        OR: [{ status: { in: ACTIVE } }, ...(input.deliveryIds?.length ? [{ id: { in: [...input.deliveryIds] } }] : [])],
      },
      data: { mockDetected: true },
    });
    const due = !c.mockSeenAt || now.getTime() - c.mockSeenAt.getTime() >= MOCK_ALERT_EVERY_MS;
    return due ? c : null;
  });
  if (alert) {
    await notifyAdmins(
      `🛰 Soxta GPS: kuryer ${escapeHtml(alert.name)} (${escapeHtml(alert.phone)}) telefonida soxta joylashuv ilovasi ishlayapti. ` +
      'Shu paytdagi „Yetkazildi“ shubhali deb belgilanadi. Kerak bo‘lsa, DS Admin ilovasida ogohlantirish bering.',
    ).catch(() => undefined);
  }
}

/** Computes the route summary of deliveries closed more than 2 minutes ago (a few per cycle). */
export async function computePendingDeliveryStats(now = new Date(), limit = 20): Promise<number> {
  const rows = await db.courierDelivery.findMany({
    where: {
      statsComputedAt: null,
      status: { in: ['DELIVERED', 'NO_SHOW', 'LOST'] },
      updatedAt: { lte: new Date(now.getTime() - STATS_DELAY_MS) },
    },
    orderBy: { updatedAt: 'asc' },
    take: limit,
    select: {
      id: true, status: true, courierId: true, assignedAt: true, pickedUpAt: true, arrivedAt: true,
      deliveredAt: true, noShowAt: true, lostAt: true,
    },
  });
  let done = 0;
  for (const d of rows) {
    const endAt = d.deliveredAt ?? d.noShowAt ?? d.lostAt ?? null;
    let points: TrackPoint[] = [];
    if (d.courierId && d.assignedAt && endAt) {
      const raw = await db.courierTrackPoint.findMany({
        where: { courierId: d.courierId, recordedAt: { gte: d.assignedAt, lte: endAt } },
        orderBy: { recordedAt: 'asc' },
        take: 20_000,
        select: { lat: true, lng: true, accuracyM: true, speedMps: true, mock: true, recordedAt: true },
      });
      points = raw.map(p => ({ lat: p.lat, lng: p.lng, accuracyM: p.accuracyM, speedMps: p.speedMps, mock: p.mock, atMs: p.recordedAt.getTime() }));
    }
    const s = summarizeDeliveryTrack({
      points,
      assignedAt: d.assignedAt,
      pickedUpAt: d.pickedUpAt,
      endAt,
      completed: d.status !== 'LOST',
    });
    const { count } = await db.courierDelivery.updateMany({
      where: { id: d.id, statsComputedAt: null },
      data: { ...s, statsComputedAt: now },
    });
    done += count;
  }
  return done;
}

/** Deletes raw points older than 30 days, in small batches (the summaries on CourierDelivery stay). */
export async function purgeOldTrackPoints(now = new Date(), batch = 5000): Promise<number> {
  const cutoff = new Date(now.getTime() - TRACK_RETENTION_MS);
  return db.$executeRaw`
    DELETE FROM "CourierTrackPoint" WHERE "id" IN (
      SELECT "id" FROM "CourierTrackPoint" WHERE "recordedAt" < ${cutoff} ORDER BY "recordedAt" LIMIT ${batch}
    )`;
}

// ------------------------------------------------------------------------------------------------ admin statistics

export interface AdminDeliveryStats {
  days: number;
  deliveries: number;
  zones: Record<string, string>;
  groups: StatsGroup[];
  couriers: Array<{
    courierId: string; name: string; deliveries: number; lost: number; noShow: number; suspicious: number; disputes: number;
    medianToCustomerMin: number | null; medianSpeedKmh: number | null;
  }>;
}

/** Zone-pair x transport delivery times and per-courier numbers for the last N days (only deliveries whose summary is computed). */
export async function adminDeliveryStats(adminId: string, days = 30, now = new Date()): Promise<AdminDeliveryStats> {
  if (!isSupportAdmin(adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const d = Math.max(1, Math.min(365, Math.floor(days)));
  const since = new Date(now.getTime() - d * 24 * 3_600_000);
  const rows = await db.courierDelivery.findMany({
    where: { statsComputedAt: { not: null }, status: { in: ['DELIVERED', 'NO_SHOW', 'LOST'] }, updatedAt: { gte: since } },
    take: 10_000,
    select: {
      status: true, transport: true, courierId: true, suspiciousDelivery: true, customerDisputeAt: true,
      toRestaurantSec: true, toCustomerSec: true, toCustomerDistanceM: true, avgSpeedKmh: true,
      courier: { select: { name: true } },
      order: { select: { courierFromZoneId: true, courierToZoneId: true } },
    },
  });
  const zoneIds = new Set<string>();
  for (const r of rows) {
    if (r.order.courierFromZoneId) zoneIds.add(r.order.courierFromZoneId);
    if (r.order.courierToZoneId) zoneIds.add(r.order.courierToZoneId);
  }
  const zones = zoneIds.size
    ? Object.fromEntries((await db.deliveryZone.findMany({ where: { id: { in: [...zoneIds] } }, select: { id: true, name: true } })).map(z => [z.id, z.name]))
    : {};
  const delivered = rows.filter(r => r.status === 'DELIVERED');
  const groups = groupDeliveryStats(delivered.map(r => ({
    fromZoneId: r.order.courierFromZoneId, toZoneId: r.order.courierToZoneId, transport: r.transport,
    toRestaurantSec: r.toRestaurantSec, toCustomerSec: r.toCustomerSec, toCustomerDistanceM: r.toCustomerDistanceM, avgSpeedKmh: r.avgSpeedKmh,
  })));

  const byCourier = new Map<string, typeof rows>();
  for (const r of rows) {
    if (!r.courierId) continue;
    const list = byCourier.get(r.courierId);
    if (list) list.push(r); else byCourier.set(r.courierId, [r]);
  }
  const couriers = [...byCourier.entries()].map(([courierId, list]) => {
    const ok = list.filter(r => r.status === 'DELIVERED');
    const g = groupDeliveryStats(ok.map(r => ({
      fromZoneId: null, toZoneId: null, transport: null,
      toRestaurantSec: r.toRestaurantSec, toCustomerSec: r.toCustomerSec, toCustomerDistanceM: r.toCustomerDistanceM, avgSpeedKmh: r.avgSpeedKmh,
    })))[0];
    return {
      courierId,
      name: list[0].courier?.name ?? '',
      deliveries: ok.length,
      lost: list.filter(r => r.status === 'LOST').length,
      noShow: list.filter(r => r.status === 'NO_SHOW').length,
      suspicious: list.filter(r => r.suspiciousDelivery).length,
      disputes: list.filter(r => r.customerDisputeAt !== null).length,
      medianToCustomerMin: g?.medianToCustomerMin ?? null,
      medianSpeedKmh: g?.medianSpeedKmh ?? null,
    };
  }).sort((a, b) => b.deliveries - a.deliveries);

  return { days: d, deliveries: delivered.length, zones, groups, couriers };
}

/** One delivery's route for the admin map (encoded polylines + summary). */
export async function adminDeliveryRoute(adminId: string, deliveryId: string) {
  if (!isSupportAdmin(adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const d = await db.courierDelivery.findUnique({
    where: { id: deliveryId },
    select: {
      id: true, status: true, transport: true, statsComputedAt: true,
      toRestaurantDistanceM: true, toCustomerDistanceM: true, toRestaurantSec: true, toCustomerSec: true,
      avgSpeedKmh: true, maxSpeedKmh: true, maxGapSec: true, trackPoints: true, mockPoints: true,
      toRestaurantRoute: true, toCustomerRoute: true,
      assignedLat: true, assignedLng: true, pickedUpLat: true, pickedUpLng: true, deliveredLat: true, deliveredLng: true,
      order: { select: { code: true, deliveryLat: true, deliveryLng: true, restaurant: { select: { name: true, pickupLat: true, pickupLng: true } } } },
    },
  });
  if (!d) throw new Error('YETKAZISH_TOPILMADI');
  return d;
}
