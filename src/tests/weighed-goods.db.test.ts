import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { db } from '../lib/db.js';
import { restaurantMenu } from '../modules/miniapp/views.js';
import { placeOrder, validateCheckout } from '../modules/orders/service.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';

const TAG = `vazn-${Date.now().toString(36)}`;
const tg = `8${Date.now()}`;
let restaurantId = '', banan = '', bodring = '', non = '';
before(async () => {
  const r = await db.restaurant.create({ data: { slug: TAG, name: TAG, kind: 'SHOP', pickupAddress: 'Bozor',
    cards: { create: { last4: String(randomInt(1000, 9999)), isTest: true } } } });
  restaurantId = r.id;
  const add = async (name: string, priceSom: number, soldByWeight: boolean) => (await db.product.create({ data: { restaurantId, name, priceSom, soldByWeight } })).id;
  banan = await add('Banan (1 kg)', 30_000, true); bodring = await add('Bodring (1 kg)', 50_000, true); non = await add('Non', 5_000, false);
});
after(async () => {
  await db.order.deleteMany({ where: { restaurantId } });
  await db.card.deleteMany({ where: { restaurantId } });
  await db.product.deleteMany({ where: { restaurantId } });
  await db.restaurant.delete({ where: { id: restaurantId } });
  await db.customer.deleteMany({ where: { telegramUserId: tg } });
  await db.$disconnect();
});

test('the server prices the piece itself, by grams and by a sum', async () => {
  const r = await validateCheckout(db, { restaurantId, items: [{ productId: banan, quantity: 1, grams: 500 }, { productId: bodring, quantity: 1, sumSom: 10_000 }, { productId: non, quantity: 2 }] });
  assert.ok(r.ok);
  assert.deepEqual(r.lines.map(l => [l.name, l.unitSom, l.quantity, l.grams ?? null, l.askedSom ?? null]),
    [['Banan, 500 g', 15_000, 1, 500, null], ['Bodring, 200 g (10 000 so‘mlik)', 10_000, 1, 200, 10_000], ['Non', 5_000, 2, null, null]].sort((a, b) => r.lines.findIndex(l => l.name === a[0]) - r.lines.findIndex(l => l.name === b[0])));
  assert.equal(r.fee.baseTotalSom, 35_000);
});
test('too little, or a good that is not sold by weight, is refused; an older app still buys the kilogram', async () => {
  for (const item of [{ productId: banan, quantity: 1, grams: 50 }, { productId: banan, quantity: 1, sumSom: 2_000 }, { productId: non, quantity: 1, grams: 500 }]) {
    const r = await validateCheckout(db, { restaurantId, items: [item] });
    assert.ok(!r.ok); assert.equal(r.issues[0]!.kind, 'PRODUCT_UNAVAILABLE');
  }
  const old = await validateCheckout(db, { restaurantId, items: [{ productId: banan, quantity: 2 }] });
  assert.ok(old.ok); assert.equal(old.fee.baseTotalSom, 60_000); assert.equal(old.lines[0]!.name, 'Banan (1 kg)');
});
test('a price the customer did not see is refused', async () => {
  const r = await validateCheckout(db, { restaurantId, items: [{ productId: banan, quantity: 1, grams: 500 }], expectedUnitPrices: { [banan]: 14_000 } });
  assert.ok(!r.ok); assert.ok(r.issues.some(i => i.kind === 'PRICE_CHANGED'));
});
test('the menu says what is weighed', async () => {
  const m = (await restaurantMenu(TAG))!;
  assert.deepEqual(m.products.find(p => p.id === banan)!.weight, { minGrams: 100 });
  assert.equal(m.products.find(p => p.id === non)!.weight, undefined);
});
test('the order keeps grams and the asked sum; the same tap twice makes one order', async () => {
  const input = { restaurantId, telegramUserId: tg, phone: '+998901234567', addressText: 'Uy 1', createdViaBot: true, autoTaxi: true, checkoutKey: randomUUID(), paymentMode: 'MOCK' as const,
    items: [{ productId: banan, quantity: 1, grams: 1_500 }, { productId: bodring, quantity: 1, sumSom: 7_000 }] };
  const engine = new PaymentEngineV3(db, defaultOptions, () => {});
  const [a, b] = await Promise.all([placeOrder(engine, input), placeOrder(engine, input)]);
  assert.equal(a!.id, b!.id);
  const items = await db.orderItem.findMany({ where: { orderId: a!.id }, orderBy: { unitSom: 'desc' } });
  assert.deepEqual(items.map(i => [i.name, i.quantity, i.grams, i.askedSom, i.subtotalSom]), [['Banan, 1,5 kg', 1, 1_500, null, 45_000], ['Bodring, 140 g (7 000 so‘mlik)', 1, 140, 7_000, 7_000]]);
});
test('the database refuses a nonsense piece', async () => {
  await assert.rejects(db.product.update({ where: { id: banan }, data: { minGrams: 0 } }));
});
