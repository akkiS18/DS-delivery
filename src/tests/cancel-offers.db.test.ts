import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { db as appDb } from '../lib/db.js';
import { closeReasonOf } from '../modules/admin-today/close-reason.js';
import { mapOrderRows, ORDER_SELECT } from '../modules/admin-today/orders.js';
import { loadReport } from '../modules/admin-reports/service.js';
import { deleteCustomerAccount } from '../modules/miniapp/account-deletion.js';
import { customerOrderView, listCustomerOrders, loadCustomerOrder } from '../modules/miniapp/views.js';
import { PICKUP_ADDRESS_LABEL, PICKUP_OPEN_KEY } from '../modules/orders/pickup.js';
import { cancelOffers, replaceUnpaidOrder, type ReplaceTo } from '../modules/orders/replace.js';
import { placeOrder } from '../modules/orders/service.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { CASH_ENABLED_KEY } from '../modules/payment/method.js';
import { cancelUnpaidOrder } from '../modules/refunds/service.js';
import { acceptCashOrder } from '../modules/restaurant/cash.js';

// "Nega bekor qilyapsiz?" (owner 2026-12-25): the reason is kept, and an unpaid order can go on as a cash or a pickup order. ds_delivery_test only;
// rows are deleted by id in after(); the two platform switches are put back to what they were.
delete process.env.RESTAURANT_MANUAL_ACCEPTANCE;
process.env.MAX_OPEN_UNPAID_ORDERS = '2'; // the production limit: a replacement must not be stopped by the order it replaces

const db = new PrismaClient();
const engine = new PaymentEngineV3(db, defaultOptions, () => {});
const nonce = randomUUID().slice(0, 8);
const customers: string[] = [];
const switches: Record<string, string | null> = {};
let restaurantId = '';
let taxiId = '';
let last4 = '';

const setSwitch = (key: string, on: boolean) => db.platformSetting.upsert({ where: { key }, create: { key, value: String(on), updatedBy: 'test' }, update: { value: String(on) } });
const order = (id: string) => db.order.findUniqueOrThrow({ where: { id }, include: { payment: true, items: true, events: true } });
const ownOrders = (tg: string) => db.order.count({ where: { customer: { telegramUserId: tg } } });

/** A new customer with one unpaid delivery order (its price of the way is 12 000, as if the km tariff had set it). */
async function unpaid(over: Record<string, unknown> = {}) {
  const tg = String(randomInt(700000000001, 800000000000));
  customers.push(tg);
  const p = await db.product.create({ data: { restaurantId, name: `C${randomUUID().slice(0, 6)}`, priceSom: randomInt(10_000, 200_000) } });
  const placed = await placeOrder(engine, {
    restaurantId, telegramUserId: tg, phone: '+998901234567', checkoutKey: randomUUID(), createdViaBot: true, paymentMode: 'REAL',
    items: [{ productId: p.id, quantity: 2 }], addressText: 'Chilonzor 7', deliveryLat: 41.3, deliveryLng: 69.2, autoTaxi: true, ...over,
  });
  return { tg, id: placed!.id, product: p, som: placed!.totalSom };
}
/** Sets the price of the way on the order itself: the tariff is a platform-wide switch that other tests use. */
const withWay = (id: string, som = 12_000) => db.order.update({ where: { id }, data: { taxiFareSom: som } });
const replace = (o: { tg: string; id: string }, to: ReplaceTo) => replaceUnpaidOrder(engine, { owner: o.tg, actorLabel: o.tg, orderId: o.id, to });
const money = (amountTiyin: bigint) => engine.ingestGmail(`co-${randomUUID()}`, { cardLast4: last4, amountTiyin, occurredAt: new Date(), emailReceivedAt: new Date(Date.now() + 1000), minutePrecision: false, trustedSender: true });

before(async () => {
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  for (const key of [PICKUP_OPEN_KEY, CASH_ENABLED_KEY]) {
    switches[key] = (await db.platformSetting.findUnique({ where: { key } }))?.value ?? null;
    await setSwitch(key, true);
  }
  restaurantId = (await db.restaurant.create({ data: { slug: `co-${nonce}`, name: `CO ${nonce}`, pickupAddress: 'Chilonzor 5' } })).id;
  taxiId = (await db.taxiCompany.create({ data: { name: `CO Taxi ${randomUUID()}`, operatorTelegramUserId: String(randomInt(900000000001, 990000000000)), isActive: true } })).id;
  for (;;) { last4 = String(randomInt(1000, 10000)); if (!(await db.card.findUnique({ where: { last4 } }))) break; }
  await db.card.create({ data: { restaurantId, last4, isTest: false } });
});

after(async () => {
  for (const [key, value] of Object.entries(switches)) {
    if (value === null) await db.platformSetting.deleteMany({ where: { key } });
    else await db.platformSetting.update({ where: { key }, data: { value } });
  }
  const orders = (await db.order.findMany({ where: { restaurantId }, select: { id: true, customerId: true } }));
  const pays = (await db.payment.findMany({ where: { restaurantId }, select: { id: true } })).map(p => p.id);
  await db.notificationLog.deleteMany({ where: { orderId: { in: orders.map(o => o.id) } } });
  await db.incomingTransaction.deleteMany({ where: { cardLast4: last4 } });
  await db.paymentEvent.deleteMany({ where: { paymentId: { in: pays } } });
  await db.payment.deleteMany({ where: { id: { in: pays } } });
  await db.cardCooldown.deleteMany({ where: { card: { restaurantId } } });
  await db.card.deleteMany({ where: { restaurantId } });
  await db.order.deleteMany({ where: { restaurantId } });
  await db.customer.deleteMany({ where: { id: { in: orders.map(o => o.customerId) } } });
  await db.product.deleteMany({ where: { restaurantId } });
  await db.restaurant.deleteMany({ where: { id: restaurantId } });
  await db.taxiCompany.deleteMany({ where: { id: taxiId } });
  await db.$disconnect();
  await appDb.$disconnect();
});

test('the reason and the customer\'s words are kept, a card number in them is hidden, and the administrator reads the answer', async () => {
  const o = await unpaid();
  assert.equal((await cancelUnpaidOrder(engine, { telegramUserId: o.tg, orderId: o.id, reasonCode: 'OTHER', note: '  kartam\n8600 1234 5678 9012 ishlamadi ' })).result, 'CANCELLED');
  const row = await order(o.id);
  assert.equal(row.cancelReason, 'CUSTOMER_UNPAID', 'the code everything else relies on is unchanged');
  assert.deepEqual(row.events.map(e => [e.action, e.details]), [['CANCEL_UNPAID', { paymentStatus: 'CANCELLED', reasonCode: 'OTHER', note: 'kartam *** ishlamadi' }]]);
  const [seen] = await mapOrderRows(await db.order.findMany({ where: { id: o.id }, select: ORDER_SELECT }));
  assert.equal(seen!.closeReason, 'Bekor qilindi: mijoz özi, tölamasdan (boşqa sabab: «kartam *** ishlamadi»)');
  assert.ok(!JSON.stringify(seen).includes('Manzil özgardi'), 'the event is not mistaken for a changed address');

  const silent = await unpaid();
  await cancelUnpaidOrder(engine, { telegramUserId: silent.tg, orderId: silent.id });
  assert.deepEqual((await order(silent.id)).events[0]!.details, { paymentStatus: 'CANCELLED' }, 'an older app sends no reason');
  assert.equal(closeReasonOf({ status: 'CANCELLED', rejectReason: null, cancelReason: 'CUSTOMER_UNPAID' }), 'Bekor qilindi: mijoz özi, tölamasdan');

  const customerId = row.customerId;
  assert.equal((await deleteCustomerAccount(customerId, 'test')).result, 'DELETED');
  assert.deepEqual((await order(o.id)).events[0]!.details, { paymentStatus: 'CANCELLED', reasonCode: 'OTHER' }, 'the words go with the account, the statistics stay');
});

test('card -> cash: the card attempt is closed and kept, the same dishes wait for the restaurant, late money is never the new order\'s', async () => {
  const inReport = async () => (await loadReport({ all: true, from: null, to: null, days: null, previous: null, restaurantId })).cancelReasons;
  const reportBefore = await inReport();
  const o = await unpaid();
  await withWay(o.id);
  const before = await order(o.id);
  assert.equal(before.payment!.status, 'AWAITING');
  assert.deepEqual(await cancelOffers(o.tg, o.id), { cash: { dueSom: o.som + 12_000 }, pickup: { saveSom: 12_000 } });
  await db.order.update({ where: { id: o.id }, data: { taxiFareSom: null } }); // no tariff in this database: the new order would have no price of the way either

  const newId = await replace(o, 'CASH');
  assert.ok(newId && newId !== o.id);
  const [old, next] = [await order(o.id), await order(newId!)];
  assert.deepEqual([old.status, old.cancelReason, old.payment!.status, old.payment!.cardId], ['CANCELLED', 'CUSTOMER_UNPAID', 'CANCELLED', before.payment!.cardId]);
  assert.deepEqual(old.events.map(e => [e.action, e.details]), [['ORDER_REPLACED', { paymentStatus: 'CANCELLED', reasonCode: 'CARD_PROBLEM', replacedBy: 'CASH' }]]);
  assert.deepEqual([next.status, next.payment!.method, next.payment!.status, next.totalSom], ['PAYMENT_PENDING', 'CASH', 'CASH_PENDING', o.som]);
  assert.deepEqual([next.addressText, next.deliveryLat, next.deliveryLng, next.phoneSnapshot, next.deliveryPreference, next.allowTaxiFallback], ['Chilonzor 7', 41.3, 69.2, '+998901234567', 'TAXI', true]);
  assert.deepEqual(next.items.map(i => [i.productId, i.quantity]), [[o.product.id, 2]]);

  const late = await money(before.payment!.amountTiyin);
  assert.deepEqual([late.status, late.reason, late.paymentNumber], ['REVIEW_REQUIRED', 'LATE_FOR_EXPIRED_PAYMENT', before.payment!.number]);
  assert.equal((await order(newId!)).payment!.status, 'CASH_PENDING');

  assert.deepEqual((await listCustomerOrders(o.tg)).map(x => x.id), [newId], 'one order in the customer\'s list');
  assert.deepEqual(await inReport(), reportBefore, 'a replaced order is not a cancellation');
  await cancelUnpaidOrder(engine, { telegramUserId: o.tg, orderId: newId!, reasonCode: 'RESTAURANT_SILENT' });
  assert.deepEqual((await inReport()).filter(r => r.key.endsWith('SILENT')), [{ key: 'CANCELLED:CUSTOMER_UNPAID:RESTAURANT_SILENT', label: 'Bekor qilindi: mijoz özi, tölamasdan (restoran javob bermadi)', count: 1 }]);
});

test('delivery -> pickup, card and cash: no address, no price of the way, the payment method stays', async () => {
  const card = await unpaid();
  await db.order.update({ where: { id: card.id }, data: { taxiFareSom: 12_000, fareOnCardSom: 12_000 } });
  const byCard = await order((await replace(card, 'PICKUP'))!);
  assert.deepEqual([byCard.deliveryPreference, byCard.deliveryMode, byCard.addressText, byCard.deliveryLat, byCard.taxiFareSom, byCard.fareOnCardSom], ['PICKUP', 'PICKUP', PICKUP_ADDRESS_LABEL, null, null, null]);
  assert.deepEqual([byCard.payment!.method, byCard.payment!.amountTiyin], ['CARD', BigInt(card.som) * 100n], 'only the food is on the card now');

  const cash = await unpaid({ paymentMethod: 'CASH' });
  await withWay(cash.id);
  assert.deepEqual(await cancelOffers(cash.tg, cash.id), { cash: null, pickup: { saveSom: 12_000 } });
  const byCash = await order((await replace(cash, 'PICKUP'))!);
  assert.deepEqual([byCash.deliveryMode, byCash.payment!.method, byCash.payment!.status], ['PICKUP', 'CASH', 'CASH_PENDING']);
  assert.equal(customerOrderView((await loadCustomerOrder(cash.tg, byCash.id))!).delivery.feeSom, null);
  assert.deepEqual(await cancelOffers(cash.tg, byCash.id), { cash: null, pickup: null }, 'nothing left to offer');
  await assert.rejects(() => replaceUnpaidOrder(engine, { owner: cash.tg, actorLabel: cash.tg, orderId: byCash.id, to: 'PICKUP' }), /BUYURTMA_OZGARGAN/);
});

test('a double tap and a retry give one new order', async () => {
  const o = await unpaid();
  const got = await Promise.all([replace(o, 'CASH'), replace(o, 'CASH'), replace(o, 'CASH')]);
  assert.equal(new Set(got).size, 1);
  assert.equal(await replace(o, 'CASH'), got[0]);
  assert.equal(await ownOrders(o.tg), 2);
});

test('two different answers at once: one wins, the other changes nothing', async () => {
  const o = await unpaid();
  const got = await Promise.allSettled([replace(o, 'CASH'), replace(o, 'PICKUP')]);
  assert.deepEqual(got.map(r => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(await ownOrders(o.tg), 2);
});

test('a refused checkout leaves the old order open: cash off, pickup closed, price changed, dish gone', async () => {
  const o = await unpaid();
  await withWay(o.id);
  const untouched = async (why: string) => {
    const x = await order(o.id);
    assert.deepEqual([x.status, x.payment!.status, x.events.length, await ownOrders(o.tg)], ['PAYMENT_PENDING', 'AWAITING', 0, 1], why);
  };
  await setSwitch(CASH_ENABLED_KEY, false);
  try {
    assert.equal((await cancelOffers(o.tg, o.id))!.cash, null);
    await db.order.update({ where: { id: o.id }, data: { taxiFareSom: null } });
    await assert.rejects(() => replace(o, 'CASH'), /NAQD_TOLOV_YOPIQ/);
  } finally { await setSwitch(CASH_ENABLED_KEY, true); }
  await untouched('cash is off');
  await setSwitch(PICKUP_OPEN_KEY, false);
  try {
    await withWay(o.id);
    assert.equal((await cancelOffers(o.tg, o.id))!.pickup, null);
    await assert.rejects(() => replace(o, 'PICKUP'), /OLIB_KETISH_MAVJUD_EMAS/);
  } finally { await setSwitch(PICKUP_OPEN_KEY, true); }
  await untouched('pickup is closed');
  await assert.rejects(() => replace(o, 'CASH'), /NARX_OZGARGAN/, 'the price of the way the customer saw is no longer the price');
  await untouched('the way costs something else');
  await db.product.update({ where: { id: o.product.id }, data: { priceSom: o.product.priceSom + 1000 } });
  await assert.rejects(() => replace(o, 'PICKUP'), /NARX_OZGARGAN/);
  await untouched('the dish costs more');
  await db.product.update({ where: { id: o.product.id }, data: { isAvailable: false } });
  await assert.rejects(() => replace(o, 'PICKUP'), /MAHSULOT_MAVJUD_EMAS/);
  await untouched('the dish is gone');
});

test('a stranger sees nothing and changes nothing', async () => {
  const o = await unpaid();
  const stranger = String(randomInt(1, 99_999_999));
  assert.equal(await cancelOffers(stranger, o.id), null);
  assert.equal(await cancelOffers({ customerId: 'nobody' }, o.id), null);
  assert.equal(await replaceUnpaidOrder(engine, { owner: stranger, actorLabel: stranger, orderId: o.id, to: 'CASH' }), null);
  assert.equal((await order(o.id)).status, 'PAYMENT_PENDING');
});

test('money or the restaurant arriving at the same moment: exactly one side wins, a paid or accepted order is never closed', async () => {
  for (let i = 0; i < 4; i++) {
    const o = await unpaid();
    const pay = (await order(o.id)).payment!;
    const [r, m] = await Promise.allSettled([replace(o, 'CASH'), money(pay.amountTiyin)]);
    assert.equal(m.status, 'fulfilled');
    const matched = m.status === 'fulfilled' && m.value.status === 'MATCHED_UNVERIFIED';
    assert.equal(r.status, matched ? 'rejected' : 'fulfilled');
    assert.equal((await order(o.id)).status, matched ? 'PAYMENT_MATCHED_UNVERIFIED' : 'CANCELLED');
    assert.equal(await ownOrders(o.tg), matched ? 1 : 2);
  }
  for (let i = 0; i < 4; i++) {
    const o = await unpaid({ paymentMethod: 'CASH' });
    const [r, a] = await Promise.allSettled([replace(o, 'PICKUP'), acceptCashOrder({ actorRestaurantId: restaurantId, orderId: o.id })]);
    const accepted = a.status === 'fulfilled' && a.value.result === 'DONE';
    assert.equal(r.status, accepted ? 'rejected' : 'fulfilled');
    assert.equal((await order(o.id)).status, accepted ? 'PAYMENT_CONFIRMED' : 'CANCELLED');
    assert.equal(await ownOrders(o.tg), accepted ? 1 : 2);
  }
});
