import assert from 'node:assert/strict';
import test from 'node:test';
import { adminActionsFor, type AdminActionInput } from './actions.js';

const base: AdminActionInput = {
  status: 'PREPARING', createdViaBot: true, isDemo: false, paymentIsTest: false, restaurantDeadlineAt: null, deliveryMode: 'TAXI',
  payment: { method: 'CARD', status: 'CONFIRMED_MANUAL' }, refund: null, taxi: null,
};
const of = (o: Partial<AdminActionInput>) => adminActionsFor({ ...base, ...o });

test('restaurant buttons follow the restaurant app; cancel and refund steps are not offered', () => {
  assert.deepEqual(of({}), ['MARK_READY']);
  assert.deepEqual(of({ status: 'PAYMENT_CONFIRMED' }), ['START_PREPARING']);
  assert.deepEqual(of({ status: 'PAYMENT_MATCHED_UNVERIFIED', payment: { method: 'CARD', status: 'MATCHED_UNVERIFIED' } }), ['VERIFY_PAYMENT']);
  assert.deepEqual(of({ status: 'PAYMENT_PENDING', payment: { method: 'CASH', status: 'CASH_PENDING' } }), ['ACCEPT', 'REJECT']);
  assert.deepEqual(of({ status: 'READY', deliveryMode: 'SELF' }), ['SELF_DELIVERED']);
  assert.deepEqual(of({ status: 'READY', deliveryMode: 'PICKUP' }), ['PICKED_UP']);
  assert.deepEqual(of({ status: 'PREPARING', refund: { status: 'REQUESTED' } }), [], 'an open refund freezes the order');
});

test('never for the restaurant\'s own bank check ("Shirin" mode), demo or non-app orders', () => {
  assert.deepEqual(of({ status: 'PAYMENT_PENDING', payment: { method: 'CARD_MANUAL', status: 'RESTAURANT_CHECK' } }), []);
  assert.deepEqual(of({ isDemo: true }), []);
  assert.deepEqual(of({ createdViaBot: false }), []);
  assert.deepEqual(of({ status: 'PAYMENT_PENDING', payment: { method: 'CARD', status: 'AWAITING' } }), [], 'no money yet: nothing to confirm');
});

test('taxi buttons follow the latest dispatch; "Yetkazildi" only when ready, paid and no refund', () => {
  assert.deepEqual(of({ taxi: { status: 'REQUESTED' } }), ['MARK_READY', 'TAXI_ACCEPT']);
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'ACCEPTED' } }), ['TAXI_SENT']);
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'NEEDS_HELP' } }), ['TAXI_SENT']);
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'ASSIGNED' } }), ['TAXI_DELIVERED']);
  assert.deepEqual(of({ status: 'PREPARING', taxi: { status: 'ASSIGNED' } }), ['MARK_READY'], 'not delivered before ready');
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'ASSIGNED' }, payment: { method: 'CARD', status: 'MATCHED_UNVERIFIED' } }), []);
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'ASSIGNED' }, refund: { status: 'APPROVED' } }), []);
  assert.deepEqual(of({ status: 'COMPLETED', taxi: { status: 'DELIVERED' } }), []);
  assert.deepEqual(of({ status: 'READY', deliveryMode: 'COURIER' }), [], 'DS courier deliveries are closed by the courier app');
});
