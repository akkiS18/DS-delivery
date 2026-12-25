import assert from 'node:assert/strict';
import test from 'node:test';
import { orderPhones } from './contact-phones.js';

test('two phones stay in their order, one phone has no second', () => {
  assert.deepEqual(orderPhones('+998940000001', '+998970000002'), { phone: '+998940000001', phone2: '+998970000002' });
  assert.deepEqual(orderPhones('+998940000001', null), { phone: '+998940000001', phone2: null });
  assert.deepEqual(orderPhones(null, null), { phone: null, phone2: null });
});

test('a lone second phone becomes the first, and the same number is not kept twice', () => {
  assert.deepEqual(orderPhones(null, '+998970000002'), { phone: '+998970000002', phone2: null });
  assert.deepEqual(orderPhones('+998940000001', '+998940000001'), { phone: '+998940000001', phone2: null });
});
