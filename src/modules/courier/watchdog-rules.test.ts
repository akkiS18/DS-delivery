import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assessActiveDelivery,
  BLOCK_FOREVER,
  defaultLostDebtSom,
  DELIVERY_LATE_MS,
  isBlocked,
  laterBlock,
  missedOffersStreak,
  PICKUP_LATE_MS,
  SILENT_ALERT_MS,
  SILENT_ESCALATE_MS,
  SILENT_ESCALATE_ASSIGNED_MS,
  strikeConsequence,
  type WatchdogInput,
} from './watchdog-rules.js';

const NOW = new Date('2026-12-05T12:00:00Z');
const ago = (ms: number): Date => new Date(NOW.getTime() - ms);
const base = (o: Partial<WatchdogInput> = {}): WatchdogInput => ({
  status: 'ASSIGNED', assignedAt: ago(20 * 60_000), pickedUpAt: null, arrivedAt: null, orderReadyAt: null,
  lastLocationAt: ago(10_000), silentAlertedAt: null, silentEscalatedAt: null, pickupLateAlertedAt: null, deliveryLateAlertedAt: null,
  now: NOW, ...o,
});

test('fresh GPS: nothing to do', () => {
  const a = assessActiveDelivery(base());
  assert.equal(a.silent, 'NONE');
  assert.equal(a.pickupLate, false);
  assert.equal(a.deliveryLate, false);
});

test('ASSIGNED: 3 min silent = alert, 5 min = one stronger alert (never an automatic reassignment or strike)', () => {
  assert.equal(assessActiveDelivery(base({ lastLocationAt: ago(SILENT_ALERT_MS - 1) })).silent, 'NONE');
  assert.equal(assessActiveDelivery(base({ lastLocationAt: ago(SILENT_ALERT_MS) })).silent, 'ALERT');
  // Alert already sent: no second alert before the 5-minute mark.
  assert.equal(assessActiveDelivery(base({ lastLocationAt: ago(4 * 60_000), silentAlertedAt: ago(60_000) })).silent, 'NONE');
  assert.equal(assessActiveDelivery(base({ lastLocationAt: ago(SILENT_ESCALATE_ASSIGNED_MS), silentAlertedAt: ago(60_000) })).silent, 'ESCALATE');
  assert.equal(assessActiveDelivery(base({ lastLocationAt: null, assignedAt: ago(SILENT_ESCALATE_ASSIGNED_MS + 1) })).silent, 'ESCALATE');
  assert.equal(assessActiveDelivery(base({ lastLocationAt: ago(60 * 60_000), silentAlertedAt: ago(1), silentEscalatedAt: ago(1) })).silent, 'NONE');
});

test('silence counts from the phase start: a courier who just accepted with an old fix is not silent', () => {
  const a = assessActiveDelivery(base({ assignedAt: ago(30_000), lastLocationAt: ago(60 * 60_000) }));
  assert.equal(a.silent, 'NONE');
  const p = assessActiveDelivery(base({ status: 'PICKED_UP', pickedUpAt: ago(30_000), lastLocationAt: ago(60 * 60_000) }));
  assert.equal(p.silent, 'NONE');
});

test('PICKED_UP: never unassigned (the food is with him); alert at 3 min, escalate at 15 min once', () => {
  const p = (o: Partial<WatchdogInput>) => assessActiveDelivery(base({ status: 'PICKED_UP', pickedUpAt: ago(30 * 60_000), ...o }));
  assert.equal(p({ lastLocationAt: ago(SILENT_ALERT_MS) }).silent, 'ALERT');
  assert.equal(p({ lastLocationAt: ago(SILENT_ESCALATE_ASSIGNED_MS + 60_000), silentAlertedAt: ago(1) }).silent, 'NONE');
  assert.equal(p({ lastLocationAt: ago(SILENT_ESCALATE_MS), silentAlertedAt: ago(1) }).silent, 'ESCALATE');
  // Server was down and missed the first alert: escalate directly.
  assert.equal(p({ lastLocationAt: ago(SILENT_ESCALATE_MS + 1) }).silent, 'ESCALATE');
  assert.equal(p({ lastLocationAt: ago(SILENT_ESCALATE_MS + 1), silentAlertedAt: ago(1), silentEscalatedAt: ago(1) }).silent, 'NONE');
});

test('BACK only when GPS is really fresh after an alert (no flapping on a weak signal)', () => {
  assert.equal(assessActiveDelivery(base({ lastLocationAt: ago(10_000), silentAlertedAt: ago(60_000) })).silent, 'BACK');
  assert.equal(assessActiveDelivery(base({ lastLocationAt: ago(90_000), silentAlertedAt: ago(60_000) })).silent, 'NONE');
});

test('late pickup: food ready 20 min (counted from the later of ready / assigned), once', () => {
  assert.equal(assessActiveDelivery(base({ orderReadyAt: ago(PICKUP_LATE_MS) })).pickupLate, true);
  assert.equal(assessActiveDelivery(base({ orderReadyAt: ago(PICKUP_LATE_MS - 1) })).pickupLate, false);
  assert.equal(assessActiveDelivery(base({ orderReadyAt: ago(60 * 60_000), assignedAt: ago(5 * 60_000) })).pickupLate, false);
  assert.equal(assessActiveDelivery(base({ orderReadyAt: ago(PICKUP_LATE_MS), pickupLateAlertedAt: ago(1) })).pickupLate, false);
  assert.equal(assessActiveDelivery(base({ orderReadyAt: null })).pickupLate, false);
});

test('late delivery: 40 min after pickup and not arrived, once', () => {
  const p = (o: Partial<WatchdogInput>) => assessActiveDelivery(base({ status: 'PICKED_UP', ...o }));
  assert.equal(p({ pickedUpAt: ago(DELIVERY_LATE_MS) }).deliveryLate, true);
  assert.equal(p({ pickedUpAt: ago(DELIVERY_LATE_MS - 1) }).deliveryLate, false);
  assert.equal(p({ pickedUpAt: ago(DELIVERY_LATE_MS), arrivedAt: ago(60_000) }).deliveryLate, false);
  assert.equal(p({ pickedUpAt: ago(DELIVERY_LATE_MS), deliveryLateAlertedAt: ago(1) }).deliveryLate, false);
});

test('closed deliveries are ignored', () => {
  for (const status of ['DELIVERED', 'NO_SHOW', 'LOST', 'SEARCHING', 'OFFERED']) {
    assert.deepEqual(assessActiveDelivery(base({ status, lastLocationAt: null, assignedAt: ago(3_600_000) })).silent, 'NONE');
  }
});

test('missedOffersStreak counts the leading EXPIRED run only', () => {
  assert.equal(missedOffersStreak([]), 0);
  assert.equal(missedOffersStreak(['EXPIRED', 'EXPIRED', 'EXPIRED']), 3);
  assert.equal(missedOffersStreak(['EXPIRED', 'DECLINED', 'EXPIRED']), 1);
  assert.equal(missedOffersStreak(['ACCEPTED', 'EXPIRED', 'EXPIRED']), 0);
});

test('strike consequence: 1 warn, 2 = 24 h, 3+ = until an admin lifts it', () => {
  assert.deepEqual(strikeConsequence(1, NOW), { level: 'WARN', blockUntil: null });
  const two = strikeConsequence(2, NOW);
  assert.equal(two.level, 'BLOCK_24H');
  assert.equal(two.blockUntil!.getTime(), NOW.getTime() + 24 * 3_600_000);
  assert.equal(strikeConsequence(3, NOW).blockUntil, BLOCK_FOREVER);
  assert.equal(strikeConsequence(7, NOW).level, 'BLOCK');
});

test('a new block never shortens a longer one', () => {
  const soon = new Date(NOW.getTime() + 3_600_000);
  assert.equal(laterBlock(null, soon), soon);
  assert.equal(laterBlock(BLOCK_FOREVER, soon), BLOCK_FOREVER);
  assert.equal(laterBlock(soon, null), soon);
  assert.equal(isBlocked(soon, NOW), true);
  assert.equal(isBlocked(ago(1), NOW), false);
  assert.equal(isBlocked(null, NOW), false);
});

test('lost order debt: card = food total, cash = 0 (he paid the restaurant himself)', () => {
  assert.equal(defaultLostDebtSom({ isCash: false, foodTotalSom: 85_000 }), 85_000);
  assert.equal(defaultLostDebtSom({ isCash: true, foodTotalSom: 85_000 }), 0);
});
