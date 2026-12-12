import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REJECT_REASONS } from './acceptance.js';
import { closeReasonNote, customerCloseReason } from './close-reason.js';
import { RESTAURANT_REASONS } from '../refunds/workflow.js';

const order = (status: string, rejectReason: string | null = null, cancelReason: string | null = null) => ({ status, rejectReason, cancelReason });

test('every reason a restaurant can send has a customer wording, and no raw code ever leaks', () => {
  for (const r of REJECT_REASONS) assert.ok(customerCloseReason(order('RESTAURANT_REJECTED', r)), r);
  for (const r of RESTAURANT_REASONS) assert.ok(customerCloseReason(order('CANCELLED', null, `RESTAURANT_${r}`)), r);
  assert.equal(closeReasonNote(customerCloseReason(order('RESTAURANT_REJECTED', 'UNAVAILABLE'))), ' Sabab: mahsulot tugagan.');
  assert.equal(closeReasonNote(customerCloseReason(order('CANCELLED', null, 'RESTAURANT_CLOSED'))), ' Sabab: restoran yopiq.');
  assert.equal(closeReasonNote('OTHER'), '');
});

test('an order the customer closed, an unknown code and a running order have no reason', () => {
  assert.equal(customerCloseReason(order('CANCELLED', null, 'CUSTOMER_UNPAID')), null);
  assert.equal(customerCloseReason(order('CANCELLED', null, 'REFUND_APPROVED')), null);
  assert.equal(customerCloseReason(order('RESTAURANT_REJECTED', 'SOMETHING_NEW')), null);
  assert.equal(customerCloseReason(order('RESTAURANT_REJECTED')), null);
  assert.equal(customerCloseReason(order('PREPARING', 'UNAVAILABLE', 'RESTAURANT_CLOSED')), null);
  assert.equal(closeReasonNote(null), '');
});
