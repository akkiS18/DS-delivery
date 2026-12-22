import assert from 'node:assert/strict';
import test from 'node:test';
import { adminActionsFor, type AdminActionInput } from './actions.js';

const base: AdminActionInput = {
  status: 'PREPARING', createdViaBot: true, isDemo: false, paymentIsTest: false, restaurantDeadlineAt: null, deliveryMode: 'TAXI',
  payment: { method: 'CARD', status: 'CONFIRMED_MANUAL' }, refund: null, taxi: null,
};
const of = (o: Partial<AdminActionInput>) => adminActionsFor({ ...base, ...o });

test('restaurant buttons follow the restaurant app; cancel and refund steps are not offered', () => {
  assert.deepEqual(of({}), ['MARK_READY', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  assert.deepEqual(of({ status: 'PAYMENT_CONFIRMED' }), ['START_PREPARING']);
  assert.deepEqual(of({ status: 'PAYMENT_MATCHED_UNVERIFIED', payment: { method: 'CARD', status: 'MATCHED_UNVERIFIED' } }), ['VERIFY_PAYMENT']);
  assert.deepEqual(of({ status: 'PAYMENT_PENDING', payment: { method: 'CASH', status: 'CASH_PENDING' } }), ['ACCEPT', 'REJECT']);
  assert.deepEqual(of({ status: 'READY', deliveryMode: 'SELF' }), ['SELF_DELIVERED', 'BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  assert.deepEqual(of({ status: 'READY', deliveryMode: 'PICKUP', deliveryPreference: 'PICKUP' }), ['PICKED_UP', 'BACK_TO_PREPARING']);
  assert.deepEqual(of({ status: 'PREPARING', refund: { status: 'REQUESTED' } }), [], 'an open refund freezes the order');
});

test('never for the restaurant\'s own bank check ("Shirin" mode), demo or non-app orders', () => {
  assert.deepEqual(of({ status: 'PAYMENT_PENDING', payment: { method: 'CARD_MANUAL', status: 'RESTAURANT_CHECK' } }), []);
  assert.deepEqual(of({ isDemo: true }), []);
  assert.deepEqual(of({ createdViaBot: false }), []);
  assert.deepEqual(of({ status: 'PAYMENT_PENDING', payment: { method: 'CARD', status: 'AWAITING' } }), [], 'no money yet: nothing to confirm');
});

test('taxi buttons follow the latest dispatch; "Yetkazildi" only when ready, paid and no refund', () => {
  assert.deepEqual(of({ taxi: { status: 'REQUESTED' } }), ['MARK_READY', 'TAXI_ACCEPT', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'ACCEPTED' } }), ['TAXI_SENT', 'BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'NEEDS_HELP' } }), ['TAXI_SENT', 'TAXI_DELIVERED', 'BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'DECLINED' } }), ['TAXI_SENT', 'TAXI_DELIVERED', 'BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'CANCELLATION_PENDING' } }), ['TAXI_SENT', 'TAXI_DELIVERED', 'BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  assert.deepEqual(of({ status: 'PREPARING', taxi: { status: 'DECLINED' } }), ['MARK_READY', 'TAXI_SENT', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI'], 'not delivered before ready');
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'DECLINED' }, payment: { method: 'CARD', status: 'MATCHED_UNVERIFIED' } }), ['TAXI_SENT']);
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'DECLINED' }, refund: { status: 'APPROVED' } }), ['TAXI_SENT']);
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'ASSIGNED' } }), ['TAXI_DELIVERED', 'BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  assert.deepEqual(of({ status: 'PREPARING', taxi: { status: 'ASSIGNED' } }), ['MARK_READY', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI'], 'not delivered before ready');
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'ASSIGNED' }, payment: { method: 'CARD', status: 'MATCHED_UNVERIFIED' } }), []);
  assert.deepEqual(of({ status: 'READY', taxi: { status: 'ASSIGNED' }, refund: { status: 'APPROVED' } }), []);
});

test('courier steps, completed order reopen, and carrier switching rules', () => {
  assert.deepEqual(of({ status: 'READY', deliveryMode: 'COURIER' }), ['BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  assert.deepEqual(
    of({ status: 'PREPARING', deliveryMode: 'COURIER', courier: { status: 'ASSIGNED', courierId: 'c1' } }),
    ['MARK_READY', 'COURIER_PICKED_UP', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI'],
  );
  assert.deepEqual(
    of({ status: 'READY', deliveryMode: 'COURIER', courier: { status: 'ASSIGNED', courierId: 'c1' } }),
    ['COURIER_PICKED_UP', 'COURIER_DELIVERED', 'BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI'],
  );
  assert.deepEqual(
    of({ status: 'READY', deliveryMode: 'COURIER', courier: { status: 'PICKED_UP', courierId: 'c1' } }),
    ['COURIER_DELIVERED', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI'],
    'cannot revert READY once courier picked up food',
  );
  assert.deepEqual(of({ status: 'COMPLETED', taxi: { status: 'DELIVERED' } }), ['REOPEN_ORDER']);
  assert.deepEqual(of({ status: 'COMPLETED', refund: { status: 'REQUESTED' } }), [], 'open refund blocks reopening');
  assert.deepEqual(of({ status: 'READY', deliveryMode: 'TAXI', deliveryPreference: 'PICKUP' }), ['BACK_TO_PREPARING']);
});
