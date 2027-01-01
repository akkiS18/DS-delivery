import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canTakeAnotherDelivery,
  COURIER_STALE_MS,
  deliveryGpsAssessment,
  isCourierOnline,
  NO_SHOW_WAIT_SECONDS,
  noShowEligibility,
  summarizeCourierBalance,
} from './runtime-rules.js';

test('isCourierOnline: active, online, and pinged within 2 minutes', () => {
  const now = new Date('2026-12-04T12:00:00Z');
  assert.equal(isCourierOnline({ isActive: true, isOnline: true, lastLocationAt: new Date(now.getTime() - 30_000) }, now), true);
  assert.equal(isCourierOnline({ isActive: true, isOnline: true, lastLocationAt: new Date(now.getTime() - COURIER_STALE_MS) }, now), true);
  assert.equal(isCourierOnline({ isActive: true, isOnline: true, lastLocationAt: new Date(now.getTime() - COURIER_STALE_MS - 1) }, now), false);
  assert.equal(isCourierOnline({ isActive: true, isOnline: true, lastLocationAt: null }, now), false);
  assert.equal(isCourierOnline({ isActive: true, isOnline: false, lastLocationAt: now }, now), false);
  assert.equal(isCourierOnline({ isActive: false, isOnline: true, lastLocationAt: now }, now), false);
});

test('canTakeAnotherDelivery: up to 2 from the same restaurant before Taomni oldim', () => {
  assert.equal(canTakeAnotherDelivery([], 'rest-1'), true);
  assert.equal(canTakeAnotherDelivery([{ restaurantId: 'rest-1', status: 'ASSIGNED', sameWay: true }], 'rest-1'), true);
  assert.equal(canTakeAnotherDelivery([{ restaurantId: 'rest-1', status: 'ASSIGNED', sameWay: true }], 'rest-2'), false);
  assert.equal(canTakeAnotherDelivery([{ restaurantId: 'rest-1', status: 'ASSIGNED', sameWay: false }], 'rest-1'), false, 'the other end of the town');
  assert.equal(canTakeAnotherDelivery([{ restaurantId: 'rest-1', status: 'PICKED_UP', sameWay: true }], 'rest-1'), false);
  assert.equal(
    canTakeAnotherDelivery(
      [
        { restaurantId: 'rest-1', status: 'ASSIGNED', sameWay: true },
        { restaurantId: 'rest-1', status: 'ASSIGNED', sameWay: true },
      ],
      'rest-1',
    ),
    false,
  );
});

test('deliveryGpsAssessment: flags > 300 m as suspicious without blocking', () => {
  const customer: [number, number] = [40.0304, 65.6672];
  const near = deliveryGpsAssessment([40.0310, 65.6672], customer);
  assert.equal(near.suspicious, false);
  assert.ok(near.distanceM !== null && near.distanceM < 100);

  const far = deliveryGpsAssessment([40.0350, 65.6672], customer);
  assert.equal(far.suspicious, true);
  assert.ok(far.distanceM !== null && far.distanceM > 300);

  assert.deepEqual(deliveryGpsAssessment([40.0350, 65.6672], null), { distanceM: null, suspicious: false });
});

test('noShowEligibility: requires arrived, 10 minutes waited, and within 300 m', () => {
  const arrivedAt = new Date('2026-12-04T12:00:00Z');
  const customer: [number, number] = [40.0304, 65.6672];

  assert.deepEqual(
    noShowEligibility({ arrivedAt: null, now: arrivedAt, courierPoint: customer, customerPoint: customer }),
    { ok: false, reason: 'NOT_ARRIVED' },
  );
  assert.deepEqual(
    noShowEligibility({
      arrivedAt,
      now: new Date(arrivedAt.getTime() + (NO_SHOW_WAIT_SECONDS - 15) * 1000),
      courierPoint: customer,
      customerPoint: customer,
    }),
    { ok: false, reason: 'WAIT_NOT_OVER', remainingSeconds: 15 },
  );
  const tooFar = noShowEligibility({
    arrivedAt,
    now: new Date(arrivedAt.getTime() + NO_SHOW_WAIT_SECONDS * 1000),
    courierPoint: [40.0360, 65.6672],
    customerPoint: customer,
  });
  assert.equal(tooFar.ok, false);
  if (!tooFar.ok) assert.equal(tooFar.reason, 'TOO_FAR');

  const ok = noShowEligibility({
    arrivedAt,
    now: new Date(arrivedAt.getTime() + NO_SHOW_WAIT_SECONDS * 1000),
    courierPoint: [40.0305, 65.6673],
    customerPoint: customer,
  });
  assert.equal(ok.ok, true);
});

test('summarizeCourierBalance: separates card earnings and DS share debt (food paid at pickup, no cash block)', () => {
  const todayStart = new Date('2026-12-04T00:00:00Z');
  const summary = summarizeCourierBalance({
    todayStart,
    cashLimitSom: 300_000,
    deliveries: [
      // Card delivery today: fee 12 000, DS share 2 000 -> courier +10 000 card due
      { status: 'DELIVERED', deliveryFeeSom: 12_000, dsShareSom: 2_000, foodCashSom: 0, feeCashSom: 0, completedAt: new Date('2026-12-04T05:00:00Z') },
      // Cash delivery today: fee 10 000, DS share 2 000, food 80 000 (courier paid restaurant at pickup) -> owes only 2 000 DS share; net payout 10 000 - 2 000 = 8 000
      { status: 'DELIVERED', deliveryFeeSom: 10_000, dsShareSom: 2_000, foodCashSom: 80_000, feeCashSom: 10_000, completedAt: new Date('2026-12-04T06:00:00Z') },
      // No-show earlier (before todayStart): DS owes courier 6 000, no food cash held
      { status: 'NO_SHOW', deliveryFeeSom: 7_000, dsShareSom: 1_000, foodCashSom: 50_000, feeCashSom: 7_000, completedAt: new Date('2026-12-03T18:00:00Z') },
    ],
  });
  assert.deepEqual(summary, {
    earnedTodaySom: 18_000,
    cashFoodHeldSom: 0,
    dsShareDebtSom: 2_000,
    cashHeldTotalSom: 2_000,
    cardEarningDueSom: 16_000,
    netPayoutDueSom: 14_000,
    cashLimitSom: 300_000,
    cashBlocked: false,
  });

  const uncapped = summarizeCourierBalance({
    todayStart,
    cashLimitSom: 1_000,
    deliveries: [
      { status: 'DELIVERED', deliveryFeeSom: 10_000, dsShareSom: 2_000, foodCashSom: 80_000, feeCashSom: 10_000, completedAt: new Date('2026-12-04T06:00:00Z') },
    ],
  });
  assert.equal(uncapped.cashBlocked, false);
});
