import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { setAdminMessenger } from '../modules/admin-auth/messenger.js';
import { runCourierDispatchCycle } from '../modules/courier/dispatch.js';
import { setKmTariff } from '../modules/courier/km-tariff.js';
import { taxiFareSom } from '../modules/courier/quote.js';
import { acceptCourierOffer, getCourierState, markCourierPickedUp } from '../modules/courier/runtime.js';
import { setCourierSettings } from '../modules/courier/settings.js';
import { ADD_TO_OPEN_KEY, setAddToOpen } from '../modules/orders/additions.js';
import { MAX_ADDITIONS } from '../modules/orders/add-to-open.js';
import { placeOrder } from '../modules/orders/service.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { deliverRestaurantPushAlerts } from '../modules/push/restaurant-push.js';
import { getOrderView, listOrders, listQuerySchema, performOrderAction, type OrderAction } from '../modules/restaurant-orders/service.js';

// Two cash checkouts, one order (orders/add-to-open.ts). A *_test database only, MOCK payments; its own rows, settings are put back.
const ADMIN = String(randomInt(500000000001, 600000000000));
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
const db = new PrismaClient();
const engine = new PaymentEngineV3(db, defaultOptions, () => {});
const nonce = randomUUID().slice(0, 8);
const keys = { OR: [{ key: { startsWith: 'km_tariff_' } }, { key: 'delivery_surge' }, { key: { startsWith: 'courier_' } }, { key: { in: ['cash_on_delivery_enabled', 'cash_max_order_som', ADD_TO_OPEN_KEY] } }] };
let saved: Array<{ key: string; value: string }> = [], otherZones: string[] = [], otherCouriers: string[] = [];
let restaurantId = '', lavash = '', cola = '', customerId = '', otherCustomer = '', zoneId = '', companyId = '', courierId = '';
const REST = { pickupLat: 40.02904, pickupLng: 65.658476 }, HOME = { lat: 40.029693, lng: 65.673037 };
const CENTRE = [[40.036058, 65.653396], [40.033652, 65.651633], [40.019821, 65.666254], [40.014903, 65.674606], [40.017587, 65.682059], [40.03446, 65.689595], [40.036524, 65.685586], [40.047279, 65.664371], [40.047774, 65.664073]];
const PHONE = '+998930000001';
let FEE = 0;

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
  zoneId = (await db.deliveryZone.create({ data: { name: `Add ${nonce}`, polygon: CENTRE, createdBy: ADMIN } })).id;
  restaurantId = (await db.restaurant.create({ data: { slug: `add-${nonce}`, name: `Add ${nonce}`, pickupAddress: 'Markaz', walkingDeliveryEnabled: true, collectsToPlatform: true, ...REST } })).id;
  lavash = (await db.product.create({ data: { restaurantId, name: 'Lavash', priceSom: 49_000 } })).id;
  cola = (await db.product.create({ data: { restaurantId, name: 'Cola', priceSom: 17_000 } })).id;
  customerId = (await db.customer.create({ data: { displayName: `Add ${nonce}`, phone: PHONE } })).id;
  otherCustomer = (await db.customer.create({ data: { displayName: `Add2 ${nonce}`, phone: PHONE } })).id;
  companyId = (await db.taxiCompany.create({ data: { name: `Add taxi ${nonce}`, operatorTelegramUserId: String(randomInt(600000000001, 700000000000)) } })).id;
  courierId = (await db.courier.create({ data: { name: `Add ${nonce}`, phone: `+99890${randomInt(1000000, 9999999)}`, passwordHash: 'x', transport: 'MOTO', createdBy: ADMIN } })).id;
  await db.platformSetting.create({ data: { key: 'cash_on_delivery_enabled', value: 'true', updatedBy: 'test' } });
});
beforeEach(async () => {
  await db.order.deleteMany({ where: { restaurantId } });
  await setKmTariff({ adminId: ADMIN, patch: { enabled: true, courierMaxM: 0 } });
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true, taxiBackup: true, offerAt: 'ACCEPTED' } });
  await setAddToOpen({ adminId: ADMIN, enabled: true });
  await db.courier.update({ where: { id: courierId }, data: { isOnline: true, lastLat: REST.pickupLat, lastLng: REST.pickupLng, lastLocationAt: new Date() } });
  FEE = (await taxiFareSom(db, REST, HOME))!;
  assert.ok(FEE > 0);
});
after(async () => {
  const bad = (e: Error) => console.error('cleanup', e.message);
  await db.order.deleteMany({ where: { restaurantId } }).catch(bad);
  await db.platformSetting.deleteMany({ where: keys });
  for (const s of saved) await db.platformSetting.create({ data: { ...s, updatedBy: 'test' } });
  await db.restaurantSession.deleteMany({ where: { restaurantId } }).catch(bad);
  await db.courier.deleteMany({ where: { id: courierId } }).catch(bad);
  await db.courier.updateMany({ where: { id: { in: otherCouriers } }, data: { isOnline: true } });
  await db.deliveryZone.deleteMany({ where: { id: zoneId } });
  await db.deliveryZone.updateMany({ where: { id: { in: otherZones } }, data: { isActive: true } });
  await db.product.deleteMany({ where: { restaurantId } }).catch(bad);
  await db.restaurant.deleteMany({ where: { id: restaurantId } }).catch(bad);
  await db.taxiCompany.deleteMany({ where: { id: companyId } }).catch(bad);
  await db.customer.deleteMany({ where: { id: { in: [customerId, otherCustomer] } } }).catch(bad);
  setAdminMessenger(null);
  await db.$disconnect();
});

type Input = Parameters<typeof placeOrder>[1];
const basket = (productId: string, more: object = {}) => ({ restaurantId, customerId, phone: PHONE, addressText: 'Navoiy ko‘chasi, 5-uy', deliveryLat: HOME.lat, deliveryLng: HOME.lng,
  items: [{ productId, quantity: 1 }], paymentMode: 'MOCK', paymentMethod: 'CASH', checkoutKey: randomUUID(), createdViaBot: true, taxiCompanyId: companyId, deliveryPreference: 'COURIER', expectedDeliveryFeeSom: FEE, ...more }) as unknown as Input;
// Next door: only there is walking on offer (300 m, owner 2026-12-28).
const DOOR = { lat: 40.0293, lng: 65.6586 };
const walk = { deliveryPreference: 'WALK_OK', expectedDeliveryFeeSom: undefined, deliveryLat: DOOR.lat, deliveryLng: DOOR.lng };
const place = async (productId: string, more: object = {}) => (await placeOrder(engine, basket(productId, more)))!.id;
const row = (id: string) => db.order.findUniqueOrThrow({ where: { id }, include: { payment: { include: { events: true } }, items: { orderBy: { id: 'asc' } }, additions: true, courierDeliveries: true, events: true } });
const orders = () => db.order.count({ where: { restaurantId } });
const press = async (id: string, action: OrderAction, args: object = {}, by?: { adminTelegramId: string }) => { const r = await performOrderAction(engine, restaurantId, id, action, args, by); return r.ok ? 'OK' : r.error; };
/** The restaurant app has had time to show the added dishes. */
const shown = () => db.orderAddition.updateMany({ where: { order: { restaurantId } }, data: { createdAt: new Date(Date.now() - 10_000) } });
const kitchen = async (id: string) => (await getOrderView(restaurantId, id))!;
const inNew = async (id: string) => (await listOrders(restaurantId, listQuerySchema.parse({ filter: 'new' }))).orders.some(o => o.id === id);
const offerNow = async (id: string) => { await runCourierDispatchCycle(new Date(), { onlyOrderId: id }); return (await getCourierState(courierId)).offer; };
const taken = async (id: string) => {
  const offer = await offerNow(id); assert.ok(offer);
  await acceptCourierOffer({ courierId, offerId: (await db.courierOffer.findFirstOrThrow({ where: { delivery: { orderId: id }, status: 'PENDING' } })).id, lat: REST.pickupLat, lng: REST.pickupLng });
};
/** Everything that must agree about one order's money. */
const money = async (id: string, food: number) => {
  const o = await row(id);
  assert.equal(o.totalSom, food); assert.equal(o.payment!.amountTiyin, BigInt(food) * 100n);
  assert.equal(o.items.filter(i => !i.supersededAt).reduce((s, i) => s + i.subtotalSom, 0), food);
  if (o.serviceFeeSom !== null) assert.equal(o.baseTotalSom! + o.serviceFeeSom, food);
  for (const d of o.courierDeliveries) assert.deepEqual([d.foodCashSom, d.feeCashSom], [food, FEE]);
  return o;
};

test('CS37F + KWJDP: lavash, 78 seconds later a cola, both "on foot if you can": one order, one courier, one way', async () => {
  FEE = (await taxiFareSom(db, REST, DOOR))!;
  const a = await place(lavash, walk);
  assert.equal(await press(a, 'ACCEPT'), 'OK');
  assert.equal(await inNew(a), false);
  assert.equal(await place(cola, walk), a, 'the customer is shown the first order');
  assert.equal(await orders(), 1);
  assert.equal(await inNew(a), true, 'the bell rings again');
  assert.deepEqual((await kitchen(a)).items.map(i => i.name).sort(), ['Lavash', '➕ QO‘SHILDI: Cola']);
  await money(a, 66_000);

  await shown();
  assert.equal(await press(a, 'SET_PREP_TIME'), 'OK');
  assert.equal(await inNew(a), false);
  assert.deepEqual((await kitchen(a)).items.map(i => i.name).sort(), ['Lavash', '➕ Cola']);
  assert.equal(await press(a, 'MARK_READY', { delivery: 'TAXI' }), 'OK');
  const offer = await offerNow(a);
  assert.ok(offer);
  const o = await money(a, 66_000);
  assert.equal(o.courierDeliveries.length, 1, 'one delivery');
  assert.equal(o.courierDeliveries[0]!.deliveryFeeSom, FEE, 'the way is paid once');
  assert.equal(await db.courierOffer.count({ where: { delivery: { order: { restaurantId } } } }), 1, 'one offer');
  assert.deepEqual(o.payment!.events.filter(e => e.action === 'AMOUNT_CHANGED').map(e => e.details), [{ reason: 'ORDER_ADDED', fromSom: 49_000, toSom: 66_000 }]);
});

test('switched off, every checkout is an order of its own, as before', async () => {
  await setAddToOpen({ adminId: ADMIN, enabled: false });
  assert.notEqual(await place(lavash), await place(cola));
  assert.equal(await orders(), 2); assert.equal(await db.orderAddition.count({ where: { order: { restaurantId } } }), 0);
  await assert.rejects(setAddToOpen({ adminId: '1', enabled: true }), /ADMIN_RUXSAT_YOQ/);
});

test('added before the restaurant accepted: the sum it accepts is the whole one and the time starts again', async () => {
  const a = await place(lavash);
  await db.payment.updateMany({ where: { orderId: a }, data: { expiresAt: new Date(Date.now() + 5_000) } });
  assert.equal(await place(cola), a);
  assert.ok((await money(a, 66_000)).payment!.expiresAt!.getTime() > Date.now() + 30_000);
  await shown();
  assert.equal(await press(a, 'ACCEPT'), 'OK');
  assert.equal(await inNew(a), false, 'one tap is enough');
  assert.equal((await money(a, 66_000)).courierDeliveries.length, 1);
});

test('a tap made before the screen showed the added dish does not hide it', async () => {
  const a = await place(lavash);
  assert.equal(await press(a, 'ACCEPT'), 'OK');
  await place(cola);
  assert.equal(await press(a, 'SET_PREP_TIME'), 'INVALID_STATE');
  assert.equal(await press(a, 'MARK_READY'), 'INVALID_STATE', 'the bag would leave without the cola');
  assert.equal((await kitchen(a)).allowedActions.includes('MARK_READY'), false);
  assert.equal(await inNew(a), true);
  await shown();
  assert.equal(await press(a, 'MARK_READY'), 'INVALID_STATE', 'first "Qabul qildim"');
  assert.equal(await press(a, 'SET_PREP_TIME'), 'OK');
  assert.equal(await press(a, 'MARK_READY'), 'OK');
});

test('an administrator can still finish the order for a restaurant whose app is down', async () => {
  const a = await place(lavash);
  await press(a, 'ACCEPT'); await place(cola); await shown();
  assert.equal(await press(a, 'MARK_READY', {}, { adminTelegramId: ADMIN }), 'OK');
  assert.equal(await db.orderAddition.count({ where: { orderId: a, acknowledgedAt: null } }), 0);
});

test('ready and a courier on his way: back to cooking, he sees the new sum and the added dish, then takes one bag', async () => {
  const a = await place(lavash);
  await press(a, 'ACCEPT'); await taken(a);
  assert.equal(await press(a, 'MARK_READY'), 'OK');
  assert.equal(await place(cola), a);
  const o = await money(a, 66_000);
  assert.deepEqual([o.status, o.readyAt, o.courierDeliveries.length, o.courierDeliveries[0]!.status], ['PREPARING', null, 1, 'ASSIGNED']);
  const [d] = (await getCourierState(courierId)).activeDeliveries;
  assert.match(d!.delivery.address, /➕ Qo‘shildi: 1 ta Cola/);
  await shown();
  assert.equal(await press(a, 'SET_PREP_TIME'), 'OK'); assert.equal(await press(a, 'MARK_READY'), 'OK');
  assert.equal((await row(a)).courierDeliveries.length, 1, 'no second courier is called');
  await markCourierPickedUp({ courierId, deliveryId: d!.id });
  assert.doesNotMatch((await getCourierState(courierId)).activeDeliveries[0]!.delivery.address, /Qo‘shildi/);

  // He has left: the next checkout is an order of its own and does not touch this one.
  assert.notEqual(await place(cola), a);
  await money(a, 66_000);
});

test('KR96H + 896H6: "on foot" first, then with a courier: one order and one courier at the lower price', async () => {
  FEE = (await taxiFareSom(db, REST, DOOR))!;
  const a = await place(lavash, walk);
  await press(a, 'ACCEPT');
  assert.equal((await row(a)).courierDeliveries.length, 0);
  assert.equal(await place(cola, { deliveryLat: DOOR.lat, deliveryLng: DOOR.lng }), a);
  const o = await money(a, 66_000);
  assert.deepEqual([o.deliveryMode, o.deliveryPreference, o.courierFeeSom, o.courierDeliveries.length], ['COURIER', 'COURIER', FEE, 1]);
  await shown(); await press(a, 'SET_PREP_TIME');
  assert.notEqual(await press(a, 'MARK_READY', { delivery: 'SELF' }), 'OK', 'a courier is coming: the restaurant does not bring it itself');
  assert.equal(await press(a, 'MARK_READY'), 'OK');
  assert.equal((await money(a, 66_000)).courierDeliveries.length, 1);
});

test('any difference makes an order of its own', async () => {
  const a = await place(lavash);
  const alone = async (more: object, why: string) => {
    const b = await place(cola, more);
    assert.notEqual(b, a, why);
    await db.order.delete({ where: { id: b } });
  };
  await alone({ phone: '+998930000002' }, 'another phone');
  await alone({ addressText: 'Navoiy ko‘chasi, 7-uy' }, 'another address');
  await alone({ deliveryLat: HOME.lat + 0.002 }, 'the same words, another pin');
  await alone({ customerId: otherCustomer }, 'another customer with the same phone and address');
  await alone({ paymentMethod: 'CARD', expectedDeliveryFeeSom: undefined, deliveryPreference: 'TAXI' }, 'a card payment');
  await db.platformSetting.create({ data: { key: 'cash_max_order_som', value: '60000', updatedBy: 'test' } });
  await alone({}, 'together over the cash limit');
  await db.platformSetting.deleteMany({ where: { key: 'cash_max_order_som' } });
  await db.order.update({ where: { id: a }, data: { createdAt: new Date(Date.now() - 3 * 3_600_000) } });
  await alone({}, 'an old order');
  await db.order.update({ where: { id: a }, data: { createdAt: new Date() } });
  await press(a, 'ACCEPT');
  await db.orderShortage.create({ data: { orderId: a, missing: [], askedBy: 'test', answerBy: new Date(Date.now() + 600_000), oldTotalSom: 49_000 } });
  await alone({}, 'the customer is being asked about a missing dish');
  await money(a, 49_000);
  assert.equal(await db.orderAddition.count({ where: { orderId: a } }), 0);
});

test(`at most ${MAX_ADDITIONS} additions`, async () => {
  const a = await place(lavash);
  for (let i = 0; i < MAX_ADDITIONS; i++) assert.equal(await place(cola), a);
  assert.notEqual(await place(cola), a);
  await money(a, 49_000 + 17_000 * MAX_ADDITIONS);
});

test('a double tap and a late retry add the dishes once; two different baskets at the same moment are both added', async () => {
  const a = await place(lavash);
  const same = basket(cola);
  const made = await Promise.all([placeOrder(engine, same), placeOrder(engine, same)]);
  assert.deepEqual(made.map(o => o!.id), [a, a]);
  assert.equal((await placeOrder(engine, same))!.id, a);
  await money(a, 66_000);
  assert.deepEqual(await Promise.all([place(cola), place(cola)]), [a, a]);
  await money(a, 100_000);
  assert.equal(await orders(), 1);
  // Somebody else's key gives nothing away.
  await assert.rejects(placeOrder(engine, { ...same, customerId: otherCustomer }));
  // The database itself refuses the same checkout twice.
  await assert.rejects(db.orderAddition.create({ data: { orderId: a, checkoutKey: same.checkoutKey!, addedSom: 1 } }), /Unique constraint/);
});

test('races: whoever is first, the money, the bag and the courier agree', async () => {
  for (let i = 0; i < 4; i++) {
    await db.order.deleteMany({ where: { restaurantId } });
    const a = await place(lavash);
    const [, b] = await Promise.all([press(a, 'ACCEPT'), place(cola)]); // accept: the courier is called with the sum of that moment
    assert.equal(b, a);
    assert.equal((await money(a, 66_000)).courierDeliveries.length, 1);

    const offer = await offerNow(a); assert.ok(offer);
    const offerId = (await db.courierOffer.findFirstOrThrow({ where: { delivery: { orderId: a }, status: 'PENDING' } })).id;
    const [, c] = await Promise.all([acceptCourierOffer({ courierId, offerId }), place(cola)]);
    assert.equal(c, a); await money(a, 83_000);

    await shown(); await press(a, 'SET_PREP_TIME'); await press(a, 'MARK_READY');
    const { id: deliveryId } = (await row(a)).courierDeliveries[0]!;
    const [, d] = await Promise.all([markCourierPickedUp({ courierId, deliveryId }).catch(() => null), place(cola)]);
    const o = await money(a, d === a ? 100_000 : 83_000);
    assert.equal(o.status, d === a ? 'PREPARING' : 'READY');
    assert.equal(o.courierDeliveries[0]!.status, d === a ? 'ASSIGNED' : 'PICKED_UP', 'he never leaves with dishes he has not been told about');
    assert.equal(await orders(), d === a ? 1 : 2);
  }
});

test('the phone of the restaurant is woken once more for the added dishes', async () => {
  await db.restaurantSession.deleteMany({ where: { restaurantId } });
  await db.restaurantSession.create({ data: { restaurantId, tokenHash: randomUUID(), passwordVersion: 1, expiresAt: new Date(Date.now() + 3_600_000), fcmToken: `t-${nonce}` } });
  const a = await place(lavash);
  let sent = 0;
  const cycle = async () => { await deliverRestaurantPushAlerts({ sender: async (_t, data) => { if (data.orderId === a) sent++; return { status: 'SENT' }; } }); return sent; };
  assert.equal(await cycle(), 1); assert.equal(await cycle(), 1);
  await place(cola);
  assert.equal(await cycle(), 2); assert.equal(await cycle(), 2);
  await db.notificationLog.deleteMany({ where: { orderId: a } });
});
