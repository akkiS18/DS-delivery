import test from 'node:test';
import assert from 'node:assert/strict';
import { kitchenName, additionKeyPart } from './additions.js';
import { samePhone, samePlace } from './same-place.js';

const at = (addressText: string, lat: number | null = 40.03, lng: number | null = 65.66) => ({ addressText, lat, lng });
test('the same words and the same pin are one door; punctuation and a shaken hand do not matter', () => {
  assert.equal(samePlace(at('Navoiy ko‘chasi, 5-uy'), at('navoiy  ko‘chasi 5 uy', 40.0302)), true); // 22 m
  assert.equal(samePlace(at('Uy', null, null), at('uy', null, null)), true);
});
test('any doubt is a "no"', () => {
  assert.equal(samePlace(at('Masjid yaqinida'), at('Masjid yaqinida', 40.032)), false, 'one landmark, another house (220 m)');
  assert.equal(samePlace(at('Uy 5'), at('Uy 6')), false);
  assert.equal(samePlace(at('Uy'), at('Uy', null, null)), false, 'a pin on one side only');
  assert.equal(samePlace(at(' - '), at('!')), false, 'no words at all');
});
test('one phone in two spellings; an empty one is never the same', () => {
  assert.equal(samePhone('+998 90 123-45-67', '901234567'), true);
  assert.equal(samePhone('+998901234567', '+998901234568'), false);
  assert.equal(samePhone('', ''), false); assert.equal(samePhone(null, undefined), false);
});
test('the kitchen sees which dishes are new, and an order without additions looks and is notified as before', () => {
  assert.equal(kitchenName('Cola', null), 'Cola');
  assert.equal(kitchenName('Cola', { acknowledgedAt: null }), '➕ QO‘SHILDI: Cola');
  assert.equal(kitchenName('Cola', { acknowledgedAt: new Date() }), '➕ Cola');
  assert.deepEqual([additionKeyPart(0), additionKeyPart(2)], [[], ['+2']]);
});
