import assert from 'node:assert/strict';
import test from 'node:test';
import { ARRIVED_FRESH_MS, buildCustomerPushData, customerPushEvent, READY_FRESH_MS } from './customer-push.js';

const now = new Date('2026-12-22T15:00:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms);
const base = { status: 'READY', deliveryMode: null, readyAt: ago(60_000), taxiArrivedAt: null, courierArrivedAt: null };

test('ready food is pushed while it is fresh, in every delivery way', () => {
  for (const deliveryMode of [null, 'COURIER', 'SELF', 'PICKUP']) assert.equal(customerPushEvent({ ...base, deliveryMode }, now), 'READY');
  assert.equal(customerPushEvent({ ...base, readyAt: ago(READY_FRESH_MS) }, now), null);
  assert.equal(customerPushEvent({ ...base, readyAt: null }, now), null);
});

test('arrival needs a person who said so, replaces "ready", and goes stale', () => {
  assert.equal(customerPushEvent({ ...base, taxiArrivedAt: ago(5_000) }, now), 'ARRIVED');
  assert.equal(customerPushEvent({ ...base, deliveryMode: 'COURIER', courierArrivedAt: ago(5_000) }, now), 'ARRIVED');
  assert.equal(customerPushEvent({ ...base, taxiArrivedAt: ago(ARRIVED_FRESH_MS) }, now), null, 'old arrival: silent, and "ready" does not come back');
  assert.equal(customerPushEvent({ ...base, deliveryMode: 'PICKUP', taxiArrivedAt: ago(5_000) }, now), 'READY', 'nobody drives a pickup order');
});

test('finished, cancelled and refunding orders are silent', () => {
  for (const status of ['PREPARING', 'COMPLETED', 'CANCELLED', 'CANCELLATION_REQUESTED']) {
    assert.equal(customerPushEvent({ ...base, status, taxiArrivedAt: ago(1_000) }, now), null);
  }
});

test('the payload is strings only and never names the taxi company', () => {
  assert.deepEqual(buildCustomerPushData('ARRIVED', { id: 'o1', code: 'K7M2P', deliveryMode: null, restaurantName: 'Turon' }),
    { type: 'COURIER_ARRIVED', orderId: 'o1', orderCode: 'K7M2P', restaurant: 'Turon', mode: 'TAXI' });
});
