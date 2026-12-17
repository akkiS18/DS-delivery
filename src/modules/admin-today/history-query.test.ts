import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DateRangeError,
  HISTORY_DEFAULT_LIMIT,
  HISTORY_MAX_LIMIT,
  HISTORY_MAX_OFFSET,
  MAX_RANGE_DAYS,
  dateRangeDays,
  isTashkentDateKey,
  parseOrdersQuery,
  periodStart,
  tashkentDateEndExclusive,
  tashkentDateStart,
} from './history-query.js';
import { tashkentDayStart } from './service.js';

test('parseOrdersQuery returns defaults on empty or invalid input', () => {
  assert.deepEqual(parseOrdersQuery({}), {
    period: 'ALL',
    stage: 'ALL',
    from: null,
    to: null,
    restaurantId: null,
    payment: 'ALL',
    delivery: 'ALL',
    q: null,
    offset: 0,
    limit: HISTORY_DEFAULT_LIMIT,
  });

  assert.deepEqual(parseOrdersQuery({
    period: 'invalid',
    stage: 'weird',
    restaurantId: 'bad id!',
    payment: 'CRYPTO',
    delivery: 'DRONE',
    q: '   ',
    offset: -5,
    limit: 'abc',
  }), {
    period: 'ALL',
    stage: 'ALL',
    from: null,
    to: null,
    restaurantId: null,
    payment: 'ALL',
    delivery: 'ALL',
    q: null,
    offset: 0,
    limit: HISTORY_DEFAULT_LIMIT,
  });
});

test('parseOrdersQuery normalizes period, stage, filters, search query, and bounds', () => {
  const longQuery = '  Tengsiz   ' + 'a'.repeat(100);
  const parsed = parseOrdersQuery({
    period: ' 30d ',
    stage: 'delivered',
    from: '2026-12-01',
    to: '2026-12-15',
    restaurantId: 'rest_1-ab',
    payment: 'cash',
    delivery: 'courier',
    q: longQuery,
    offset: String(HISTORY_MAX_OFFSET + 999),
    limit: HISTORY_MAX_LIMIT + 100,
  });

  assert.equal(parsed.period, '30D');
  assert.equal(parsed.stage, 'DELIVERED');
  assert.equal(parsed.from, '2026-12-01');
  assert.equal(parsed.to, '2026-12-15');
  assert.equal(parsed.restaurantId, 'rest_1-ab');
  assert.equal(parsed.payment, 'CASH');
  assert.equal(parsed.delivery, 'COURIER');
  assert.equal(parsed.q?.length, 80);
  assert.ok(parsed.q?.startsWith('Tengsiz a'));
  assert.equal(parsed.offset, HISTORY_MAX_OFFSET);
  assert.equal(parsed.limit, HISTORY_MAX_LIMIT);

  assert.equal(parseOrdersQuery({ limit: 0 }).limit, 1);
  assert.equal(parseOrdersQuery({ period: 'today', stage: 'in_progress', offset: 30 }).period, 'TODAY');
  assert.equal(parseOrdersQuery({ period: '7d', stage: 'cancelled', offset: 30 }).stage, 'CANCELLED');
  assert.equal(parseOrdersQuery({ payment: 'card', delivery: 'pickup' }).payment, 'CARD');
  assert.equal(parseOrdersQuery({ payment: 'card', delivery: 'pickup' }).delivery, 'PICKUP');
});

test('parseOrdersQuery validates, mirrors, swaps, and bounds from/to dates', () => {
  const single = parseOrdersQuery({ from: '2026-12-10' });
  assert.equal(single.from, '2026-12-10');
  assert.equal(single.to, '2026-12-10');

  const swapped = parseOrdersQuery({ from: '2026-12-15', to: '2026-12-01' });
  assert.equal(swapped.from, '2026-12-01');
  assert.equal(swapped.to, '2026-12-15');

  // 366 days inclusive (2025-12-01 .. 2026-12-01 is 366 days)
  assert.equal(dateRangeDays('2025-12-01', '2026-12-01'), MAX_RANGE_DAYS);
  const okSpan = parseOrdersQuery({ from: '2025-12-01', to: '2026-12-01' });
  assert.equal(okSpan.from, '2025-12-01');

  assert.throws(
    () => parseOrdersQuery({ from: '2026-02-30' }),
    (err: unknown) => err instanceof DateRangeError && err.statusCode === 400 && err.message === 'INVALID_DATE_RANGE',
  );
  assert.throws(
    () => parseOrdersQuery({ from: '2025-11-30', to: '2026-12-01' }),
    (err: unknown) => err instanceof DateRangeError && err.statusCode === 400 && err.message === 'RANGE_TOO_WIDE',
  );

  assert.equal(isTashkentDateKey('2026-02-28'), true);
  assert.equal(isTashkentDateKey('2026-02-29'), false);
  assert.equal(tashkentDateStart('2026-12-10').toISOString(), '2026-12-09T19:00:00.000Z');
  assert.equal(tashkentDateEndExclusive('2026-12-10').toISOString(), '2026-12-10T19:00:00.000Z');
});

test('periodStart computes Tashkent day boundaries for ALL, TODAY, 7D, and 30D', () => {
  // 2026-12-11 03:30 Tashkent time == 2026-12-10T22:30:00Z
  const now = new Date('2026-12-10T22:30:00.000Z');
  const todayStart = tashkentDayStart(now);
  assert.equal(todayStart.toISOString(), '2026-12-10T19:00:00.000Z');

  assert.equal(periodStart('ALL', now, tashkentDayStart), null);
  assert.equal(periodStart('TODAY', now, tashkentDayStart)?.toISOString(), '2026-12-10T19:00:00.000Z');
  assert.equal(periodStart('7D', now, tashkentDayStart)?.toISOString(), '2026-12-04T19:00:00.000Z');
  assert.equal(periodStart('30D', now, tashkentDayStart)?.toISOString(), '2026-11-11T19:00:00.000Z');
});
