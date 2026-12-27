import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../app.js';
import { todaySummary } from '../modules/admin-today/service.js';
import { hashToken } from '../modules/admin-auth/service.js';
import { setAdminMessenger } from '../modules/admin-auth/messenger.js';
import { loadKmTariff, setKmTariff } from '../modules/courier/km-tariff.js';
import { scheduleCourierForOrder } from '../modules/courier/dispatch.js';
import { priceDelivery, taxiFareSom } from '../modules/courier/quote.js';
import { setSurge } from '../modules/courier/surge.js';
import { setCourierSettings } from '../modules/courier/settings.js';
import { quoteCheckout } from '../modules/orders/contract.js';
import { placeOrder } from '../modules/orders/service.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { renderOrderCard, type CardOrder } from '../bot/order-card.js';
import { customerOrderView, loadCustomerOrder } from '../modules/miniapp/views.js';
import { homeFare } from '../modules/miniapp/home-fare.js';
import { getRequest } from '../modules/taxi-app/service.js';

// Delivery price by kilometres on the real road map; ds_delivery_test only, MOCK payments. Settings are put back at the end.
const ADMIN = String(randomInt(500000000001, 600000000000));
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
process.env.ADMIN_APP_ENABLED = 'true';
const db = new PrismaClient();
const engine = new PaymentEngineV3(db, defaultOptions, () => {});
const nonce = randomUUID().slice(0, 8);
const token = randomBytes(32).toString('base64url');
const mine = { OR: [{ key: { startsWith: 'km_tariff_' } }, { key: 'delivery_surge' }] };
const courierKeys = { key: { startsWith: 'courier_' } };
let saved: Array<{ key: string; value: string }> = [], otherZones: string[] = [];
let restaurantId = '', customerId = '', productId = '', zoneId = '', companyId = '';
const REST = { pickupLat: 40.02904, pickupLng: 65.658476 };
const NEAR = { lat: 40.029693, lng: 65.673037 }, FAR = { lat: 40.036526, lng: 65.705471 }, NOWHERE = { lat: 40.152054, lng: 65.718976 };
const CENTRE = [[40.036058, 65.653396], [40.033652, 65.651633], [40.019821, 65.666254], [40.014903, 65.674606], [40.017587, 65.682059], [40.03446, 65.689595], [40.036524, 65.685586], [40.047279, 65.664371], [40.047774, 65.664073]];

before(async () => {
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  setAdminMessenger(async () => 1 as never);
  saved = await db.platformSetting.findMany({ where: { OR: [mine, courierKeys] }, select: { key: true, value: true } });
  await db.platformSetting.deleteMany({ where: { OR: [mine, courierKeys] } });
  otherZones = (await db.deliveryZone.findMany({ where: { isActive: true }, select: { id: true } })).map(z => z.id);
  await db.deliveryZone.updateMany({ where: { id: { in: otherZones } }, data: { isActive: false } });
  await db.adminSession.create({ data: { tokenHash: hashToken(token), telegramUserId: ADMIN, expiresAt: new Date(Date.now() + 3_600_000) } });
  restaurantId = (await db.restaurant.create({ data: { slug: `km-${nonce}`, name: `Km ${nonce}`, pickupAddress: 'Markaz', ...REST } })).id;
  productId = (await db.product.create({ data: { restaurantId, name: 'Osh', priceSom: 40_000 } })).id;
  customerId = (await db.customer.create({ data: { displayName: `Km ${nonce}`, phone: '+998930000000' } })).id;
  companyId = (await db.taxiCompany.create({ data: { name: `Km taxi ${nonce}` } })).id;
});
after(async () => {
  await db.order.deleteMany({ where: { restaurantId } }).catch(e => console.error('cleanup', e.message));
  await db.platformSetting.deleteMany({ where: { OR: [mine, courierKeys] } });
  for (const s of saved) await db.platformSetting.create({ data: { ...s, updatedBy: 'test' } });
  if (zoneId) await db.deliveryZone.deleteMany({ where: { id: zoneId } });
  await db.deliveryZone.updateMany({ where: { id: { in: otherZones } }, data: { isActive: true } });
  await db.adminSession.deleteMany({ where: { telegramUserId: ADMIN } });
  await db.$disconnect();
});
const order = (at: { lat: number; lng: number }, more: object = {}) => placeOrder(engine, {
  restaurantId, customerId, phone: '+998930000000', addressText: 'Sinov', deliveryLat: at.lat, deliveryLng: at.lng,
  items: [{ productId, quantity: 1 }], paymentMode: 'MOCK', paymentMethod: 'CARD', checkoutKey: randomUUID(), ...more } as Parameters<typeof placeOrder>[1]);

const seenBy = async (id: string) => customerOrderView((await loadCustomerOrder({ customerId }, id))!);

test('switched off: nothing changes for the taxi; it cannot be switched on without a centre', async () => {
  assert.equal((await loadKmTariff()).enabled, false);
  assert.equal(await taxiFareSom(db, REST, FAR), null);
  await assert.rejects(() => setKmTariff({ adminId: ADMIN, patch: { enabled: true } }), /MARKAZ_YOQ/);
  await assert.rejects(() => setKmTariff({ adminId: '1', patch: { minSom: 1 } }), /RUXSAT/);
  await assert.rejects(() => setKmTariff({ adminId: ADMIN, patch: { minSom: 5_000, insideSom: 0 } }), /NARX_NOTOGRI/);
  assert.equal((await loadKmTariff()).minSom, 10_000, 'one wrong value: nothing is written');
});

test('home banner: no tariff, no promise', async () => { assert.equal(await homeFare(FAR), null); });

test('the admin endpoint saves, audits once and refuses strangers', async () => {
  zoneId = (await db.deliveryZone.create({ data: { name: `Km ${nonce}`, polygon: CENTRE, createdBy: ADMIN } })).id;
  const app = buildApp(engine);
  const put = (payload: object, auth = token) => app.inject({ method: 'PUT', url: '/api/v1/admin/km-tariff', headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  assert.equal((await put({ enabled: true }, 'x'.repeat(43))).statusCode, 401);
  const r = await put({ enabled: true, insideSom: 3_500 });
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json().changed, ['enabled']);
  assert.deepEqual((await put({ enabled: true })).json().changed, []);
  assert.equal((await put({ weather: 'SNOW' })).statusCode, 400);
  assert.equal((await put({ outsideSom: 1 })).json().error, 'PRICE_INVALID');
  const look = (await app.inject({ url: `/api/v1/admin/courier-zones/quote?restaurantId=${restaurantId}&lat=${NEAR.lat}&lng=${NEAR.lng}`, headers: { authorization: `Bearer ${token}` } })).json();
  assert.ok(look.quote.ok && look.quote.priceSom === 10_000 && look.inside === true && look.roadM > 1000, JSON.stringify(look));
  assert.equal(await db.adminAuditEvent.count({ where: { actorId: ADMIN, action: 'KM_TARIFF_CHANGED' } }), 1);
  await app.close();
});

test('home banner: the checkout price from the nearest restaurant; from the minimum without an address', async () => {
  // Only this test's restaurant counts: the others in the test database are put aside and brought back.
  const others = (await db.restaurant.findMany({ where: { isActive: true, id: { not: restaurantId } }, select: { id: true } })).map(r => r.id);
  await db.restaurant.updateMany({ where: { id: { in: others } }, data: { isActive: false } });
  try {
    const f = await homeFare(FAR);
    assert.ok(f?.exact, JSON.stringify(f));
    assert.equal(f.som, await taxiFareSom(db, REST, FAR));
    assert.equal(f.restaurant, `Km ${nonce}`);
    for (const nowhere of [null, { lat: null, lng: null }, NOWHERE, { lat: REST.pickupLat, lng: REST.pickupLng }]) assert.deepEqual(await homeFare(nowhere), { som: 10_000, exact: false });
  } finally { await db.restaurant.updateMany({ where: { id: { in: others } }, data: { isActive: true } }); }
});

test('checkout tells the fare, the order keeps it, the taxi reads it; it is in no total', async () => {
  const far = await taxiFareSom(db, REST, FAR);
  assert.ok(far !== null && far > 10_000 && far % 500 === 0, String(far));
  assert.equal(await taxiFareSom(db, REST, NEAR), 10_000);
  const q = await quoteCheckout({ restaurantId, items: [{ productId, quantity: 1 }], ...FAR }, { isTest: true });
  assert.ok(q.ok);
  assert.deepEqual(q.fare?.ok && [q.fare.som, q.fare.baseSom, q.fare.surchargeSom, q.fare.reason], [far, far, 0, null]);
  assert.equal(q.totalSom, 40_000);

  const o = await order(FAR);
  await setSurge({ adminId: ADMIN, surge: { percent: 20, reason: 'FUEL', term: '1H' } });
  const high = await quoteCheckout({ restaurantId, items: [{ productId, quantity: 1 }], ...FAR }, { isTest: true });
  assert.ok(high.ok && high.fare?.ok);
  assert.deepEqual([high.fare.baseSom, high.fare.reason, high.totalSom], [far, 'FUEL', 40_000]);
  const highSom = high.fare.som;
  assert.equal(high.fare.som, await taxiFareSom(db, REST, FAR));
  assert.ok(high.fare.som > far && high.fare.som === far + high.fare.surchargeSom);
  // The customer who saw the old price is asked again; without a seen price (installed older apps) the order is taken.
  await assert.rejects(() => order(FAR, { expectedDeliveryFeeSom: far }), (e: { message: string; details?: { currentDeliveryFeeSom?: number } }) => /NARX_OZGARGAN/.test(e.message) && e.details?.currentDeliveryFeeSom === highSom);
  assert.ok(await order(FAR, { expectedDeliveryFeeSom: high.fare.som }));
  const row = await db.order.findUniqueOrThrow({ where: { id: o!.id }, include: { payment: true } });
  assert.deepEqual([row.taxiFareSom, row.totalSom, row.courierFeeSom], [far, 40_000, null], 'a later change does not touch a placed order');
  const d = await db.taxiDispatch.create({ data: { orderId: o!.id, taxiCompanyId: companyId, attemptNo: 1, status: 'REQUESTED', dueAt: new Date() } });
  const view = await getRequest(companyId, d.id);
  const text = `${String(far).replace(/\B(?=(\d{3})+$)/g, ' ')} so‘m`;
  assert.ok(view!.delivery.address.startsWith(`💰 Yetkazish haqi: ${text}\nSinov`), view!.delivery.address);
  assert.deepEqual([view!.fare.som, view!.fare.paidBy], [far, 'CUSTOMER']);
  assert.ok(view!.fare.address.startsWith('Sinov'));
  assert.equal((await setSurge({ adminId: ADMIN, surge: null })).changed, true);
  assert.equal((await setSurge({ adminId: ADMIN, surge: null })).changed, false);
  assert.equal(await taxiFareSom(db, REST, FAR), far);
  await assert.rejects(() => setSurge({ adminId: '1', surge: null }), /RUXSAT/);
});

test('no car road, no point: no price is guessed, the order is still taken', async () => {
  assert.equal(await taxiFareSom(db, REST, NOWHERE), null);
  assert.equal(await taxiFareSom(db, { pickupLat: null, pickupLng: null }, NEAR), null);
  const o = await order(NOWHERE);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: o!.id } })).taxiFareSom, null);
  assert.deepEqual(await priceDelivery(db, { restaurant: REST, customer: [NOWHERE.lat, NOWHERE.lng], sharePercent: 15 }), { ok: false, reason: 'NO_ROAD' });
});

test('a courier order is priced by the same km, refuses an old price and a place too far', async () => {
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true, taxiBackup: true } });
  const far = (await taxiFareSom(db, REST, FAR))!;
  await assert.rejects(() => order(FAR, { deliveryPreference: 'COURIER', expectedDeliveryFeeSom: far - 500 }), /NARX_OZGARGAN/);
  const o = await order(FAR, { deliveryPreference: 'COURIER', expectedDeliveryFeeSom: far });
  const row = await db.order.findUniqueOrThrow({ where: { id: o!.id }, include: { payment: true } });
  assert.deepEqual([row.courierFeeSom, row.taxiFareSom, row.courierFromZoneId], [far, far, null]);
  assert.equal(row.payment!.amountTiyin, 4_000_000n, 'the way is paid at the door: the card pays the food only');
  await setKmTariff({ adminId: ADMIN, patch: { courierMaxM: 2_000 } });
  const q = await quoteCheckout({ restaurantId, items: [{ productId, quantity: 1 }], ...FAR }, { isTest: true });
  assert.ok(q.ok && q.courier?.modeEnabled && !q.courier.available && q.courier.reason === 'TOO_FAR');
  assert.equal(q.fare?.ok && q.fare.som, far, 'the taxi still has a price there');
  await assert.rejects(() => order(FAR, { deliveryPreference: 'COURIER', expectedDeliveryFeeSom: far }), /KURYER_ZONA_TASHQARISIDA/);
});

test('the way is collected at the door: by the courier, and by the taxi when no courier was found', async () => {
  await setKmTariff({ adminId: ADMIN, patch: { courierMaxM: 0 } });
  const far = (await taxiFareSom(db, REST, FAR))!;
  const o = await order(FAR, { deliveryPreference: 'COURIER', expectedDeliveryFeeSom: far });
  await db.order.update({ where: { id: o!.id }, data: { createdViaBot: true } });
  const row = await db.order.findUniqueOrThrow({ where: { id: o!.id }, include: { payment: true } });
  await db.$transaction(tx => scheduleCourierForOrder(tx, row, 'READY', new Date()));
  const d = await db.courierDelivery.findFirstOrThrow({ where: { orderId: o!.id } });
  assert.deepEqual([d.deliveryFeeSom, d.foodCashSom, d.feeCashSom], [far, 0, far], 'card order: the courier takes only the way in cash');
  const seen = await seenBy(o!.id);
  assert.deepEqual(seen.delivery, { feeSom: far, note: 'DS_COURIER', payAtDoor: true });
  assert.match(renderOrderCard(await db.order.findUniqueOrThrow({ where: { id: o!.id }, include: { restaurant: true, payment: true, items: true, taxiDispatches: true, courierDeliveries: true } }) as unknown as CardOrder), /Jami: 40\s000[\s\S]*Yo‘l haqi/);

  await db.courierDelivery.update({ where: { id: d.id }, data: { status: 'FALLBACK_TAXI' } });
  await db.order.update({ where: { id: o!.id }, data: { deliveryMode: 'TAXI' } });
  const t = await db.taxiDispatch.create({ data: { orderId: o!.id, taxiCompanyId: companyId, attemptNo: 1, status: 'REQUESTED', dueAt: new Date() } });
  const view = await getRequest(companyId, t.id);
  assert.deepEqual([view!.fare.som, view!.fare.paidBy], [far, 'CUSTOMER']);
  assert.doesNotMatch(view!.delivery.address, /DS to‘laydi/);
  assert.deepEqual((await seenBy(o!.id)).delivery, { feeSom: far, note: 'TAXI_TARIFF', payAtDoor: true });
});

test('an order the restaurant would not walk keeps the price told at checkout, whatever the surcharge says by then', async () => {
  const far = (await taxiFareSom(db, REST, FAR))!;
  await db.restaurant.update({ where: { id: restaurantId }, data: { walkingDeliveryEnabled: true } });
  const o = await order(FAR);
  // Placed before walking was limited to the neighbours (2026-12-28): such an order is still served as promised.
  await db.order.update({ where: { id: o!.id }, data: { createdViaBot: true, deliveryPreference: 'WALK_OK' } });
  assert.equal((await seenBy(o!.id)).delivery.feeSom, null, 'it may still come on foot, for free');
  await setSurge({ adminId: ADMIN, surge: { percent: 50, reason: 'LOAD', term: 'MANUAL' } });
  const row = await db.order.findUniqueOrThrow({ where: { id: o!.id }, include: { payment: true } });
  await db.$transaction(tx => scheduleCourierForOrder(tx, row, 'READY', new Date(), { walkDeclined: true }));
  const d = await db.courierDelivery.findFirstOrThrow({ where: { orderId: o!.id } });
  assert.deepEqual([d.deliveryFeeSom, d.feeCashSom], [far, far]);
  await setSurge({ adminId: ADMIN, surge: null });
});

test('the surcharge endpoint: administrators only, audited, seen by the home screen', async () => {
  const app = buildApp(engine);
  const call = (method: 'GET' | 'PUT', payload?: object, auth = token) => app.inject({ method, url: '/api/v1/admin/delivery-surge', headers: { authorization: `Bearer ${auth}`, ...(payload ? { 'content-type': 'application/json' } : {}) }, ...(payload ? { payload: JSON.stringify(payload) } : {}) });
  assert.equal((await call('PUT', { surge: null }, 'x'.repeat(43))).statusCode, 401);
  assert.equal((await call('PUT', { surge: { percent: 500, reason: 'LOAD', term: '1H' } })).statusCode, 400);
  assert.equal((await call('PUT', { surge: { percent: 20, reason: 'JOKE', term: '1H' } })).statusCode, 400);
  const on = await call('PUT', { surge: { percent: 30, reason: 'WEATHER', term: 'MANUAL' } });
  assert.deepEqual([on.statusCode, on.json().surge.percent, on.json().surge.until], [200, 30, null], on.body);
  assert.equal((await call('GET')).json().surge.reason, 'WEATHER');
  assert.equal((await todaySummary()).surge?.percent, 30);
  assert.equal((await call('PUT', { surge: null })).json().surge, null);
  assert.equal((await todaySummary()).surge, null);
  assert.ok(await db.adminAuditEvent.count({ where: { actorId: ADMIN, action: 'DELIVERY_SURGE_OFF' } }) >= 1);
  await app.close();
});
