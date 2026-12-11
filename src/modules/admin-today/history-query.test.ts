import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HISTORY_DEFAULT_LIMIT,
  HISTORY_MAX_LIMIT,
  HISTORY_MAX_OFFSET,
  parseOrdersQuery,
  periodStart,
} from './history-query.js';
import { tashkentDayStart } from './service.js';

test('parseOrdersQuery returns defaults on empty or invalid input', () => {
  assert.deepEqual(parseOrdersQuery({}), {
    period: 'ALL',
    stage: 'ALL',
    q: null,
    offset: 0,
    limit: HISTORY_DEFAULT_LIMIT,
  });

  assert.deepEqual(parseOrdersQuery({
    period: 'invalid',
    stage: 'weird',
    q: '   ',
    offset: -5,
    limit: 'abc',
  }), {
    period: 'ALL',
    stage: 'ALL',
    q: null,
    offset: 0,
    limit: HISTORY_DEFAULT_LIMIT,
  });
});

test('parseOrdersQuery normalizes period, stage, search query, and bounds', () => {
  const longQuery = '  Tengsiz   ' + 'a'.repeat(100);
  const parsed = parseOrdersQuery({
    period: ' 30d ',
    stage: 'delivered',
    q: longQuery,
    offset: String(HISTORY_MAX_OFFSET + 999),
    limit: HISTORY_MAX_LIMIT + 100,
  });

  assert.equal(parsed.period, '30D');
  assert.equal(parsed.stage, 'DELIVERED');
  assert.equal(parsed.q?.length, 80);
  assert.ok(parsed.q?.startsWith('Tengsiz a'));
  assert.equal(parsed.offset, HISTORY_MAX_OFFSET);
  assert.equal(parsed.limit, HISTORY_MAX_LIMIT);

  assert.equal(parseOrdersQuery({ limit: 0 }).limit, 1);
  assert.equal(parseOrdersQuery({ period: 'today', stage: 'in_progress', offset: 30 }).period, 'TODAY');
  assert.equal(parseOrdersQuery({ period: '7d', stage: 'cancelled', offset: 30 }).stage, 'CANCELLED');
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
