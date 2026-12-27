import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { setAdminMessenger } from '../modules/admin-auth/messenger.js';
import { runCourierDispatchCycle, scheduleCourierForOrder } from '../modules/courier/dispatch.js';
import { setKmTariff } from '../modules/courier/km-tariff.js';
import { COURIER_FOR_OLD_APP } from '../modules/courier/old-app.js';
import { taxiFareSom } from '../modules/courier/quote.js';
import { setCourierSettings } from '../modules/courier/settings.js';
import { customerOrderView, loadCustomerOrder } from '../modules/miniapp/views.js';
import { placeOrder } from '../modules/orders/service.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';

// An older app's taxi order goes to a DS courier on duty (courier/old-app.ts). ds_delivery_test only, MOCK payments; settings are put back.
const ADMIN = String(randomInt(500000000001, 600000000000));
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
const db = new PrismaClient();
const engine = new PaymentEngineV3(db, defaultOptions, () => {});
const nonce = randomUUID().slice(0, 8);
const keys = { OR: [{ key: { startsWith: 'km_tariff_' } }, { key: 'delivery_surge' }, { key: { startsWith: 'courier_' } }, { key: 'cash_on_delivery_enabled' }] };
let saved: Array<{ key: string; value: string }> = [], otherZones: string[] = [], otherCouriers: string[] = [];
let restaurantId = '', dish = '', customerId = '', zoneId = '', companyId = '', courierId = '';
const REST = { pickupLat: 40.02904, pickupLng: 65.658476 }, NEAR = { lat: 40.029693, lng: 65.673037 };
const CENTRE = [[40.036058, 65.653396], [40.033652, 65.651633], [40.019821, 65.666254], [40.014903, 65.674606], [40.017587, 65.682059], [40.03446, 65.689595], [40.036524, 65.685586], [40.047279, 65.664371], [40.047774, 65.664073]];
const FOOD = 40_000;

before(async () => {
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  setAdminMessenger(async () => 1 as never);
  saved = await db.platformSetting.findMany({ where: keys, select: { key: true, value: true } });
  await db.platformSetting.deleteMany({ where: keys });
  otherZones = (await db.deliveryZone.findMany({ where: { isActive: true }, select: { id: true } })).map(z => z.id);
  await db.deliveryZone.updateMany({ where: { id: { in: otherZones } }, data: { isActive: false } });
  otherCouriers = (await db.courier.findMany({ where: { isOnline: true }, select: { id: true } })).map(c => c.id);
  await db.courier.updateMany({ where: { id: { in: otherCouriers } }, data: { isOnline: false } });
  zoneId = (await db.deliveryZone.create({ data: { name: `Old ${nonce}`, polygon: CENTRE, createdBy: ADMIN } })).id;
  restaurantId = (await db.restaurant.create({ data: { slug: `old-${nonce}`, name: `Old ${nonce}`, pickupAddress: 'Markaz', walkingDeliveryEnabled: true, collectsToPlatform: true, ...REST } })).id;
  dish = (await db.product.create({ data: { restaurantId, name: 'Osh', priceSom: FOOD } })).id;
  customerId = (await db.customer.create({ data: { displayName: `Old ${nonce}`, phone: '+998930000000' } })).id;
  companyId = (await db.taxiCompany.create({ data: { name: `Old taxi ${nonce}`, operatorTelegramUserId: String(randomInt(600000000001, 700000000000)) } })).id;
  courierId = (await db.courier.create({ data: { name: `Old ${nonce}`, phone: `+99890${randomInt(1000000, 9999999)}`, passwordHash: 'x', transport: 'MOTO', createdBy: ADMIN } })).id;
  await db.platformSetting.create({ data: { key: 'cash_on_delivery_enabled', value: 'true', updatedBy: 'test' } });
});
beforeEach(async () => {
  await setKmTariff({ adminId: ADMIN, patch: { enabled: true, courierMaxM: 0 } });
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true, taxiBackup: true, offerAt: 'READY' } });
  await onDuty(true);
  await db.order.deleteMany({ where: { restaurantId } }); // the limit of unfinished cash orders counts them
});
after(async () => {
  await db.order.deleteMany({ where: { restaurantId } }).catch(e => console.error('cleanup', e.message));
  await db.platformSetting.deleteMany({ where: keys });
  for (const s of saved) await db.platformSetting.create({ data: { ...s, updatedBy: 'test' } });
  await db.courier.deleteMany({ where: { id: courierId } }).catch(e => console.error('cleanup', e.message));
  await db.courier.updateMany({ where: { id: { in: otherCouriers } }, data: { isOnline: true } });
  if (zoneId) await db.deliveryZone.deleteMany({ where: { id: zoneId } });
  await db.deliveryZone.updateMany({ where: { id: { in: otherZones } }, data: { isActive: true } });
  await db.product.deleteMany({ where: { restaurantId } }).catch(e => console.error('cleanup', e.message));
  await db.restaurant.deleteMany({ where: { id: restaurantId } }).catch(e => console.error('cleanup', e.message));
  await db.taxiCompany.deleteMany({ where: { id: companyId } }).catch(e => console.error('cleanup', e.message));
  await db.customer.deleteMany({ where: { id: customerId } }).catch(e => console.error('cleanup', e.message));
  setAdminMessenger(null);
  await db.$disconnect();
});

const onDuty = (isOnline: boolean, lastLocationAt = new Date()) =>
  db.courier.update({ where: { id: courierId }, data: { isOnline, lastLat: REST.pickupLat, lastLng: REST.pickupLng, lastLocationAt } });
/** What the old app sends: a taxi company, no delivery choice, no price of the way. */
const oldApp = (more: object = {}) => ({ restaurantId, customerId, phone: '+998930000000', addressText: 'Eski uy', deliveryLat: NEAR.lat, deliveryLng: NEAR.lng,
  items: [{ productId: dish, quantity: 1 }], paymentMode: 'MOCK', paymentMethod: 'CASH', checkoutKey: randomUUID(), createdViaBot: true, taxiCompanyId: companyId, ...more }) as Parameters<typeof placeOrder>[1];
const place = async (more: object = {}) => {
  const o = await placeOrder(engine, oldApp(more));
  return db.order.findUniqueOrThrow({ where: { id: o!.id }, include: { payment: true, events: { where: { action: COURIER_FOR_OLD_APP } } } });
};
const seen = async (id: string) => customerOrderView((await loadCustomerOrder({ customerId }, id))!);
const isTaxi = (o: Awaited<ReturnType<typeof place>>, why: string) => assert.deepEqual([o.deliveryMode, o.courierFeeSom, o.events.length], ['TAXI', null, 0], why);

test('with a courier on duty the order is his: the taxi price, paid at the door, nothing extra on the card', async () => {
  const fee = (await taxiFareSom(db, REST, NEAR))!;
  for (const paymentMethod of ['CASH', 'CARD']) {
    const o = await place({ paymentMethod });
    assert.deepEqual([o.deliveryPreference, o.deliveryMode, o.courierFeeSom, o.taxiFareSom, o.fareOnCardSom, o.events.length], ['TAXI', 'COURIER', fee, fee, null, 1], paymentMethod);
    assert.equal(o.payment!.amountTiyin, BigInt(FOOD) * 100n, 'the food only: this customer saw no price of the way');
    assert.equal(o.taxiCompanyId, companyId, 'kept for the taxi backup');
  }
});

test('a double tap makes one order and one event', async () => {
  const input = oldApp();
  const made = await Promise.all([placeOrder(engine, input), placeOrder(engine, input)]);
  assert.equal(made[0]!.id, made[1]!.id);
  assert.equal(await db.orderEvent.count({ where: { order: { restaurantId }, action: COURIER_FOR_OLD_APP } }), 1);
});

test('it stays a taxi order when anything is missing', async () => {
  isTaxi(await place({ deliveryLat: undefined, deliveryLng: undefined }), 'no point on the map');
  isTaxi(await place({ expectedDeliveryFeeSom: (await taxiFareSom(db, REST, NEAR))! }), 'a new app that chose the taxi itself');
  await db.order.deleteMany({ where: { restaurantId } });

  await onDuty(false);
  isTaxi(await place(), 'nobody on duty');
  await onDuty(true, new Date(Date.now() - 10 * 60_000));
  isTaxi(await place(), 'the courier has gone silent');
  await db.order.deleteMany({ where: { restaurantId } });

  await onDuty(true);
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: false } });
  isTaxi(await place(), 'courier mode is off');
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true } });
  await setKmTariff({ adminId: ADMIN, patch: { courierMaxM: 100 } });
  isTaxi(await place(), 'too far for a courier');
  await db.order.deleteMany({ where: { restaurantId } });

  await setKmTariff({ adminId: ADMIN, patch: { enabled: false, courierMaxM: 0 } });
  await db.zonePrice.create({ data: { fromZoneId: zoneId, toZoneId: zoneId, priceSom: 8_000, updatedBy: ADMIN } });
  try { isTaxi(await place({ paymentMethod: 'CARD' }), 'a zone price would go onto the card unseen'); } finally { await db.zonePrice.deleteMany({ where: { fromZoneId: zoneId } }); }
});

test('walking and pickup are never touched', async () => {
  const walk = await place({ deliveryPreference: 'WALK_OK', deliveryLat: 40.0293, deliveryLng: 65.6586 });
  assert.deepEqual([walk.deliveryPreference, walk.deliveryMode, walk.events.length], ['WALK_OK', 'TAXI', 0]);
});

/** Restaurant accepted and pressed "Tayyor". */
const ready = async (id: string, isTest = true) => {
  await db.payment.update({ where: { orderId: id }, data: { status: 'CASH_ACCEPTED' } });
  const row = await db.order.update({ where: { id }, data: { status: 'READY', readyAt: new Date(), paymentIsTest: isTest }, include: { payment: true } });
  return db.$transaction(tx => scheduleCourierForOrder(tx, row, 'READY', new Date()));
};

test('the courier gets the offer at "Tayyor"; the old app is only ever told taxi stages', async () => {
  const o = await place(), fee = o.taxiFareSom!;
  assert.deepEqual(await ready(o.id), { handled: true, created: true });
  const d = await db.courierDelivery.findFirstOrThrow({ where: { orderId: o.id } });
  assert.deepEqual([d.foodCashSom, d.feeCashSom], [FOOD, fee], 'he collects both');
  const shown = async () => { const v = await seen(o.id); return [v.stage, v.deliveryMode, v.delivery.note, v.delivery.feeSom, v.payment?.cash?.dueSom]; };
  const words = (stage: string) => [stage, 'TAXI', 'TAXI_TARIFF', fee, FOOD];
  assert.deepEqual(await shown(), words('TAXI_REQUESTED'));

  assert.equal((await runCourierDispatchCycle(new Date(), { onlyOrderId: o.id })).offered, 1);
  assert.equal((await db.courierOffer.findFirstOrThrow({ where: { deliveryId: d.id } })).courierId, courierId);
  await db.courierDelivery.update({ where: { id: d.id }, data: { status: 'ASSIGNED', courierId, assignedAt: new Date() } });
  assert.deepEqual(await shown(), words('TAXI_ACCEPTED'));
  await db.courierDelivery.update({ where: { id: d.id }, data: { status: 'PICKED_UP', pickedUpAt: new Date() } });
  assert.deepEqual(await shown(), words('TAXI_SENT'));
  assert.equal((await seen(o.id)).canConfirmReceived, false);
  await db.courierDelivery.update({ where: { id: d.id }, data: { arrivedAt: new Date() } });
  assert.equal((await seen(o.id)).canConfirmReceived, true, 'he is at the door');

  // The same order without the mark (the customer chose the courier, or an administrator sent him) keeps its own stages.
  await db.orderEvent.deleteMany({ where: { orderId: o.id, action: COURIER_FOR_OLD_APP } });
  const v = await seen(o.id);
  assert.deepEqual([v.stage, v.deliveryMode, v.delivery.note], ['COURIER_ON_WAY', 'COURIER', 'DS_COURIER']);
});

test('nobody took it: the taxi backup calls the company the customer chose, and DS owes nothing', async () => {
  const o = await place();
  await ready(o.id, false);
  await onDuty(false);
  assert.equal((await runCourierDispatchCycle(new Date(), { onlyOrderId: o.id })).fallbacksToTaxi, 1);
  const now = await db.order.findUniqueOrThrow({ where: { id: o.id }, include: { taxiDispatches: true, courierTaxiFallbacks: true } });
  assert.deepEqual([now.deliveryMode, now.taxiDispatches.map(t => t.taxiCompanyId), now.courierTaxiFallbacks.length], ['TAXI', [companyId], 0]);
});
