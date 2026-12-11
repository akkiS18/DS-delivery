/** Pure query parsing and period start math for DS Admin order history (zero DB imports). */

export type OrderPeriod = 'ALL' | 'TODAY' | '7D' | '30D';
export type OrderStageFilter = 'ALL' | 'DELIVERED' | 'IN_PROGRESS' | 'CANCELLED';

export interface OrdersQuery {
  period: OrderPeriod;
  stage: OrderStageFilter;
  q: string | null;
  offset: number;
  limit: number;
}

export const HISTORY_DEFAULT_LIMIT = 30;
export const HISTORY_MAX_LIMIT = 50;
export const HISTORY_MAX_OFFSET = 50_000;

const PERIODS: readonly OrderPeriod[] = ['ALL', 'TODAY', '7D', '30D'];
const STAGES: readonly OrderStageFilter[] = ['ALL', 'DELIVERED', 'IN_PROGRESS', 'CANCELLED'];
const DAY_MS = 86_400_000;

function parseBoundedInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw.trim()) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export function parseOrdersQuery(raw: Record<string, unknown>): OrdersQuery {
  const periodRaw = typeof raw.period === 'string' ? raw.period.trim().toUpperCase() : '';
  const stageRaw = typeof raw.stage === 'string' ? raw.stage.trim().toUpperCase() : '';
  const period = PERIODS.includes(periodRaw as OrderPeriod) ? (periodRaw as OrderPeriod) : 'ALL';
  const stage = STAGES.includes(stageRaw as OrderStageFilter) ? (stageRaw as OrderStageFilter) : 'ALL';

  const qClean = typeof raw.q === 'string' ? raw.q.trim().replace(/\s+/g, ' ').slice(0, 80) : '';
  const q = qClean.length > 0 ? qClean : null;

  const offset = parseBoundedInt(raw.offset, 0, 0, HISTORY_MAX_OFFSET);
  const limit = parseBoundedInt(raw.limit, HISTORY_DEFAULT_LIMIT, 1, HISTORY_MAX_LIMIT);

  return { period, stage, q, offset, limit };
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
