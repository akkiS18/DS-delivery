import assert from 'node:assert/strict';
import test from 'node:test';
import { formatOfflineStaffAlert, offlineAlertThresholdMs } from './restaurant-alert.js';

test('offlineAlertThresholdMs defaults to 120s and rejects out-of-range values', () => {
  assert.equal(offlineAlertThresholdMs({}), 120_000);
  assert.equal(offlineAlertThresholdMs({ RESTAURANT_OFFLINE_ALERT_SECONDS: '180' }), 180_000);
  assert.throws(() => offlineAlertThresholdMs({ RESTAURANT_OFFLINE_ALERT_SECONDS: '30' }));
  assert.throws(() => offlineAlertThresholdMs({ RESTAURANT_OFFLINE_ALERT_SECONDS: '4000' }));
});

test('formatOfflineStaffAlert renders clear Uzbek alert for CASH, CARD, CARD_MANUAL, and test orders', () => {
  const cash = formatOfflineStaffAlert({ code: 'NZY6W', totalSom: 30000, paymentMethod: 'CASH', paymentIsTest: false });
  assert.match(cash, /#NZY6W/);
  assert.match(cash, /naqd/);
  assert.match(cash, /fonda aloqada emas/i);

  const card = formatOfflineStaffAlert({ code: 'AB12C', totalSom: 45000, paymentMethod: 'CARD', paymentIsTest: false });
  assert.match(card, /#AB12C/);
  assert.match(card, /kartadan to‘langan/);

  const manual = formatOfflineStaffAlert({ code: 'SH123', totalSom: 80000, paymentMethod: 'CARD_MANUAL', paymentIsTest: false });
  assert.match(manual, /kartaga o‘tkazma \(tasdiqlash kerak\)/);

  const testOrder = formatOfflineStaffAlert({ code: 'TS999', totalSom: 10000, paymentMethod: 'CARD', paymentIsTest: true });
  assert.ok(testOrder.startsWith('🧪 SINOV: '));
});
