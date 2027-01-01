import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { isPaymentCleared } from '../payment/status.js';
import { effectiveCommissionSom } from '../commission/waiver.js';
import { CUSTOMER_SPOKE, isSupportAdmin } from '../support/service.js';
import { adminDisplayName } from '../admin-support/service.js';

/**
 * DS Admin app, A5a: the daily payout report. READ ONLY: the platform never moves money; this is the number the administrator transfers by hand.
 *
 * Owner decision 2026-10-30. For a restaurant whose customers pay onto PLATFORM cards (Card.restaurantId null, the pool), the platform holds the money.
 * Per Asia/Tashkent day (the day the delivery was confirmed, i.e. the order's COMPLETED event):
 *   to pay the restaurant = money collected for the orders delivered that day
 *                           - the platform's commission on those orders (the frozen CommissionEntry, flat fee or service fee)
 *                           - refunds the restaurant SENT that day for delivered orders.
 * The taxi fare is paid by the customer separately and is not part of it. Cash orders and orders paid on the restaurant's own card are not here:
 * the restaurant holds that money itself and settles the commission in the weekly statement (commission/settlement.ts, which skips the orders below).
 */
const TASHKENT_OFFSET_MS = 5 * 3600_000;
const DAY_MS = 86_400_000;
export const MAX_DAYS = 31;

/** A real card payment that landed on a platform card. */
export const PLATFORM_COLLECTED: Prisma.PaymentWhereInput = { method: 'CARD', isTest: false, card: { is: { restaurantId: null, isTest: false } } };

/**
 * Restaurants receive daily payouts for platform-card orders only (`courierFeeSom` excluded via `collectedFoodSom`).
 * On CASH courier orders, the courier pays the restaurant out of pocket at pickup, so those orders settle flat commission weekly.
 */
const DS_COLLECTED_ORDER: Prisma.OrderWhereInput = {
  paymentIsTest: false,
  payment: { is: PLATFORM_COLLECTED },
};
const DS_COLLECTED_CLEARED: Prisma.OrderWhereInput = {
  paymentIsTest: false,
  payment: { is: { ...PLATFORM_COLLECTED, status: 'CONFIRMED_MANUAL' } },
};

/** In progress: paid and verified, but not delivered yet (so not payable yet). */
const IN_PROGRESS = ['PAYMENT_CONFIRMED', 'ACCEPTED', 'PREPARING', 'READY', 'TAXI_REQUESTED', 'DRIVER_ASSIGNED', 'DELIVERY_ASSUMED'] as const;

/** "2026-10-30": the Tashkent calendar date of an instant. */
export const dateKey = (d: Date): string => new Date(d.getTime() + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
/** The instant a Tashkent calendar day starts. */
export const dayStart = (key: string): Date => new Date(Date.parse(`${key}T00:00:00Z`) - TASHKENT_OFFSET_MS);
export const isDateKey = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const at = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(at) && dateKey(new Date(at + 12 * 3600_000 - TASHKENT_OFFSET_MS)) === s; // rejects 2026-13-45 and 2026-02-30
};

export interface RestaurantDay {
  restaurantId: string; name: string;
  orders: number; collectedSom: number; commissionSom: number; refundsSom: number;
  /** collected - commission - refunds. Can be negative when refunds of earlier days outweigh the day. */
  payableSom: number;
  /** Delivered orders of this day that have an unresolved support ticket: still counted, but worth a look before paying. */
  withOpenTicket: number;
  /** The administrator's own mark "I transferred it" (null = not marked). If `payableSom` is no longer `paid.amountSom`, the day changed after the transfer. */
  paid: PaidMark | null;
}
export interface PaidMark { amountSom: number; at: string }
export interface PayoutDay { date: string; restaurants: RestaurantDay[]; totalPayableSom: number }
export interface InProgress { restaurantId: string; name: string; orders: number; amountSom: number }
export interface PayoutReport { days: PayoutDay[]; inProgress: InProgress[]; generatedAt: string }

const som = (tiyin: bigint): number => Number(tiyin / 100n);
/** What a refund takes from the restaurant: of a payment with the way on it, never more than the food (the way was never the restaurant's money). */
const refundOfFoodSom = (f: { approvedAmountTiyin: bigint | null; paidAmountTiyin: bigint; order: { fareOnCardSom: number | null; totalSom: number } }): number => {
  const back = som(f.approvedAmountTiyin ?? f.paidAmountTiyin);
  return f.order.fareOnCardSom === null ? back : Math.min(back, f.order.totalSom);
};
/** The food money of one order, with what was paid extra for a changed order; what was given back stands among the refunds. */
const collectedFoodSom = (o: { totalSom: number; courierFeeSom: number | null; fareOnCardSom: number | null; payment: { amountTiyin: bigint } | null; shortages: Array<{ extraSom: number }> }): number =>
  o.shortages.reduce((s, x) => s + x.extraSom, 0) + (
    o.courierFeeSom !== null || o.fareOnCardSom !== null ? o.totalSom : (o.payment ? som(o.payment.amountTiyin) : 0));

import { DateRangeError, MAX_RANGE_DAYS, dateRangeDays } from '../admin-today/history-query.js';

/** `restaurantId` narrows every query to one restaurant (the restaurant app's own payout view); without it the report covers all restaurants. */
export async function payoutReport(days = 7, now = new Date(), restaurantId?: string, range?: { from: string; to: string }): Promise<PayoutReport> {
  let fromKey: string;
  let toKey: string;
  let spanCount: number;
  let from: Date;
  let to: Date;
  let endDayStart: Date;

  if (range) {
    if (!isDateKey(range.from) || !isDateKey(range.to)) throw new DateRangeError('INVALID_DATE_RANGE');
    fromKey = range.from <= range.to ? range.from : range.to;
    toKey = range.from <= range.to ? range.to : range.from;
    spanCount = dateRangeDays(fromKey, toKey);
    if (spanCount > MAX_RANGE_DAYS) throw new DateRangeError('RANGE_TOO_WIDE');
    from = dayStart(fromKey);
    endDayStart = dayStart(toKey);
    to = new Date(endDayStart.getTime() + DAY_MS);
  } else {
    spanCount = Math.min(Math.max(Math.trunc(days) || 1, 1), MAX_DAYS);
    endDayStart = dayStart(dateKey(now));
    from = new Date(endDayStart.getTime() - (spanCount - 1) * DAY_MS);
    to = new Date(endDayStart.getTime() + DAY_MS);
    fromKey = dateKey(from);
    toKey = dateKey(endDayStart);
  }
  const only = restaurantId ? { restaurantId } : {};

  const [events, refunds, active, marks] = await Promise.all([
    db.orderEvent.findMany({
      where: { toStatus: 'COMPLETED', createdAt: { gte: from, lt: to }, order: { ...only, status: 'COMPLETED', ...DS_COLLECTED_ORDER } },
      orderBy: { createdAt: 'asc' },
      select: {
        orderId: true, createdAt: true,
        order: {
          select: {
            totalSom: true, courierFeeSom: true, fareOnCardSom: true, shortages: { where: { status: 'KEPT', extraSom: { gt: 0 } }, select: { extraSom: true } },
            restaurantId: true, restaurant: { select: { name: true } }, commission: { select: { amountSom: true, waiver: { select: { id: true } } } },
            payment: { select: { status: true, amountTiyin: true } },
            supportTickets: { where: { status: { in: ['OPEN', 'IN_PROGRESS'] }, ...CUSTOMER_SPOKE }, select: { id: true }, take: 1 },
          },
        },
      },
    }),
    db.refundRequest.findMany({
      where: {
        status: { in: ['SENT', 'DISPUTED', 'CONFIRMED'] }, sentAt: { gte: from, lt: to },
        order: { ...only, status: 'COMPLETED', ...DS_COLLECTED_ORDER },
      },
      select: { sentAt: true, approvedAmountTiyin: true, paidAmountTiyin: true, order: { select: { restaurantId: true, totalSom: true, fareOnCardSom: true, restaurant: { select: { name: true } } } } },
    }),
    db.order.findMany({
      where: { ...only, status: { in: [...IN_PROGRESS] }, ...DS_COLLECTED_CLEARED },
      select: { totalSom: true, courierFeeSom: true, fareOnCardSom: true, shortages: { where: { status: 'KEPT', extraSom: { gt: 0 } }, select: { extraSom: true } }, restaurantId: true, restaurant: { select: { name: true } }, payment: { select: { amountTiyin: true } } },
    }),
    db.payoutMark.findMany({ where: { ...only, revokedAt: null, day: { gte: fromKey, lte: toKey } }, select: { restaurantId: true, day: true, amountSom: true, createdAt: true } }),
  ]);
  const markOf = new Map(marks.map(m => [`${m.day}|${m.restaurantId}`, { amountSom: m.amountSom, at: m.createdAt.toISOString() }]));

  const byDay = new Map<string, Map<string, RestaurantDay>>();
  const slot = (key: string, restaurantId: string, name: string): RestaurantDay => {
    const day = byDay.get(key) ?? new Map<string, RestaurantDay>();
    byDay.set(key, day);
    const row = day.get(restaurantId) ?? { restaurantId, name, orders: 0, collectedSom: 0, commissionSom: 0, refundsSom: 0, payableSom: 0, withOpenTicket: 0, paid: null };
    day.set(restaurantId, row);
    return row;
  };

  // An order has one COMPLETED event; if a repeat ever existed, the earliest one is the delivery.
  const seen = new Set<string>();
  for (const e of events) {
    if (seen.has(e.orderId)) continue;
    seen.add(e.orderId);
    if (!e.order.payment || !isPaymentCleared(e.order.payment.status)) continue; // money not verified by the restaurant: nothing to pay out
    const r = slot(dateKey(e.createdAt), e.order.restaurantId, e.order.restaurant.name);
    r.orders += 1;
    r.collectedSom += collectedFoodSom(e.order);
    r.commissionSom += effectiveCommissionSom(e.order.commission);
    if (e.order.supportTickets.length) r.withOpenTicket += 1;
  }
  for (const f of refunds) {
    if (!f.sentAt) continue;
    slot(dateKey(f.sentAt), f.order.restaurantId, f.order.restaurant.name).refundsSom += refundOfFoodSom(f);
  }

  const outDays: PayoutDay[] = [];
  for (let i = 0; i < spanCount; i++) {
    const key = dateKey(new Date(endDayStart.getTime() - i * DAY_MS));
    const restaurants = [...(byDay.get(key)?.values() ?? [])]
      .map(r => ({ ...r, payableSom: r.collectedSom - r.commissionSom - r.refundsSom, paid: markOf.get(`${key}|${r.restaurantId}`) ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name));
    outDays.push({ date: key, restaurants, totalPayableSom: restaurants.reduce((s, r) => s + r.payableSom, 0) });
  }

  const pending = new Map<string, InProgress>();
  for (const o of active) {
    const p = pending.get(o.restaurantId) ?? { restaurantId: o.restaurantId, name: o.restaurant.name, orders: 0, amountSom: 0 };
    p.orders += 1;
    p.amountSom += collectedFoodSom(o);
    pending.set(o.restaurantId, p);
  }
  return { days: outDays, inProgress: [...pending.values()].sort((a, b) => a.name.localeCompare(b.name)), generatedAt: now.toISOString() };
}

export interface DayDetail {
  date: string; restaurantId: string; name: string;
  collectedSom: number; commissionSom: number; refundsSom: number; payableSom: number; paid: PaidMark | null;
  orders: Array<{ code: string; at: string; collectedSom: number; commissionSom: number; openTicket: boolean }>;
  refunds: Array<{ number: number; orderCode: string; at: string; amountSom: number; status: string }>;
}

/** The lines behind one restaurant's day, so the administrator can check the total against the orders. null = nothing that day. */
export async function payoutDayDetail(date: string, restaurantId: string): Promise<DayDetail | null> {
  const from = dayStart(date);
  const to = new Date(from.getTime() + DAY_MS);
  const [events, refunds] = await Promise.all([
    db.orderEvent.findMany({
      where: { toStatus: 'COMPLETED', createdAt: { gte: from, lt: to }, order: { restaurantId, status: 'COMPLETED', ...DS_COLLECTED_ORDER } },
      orderBy: { createdAt: 'asc' },
      select: {
        orderId: true, createdAt: true,
        order: {
          select: {
            code: true, totalSom: true, courierFeeSom: true, fareOnCardSom: true, shortages: { where: { status: 'KEPT', extraSom: { gt: 0 } }, select: { extraSom: true } }, restaurant: { select: { name: true } }, commission: { select: { amountSom: true, waiver: { select: { id: true } } } },
            payment: { select: { status: true, amountTiyin: true } },
            supportTickets: { where: { status: { in: ['OPEN', 'IN_PROGRESS'] }, ...CUSTOMER_SPOKE }, select: { id: true }, take: 1 },
          },
        },
      },
    }),
    db.refundRequest.findMany({
      where: {
        status: { in: ['SENT', 'DISPUTED', 'CONFIRMED'] }, sentAt: { gte: from, lt: to },
        order: { restaurantId, status: 'COMPLETED', ...DS_COLLECTED_ORDER },
      },
      orderBy: { sentAt: 'asc' },
      select: { number: true, status: true, sentAt: true, approvedAmountTiyin: true, paidAmountTiyin: true, order: { select: { code: true, totalSom: true, fareOnCardSom: true, restaurant: { select: { name: true } } } } },
    }),
  ]);
  const seen = new Set<string>();
  const orders: DayDetail['orders'] = [];
  for (const e of events) {
    if (seen.has(e.orderId) || !e.order.payment || !isPaymentCleared(e.order.payment.status)) continue;
    seen.add(e.orderId);
    orders.push({
      code: e.order.code, at: e.createdAt.toISOString(), collectedSom: collectedFoodSom(e.order),
      commissionSom: effectiveCommissionSom(e.order.commission), openTicket: e.order.supportTickets.length > 0,
    });
  }
  const refundLines: DayDetail['refunds'] = refunds
    .filter(f => f.sentAt !== null)
    .map(f => ({ number: f.number, orderCode: f.order.code, at: f.sentAt!.toISOString(), amountSom: refundOfFoodSom(f), status: f.status }));
  if (!orders.length && !refundLines.length) return null;
  const name = events[0]?.order.restaurant.name ?? refunds[0]!.order.restaurant.name;
  const collectedSom = orders.reduce((s, o) => s + o.collectedSom, 0);
  const commissionSom = orders.reduce((s, o) => s + o.commissionSom, 0);
  const refundsSom = refundLines.reduce((s, f) => s + f.amountSom, 0);
  const mark = await db.payoutMark.findFirst({ where: { restaurantId, day: date, revokedAt: null }, select: { amountSom: true, createdAt: true } });
  return {
    date, restaurantId, name, collectedSom, commissionSom, refundsSom, payableSom: collectedSom - commissionSom - refundsSom,
    paid: mark ? { amountSom: mark.amountSom, at: mark.createdAt.toISOString() } : null, orders, refunds: refundLines,
  };
}

/** Who marked these days as transferred: "day|restaurantId" -> the administrator's name. Only for the administrators' own screens, never for a restaurant. */
export async function payoutMarkers(rows: ReadonlyArray<{ date: string; restaurantId: string }>): Promise<Map<string, string>> {
  if (!rows.length) return new Map();
  const marks = await db.payoutMark.findMany({
    where: { revokedAt: null, day: { in: [...new Set(rows.map(r => r.date))] }, restaurantId: { in: [...new Set(rows.map(r => r.restaurantId))] } },
    select: { restaurantId: true, day: true, markedBy: true },
  });
  const names = new Map(await Promise.all([...new Set(marks.map(m => m.markedBy))].map(async id => [id, await adminDisplayName(id)] as const)));
  return new Map(marks.map(m => [`${m.day}|${m.restaurantId}`, names.get(m.markedBy) ?? '']));
}

// ---- "I transferred it" ----
export const NOTE_MAX = 300;
export const UNDO_NOTE_MIN = 10;

export type MarkResult =
  | { result: 'MARKED'; amountSom: number }
  | { result: 'CHANGED'; payableSom: number }
  | { result: 'NOTHING_DUE' }
  | { result: 'ALREADY_PAID' }
  | { result: 'FUTURE_DAY' }
  | { result: 'NOT_FOUND' };

/**
 * Remembers that the administrator transferred a restaurant's payout for a day. The amount on his screen (`expectedSom`) must still be the amount
 * due now, otherwise nothing is written (a refund or a late delivery moved it): he looks again. One live mark per restaurant and day (database
 * index), so a double tap or two phones mark it once. Nothing moves money.
 */
export async function markPayoutPaid(input: { adminId: string; date: string; restaurantId: string; expectedSom: number; note?: string }, now = new Date()): Promise<MarkResult> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const note = (input.note ?? '').trim();
  if (note.length > NOTE_MAX) throw new Error('ADMIN_IZOH_NOTOGRI');
  if (input.date > dateKey(now)) return { result: 'FUTURE_DAY' };
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7041, hashtext(${input.restaurantId + '|' + input.date}))`;
    if (await tx.payoutMark.findFirst({ where: { restaurantId: input.restaurantId, day: input.date, revokedAt: null }, select: { id: true } })) return { result: 'ALREADY_PAID' } as const;
    const d = await payoutDayDetail(input.date, input.restaurantId);
    if (!d) return { result: 'NOT_FOUND' } as const;
    if (d.payableSom <= 0) return { result: 'NOTHING_DUE' } as const;
    if (d.payableSom !== input.expectedSom) return { result: 'CHANGED', payableSom: d.payableSom } as const;
    await tx.payoutMark.create({ data: { restaurantId: input.restaurantId, day: input.date, amountSom: d.payableSom, markedBy: input.adminId, note: note || null } });
    await tx.adminAuditEvent.create({ data: { actorId: input.adminId, action: 'PAYOUT_MARKED', targetType: 'Restaurant', targetId: input.restaurantId, details: { day: input.date, amountSom: d.payableSom } } });
    return { result: 'MARKED', amountSom: d.payableSom } as const;
  });
}

export type UnmarkResult = { result: 'UNMARKED' } | { result: 'NOT_PAID' };

/** Takes a mistaken mark back. The row stays (revokedAt), with who and why; a written reason of 10-300 characters is required. */
export async function unmarkPayoutPaid(input: { adminId: string; date: string; restaurantId: string; note: string }): Promise<UnmarkResult> {
  if (!isSupportAdmin(input.adminId)) throw new Error('ADMIN_RUXSAT_YOQ');
  const note = input.note.trim();
  if (note.length < UNDO_NOTE_MIN || note.length > NOTE_MAX) throw new Error('ADMIN_IZOH_NOTOGRI');
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1::integer AS locked FROM pg_advisory_xact_lock(7041, hashtext(${input.restaurantId + '|' + input.date}))`;
    const done = await tx.payoutMark.updateMany({
      where: { restaurantId: input.restaurantId, day: input.date, revokedAt: null }, data: { revokedAt: new Date(), revokedBy: input.adminId, revokeNote: note },
    });
    if (done.count !== 1) return { result: 'NOT_PAID' } as const;
    await tx.adminAuditEvent.create({ data: { actorId: input.adminId, action: 'PAYOUT_UNMARKED', targetType: 'Restaurant', targetId: input.restaurantId, details: { day: input.date, note } } });
    return { result: 'UNMARKED' } as const;
  });
}
