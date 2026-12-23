import assert from 'node:assert/strict';
import test from 'node:test';
import { doorSom, dsPaysDriver, feeOnCardSom } from './door-fare.js';

test('the way is on the card only for an order made before the km tariff', () => {
  assert.equal(feeOnCardSom({ deliveryMode: 'COURIER', courierFeeSom: 10_000, taxiFareSom: null }), 10_000);
  assert.equal(feeOnCardSom({ deliveryMode: 'COURIER', courierFeeSom: 14_500, taxiFareSom: 14_500 }), 0);
  assert.equal(feeOnCardSom({ deliveryMode: 'TAXI', courierFeeSom: null, taxiFareSom: 14_500 }), 0);
  assert.equal(feeOnCardSom({ deliveryMode: 'TAXI' }), 0);
});

test('DS pays the taxi only when the card already paid for the way', () => {
  const card = { method: 'UZCARD' };
  const o = (taxiFareSom: number | null, fareOnCardSom: number | null, payment = card) => ({ taxiFareSom, fareOnCardSom, payment });
  assert.equal(dsPaysDriver(o(null, null), true), true, 'a paid zone price, then a taxi');
  assert.equal(dsPaysDriver(o(null, null), false), false, 'an ordinary taxi order without a price');
  assert.equal(dsPaysDriver(o(14_500, null), true), false);
  assert.equal(dsPaysDriver(o(14_500, 14_500), false), true, 'the way is on the card');
  assert.equal(dsPaysDriver(o(14_500, null, { method: 'CASH' }), true), false);
  assert.equal(dsPaysDriver(o(null, null, { method: 'CASH' }), true), false);
});

test('at the door: all of the way, or only what the card did not cover', () => {
  const card = { method: 'UZCARD' };
  assert.equal(feeOnCardSom({ deliveryMode: 'TAXI', taxiFareSom: 14_500, fareOnCardSom: 14_500 }), 14_500);
  assert.equal(feeOnCardSom({ deliveryMode: 'COURIER', courierFeeSom: 14_500, taxiFareSom: 14_500, fareOnCardSom: 14_500 }), 14_500);
  assert.equal(doorSom({ taxiFareSom: 14_500, fareOnCardSom: null, payment: card }, 14_500), 14_500);
  assert.equal(doorSom({ taxiFareSom: 14_500, fareOnCardSom: 14_500, payment: card }, 14_500), 0);
  assert.equal(doorSom({ taxiFareSom: 20_000, fareOnCardSom: 14_500, payment: card }, 20_000), 5_500);
  assert.equal(doorSom({ taxiFareSom: 10_000, fareOnCardSom: 14_500, payment: card }, 10_000), 0);
  assert.equal(doorSom({ taxiFareSom: 10_000, fareOnCardSom: null, payment: { method: 'CASH' } }, 10_000), 10_000);
});
