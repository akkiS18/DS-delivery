import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { db } from '../../lib/db.js';
import { isProblem } from '../miniapp/restaurant-order.js';
import { realOrdersOnly } from '../ratings/service.js';
import { customerCloseReason } from '../restaurant/close-reason.js';
import { DEFAULT_TIMEZONE, isValidTimezone, localTime } from './hours.js';

/**
 * "O‘tkazib yuborilgan buyurtmalar" (owner decision 2026-12-22): orders the restaurant lost by itself, why, and how much money that was.
 * What counts as lost is the SAME rule that orders the restaurant list in the customer app (isProblem), so both always tell one story.
 * An order the customer gave up on is never here.
 */
export const missedQuerySchema = z.object({ period: z.enum(['TODAY', 'WEEK', 'MONTH']).default('WEEK') }).strict();
export type MissedPeriod = z.output<typeof missedQuerySchema>['period'];
export type MissedReason = 'NO_ANSWER' | 'OUT_OF_STOCK' | 'PRICE_CHANGED' | 'RESTAURANT_CLOSED' | 'CANNOT_FULFIL' | 'OTHER';

/** A shorter silence is an ordinary network hiccup or a phone that sleeps between two requests. */
export const OFFLINE_GAP_MS = 5 * 60_000;
const GAP_KEEP_MS = 100 * 86_400_000;
const DAY_MS = 86_400_000;
const MAX_ROWS = 200;

/**
 * Called when a phone of the restaurant speaks to the server: if NO phone did for a while, that silence is written down. Must run before the
 * session's lastSeenAt is refreshed. Never throws: a report must not stop anybody from working.
 */
export async function noteOfflineGap(restaurantId: string, now: Date): Promise<void> {
  try {
    const { _max } = await db.restaurantSession.aggregate({ where: { restaurantId }, _max: { lastSeenAt: true } });
    const from = _max.lastSeenAt;
    if (!from || now.getTime() - from.getTime() < OFFLINE_GAP_MS) return;
    await db.restaurantOfflineGap.createMany({ data: [{ restaurantId, fromAt: from, toAt: now }], skipDuplicates: true });
    await db.restaurantOfflineGap.deleteMany({ where: { restaurantId, toAt: { lt: new Date(now.getTime() - GAP_KEEP_MS) } } });
  } catch (e) { console.error('Aloqasiz vaqtni yozib bo‘lmadi:', e instanceof Error ? e.message : e); }
}

/** Pure. The first moment of the period in the restaurant's own time zone: today, the last 7 days with today, or this calendar month. */
export function periodStart(period: MissedPeriod, now: Date, timezone: string): Date {
  const tz = isValidTimezone(timezone) ? timezone : DEFAULT_TIMEZONE;
  const day = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, day: 'numeric' }).format(now));
  const midnight = now.getTime() - localTime(now, tz).minutes * 60_000 - (now.getTime() % 60_000);
  return new Date(midnight - (period === 'TODAY' ? 0 : period === 'WEEK' ? 6 : day - 1) * DAY_MS);
}

export interface Gap { fromAt: Date; toAt: Date }
/** Pure. Was the restaurant unreachable for at least half of the time this order waited for an answer? */
export function wasOffline(order: { from: Date; to: Date }, gaps: readonly Gap[]): boolean {
  const total = order.to.getTime() - order.from.getTime();
  if (total <= 0) return gaps.some(g => g.fromAt <= order.from && g.toAt > order.from);
  const covered = gaps.reduce((s, g) => s + Math.max(0, Math.min(g.toAt.getTime(), order.to.getTime()) - Math.max(g.fromAt.getTime(), order.from.getTime())), 0);
  return covered * 2 >= total;
}

const hhmm = (minutes: number): string => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
/** Pure. The whole hours the orders fell into ("13:00".."14:00"); null when they are spread too wide to name one stretch. */
export function clockRange(times: readonly Date[], timezone: string): { from: string; to: string } | null {
  if (times.length === 0) return null;
  const m = times.map(t => localTime(t, timezone).minutes);
  const from = Math.floor(Math.min(...m) / 60) * 60;
  const to = (Math.floor(Math.max(...m) / 60) + 1) * 60;
  return to - from > 180 ? null : { from: hhmm(from), to: hhmm(to) };
}

const LOST: Prisma.OrderWhereInput = {
  OR: [
    { status: { in: ['RESTAURANT_REJECTED', 'RESTAURANT_EXPIRED'] } },
    { status: 'CANCELLED', cancelReason: { startsWith: 'RESTAURANT_' } },
    { status: 'PAYMENT_EXPIRED', payment: { is: { method: 'CASH' } } },
  ],
};

export async function missedReport(restaurantId: string, period: MissedPeriod, now = new Date()) {
  const { timezone } = await db.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { timezone: true } });
  const from = periodStart(period, now, timezone);
  const scope: Prisma.OrderWhereInput = { restaurantId, createdAt: { gte: from, lte: now }, isDemo: false, ...realOrdersOnly() };
  const [rows, acceptedCount, gaps] = await Promise.all([
    db.order.findMany({
      where: { ...scope, ...LOST }, orderBy: { createdAt: 'desc' },
      select: {
        id: true, code: true, createdAt: true, updatedAt: true, status: true, totalSom: true, cancelReason: true, rejectReason: true, payment: { select: { method: true } },
        events: { where: { toStatus: { in: ['RESTAURANT_EXPIRED', 'PAYMENT_EXPIRED'] } }, orderBy: { createdAt: 'asc' }, take: 1, select: { createdAt: true } },
      },
    }),
    // Accepted = the restaurant took it: it is being cooked, on its way or done.
    db.order.count({ where: { ...scope, status: { in: ['PREPARING', 'READY', 'DELIVERY_ASSUMED', 'COMPLETED'] } } }),
    db.restaurantOfflineGap.findMany({ where: { restaurantId, toAt: { gte: from } }, select: { fromAt: true, toAt: true } }),
  ]);
  const lost = rows
    .filter(o => isProblem({ status: o.status, cancelReason: o.cancelReason, cash: o.payment?.method === 'CASH' }) === true)
    .map(o => {
      const reason: MissedReason = customerCloseReason(o) ?? (o.status === 'RESTAURANT_EXPIRED' || o.status === 'PAYMENT_EXPIRED' ? 'NO_ANSWER' : 'OTHER');
      return { row: o, reason, offline: reason === 'NO_ANSWER' && wasOffline({ from: o.createdAt, to: o.events[0]?.createdAt ?? o.updatedAt }, gaps) };
    });
  const counts = new Map<MissedReason, number>();
  for (const l of lost) counts.set(l.reason, (counts.get(l.reason) ?? 0) + 1);
  const offline = lost.filter(l => l.offline);
  return {
    period, from: from.toISOString(),
    lostSom: lost.reduce((s, l) => s + l.row.totalSom, 0), lostCount: lost.length, acceptedCount,
    reasons: [...counts].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    offline: offline.length ? { count: offline.length, range: clockRange(offline.map(l => l.row.createdAt), timezone) } : null,
    orders: lost.slice(0, MAX_ROWS).map(l => ({ id: l.row.id, code: l.row.code, createdAt: l.row.createdAt.toISOString(), totalSom: l.row.totalSom, reason: l.reason, offline: l.offline })),
  };
}
