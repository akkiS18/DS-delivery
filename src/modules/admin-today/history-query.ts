/** Pure query parsing and period start math for DS Admin order history (zero DB imports). */

export type OrderPeriod = 'ALL' | 'TODAY' | '7D' | '30D';
export type OrderStageFilter = 'ALL' | 'DELIVERED' | 'IN_PROGRESS' | 'CANCELLED';
export type OrderPaymentFilter = 'ALL' | 'CARD' | 'CASH';
export type OrderDeliveryFilter = 'ALL' | 'TAXI' | 'COURIER' | 'SELF' | 'PICKUP';

export interface OrdersQuery {
  period: OrderPeriod;
  stage: OrderStageFilter;
  from: string | null;
  to: string | null;
  restaurantId: string | null;
  payment: OrderPaymentFilter;
  delivery: OrderDeliveryFilter;
  q: string | null;
  offset: number;
  limit: number;
}

export const HISTORY_DEFAULT_LIMIT = 30;
export const HISTORY_MAX_LIMIT = 50;
export const HISTORY_MAX_OFFSET = 50_000;
export const MAX_RANGE_DAYS = 366;

const PERIODS: readonly OrderPeriod[] = ['ALL', 'TODAY', '7D', '30D'];
const STAGES: readonly OrderStageFilter[] = ['ALL', 'DELIVERED', 'IN_PROGRESS', 'CANCELLED'];
const PAYMENTS: readonly OrderPaymentFilter[] = ['ALL', 'CARD', 'CASH'];
const DELIVERIES: readonly OrderDeliveryFilter[] = ['ALL', 'TAXI', 'COURIER', 'SELF', 'PICKUP'];
const DAY_MS = 86_400_000;
const TASHKENT_MS = 5 * 3_600_000;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

export class DateRangeError extends Error {
  readonly statusCode = 400;
  constructor(code: 'INVALID_DATE_RANGE' | 'RANGE_TOO_WIDE') {
    super(code);
  }
}

/** Strict YYYY-MM-DD check with real calendar round-trip (rejects e.g. 2026-02-30). */
export function isTashkentDateKey(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const ms = Date.parse(`${s}T00:00:00.000Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s;
}

export const tashkentDateStart = (key: string): Date => new Date(Date.parse(`${key}T00:00:00.000Z`) - TASHKENT_MS);

export const tashkentDateEndExclusive = (key: string): Date => new Date(tashkentDateStart(key).getTime() + DAY_MS);

export function dateRangeDays(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00.000Z`);
  const end = Date.parse(`${to}T00:00:00.000Z`);
  return Math.round((end - start) / DAY_MS) + 1;
}

/** Parses optional [from, to] Tashkent date keys, mirroring single-sided bounds and swapping reversed ones. */
export function parseOptionalDateRange(rawFrom: unknown, rawTo: unknown): { from: string; to: string } | null {
  const fStr = typeof rawFrom === 'string' ? rawFrom.trim() : '';
  const tStr = typeof rawTo === 'string' ? rawTo.trim() : '';
  if (!fStr && !tStr) return null;
  if (fStr && !isTashkentDateKey(fStr)) throw new DateRangeError('INVALID_DATE_RANGE');
  if (tStr && !isTashkentDateKey(tStr)) throw new DateRangeError('INVALID_DATE_RANGE');
  let from = fStr || tStr;
  let to = tStr || fStr;
  if (from > to) [from, to] = [to, from];
  if (dateRangeDays(from, to) > MAX_RANGE_DAYS) throw new DateRangeError('RANGE_TOO_WIDE');
  return { from, to };
}

function parseBoundedInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw.trim()) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export function parseOrdersQuery(raw: Record<string, unknown>): OrdersQuery {
  const periodRaw = typeof raw.period === 'string' ? raw.period.trim().toUpperCase() : '';
  const stageRaw = typeof raw.stage === 'string' ? raw.stage.trim().toUpperCase() : '';
  const paymentRaw = typeof raw.payment === 'string' ? raw.payment.trim().toUpperCase() : '';
  const deliveryRaw = typeof raw.delivery === 'string' ? raw.delivery.trim().toUpperCase() : '';
  const restRaw = typeof raw.restaurantId === 'string' ? raw.restaurantId.trim() : '';

  const period = PERIODS.includes(periodRaw as OrderPeriod) ? (periodRaw as OrderPeriod) : 'ALL';
  const stage = STAGES.includes(stageRaw as OrderStageFilter) ? (stageRaw as OrderStageFilter) : 'ALL';
  const payment = PAYMENTS.includes(paymentRaw as OrderPaymentFilter) ? (paymentRaw as OrderPaymentFilter) : 'ALL';
  const delivery = DELIVERIES.includes(deliveryRaw as OrderDeliveryFilter) ? (deliveryRaw as OrderDeliveryFilter) : 'ALL';
  const restaurantId = ID_RE.test(restRaw) ? restRaw : null;
  const range = parseOptionalDateRange(raw.from, raw.to);

  const qClean = typeof raw.q === 'string' ? raw.q.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
  const q = qClean.length > 0 ? qClean : null;

  const offset = parseBoundedInt(raw.offset, 0, 0, HISTORY_MAX_OFFSET);
  const limit = parseBoundedInt(raw.limit, HISTORY_DEFAULT_LIMIT, 1, HISTORY_MAX_LIMIT);

  return {
    period,
    stage,
    from: range?.from ?? null,
    to: range?.to ?? null,
    restaurantId,
    payment,
    delivery,
    q,
    offset,
    limit,
  };
}

export function periodStart(period: OrderPeriod, now: Date, dayStartFn: (d: Date) => Date): Date | null {
  const todayStart = dayStartFn(now);
  switch (period) {
    case 'ALL': return null;
    case 'TODAY': return todayStart;
    case '7D': return new Date(todayStart.getTime() - 6 * DAY_MS);
    case '30D': return new Date(todayStart.getTime() - 29 * DAY_MS);
  }
}
