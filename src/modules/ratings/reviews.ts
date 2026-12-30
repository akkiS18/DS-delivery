import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { isSupportAdmin } from '../support/service.js';
import { publicRating, ratingConfig, type RatingSample } from './score.js';
import { NOTE_MAX, RATING_REASONS, realOrdersOnly, type RatingReason } from './service.js';

/**
 * Public reviews of a restaurant (owner decision 2026-12-22): ANY app user may leave stars and a text, also someone who ate there without an order.
 * One review per customer per restaurant (it can be changed), a badge for people with a delivered order, and an administrator can hide a review.
 * The author is never named. Stars given to a delivered order land here too (syncOrderReview); that order's own OrderRating row stays untouched.
 */
type Tx = Prisma.TransactionClient | typeof db;
export const REVIEWS_PAGE = 20;
const VISIBLE = { hiddenAt: null } as const;

const cleanNote = (note: string | null | undefined): string | null => (note?.trim() ? note.trim().slice(0, NOTE_MAX) : null);
const cleanReasons = (stars: number, reasons: readonly string[] | undefined): RatingReason[] =>
  (stars <= 3 ? [...new Set((reasons ?? []).filter((r): r is RatingReason => (RATING_REASONS as readonly string[]).includes(r)))] : []);

/** What strangers read: phone numbers, links and @names are masked (privacy, and no advertising in reviews). */
export function maskNote(note: string): string {
  return note
    .replace(/(?:https?:\/\/|www\.|t\.me\/)\S+/gi, '•••')
    .replace(/@[A-Za-z0-9_]{4,}/g, '•••')
    .replace(/\+?\d(?:[\s().-]*\d){6,}/g, '•••');
}

/**
 * Reviews an administrator took out of the restaurant's score (owner request 2026-12-29): PlatformSetting JSON {"<reviewId>": <stars>}. The review stays
 * on the page and in the counts; only the average ignores it. When its author changes the stars it counts again.
 */
export const SCORE_EXCLUDED_KEY = 'rating_score_excluded';
export function parseScoreExcluded(raw: string | null | undefined): Map<string, number> {
  try {
    const x: unknown = JSON.parse(raw ?? '{}');
    return new Map(x && typeof x === 'object' && !Array.isArray(x) ? Object.entries(x).filter((e): e is [string, number] => typeof e[1] === 'number') : []);
  } catch { return new Map(); }
}

export interface PublicRating { avg: number; count: number; reviews: number }

/**
 * The numbers on a restaurant's card: the trusted score (score.ts), how many people rated, how many of them wrote a text. One query.
 * It reads every visible rating of these restaurants (20 in all on 2026-12-29); with tens of thousands, move the sum into SQL or cache it.
 * `since`: only the ratings from that moment on (the restaurant's "last 30 days").
 */
export async function publicRatings(restaurantIds: readonly string[], tx: Tx = db, now = new Date(), since?: Date): Promise<Map<string, PublicRating>> {
  const out = new Map<string, PublicRating>();
  if (!restaurantIds.length) return out;
  const cfg = ratingConfig();
  const [rows, setting] = await Promise.all([
    tx.restaurantReview.findMany({ where: { restaurantId: { in: [...restaurantIds] }, ...VISIBLE, ...(since ? { ratedAt: { gte: since } } : {}) }, select: { id: true, restaurantId: true, stars: true, note: true, ratedAt: true } }),
    tx.platformSetting.findUnique({ where: { key: SCORE_EXCLUDED_KEY }, select: { value: true } }),
  ]);
  const excluded = parseScoreExcluded(setting?.value);
  const by = new Map<string, { samples: RatingSample[]; count: number; reviews: number }>();
  for (const r of rows) {
    const e = by.get(r.restaurantId) ?? { samples: [], count: 0, reviews: 0 };
    e.count++;
    if (excluded.get(r.id) !== r.stars) e.samples.push({ stars: r.stars, createdAt: r.ratedAt });
    if (r.note !== null) e.reviews++;
    by.set(r.restaurantId, e);
  }
  for (const [id, e] of by) {
    const p = publicRating(e.samples, now, cfg);
    if (p) out.set(id, { avg: p.avg, count: e.count, reviews: e.reviews });
  }
  return out;
}

/** The newest text, for the restaurant's own page. */
export async function latestReview(restaurantId: string, tx: Tx = db): Promise<{ stars: number; note: string; at: string } | null> {
  const r = await tx.restaurantReview.findFirst({ where: { restaurantId, note: { not: null }, ...VISIBLE }, orderBy: [{ ratedAt: 'desc' }, { id: 'desc' }], select: { stars: true, note: true, ratedAt: true } });
  return r?.note ? { stars: r.stars, note: maskNote(r.note), at: r.ratedAt.toISOString() } : null;
}

export interface ReviewView { id: string; stars: number; note: string; reasons: string[]; at: string; ordered: boolean; dishes: string[] }

/** The reviews screen: the numbers, one page of texts (newest first) and the caller's own review. `null` = no such restaurant. */
export async function restaurantReviews(idOrSlug: string, customerId: string | null, cursor?: string, tx: Tx = db) {
  const restaurant = await tx.restaurant.findFirst({ where: { isActive: true, OR: [{ id: idOrSlug }, { slug: idOrSlug }] }, select: { id: true, name: true, kind: true } });
  if (!restaurant) return null;
  const where = { restaurantId: restaurant.id, note: { not: null }, ...VISIBLE } satisfies Prisma.RestaurantReviewWhereInput;
  // An unknown cursor (hidden meanwhile, or made up) starts from the beginning.
  const from = cursor ? await tx.restaurantReview.findFirst({ where: { id: cursor, restaurantId: restaurant.id }, select: { id: true, ratedAt: true } }) : null;
  const [ratings, byStars, rows, mine] = await Promise.all([
    publicRatings([restaurant.id], tx),
    tx.restaurantReview.groupBy({ by: ['stars'], where: { restaurantId: restaurant.id, ...VISIBLE }, _count: { _all: true } }),
    tx.restaurantReview.findMany({
      where: from ? { ...where, OR: [{ ratedAt: { lt: from.ratedAt } }, { ratedAt: from.ratedAt, id: { lt: from.id } }] } : where,
      orderBy: [{ ratedAt: 'desc' }, { id: 'desc' }], take: REVIEWS_PAGE + 1,
      select: { id: true, stars: true, note: true, reasons: true, ratedAt: true, customerId: true, fromOrderId: true },
    }),
    customerId ? tx.restaurantReview.findUnique({ where: { restaurantId_customerId: { restaurantId: restaurant.id, customerId } }, select: { stars: true, note: true, reasons: true } }) : null,
  ]);
  const page = rows.slice(0, REVIEWS_PAGE);
  const orderIds = page.flatMap(r => (r.fromOrderId ? [r.fromOrderId] : []));
  const [buyers, orders] = page.length ? await Promise.all([
    tx.order.findMany({ where: { restaurantId: restaurant.id, customerId: { in: page.map(r => r.customerId) }, status: 'COMPLETED', isDemo: false, ...realOrdersOnly() }, distinct: ['customerId'], select: { customerId: true } }),
    orderIds.length ? tx.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, items: { where: { supersededAt: null, unitSom: { gt: 0 } }, select: { name: true, product: { select: { isPackaging: true } } } } } }) : [],
  ]) : [[], []];
  const bought = new Set(buyers.map(b => b.customerId));
  const dishes = new Map(orders.map(o => [o.id, [...new Set(o.items.filter(i => !i.product?.isPackaging).map(i => i.name))].slice(0, 2)]));
  const stars = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<1 | 2 | 3 | 4 | 5, number>;
  for (const g of byStars) stars[g.stars as 1 | 2 | 3 | 4 | 5] = g._count._all;
  return {
    restaurant, rating: ratings.get(restaurant.id) ?? null, stars,
    items: page.map((r): ReviewView => ({ id: r.id, stars: r.stars, note: maskNote(r.note!), reasons: r.reasons, at: r.ratedAt.toISOString(), ordered: bought.has(r.customerId), dishes: r.fromOrderId ? dishes.get(r.fromOrderId) ?? [] : [] })),
    nextCursor: rows.length > REVIEWS_PAGE ? page[page.length - 1]!.id : null,
    mine,
  };
}

export type ReviewResult = { result: 'SAVED'; newText: boolean; restaurantName: string } | { result: 'NOT_FOUND' } | { result: 'BLOCKED' };

/** Writes the customer's one review of a restaurant (a second call changes it). A hidden review stays hidden when its author edits it. */
export async function writeReview(input: { customerId: string; idOrSlug: string; stars: number; reasons?: readonly string[]; note?: string | null | undefined }, now = new Date()): Promise<ReviewResult> {
  if (!Number.isInteger(input.stars) || input.stars < 1 || input.stars > 5) throw new Error('BAHO_NOTOGRI');
  const [restaurant, customer] = await Promise.all([
    db.restaurant.findFirst({ where: { isActive: true, OR: [{ id: input.idOrSlug }, { slug: input.idOrSlug }] }, select: { id: true, name: true } }),
    db.customer.findFirst({ where: { id: input.customerId, deletedAt: null }, select: { blockedAt: true } }),
  ]);
  if (!restaurant || !customer) return { result: 'NOT_FOUND' };
  if (customer.blockedAt) return { result: 'BLOCKED' };
  const key = { restaurantId: restaurant.id, customerId: input.customerId };
  const data = { stars: input.stars, reasons: cleanReasons(input.stars, input.reasons), note: cleanNote(input.note), fromOrderId: null, ratedAt: now };
  const before = await db.restaurantReview.findUnique({ where: { restaurantId_customerId: key }, select: { note: true } });
  await db.restaurantReview.upsert({ where: { restaurantId_customerId: key }, create: { ...key, ...data }, update: data });
  return { result: 'SAVED', newText: data.note !== null && data.note !== before?.note, restaurantName: restaurant.name };
}

/**
 * Stars of a delivered order also count publicly. `publicText` = the form told the customer that others will read the text; an older installed app
 * promised "only the restaurant and the administrator", so from it only the stars are taken. An earlier public text is kept while it still
 * agrees with the new stars, else it goes.
 */
export async function syncOrderReview(input: { orderId: string; stars: number; reasons: readonly string[]; note: string | null; publicText: boolean }, tx: Tx = db, now = new Date()): Promise<{ newText: boolean }> {
  const order = await tx.order.findFirst({ where: { id: input.orderId, status: 'COMPLETED', isDemo: false, ...realOrdersOnly() }, select: { restaurantId: true, customerId: true } });
  if (!order) return { newText: false };
  const note = input.publicText ? cleanNote(input.note) : null;
  const reasons = input.publicText ? cleanReasons(input.stars, input.reasons) : [];
  const where = { restaurantId_customerId: order };
  const before = await tx.restaurantReview.findUnique({ where, select: { stars: true, note: true, fromOrderId: true } });
  const keepText = note === null && before?.note != null && before.fromOrderId !== input.orderId && (before.stars <= 3) === (input.stars <= 3);
  const data = keepText ? { stars: input.stars } : { stars: input.stars, reasons, note, fromOrderId: input.orderId, ratedAt: now };
  await tx.restaurantReview.upsert({ where, create: { ...order, stars: input.stars, reasons, note, fromOrderId: input.orderId, ratedAt: now }, update: data });
  return { newText: note !== null && note !== before?.note };
}

export interface ReviewForAdmin { id: string; restaurant: string; stars: number; note: string; hidden: boolean }

/** The newest texts for the platform admins (Telegram /ratings), hidden ones included. */
export async function recentReviews(admin: { adminId: string }, take = 8): Promise<ReviewForAdmin[]> {
  if (!isSupportAdmin(admin.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const rows = await db.restaurantReview.findMany({ where: { note: { not: null } }, orderBy: [{ ratedAt: 'desc' }, { id: 'desc' }], take, select: { id: true, stars: true, note: true, hiddenAt: true, restaurant: { select: { name: true } } } });
  return rows.map(r => ({ id: r.id, restaurant: r.restaurant.name, stars: r.stars, note: r.note!, hidden: r.hiddenAt !== null }));
}

/** Hides a review from customers (stars and text), or shows it again. Audited; nothing is deleted. */
export async function setReviewHidden(input: { adminId: string; reviewId: string; hidden: boolean }): Promise<'CHANGED' | 'UNCHANGED'> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  return db.$transaction(async tx => {
    const { count } = await tx.restaurantReview.updateMany({
      where: { id: input.reviewId, hiddenAt: input.hidden ? null : { not: null } },
      data: input.hidden ? { hiddenAt: new Date(), hiddenBy: input.adminId } : { hiddenAt: null, hiddenBy: null },
    });
    if (count === 0) return 'UNCHANGED' as const;
    await tx.adminAuditEvent.create({ data: { actorId: input.adminId, action: input.hidden ? 'REVIEW_HIDDEN' : 'REVIEW_SHOWN', targetType: 'RestaurantReview', targetId: input.reviewId } });
    return 'CHANGED' as const;
  });
}
