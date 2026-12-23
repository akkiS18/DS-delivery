import assert from 'node:assert/strict';
import test from 'node:test';
import { dsPaysDriver, feeOnCardSom } from './door-fare.js';

test('the way is on the card only for an order made before the km tariff', () => {
  assert.equal(feeOnCardSom({ deliveryMode: 'COURIER', courierFeeSom: 10_000, taxiFareSom: null }), 10_000);
  assert.equal(feeOnCardSom({ deliveryMode: 'COURIER', courierFeeSom: 14_500, taxiFareSom: 14_500 }), 0);
  assert.equal(feeOnCardSom({ deliveryMode: 'TAXI', courierFeeSom: null, taxiFareSom: 14_500 }), 0);
  assert.equal(feeOnCardSom({ deliveryMode: 'TAXI' }), 0);
});

test('DS pays the taxi only when the card already paid for the way', () => {
  const card = { method: 'UZCARD' };
  assert.equal(dsPaysDriver({ taxiFareSom: null, payment: card }), true);
  assert.equal(dsPaysDriver({ taxiFareSom: 14_500, payment: card }), false);
  assert.equal(dsPaysDriver({ taxiFareSom: 14_500, payment: { method: 'CASH' } }), false);
  assert.equal(dsPaysDriver({ taxiFareSom: null, payment: { method: 'CASH' } }), false);
});
