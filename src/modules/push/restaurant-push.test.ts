import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOrderPushData, PUSH_REMINDER_AFTER_MS, shouldSendReminderPush } from './restaurant-push.js';

test('buildOrderPushData formats string-only FCM data payload', () => {
  assert.deepEqual(
    buildOrderPushData({
      id: 'ord_1',
      code: 'NZY6W',
      totalSom: 30000,
      status: 'PAYMENT_PENDING',
      paymentMethod: 'CASH',
    }),
    {
      type: 'NEW_ORDER',
      orderId: 'ord_1',
      orderCode: 'NZY6W',
      totalSom: '30000',
      status: 'PAYMENT_PENDING',
      paymentMethod: 'CASH',
    },
  );
  assert.equal(
    buildOrderPushData({ id: 'ord_2', code: 'XYZ12', totalSom: 50000, status: 'PREPARING', paymentMethod: null }).paymentMethod,
    'CARD',
  );
});

test('shouldSendReminderPush triggers only once waitingSince crosses threshold', () => {
  const start = new Date('2026-12-17T05:00:00.000Z');
  assert.equal(shouldSendReminderPush(start, new Date(start.getTime() + PUSH_REMINDER_AFTER_MS - 1)), false);
  assert.equal(shouldSendReminderPush(start, new Date(start.getTime() + PUSH_REMINDER_AFTER_MS)), true);
  assert.equal(shouldSendReminderPush(start, new Date(start.getTime() + 180_000)), true);
});
