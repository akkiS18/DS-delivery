import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAdminReport, type ReportOrderRow } from './aggregate.js';
import { csvCell, formatReportCsv, reportCsvFilename } from './csv.js';
import { DateRangeError, MAX_RANGE_DAYS, deltaPct, parseReportQuery } from './query.js';

function row(over: Partial<ReportOrderRow> = {}): ReportOrderRow {
  const created = over.createdAt ?? new Date('2026-12-15T07:00:00.000Z'); // 12:00 Tashkent
  return {
    id: over.id ?? 'ord-1',
    code: over.code ?? 'A101',
    createdAt: created,
    status: over.status ?? 'COMPLETED',
    restaurantId: over.restaurantId ?? 'r1',
    customerId: over.customerId ?? 'c1',
    totalSom: over.totalSom ?? 50_000,
    serviceFeeSom: over.serviceFeeSom ?? null,
    courierDsShareSom: over.courierDsShareSom ?? null,
    deliveryMode: over.deliveryMode ?? 'TAXI',
    addressText: over.addressText ?? 'Markaz 1',
    phoneSnapshot: over.phoneSnapshot !== undefined ? over.phoneSnapshot : '+998901112233',
    acceptedAt: over.acceptedAt ?? new Date(created.getTime() + 60_000),
    paymentVerifiedAt: over.paymentVerifiedAt ?? new Date(created.getTime() + 120_000),
    prepChosenAt: over.prepChosenAt ?? new Date(created.getTime() + 180_000),
    readyAt: over.readyAt ?? new Date(created.getTime() + 18 * 60_000),
    selfDeliveredAt: over.selfDeliveredAt ?? null,
    pickedUpAt: over.pickedUpAt ?? null,
    courierDeliveredAt: over.courierDeliveredAt ?? null,
    rejectedAt: over.rejectedAt ?? null,
    rejectReason: over.rejectReason ?? null,
    cancelledAt: over.cancelledAt ?? null,
    cancelReason: over.cancelReason ?? null,
    restaurant: over.restaurant ?? { name: 'Osh Markazi' },
    customer: over.customer ?? { displayName: 'Ali', phone: '+998901112233' },
    payment: over.payment !== undefined ? over.payment : { method: 'CARD', status: 'CONFIRMED_MANUAL' },
    commission: over.commission !== undefined ? over.commission : { amountSom: 5_000, waiver: null },
    items: over.items ?? [{ name: 'Osh', quantity: 2, subtotalSom: 50_000 }],
    taxiDispatches: over.taxiDispatches ?? [{ deliveredAt: new Date(created.getTime() + 30 * 60_000) }],
    courierDeliveries: over.courierDeliveries ?? [],
    rating: over.rating ?? null,
  };
}

test('parseReportQuery defaults to Tashkent today, supports all, swaps reversed dates, and rejects invalid/wide ranges', () => {
  // 2026-12-16 01:00 Tashkent == 2026-12-15T20:00:00Z
  const now = new Date('2026-12-15T20:00:00.000Z');
  const def = parseReportQuery({}, now);
  assert.equal(def.all, false);
  assert.equal(def.from, '2026-12-16');
  assert.equal(def.to, '2026-12-16');
  assert.equal(def.days, 1);
  assert.deepEqual(def.previous, { from: '2026-12-15', to: '2026-12-15' });
  assert.equal(def.restaurantId, null);

  const range = parseReportQuery({ from: '2026-12-15', to: '2026-12-10', restaurantId: 'r_1' }, now);
  assert.equal(range.from, '2026-12-10');
  assert.equal(range.to, '2026-12-15');
  assert.equal(range.days, 6);
  assert.deepEqual(range.previous, { from: '2026-12-04', to: '2026-12-09' });
  assert.equal(range.restaurantId, 'r_1');

  const all = parseReportQuery({ all: '1', from: '2026-02-30' }, now);
  assert.equal(all.all, true);
  assert.equal(all.previous, null);

  const maxSpan = parseReportQuery({ from: '2025-12-16', to: '2026-12-16' }, now);
  assert.equal(maxSpan.days, MAX_RANGE_DAYS);

  assert.throws(
    () => parseReportQuery({ from: '2026-02-30' }, now),
    (e: unknown) => e instanceof DateRangeError && e.message === 'INVALID_DATE_RANGE',
  );
  assert.throws(
    () => parseReportQuery({ from: '2025-12-15', to: '2026-12-16' }, now),
    (e: unknown) => e instanceof DateRangeError && e.message === 'RANGE_TOO_WIDE',
  );
});

test('deltaPct handles positive, negative, and zero baseline', () => {
  assert.equal(deltaPct(112, 100), 12);
  assert.equal(deltaPct(95, 100), -5);
  assert.equal(deltaPct(50, 0), null);
});

test('buildAdminReport computes summary, comparison, waivers, hourly/daily buckets, top dishes, delivery, and customers', () => {
  const now = new Date('2026-12-15T12:00:00.000Z');
  const query = parseReportQuery({ from: '2026-12-14', to: '2026-12-15' }, now);

  const currentRows: ReportOrderRow[] = [
    // Delivered card with commission 5000 (prep 18-3=15 min, delivery 30 min), 2026-12-14 10:00 Tashkent (05:00Z)
    row({
      id: 'o1',
      code: 'O1',
      createdAt: new Date('2026-12-14T05:00:00.000Z'),
      prepChosenAt: new Date('2026-12-14T05:03:00.000Z'),
      readyAt: new Date('2026-12-14T05:18:00.000Z'),
      taxiDispatches: [{ deliveredAt: new Date('2026-12-14T05:30:00.000Z') }],
      customerId: 'c-new',
      totalSom: 100_000,
      commission: { amountSom: 5_000, waiver: null },
      items: [{ name: 'Pitsa', quantity: 2, subtotalSom: 100_000 }],
      rating: { stars: 4 },
    }),
    // Delivered cash courier order with waived commission + courierDsShareSom, 2026-12-15 14:00 Tashkent (09:00Z)
    row({
      id: 'o2',
      code: 'O2',
      createdAt: new Date('2026-12-15T09:00:00.000Z'),
      restaurantId: 'r2',
      restaurant: { name: 'Burger' },
      customerId: 'c-ret',
      deliveryMode: 'COURIER',
      payment: { method: 'CASH', status: 'CASH_ACCEPTED' },
      acceptedAt: new Date('2026-12-15T09:02:00.000Z'),
      readyAt: new Date('2026-12-15T09:12:00.000Z'),
      courierDeliveredAt: new Date('2026-12-15T09:20:00.000Z'),
      taxiDispatches: [],
      totalSom: 60_000,
      commission: { amountSom: 5_000, waiver: { id: 'w1' } },
      courierDsShareSom: 2_000,
      items: [{ name: 'Burger', quantity: 3, subtotalSom: 60_000 }],
    }),
    // Cancelled order (not included in revenue or topDishes)
    row({
      id: 'o3',
      code: 'O3',
      createdAt: new Date('2026-12-15T09:30:00.000Z'),
      status: 'RESTAURANT_REJECTED',
      rejectReason: 'UNAVAILABLE',
      customerId: 'c-new',
      totalSom: 40_000,
      readyAt: null,
      taxiDispatches: [],
      items: [{ name: 'Manti', quantity: 4, subtotalSom: 40_000 }],
    }),
  ];

  const previousRows: ReportOrderRow[] = [
    row({
      id: 'p1',
      code: 'P1',
      createdAt: new Date('2026-12-12T07:00:00.000Z'),
      totalSom: 80_000,
      commission: null,
      serviceFeeSom: 4_000,
    }),
    row({ id: 'p2', code: 'P2', createdAt: new Date('2026-12-12T08:00:00.000Z'), status: 'PAYMENT_EXPIRED' }),
  ];

  const customerFirstOrderAt = new Map<string, Date>([
    ['c-new', new Date('2026-12-14T05:00:00.000Z')], // first order inside range
    ['c-ret', new Date('2026-12-01T05:00:00.000Z')], // earlier order before range
  ]);

  const report = buildAdminReport({
    query,
    now,
    currentRows,
    previousRows,
    customerFirstOrderAt,
    restaurantsFilter: [{ id: 'r1', name: 'Osh Markazi' }, { id: 'r2', name: 'Burger' }],
  });

  assert.equal(report.summary.total, 3);
  assert.equal(report.summary.delivered, 2);
  assert.equal(report.summary.cancelled, 1);
  assert.equal(report.summary.inProgress, 0);
  assert.equal(report.summary.revenueSom, 160_000);
  assert.equal(report.summary.dsShareSom, 7_000); // 5000 + (0 waived + 2000 courier share)
  assert.equal(report.summary.cardSom, 100_000);
  assert.equal(report.summary.cashSom, 60_000);
  assert.equal(report.summary.avgCheckSom, 80_000);

  assert.equal(report.compare?.revenuePct, 100); // 160k vs 80k
  assert.equal(report.compare?.deliveredPct, 100); // 2 vs 1
  assert.equal(report.compare?.dsSharePct, 75); // 7000 vs 4000
  assert.equal(report.compare?.prevCancelled, 1);
  assert.equal(report.compare?.prevAvgDeliveryMinutes, 30);

  assert.deepEqual(report.cancelReasons, [
    { key: 'RESTAURANT_REJECTED:UNAVAILABLE', label: 'Restoran rad etdi: mahsulot tugagan', count: 1 },
  ]);

  assert.equal(report.restaurants.length, 2);
  assert.equal(report.restaurants[0]?.name, 'Osh Markazi');
  assert.equal(report.restaurants[0]?.avgPrepMinutes, 15);
  assert.equal(report.restaurants[1]?.avgPrepMinutes, 10);
  assert.deepEqual(report.restaurants.map(r => [r.avgStars, r.ratings]), [[4, 1], [null, 0]]);

  assert.equal(report.byHour.length, 24);
  assert.equal(report.byHour[10]?.revenueSom, 100_000);
  assert.equal(report.byHour[14]?.total, 2);
  assert.equal(report.byHour[14]?.revenueSom, 60_000);

  assert.equal(report.byDay.length, 2);
  assert.equal(report.byDay[0]?.date, '2026-12-14');
  assert.equal(report.byDay[1]?.date, '2026-12-15');

  assert.deepEqual(report.topDishes.map(d => d.name), ['Pitsa', 'Burger']);
  assert.equal(report.delivery.avgDeliveryMinutes, 25);
  assert.equal(report.customers.unique, 2);
  assert.equal(report.customers.newCount, 1);
  assert.equal(report.customers.returningCount, 1);
});

test('CSV export adds UTF-8 BOM, escapes delimiters, and neutralizes formula injection', () => {
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell('+cmd'), "'+cmd");
  assert.equal(csvCell('@evil'), "'@evil");
  assert.equal(csvCell('-5000'), '-5000');
  assert.equal(csvCell('Osh, "katta"'), '"Osh, ""katta"""');

  const now = new Date('2026-12-15T12:00:00.000Z');
  const query = parseReportQuery({ from: '2026-12-15', to: '2026-12-15' }, now);
  const rows = [row({ phoneSnapshot: null, customer: { displayName: '=cmd', phone: '+998901234567' }, addressText: 'Kocha, 5' })];
  const report = buildAdminReport({
    query,
    now,
    currentRows: rows,
    previousRows: [],
    customerFirstOrderAt: new Map(),
    restaurantsFilter: [{ id: 'r1', name: 'Osh Markazi' }],
  });

  assert.equal(reportCsvFilename(query), 'ds-hisobot-2026-12-15.csv');
  const csv = formatReportCsv(report, rows);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes("'=cmd"));
  assert.ok(csv.includes("'+998901234567"));
  assert.ok(csv.includes('"Kocha, 5"'));
});
