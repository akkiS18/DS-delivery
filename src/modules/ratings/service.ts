import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { isSupportAdmin } from '../support/service.js';
import { publicRatings } from './reviews.js';
import { rankingScore, ratingConfig } from './score.js';

/**
 * A customer rates the FOOD / restaurant of one delivered order (not the taxi). Rules (owner decisions 2026-10-26):
 * the app asks nothing at "Ha, oldim"; the card in the orders list offers the stars; 24 hours after the delivery to give or change the rating;
 * 1-3 stars may carry quick reasons; one rating per order. The stars also count in the public review of the restaurant (reviews.ts, 2026-12-22);
 * a note becomes public only from an app version whose form says so.
 */
export const RATE_WINDOW_MS = 24 * 60 * 60_000;
export const NOTE_MAX = 200;
export const RATING_REASONS = ['COLD', 'TASTELESS', 'WRONG_ITEM', 'PACKAGING', 'LATE_COOKING', 'OTHER'] as const;
export type RatingReason = (typeof RATING_REASONS)[number];
export const REASON_LABEL: Record<RatingReason, string> = {
  COLD: 'Sovuq edi', TASTELESS: 'Mazasiz', WRONG_ITEM: 'Noto‘g‘ri taom', PACKAGING: 'Qadoq', LATE_COOKING: 'Kech tayyorlandi', OTHER: 'Boshqa',
};

type Tx = Prisma.TransactionClient | typeof db;

/**
 * Order filter of everything a rating or a restaurant's record is counted from: on production an order marked as a test (paymentIsTest; also how
 * the owner's launch tests were archived on 2026-12-22) does not count. Local and staging run on MOCK payments, where every order is a test.
 */
export const realOrdersOnly = (env: NodeJS.ProcessEnv = process.env): { paymentIsTest?: false } =>
  (env.NODE_ENV === 'production' || (env.BOT_PAYMENT_MODE?.trim() || 'MOCK') === 'REAL' ? { paymentIsTest: false } : {});

/** When the delivery counts from: the operator-confirmed time, else the customer's own "received", else (a completed order without either) its last update. */
export function ratingWindow(input: { stage: string; deliveredAt: Date | null; receivedAt: Date | null; completedAt: Date }, now: Date): { canRate: boolean; until: Date | null } {
  if (input.stage !== 'DELIVERED') return { canRate: false, until: null };
  const from = input.deliveredAt ?? input.receivedAt ?? input.completedAt;
  const until = new Date(from.getTime() + RATE_WINDOW_MS);
  return { canRate: now.getTime() <= until.getTime(), until };
}

export type RateResult = { result: 'SAVED'; created: boolean } | { result: 'NOT_FOUND' } | { result: 'NOT_ALLOWED' } | { result: 'CLOSED' };

export interface RateInput {
  customerId: string; orderId: string; stars: number; reasons?: readonly string[]; note?: string | null | undefined;
}

/** Saves (or changes) the rating. `window` is decided by the caller from the same order row; the order must belong to the customer
 *  (a foreign and an unknown id look the same) and must be delivered. */
export async function rateOrder(input: RateInput, window: { canRate: boolean }, tx: Tx = db): Promise<RateResult> {
  if (!Number.isInteger(input.stars) || input.stars < 1 || input.stars > 5) throw new Error('BAHO_NOTOGRI');
  const order = await tx.order.findFirst({ where: { id: input.orderId, customerId: input.customerId }, select: { id: true, restaurantId: true, status: true } });
  if (!order) return { result: 'NOT_FOUND' };
  if (order.status !== 'COMPLETED') return { result: 'NOT_ALLOWED' };
  if (!window.canRate) return { result: 'CLOSED' };
  const low = input.stars <= 3;
  const reasons = low ? [...new Set((input.reasons ?? []).filter((r): r is RatingReason => (RATING_REASONS as readonly string[]).includes(r)))] : [];
  const note = input.note?.trim() ? input.note.trim().slice(0, NOTE_MAX) : null;
  const before = await tx.orderRating.findUnique({ where: { orderId: order.id }, select: { id: true } });
  await tx.orderRating.upsert({
    where: { orderId: order.id },
    create: { orderId: order.id, restaurantId: order.restaurantId, customerId: input.customerId, stars: input.stars, reasons, note },
    update: { stars: input.stars, reasons, note },
  });
  return { result: 'SAVED', created: before === null };
}

export interface RestaurantRatingReport {
  count: number; avg: number | null; last30: { count: number; avg: number | null };
  stars: Record<1 | 2 | 3 | 4 | 5, number>; reasons: Record<RatingReason, number>;
  recent: Array<{ stars: number; reasons: string[]; note: string | null; at: string }>;
}

/**
 * What the restaurant itself sees: its numbers, the reason tags, and the latest low ratings with their notes. No customer identity.
 * The average, the counts and the stars are the ones customers see (owner decision 2026-12-29): the trusted score, one voice per customer.
 */
export async function restaurantReport(restaurantId: string, now = new Date(), tx: Tx = db): Promise<RestaurantRatingReport> {
  const [all, month, byStars, byOrder, byPage] = await Promise.all([
    publicRatings([restaurantId], tx, now),
    publicRatings([restaurantId], tx, now, new Date(now.getTime() - 30 * 86_400_000)),
    tx.restaurantReview.groupBy({ by: ['stars'], where: { restaurantId, hiddenAt: null }, _count: { _all: true } }),
    tx.orderRating.findMany({ where: { restaurantId, order: realOrdersOnly() }, orderBy: { createdAt: 'desc' }, take: 1000, select: { stars: true, reasons: true, note: true, createdAt: true } }),
    // Reviews written on the restaurant's page; the ones made from an order are already in byOrder.
    tx.restaurantReview.findMany({ where: { restaurantId, fromOrderId: null, hiddenAt: null }, orderBy: { ratedAt: 'desc' }, take: 1000, select: { stars: true, reasons: true, note: true, ratedAt: true } }),
  ]);
  const rows = [...byOrder, ...byPage.map(({ ratedAt, ...r }) => ({ ...r, createdAt: ratedAt }))].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const numbers = (m: typeof all) => ({ count: m.get(restaurantId)?.count ?? 0, avg: m.get(restaurantId)?.avg ?? null });
  const stars = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const reasons = Object.fromEntries(RATING_REASONS.map(r => [r, 0])) as Record<RatingReason, number>;
  for (const g of byStars) stars[g.stars as 1 | 2 | 3 | 4 | 5] = g._count._all;
  for (const r of rows) for (const t of r.reasons) if (t in reasons) reasons[t as RatingReason]++;
  return {
    ...numbers(all), last30: numbers(month), stars, reasons,
    recent: rows.filter(r => r.stars <= 3 || r.note).slice(0, 20).map(r => ({ stars: r.stars, reasons: r.reasons, note: r.note, at: r.createdAt.toISOString() })),
  };
}

export interface PlatformRatingsOverview {
  /** Always false: ratings no longer decide the list order (owner 2026-12-22). Kept because installed admin apps read it. */
  rankingOn: false;
  restaurants: Array<{ name: string; slug: string; count: number; avg: number | null; last30: { count: number; avg: number | null }; score: number }>;
  lowRecent: Array<{ restaurant: string; stars: number; reasons: string[]; note: string | null; at: string }>;
}

/** For the platform admins (Telegram /ratings): every restaurant that has ratings, with its trusted-average score (information only), and the newest low ratings. */
export async function platformRatingsOverview(admin: { adminId: string }, now = new Date()): Promise<PlatformRatingsOverview> {
  if (!isSupportAdmin(admin.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const restaurant = { select: { id: true, name: true, slug: true } } as const;
  const [byOrder, byPage] = await Promise.all([
    db.orderRating.findMany({ where: { order: realOrdersOnly() }, orderBy: { createdAt: 'desc' }, take: 5000, select: { stars: true, reasons: true, note: true, createdAt: true, restaurant } }),
    db.restaurantReview.findMany({ where: { fromOrderId: null, hiddenAt: null }, orderBy: { ratedAt: 'desc' }, take: 5000, select: { stars: true, reasons: true, note: true, ratedAt: true, restaurant } }),
  ]);
  const rows = [...byOrder, ...byPage.map(({ ratedAt, ...r }) => ({ ...r, createdAt: ratedAt }))].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const cfg = ratingConfig();
  const by = new Map<string, { name: string; slug: string; rows: typeof rows }>();
  for (const r of rows) {
    const e = by.get(r.restaurant.id) ?? { name: r.restaurant.name, slug: r.restaurant.slug, rows: [] };
    e.rows.push(r);
    by.set(r.restaurant.id, e);
  }
  const mean = (xs: number[]): number | null => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  const restaurants = [...by.values()].map(e => {
    const month = e.rows.filter(r => now.getTime() - r.createdAt.getTime() <= 30 * 86_400_000);
    return {
      name: e.name, slug: e.slug, count: e.rows.length, avg: mean(e.rows.map(r => r.stars)), last30: { count: month.length, avg: mean(month.map(r => r.stars)) },
      score: Math.round(rankingScore(e.rows, now, cfg) * 100) / 100,
    };
  }).sort((a, b) => b.score - a.score);
  return {
    rankingOn: false, restaurants,
    lowRecent: rows.filter(r => r.stars <= 3).slice(0, 8).map(r => ({ restaurant: r.restaurant.name, stars: r.stars, reasons: r.reasons, note: r.note, at: r.createdAt.toISOString() })),
  };
}
