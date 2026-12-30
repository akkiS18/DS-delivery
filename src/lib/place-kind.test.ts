import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeText } from './place-kind.js';

test('a restaurant keeps its words, a shop is called a shop', () => {
  const s = '❌ #K7M2Q: restoran buyurtmani bekor qildi. Sabab: taom narxi o‘zgargan.';
  assert.equal(placeText('RESTAURANT', s), s);
  assert.equal(placeText('SHOP', s), '❌ #K7M2Q: do‘kon buyurtmani bekor qildi. Sabab: mahsulot narxi o‘zgargan.');
  assert.equal(placeText('SHOP', '👨‍🍳 #A: restoran buyurtmani qabul qildi, tayyorlanmoqda.'), '👨‍🍳 #A: do‘kon buyurtmani qabul qildi, yig‘ilmoqda.');
  assert.equal(placeText('SHOP', 'Pulni restoranda kassaga, restoranga, restoranidan. Restoran'), 'Pulni do‘konda kassaga, do‘konga, do‘konidan. Do‘kon');
});
