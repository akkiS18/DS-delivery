import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gramsText, looseName, pieceName, weighedItemsOk, weighedPiece, type WeighedPiece, type WeightAsk } from './weight.js';
import { reorderLines } from '../miniapp/reorder.js';

const cases = JSON.parse(readFileSync(new URL('../../../apps/customer-miniapp/tests/weight-fixtures.json', import.meta.url), 'utf8')) as Array<{ kg: number; min: number; ask: WeightAsk; piece: WeighedPiece | null }>;
test('grams and sums become the same piece as in the app', () => {
  for (const c of cases) assert.deepEqual(weighedPiece({ priceSom: c.kg, minGrams: c.min }, c.ask), c.piece, JSON.stringify(c));
});
test('a sum never buys more than it pays for (over the smallest piece)', () => {
  for (const kg of [7900, 11400, 30000, 47500, 98000, 215000]) for (let sum = Math.ceil(kg / 500) * 100 + 100; sum <= kg * 3; sum += 700) {
    const p = weighedPiece({ priceSom: kg, minGrams: 100 }, { sumSom: Math.round(sum / 100) * 100 })!;
    assert.ok(p.grams <= 100 || p.grams * kg <= p.priceSom * 1000, `${kg} ${sum}`);
  }
});
test('the line says what to weigh', () => {
  assert.equal(pieceName('Banan (1 kg)', { grams: 500, askedSom: null, priceSom: 15000 }), 'Banan, 500 g');
  assert.equal(pieceName('Bodring (1 kg)', { grams: 200, askedSom: 10000, priceSom: 10000 }), 'Bodring, 200 g (10 000 so‘mlik)');
  assert.equal(gramsText(1500), '1,5 kg');
  assert.equal(looseName('Mandarin (1 kg) shirin'), 'Mandarin (1 kg) shirin');
});
test('one line per weighed good: grams or a sum, one piece', () => {
  assert.equal(weighedItemsOk([{ productId: 'a', quantity: 3 }, { productId: 'b', quantity: 1, grams: 500 }]), true);
  assert.equal(weighedItemsOk([{ productId: 'b', quantity: 2, grams: 500 }]), false);
  assert.equal(weighedItemsOk([{ productId: 'b', quantity: 1, grams: 500, sumSom: 5000 }]), false);
  assert.equal(weighedItemsOk([{ productId: 'b', quantity: 1, grams: 500 }, { productId: 'b', quantity: 1 }]), false);
});
test('a repeated order asks for the same piece', () => {
  assert.deepEqual(reorderLines([{ productId: 'a', quantity: 1, grams: 500, askedSom: null }, { productId: 'b', quantity: 1, grams: 200, askedSom: 10000 }, { productId: 'c', quantity: 2, grams: null, askedSom: null }]),
    [{ productId: 'a', quantity: 1, grams: 500 }, { productId: 'b', quantity: 1, sumSom: 10000 }, { productId: 'c', quantity: 2 }]);
});
