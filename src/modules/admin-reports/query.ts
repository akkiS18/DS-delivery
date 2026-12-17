import {
  DateRangeError,
  MAX_RANGE_DAYS,
  dateRangeDays,
  isTashkentDateKey,
  tashkentDateEndExclusive,
  tashkentDateStart,
} from '../admin-today/history-query.js';

/** Pure query parsing and comparison-window math for DS Admin reports (zero DB imports). */

export { DateRangeError, MAX_RANGE_DAYS, dateRangeDays, isTashkentDateKey, tashkentDateEndExclusive, tashkentDateStart };

const DAY_MS = 86_400_000;
const TASHKENT_MS = 5 * 3_600_000;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

export interface ReportDateRange {
  from: string;
  to: string;
}

export interface ReportQuery {
  all: boolean;
  from: string | null;
  to: string | null;
  days: number | null;
  previous: ReportDateRange | null;
  restaurantId: string | null;
}

export function tashkentTodayKey(now: Date): string {
  return new Date(now.getTime() + TASHKENT_MS).toISOString().slice(0, 10);
}

export function shiftDateKey(key: string, deltaDays: number): string {
  const ms = Date.parse(`${key}T00:00:00.000Z`) + deltaDays * DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

export function parseReportQuery(raw: Record<string, unknown>, now = new Date()): ReportQuery {
  const restRaw = typeof raw.restaurantId === 'string' ? raw.restaurantId.trim() : '';
  const restaurantId = ID_RE.test(restRaw) ? restRaw : null;

  const allRaw = typeof raw.all === 'string' ? raw.all.trim().toLowerCase() : '';
  const all = allRaw === '1' || allRaw === 'true' || raw.all === true;
  if (all) {
    return { all: true, from: null, to: null, days: null, previous: null, restaurantId };
  }

  const today = tashkentTodayKey(now);
  const fStr = typeof raw.from === 'string' ? raw.from.trim() : '';
  const tStr = typeof raw.to === 'string' ? raw.to.trim() : '';

  if (fStr && !isTashkentDateKey(fStr)) throw new DateRangeError('INVALID_DATE_RANGE');
  if (tStr && !isTashkentDateKey(tStr)) throw new DateRangeError('INVALID_DATE_RANGE');

  let from = fStr || tStr || today;
  let to = tStr || fStr || today;
  if (from > to) [from, to] = [to, from];

  const days = dateRangeDays(from, to);
  if (days > MAX_RANGE_DAYS) throw new DateRangeError('RANGE_TOO_WIDE');

  const previous: ReportDateRange = {
    from: shiftDateKey(from, -days),
    to: shiftDateKey(from, -1),
  };

  return { all: false, from, to, days, previous, restaurantId };
}

export function deltaPct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}
