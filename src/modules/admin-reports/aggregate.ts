import { UNPAID_CANCELLED } from '../orders/cancel-event.js';
import { closeReasonOf, customerAnswer } from '../admin-today/close-reason.js';
import {
  deltaPct,
  shiftDateKey,
  tashkentDateStart,
  tashkentTodayKey,
  type ReportDateRange,
  type ReportQuery,
} from './query.js';

/** Pure report aggregation for DS Admin (zero DB imports). */

const TASHKENT_MS = 5 * 3_600_000;
const DELIVERED = new Set<string>(['COMPLETED', 'DELIVERY_ASSUMED']);
const CANCELLED = new Set<string>([
  'CUSTOMER_CANCELLED',
  'RESTAURANT_REJECTED',
  'RESTAURANT_EXPIRED',
  'PAYMENT_EXPIRED',
  'CANCELLED',
  'FAILED',
]);

export interface ReportOrderRow {
  id: string;
  code: string;
  createdAt: Date;
  status: string;
  restaurantId: string;
  customerId: string;
  totalSom: number;
  serviceFeeSom: number | null;
  courierDsShareSom: number | null;
  deliveryMode: string;
  addressText: string;
  phoneSnapshot: string | null;
  acceptedAt: Date | null;
  paymentVerifiedAt: Date | null;
  prepChosenAt: Date | null;
  readyAt: Date | null;
  selfDeliveredAt: Date | null;
  pickedUpAt: Date | null;
  courierDeliveredAt: Date | null;
  rejectedAt: Date | null;
  rejectReason: string | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  restaurant: { name: string };
  customer: { displayName: string | null; phone: string | null };
  payment: { method: string; status: string } | null;
  commission: { amountSom: number; waiver: { id: string } | null } | null;
  items: Array<{ name: string; quantity: number; subtotalSom: number }>;
  taxiDispatches: Array<{ deliveredAt: Date | null }>;
  courierDeliveries: Array<{ deliveredAt: Date | null }>;
  /** The customer's answer to "why are you cancelling?" (close-reason.ts). */
  events?: Array<{ action: string; details?: unknown }>;
  rating?: { stars: number } | null;
}

export interface ReportRestaurantOption {
  id: string;
  name: string;
}

export interface ReportSummary {
  total: number;
  delivered: number;
  cancelled: number;
  inProgress: number;
  revenueSom: number;
  dsShareSom: number;
  cardSom: number;
  cashSom: number;
  cardOrders: number;
  cashOrders: number;
  avgCheckSom: number;
}

export interface ReportCompare {
  totalPct: number | null;
  deliveredPct: number | null;
  revenuePct: number | null;
  dsSharePct: number | null;
  avgCheckPct: number | null;
  prevDelivered: number;
  prevRevenueSom: number;
  prevCancelled: number;
  prevAvgDeliveryMinutes: number | null;
}

export interface ReportCancelReason {
  key: string;
  label: string;
  count: number;
}

export interface ReportRestaurantRow {
  restaurantId: string;
  name: string;
  total: number;
  delivered: number;
  cancelled: number;
  revenueSom: number;
  dsShareSom: number;
  avgPrepMinutes: number | null;
  /** The plain mean of the stars given to this period's orders; null = nobody rated. Administrators only (customers see the trusted score). */
  avgStars: number | null;
  ratings: number;
}

export interface ReportHourBucket {
  hour: number;
  total: number;
  delivered: number;
  revenueSom: number;
}

export interface ReportDayBucket {
  date: string;
  total: number;
  delivered: number;
  cancelled: number;
  revenueSom: number;
  dsShareSom: number;
}

export interface ReportTopDish {
  name: string;
  restaurantName: string;
  quantity: number;
  revenueSom: number;
}

export interface ReportDeliveryModeRow {
  mode: string;
  total: number;
  delivered: number;
  revenueSom: number;
  avgMinutes: number | null;
}

export interface AdminReportResponse {
  range: { all: boolean; from: string | null; to: string | null; days: number | null; restaurantId: string | null };
  previousRange: ReportDateRange | null;
  restaurantsFilter: ReportRestaurantOption[];
  summary: ReportSummary;
  compare: ReportCompare | null;
  cancelReasons: ReportCancelReason[];
  restaurants: ReportRestaurantRow[];
  byHour: ReportHourBucket[];
  byDay: ReportDayBucket[];
  topDishes: ReportTopDish[];
  delivery: { avgDeliveryMinutes: number | null; modes: ReportDeliveryModeRow[] };
  customers: { unique: number; newCount: number; returningCount: number };
  generatedAt: string;
}

export const isDeliveredOrder = (status: string): boolean => DELIVERED.has(status);
export const isCancelledOrder = (status: string): boolean => CANCELLED.has(status);

export function dsShareOf(o: Pick<ReportOrderRow, 'commission' | 'serviceFeeSom' | 'courierDsShareSom'>): number {
  const base = o.commission ? (o.commission.waiver ? 0 : o.commission.amountSom) : (o.serviceFeeSom ?? 0);
  return base + (o.courierDsShareSom ?? 0);
}

const deliveredAtOf = (o: Pick<ReportOrderRow, 'taxiDispatches' | 'courierDeliveredAt' | 'courierDeliveries' | 'selfDeliveredAt' | 'pickedUpAt'>): Date | null =>
  o.taxiDispatches.find(d => d.deliveredAt)?.deliveredAt ?? o.courierDeliveredAt ?? o.courierDeliveries[0]?.deliveredAt ?? o.selfDeliveredAt ?? o.pickedUpAt ?? null;

function summarize(rows: ReportOrderRow[]): ReportSummary {
  let delivered = 0;
  let cancelled = 0;
  let revenueSom = 0;
  let dsShareSom = 0;
  let cardSom = 0;
  let cashSom = 0;
  let cardOrders = 0;
  let cashOrders = 0;

  for (const o of rows) {
    if (DELIVERED.has(o.status)) {
      delivered += 1;
      revenueSom += o.totalSom;
      dsShareSom += dsShareOf(o);
      if (o.payment?.method === 'CASH') {
        cashSom += o.totalSom;
        cashOrders += 1;
      } else if (o.payment?.method === 'CARD' || o.payment?.method === 'CARD_MANUAL') {
        cardSom += o.totalSom;
        cardOrders += 1;
      }
    } else if (CANCELLED.has(o.status)) {
      cancelled += 1;
    }
  }

  return {
    total: rows.length,
    delivered,
    cancelled,
    inProgress: rows.length - delivered - cancelled,
    revenueSom,
    dsShareSom,
    cardSom,
    cashSom,
    cardOrders,
    cashOrders,
    avgCheckSom: delivered > 0 ? Math.round(revenueSom / delivered) : 0,
  };
}

function validMinutesBetween(start: Date | null, end: Date | null): number | null {
  if (!start || !end) return null;
  const mins = (end.getTime() - start.getTime()) / 60_000;
  if (!Number.isFinite(mins) || mins < 0 || mins > 360) return null;
  return mins;
}

const deliveryMinutes = (rows: ReportOrderRow[]): number[] =>
  rows.filter(o => DELIVERED.has(o.status)).map(o => validMinutesBetween(o.createdAt, deliveredAtOf(o))).filter((m): m is number => m !== null);

const avgRounded = (values: number[]): number | null =>
  values.length > 0 ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;

export function buildAdminReport(input: {
  query: ReportQuery;
  now: Date;
  currentRows: ReportOrderRow[];
  previousRows: ReportOrderRow[];
  customerFirstOrderAt: Map<string, Date>;
  restaurantsFilter: ReportRestaurantOption[];
}): AdminReportResponse {
  const { query, now, currentRows, previousRows, customerFirstOrderAt, restaurantsFilter } = input;
  const summary = summarize(currentRows);

  let compare: ReportCompare | null = null;
  if (query.previous) {
    const prev = summarize(previousRows);
    compare = {
      totalPct: deltaPct(summary.total, prev.total),
      deliveredPct: deltaPct(summary.delivered, prev.delivered),
      revenuePct: deltaPct(summary.revenueSom, prev.revenueSom),
      dsSharePct: deltaPct(summary.dsShareSom, prev.dsShareSom),
      avgCheckPct: deltaPct(summary.avgCheckSom, prev.avgCheckSom),
      prevDelivered: prev.delivered,
      prevRevenueSom: prev.revenueSom,
      prevCancelled: prev.cancelled,
      prevAvgDeliveryMinutes: avgRounded(deliveryMinutes(previousRows)),
    };
  }

  // Cancel reasons
  const reasonMap = new Map<string, { label: string; count: number }>();
  for (const o of currentRows) {
    if (!CANCELLED.has(o.status)) continue;
    // Grouped by the customer's answer; their own words would make a group of one, so they are left to the order itself.
    const answer = o.cancelReason === 'CUSTOMER_UNPAID' ? customerAnswer(o.events)?.code : undefined;
    const label = closeReasonOf({ ...o, events: answer ? [{ action: UNPAID_CANCELLED, details: { reasonCode: answer } }] : [] }) ?? 'Bekor qilindi';
    const key = `${o.status}:${o.rejectReason ?? o.cancelReason ?? ''}${answer ? `:${answer}` : ''}`;
    const cur = reasonMap.get(key);
    if (cur) cur.count += 1;
    else reasonMap.set(key, { label, count: 1 });
  }
  const cancelReasons: ReportCancelReason[] = [...reasonMap.entries()]
    .map(([key, v]) => ({ key, label: v.label, count: v.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  // Per-restaurant table
  const restAcc = new Map<string, {
    restaurantId: string; name: string; total: number; delivered: number; cancelled: number;
    revenueSom: number; dsShareSom: number; prepMins: number[]; stars: number[];
  }>();
  for (const o of currentRows) {
    let r = restAcc.get(o.restaurantId);
    if (!r) {
      r = {
        restaurantId: o.restaurantId,
        name: o.restaurant.name,
        total: 0,
        delivered: 0,
        cancelled: 0,
        revenueSom: 0,
        dsShareSom: 0,
        prepMins: [],
        stars: [],
      };
      restAcc.set(o.restaurantId, r);
    }
    r.total += 1;
    if (o.rating) r.stars.push(o.rating.stars);
    if (DELIVERED.has(o.status)) {
      r.delivered += 1;
      r.revenueSom += o.totalSom;
      r.dsShareSom += dsShareOf(o);
    } else if (CANCELLED.has(o.status)) {
      r.cancelled += 1;
    }
    const isCash = o.payment?.method === 'CASH';
    const prepStart = isCash
      ? (o.acceptedAt ?? o.createdAt)
      : (o.prepChosenAt ?? o.paymentVerifiedAt ?? o.acceptedAt ?? o.createdAt);
    const prep = validMinutesBetween(prepStart, o.readyAt);
    if (prep !== null) r.prepMins.push(prep);
  }
  const restaurants: ReportRestaurantRow[] = [...restAcc.values()]
    .map(r => ({
      restaurantId: r.restaurantId,
      name: r.name,
      total: r.total,
      delivered: r.delivered,
      cancelled: r.cancelled,
      revenueSom: r.revenueSom,
      dsShareSom: r.dsShareSom,
      avgPrepMinutes: avgRounded(r.prepMins),
      avgStars: r.stars.length ? Math.round((r.stars.reduce((a, b) => a + b, 0) / r.stars.length) * 10) / 10 : null,
      ratings: r.stars.length,
    }))
    .sort((a, b) => b.revenueSom - a.revenueSom || b.total - a.total || a.name.localeCompare(b.name));

  // Hourly 0..23 (Tashkent UTC+5)
  const byHour: ReportHourBucket[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    total: 0,
    delivered: 0,
    revenueSom: 0,
  }));
  for (const o of currentRows) {
    const h = new Date(o.createdAt.getTime() + TASHKENT_MS).getUTCHours();
    const bucket = byHour[h]!;
    bucket.total += 1;
    if (DELIVERED.has(o.status)) {
      bucket.delivered += 1;
      bucket.revenueSom += o.totalSom;
    }
  }

  // Daily buckets
  const dayMap = new Map<string, ReportDayBucket>();
  if (!query.all && query.from && query.to && query.days) {
    for (let i = 0; i < query.days; i++) {
      const date = shiftDateKey(query.from, i);
      dayMap.set(date, { date, total: 0, delivered: 0, cancelled: 0, revenueSom: 0, dsShareSom: 0 });
    }
  }
  for (const o of currentRows) {
    const date = tashkentTodayKey(o.createdAt);
    let b = dayMap.get(date);
    if (!b) {
      b = { date, total: 0, delivered: 0, cancelled: 0, revenueSom: 0, dsShareSom: 0 };
      dayMap.set(date, b);
    }
    b.total += 1;
    if (DELIVERED.has(o.status)) {
      b.delivered += 1;
      b.revenueSom += o.totalSom;
      b.dsShareSom += dsShareOf(o);
    } else if (CANCELLED.has(o.status)) {
      b.cancelled += 1;
    }
  }
  const byDay = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date));

  // Top 10 dishes (delivered orders only)
  const dishMap = new Map<string, ReportTopDish>();
  for (const o of currentRows) {
    if (!DELIVERED.has(o.status)) continue;
    for (const it of o.items) {
      const key = `${o.restaurantId}\0${it.name}`;
      const existing = dishMap.get(key);
      if (existing) {
        existing.quantity += it.quantity;
        existing.revenueSom += it.subtotalSom;
      } else {
        dishMap.set(key, {
          name: it.name,
          restaurantName: o.restaurant.name,
          quantity: it.quantity,
          revenueSom: it.subtotalSom,
        });
      }
    }
  }
  const topDishes = [...dishMap.values()]
    .sort((a, b) => b.revenueSom - a.revenueSom || b.quantity - a.quantity || a.name.localeCompare(b.name))
    .slice(0, 10);

  // Delivery modes & average order -> delivered duration
  const allDeliveryMins: number[] = [];
  const modeAcc = new Map<string, { mode: string; total: number; delivered: number; revenueSom: number; mins: number[] }>();
  for (const o of currentRows) {
    const mode = o.deliveryMode || 'TAXI';
    let m = modeAcc.get(mode);
    if (!m) {
      m = { mode, total: 0, delivered: 0, revenueSom: 0, mins: [] };
      modeAcc.set(mode, m);
    }
    m.total += 1;
    if (DELIVERED.has(o.status)) {
      m.delivered += 1;
      m.revenueSom += o.totalSom;
      const mins = validMinutesBetween(o.createdAt, deliveredAtOf(o));
      if (mins !== null) {
        m.mins.push(mins);
        allDeliveryMins.push(mins);
      }
    }
  }
  const modes: ReportDeliveryModeRow[] = [...modeAcc.values()]
    .map(m => ({
      mode: m.mode,
      total: m.total,
      delivered: m.delivered,
      revenueSom: m.revenueSom,
      avgMinutes: avgRounded(m.mins),
    }))
    .sort((a, b) => b.total - a.total || b.revenueSom - a.revenueSom);

  // Customers: new vs returning
  const customerOrderCounts = new Map<string, number>();
  for (const o of currentRows) {
    customerOrderCounts.set(o.customerId, (customerOrderCounts.get(o.customerId) ?? 0) + 1);
  }
  let newCount = 0;
  let returningCount = 0;
  const rangeStart = !query.all && query.from ? tashkentDateStart(query.from) : null;
  for (const [cid, count] of customerOrderCounts.entries()) {
    if (rangeStart) {
      const first = customerFirstOrderAt.get(cid);
      if (!first || first >= rangeStart) newCount += 1;
      else returningCount += 1;
    } else {
      if (count >= 2) returningCount += 1;
      else newCount += 1;
    }
  }

  return {
    range: {
      all: query.all,
      from: query.from,
      to: query.to,
      days: query.days,
      restaurantId: query.restaurantId,
    },
    previousRange: query.previous,
    restaurantsFilter,
    summary,
    compare,
    cancelReasons,
    restaurants,
    byHour,
    byDay,
    topDishes,
    delivery: {
      avgDeliveryMinutes: avgRounded(allDeliveryMins),
      modes,
    },
    customers: {
      unique: customerOrderCounts.size,
      newCount,
      returningCount,
    },
    generatedAt: now.toISOString(),
  };
}
