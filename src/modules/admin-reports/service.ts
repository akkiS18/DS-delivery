import { ORDER_REPLACED, UNPAID_CANCELLED } from '../orders/cancel-event.js';
import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { buildAdminReport, type AdminReportResponse, type ReportOrderRow } from './aggregate.js';
import { formatReportCsv, reportCsvFilename } from './csv.js';
import { tashkentDateEndExclusive, tashkentDateStart, type ReportQuery } from './query.js';

/** DS Admin reports: read-only aggregation and Excel-compatible CSV export over real non-demo orders. */

const REAL = { createdViaBot: true, paymentIsTest: false, isDemo: false } as const;
export const MAX_EXPORT_ROWS = 5_000;

const REPORT_ORDER_SELECT = {
  id: true,
  code: true,
  createdAt: true,
  status: true,
  restaurantId: true,
  customerId: true,
  totalSom: true,
  serviceFeeSom: true,
  courierDsShareSom: true,
  deliveryMode: true,
  addressText: true,
  phoneSnapshot: true,
  acceptedAt: true,
  paymentVerifiedAt: true,
  prepChosenAt: true,
  readyAt: true,
  selfDeliveredAt: true,
  pickedUpAt: true,
  courierDeliveredAt: true,
  rejectedAt: true,
  rejectReason: true,
  cancelledAt: true,
  cancelReason: true,
  restaurant: { select: { name: true } },
  customer: { select: { displayName: true, phone: true } },
  payment: { select: { method: true, status: true } },
  commission: { select: { amountSom: true, waiver: { select: { id: true } } } },
  items: { where: { supersededAt: null }, orderBy: { id: 'asc' }, select: { name: true, quantity: true, subtotalSom: true } },
  taxiDispatches: { orderBy: { attemptNo: 'asc' }, select: { deliveredAt: true } },
  courierDeliveries: { orderBy: { createdAt: 'desc' }, take: 1, select: { deliveredAt: true } },
  events: { where: { action: UNPAID_CANCELLED }, select: { action: true, details: true } },
  rating: { select: { stars: true } },
} satisfies Prisma.OrderSelect;

function buildWhere(range: { from: string; to: string } | null, restaurantId: string | null): Prisma.OrderWhereInput {
  return {
    ...REAL,
    // The customer kept the dishes and only changed how to pay or receive them: the new order is the one that counts.
    events: { none: { action: ORDER_REPLACED } },
    ...(restaurantId ? { restaurantId } : {}),
    ...(range ? { createdAt: { gte: tashkentDateStart(range.from), lt: tashkentDateEndExclusive(range.to) } } : {}),
  };
}

async function fetchRows(where: Prisma.OrderWhereInput, take?: number): Promise<ReportOrderRow[]> {
  return db.order.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    ...(take !== undefined ? { take } : {}),
    select: REPORT_ORDER_SELECT,
  });
}

async function buildFromRows(
  query: ReportQuery,
  now: Date,
  currentRows: ReportOrderRow[],
  previousRows: ReportOrderRow[],
): Promise<AdminReportResponse> {
  const customerIds = query.all ? [] : [...new Set(currentRows.map(r => r.customerId))];
  const [restaurantsFilter, firstOrders] = await Promise.all([
    db.restaurant.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    }),
    customerIds.length > 0
      ? db.order.groupBy({
          by: ['customerId'],
          where: { ...REAL, customerId: { in: customerIds } },
          _min: { createdAt: true },
        })
      : Promise.resolve([]),
  ]);

  const customerFirstOrderAt = new Map<string, Date>();
  for (const row of firstOrders) {
    if (row._min.createdAt) customerFirstOrderAt.set(row.customerId, row._min.createdAt);
  }

  return buildAdminReport({
    query,
    now,
    currentRows,
    previousRows,
    customerFirstOrderAt,
    restaurantsFilter,
  });
}

export async function loadReport(query: ReportQuery, now = new Date()): Promise<AdminReportResponse> {
  const currentRange = !query.all && query.from && query.to ? { from: query.from, to: query.to } : null;
  const [currentRows, previousRows] = await Promise.all([
    fetchRows(buildWhere(currentRange, query.restaurantId)),
    query.previous ? fetchRows(buildWhere(query.previous, query.restaurantId)) : Promise.resolve([]),
  ]);
  return buildFromRows(query, now, currentRows, previousRows);
}

export async function exportReportCsv(query: ReportQuery, now = new Date()): Promise<{ filename: string; csv: string }> {
  const currentRange = !query.all && query.from && query.to ? { from: query.from, to: query.to } : null;
  const currentRows = await fetchRows(buildWhere(currentRange, query.restaurantId), MAX_EXPORT_ROWS);
  const report = await buildFromRows(query, now, currentRows, []);
  return {
    filename: reportCsvFilename(query),
    csv: formatReportCsv(report, currentRows),
  };
}
