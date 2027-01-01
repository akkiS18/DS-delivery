import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../app.js';
import { hashToken } from '../modules/admin-auth/service.js';
import { setAdminMessenger } from '../modules/admin-auth/messenger.js';
import { changeAddress, previewAddressChange, type AddressActor } from '../modules/courier/address-change.js';
import { setKmTariff } from '../modules/courier/km-tariff.js';
import { kmLeg, taxiFareSom } from '../modules/courier/quote.js';
import { completeCourierDelivery, getCourierState, markCourierArrived } from '../modules/courier/runtime.js';
import { customerOrderView, loadCustomerOrder } from '../modules/miniapp/views.js';
import { placeOrder } from '../modules/orders/service.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { getRequest } from '../modules/taxi-app/service.js';

// "Manzil o'zgardi" on the real road map; ds_delivery_test only, MOCK payments. Settings are put back at the end.
const ADMIN = String(randomInt(500000000001, 600000000000));
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
process.env.ADMIN_APP_ENABLED = 'true';
const db = new PrismaClient();
const engine = new PaymentEngineV3(db, defaultOptions, () => {});
const nonce = randomUUID().slice(0, 8);
const token = randomBytes(32).toString('base64url');
const keys = { OR: [{ key: { startsWith: 'km_tariff_' } }, { key: 'delivery_surge' }, { key: { startsWith: 'courier_' } }] };
const told: string[] = [];
let saved: Array<{ key: string; value: string }> = [], otherZones: string[] = [];
let restaurantId = '', customerId = '', productId = '', zoneId = '', companyId = '', courierId = '', strangerId = '';
const REST = { pickupLat: 40.02904, pickupLng: 65.658476 };
const NEAR = { lat: 40.029693, lng: 65.673037 }, FAR = { lat: 40.036526, lng: 65.705471 }, NOWHERE = { lat: 40.152054, lng: 65.718976 };
const CENTRE = [[40.036058, 65.653396], [40.033652, 65.651633], [40.019821, 65.666254], [40.014903, 65.674606], [40.017587, 65.682059], [40.03446, 65.689595], [40.036524, 65.685586], [40.047279, 65.664371], [40.047774, 65.664073]];

before(async () => {
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  setAdminMessenger(async (_id: string, html: string) => { told.push(html); return 1 as never; });
  saved = await db.platformSetting.findMany({ where: keys, select: { key: true, value: true } });
  await db.platformSetting.deleteMany({ where: keys });
  otherZones = (await db.deliveryZone.findMany({ where: { isActive: true }, select: { id: true } })).map(z => z.id);
  await db.deliveryZone.updateMany({ where: { id: { in: otherZones } }, data: { isActive: false } });
  zoneId = (await db.deliveryZone.create({ data: { name: `Adr ${nonce}`, polygon: CENTRE, createdBy: ADMIN } })).id;
  await setKmTariff({ adminId: ADMIN, patch: { enabled: true } });
  await db.adminSession.create({ data: { tokenHash: hashToken(token), telegramUserId: ADMIN, expiresAt: new Date(Date.now() + 3_600_000) } });
  restaurantId = (await db.restaurant.create({ data: { slug: `adr-${nonce}`, name: `Adr ${nonce}`, pickupAddress: 'Markaz', ...REST } })).id;
  productId = (await db.product.create({ data: { restaurantId, name: 'Osh', priceSom: 40_000 } })).id;
  customerId = (await db.customer.create({ data: { displayName: `Adr ${nonce}`, phone: '+998930000000' } })).id;
  companyId = (await db.taxiCompany.create({ data: { name: `Adr taxi ${nonce}` } })).id;
  const courier = (n: string) => db.courier.create({ data: { name: `${n} ${nonce}`, phone: `+99890${randomInt(1000000, 9999999)}`, passwordHash: 'x', transport: 'MOTO', createdBy: ADMIN } });
  courierId = (await courier('Ali')).id;
  strangerId = (await courier('Vali')).id;
});
after(async () => {
  await db.order.deleteMany({ where: { restaurantId, courierLedgerEntries: { none: {} } } }).catch(e => console.error('cleanup', e.message));
  await db.platformSetting.deleteMany({ where: keys });
  for (const s of saved) await db.platformSetting.create({ data: { ...s, updatedBy: 'test' } });
  if (zoneId) await db.deliveryZone.deleteMany({ where: { id: zoneId } });
  await db.deliveryZone.updateMany({ where: { id: { in: otherZones } }, data: { isActive: true } });
  await db.adminSession.deleteMany({ where: { telegramUserId: ADMIN } });
  await db.$disconnect();
});

/** A paid order in the hands of the courier (or of a taxi), going to [at] for the price of the tariff. */
async function onTheWay(mode: 'COURIER' | 'TAXI', at = NEAR, more: { cash?: boolean; onCard?: boolean; arrived?: boolean } = {}) {
  const o = await placeOrder(engine, { restaurantId, customerId, phone: '+998930000000', addressText: 'Eski uy', deliveryLat: at.lat, deliveryLng: at.lng,
    items: [{ productId, quantity: 1 }], paymentMode: 'MOCK', paymentMethod: 'CARD', checkoutKey: randomUUID() } as Parameters<typeof placeOrder>[1]);
  const fee = (await taxiFareSom(db, REST, at))!, courier = mode === 'COURIER';
  await db.payment.updateMany({ where: { orderId: o!.id }, data: more.cash ? { method: 'CASH', status: 'CASH_ACCEPTED', cardId: null } : { status: 'CONFIRMED_MANUAL' } });
  await db.order.update({ where: { id: o!.id }, data: { createdViaBot: true, status: 'READY', readyAt: new Date(), deliveryMode: mode, taxiFareSom: more.onCard ? null : fee, ...(courier ? { courierFeeSom: fee, courierDsShareSom: 1_000 } : {}) } });
  const arrivedAt = more.arrived ? new Date(Date.now() - 60_000) : null;
  if (courier) {
    const d = await db.courierDelivery.create({ data: { orderId: o!.id, courierId, status: 'PICKED_UP', assignedAt: new Date(), pickedUpAt: new Date(), arrivedAt, deliveryFeeSom: fee, dsShareSom: 1_000, foodCashSom: more.cash ? 40_000 : 0, feeCashSom: more.onCard ? 0 : fee } });
    return { id: o!.id, code: o!.code, fee, deliveryId: d.id, dispatchId: '' };
  }
  const t = await db.taxiDispatch.create({ data: { orderId: o!.id, taxiCompanyId: companyId, attemptNo: 1, status: 'ASSIGNED', dueAt: new Date(), arrivedAt } });
  return { id: o!.id, code: o!.code, fee, deliveryId: '', dispatchId: t.id };
}
const byCourier = (deliveryId: string, who = courierId): AddressActor => ({ kind: 'COURIER', courierId: who, deliveryId });
const byAdmin = (code: string, who = ADMIN): AddressActor => ({ kind: 'ADMIN', adminTelegramId: who, code });
const close = (o: { id: string }) => db.courierDelivery.updateMany({ where: { orderId: o.id }, data: { status: 'CANCELLED' } });
const events = (orderId: string) => db.orderEvent.count({ where: { orderId, action: 'ADDRESS_CHANGED' } });

test('not at the old address yet: the price is restaurant -> new place, everywhere at once', async () => {
  const o = await onTheWay('COURIER', NEAR, { cash: true });
  const far = (await taxiFareSom(db, REST, FAR))!;
  const actor = byCourier(o.deliveryId);
  const p = await previewAddressChange({ actor, ...FAR });
  assert.deepEqual([p.oldSom, p.newSom, p.arrived, p.collectSom], [o.fee, far, false, 40_000 + far]);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: o.id } })).deliveryLat, NEAR.lat, 'a preview changes nothing');

  await assert.rejects(() => changeAddress({ actor, ...FAR, expectedSom: far - 500 }), (e: { message: string; currentSom?: number }) => e.message === 'NARX_OZGARDI' && e.currentSom === far);
  assert.equal(await events(o.id), 0);

  told.length = 0;
  const both = await Promise.all([1, 2].map(() => changeAddress({ actor, ...FAR, expectedSom: far, note: 'Maktab  yonida' })));
  assert.deepEqual(both.map(r => r.changed).sort(), [false, true], 'a double tap changes once');
  assert.equal(await events(o.id), 1);
  assert.equal(told.length, 1);
  assert.match(told[0]!, /Manzil o‘zgardi[\s\S]*Eski uy[\s\S]*Maktab yonida[\s\S]*→/);

  const row = await db.order.findUniqueOrThrow({ where: { id: o.id }, include: { courierDeliveries: true, payment: true } });
  const d = row.courierDeliveries[0]!;
  assert.deepEqual([row.deliveryLat, row.addressText, row.taxiFareSom, row.courierFeeSom, row.totalSom], [FAR.lat, 'Yangi manzil: Maktab yonida', far, far, 40_000]);
  assert.deepEqual([d.deliveryFeeSom, d.feeCashSom, d.foodCashSom, d.dsShareSom], [far, far, 40_000, row.courierDsShareSom]);
  assert.equal(row.payment!.amountTiyin, 4_000_000n, 'the food payment is never touched');
  const seen = customerOrderView((await loadCustomerOrder({ customerId }, o.id))!);
  assert.deepEqual([seen.delivery.feeSom, seen.payment?.cash?.dueSom, seen.addressChange?.oldFeeSom], [far, 40_000 + far, o.fee]);
  await close(o);
});

test('the old address was reached: its price stays owed and the extra road is added, once, also after a second change', async () => {
  const o = await onTheWay('COURIER', NEAR, { arrived: true });
  const actor = byCourier(o.deliveryId);
  const leg = (await kmLeg(db, [NEAR.lat, NEAR.lng], [FAR.lat, FAR.lng]))!;
  const p = await previewAddressChange({ actor, ...FAR });
  assert.deepEqual([p.arrived, p.newSom], [true, o.fee + leg.som]);
  await changeAddress({ actor, ...FAR, expectedSom: p.newSom });
  const d = await db.courierDelivery.findUniqueOrThrow({ where: { id: o.deliveryId } });
  assert.equal(d.arrivedAt, null, 'he has not reached the new place');
  const shown = (await getCourierState(courierId)).activeDeliveries.find(x => x.id === o.deliveryId)!;
  assert.deepEqual([shown.arrivedAt, shown.canChangeAddress, shown.deliveryFeeSom], [null, true, p.newSom]);

  // The customer changes his mind before the courier gets there: the way to the first address is still owed, the undriven leg is not.
  const back = { lat: 40.0312, lng: 65.6801 };
  const leg2 = (await kmLeg(db, [NEAR.lat, NEAR.lng], [back.lat, back.lng]))!;
  const p2 = await previewAddressChange({ actor, ...back });
  assert.deepEqual([p2.arrived, p2.newSom], [false, o.fee + leg2.som]);
  assert.ok(leg2.som < 10_000, 'no second minimum');
  await changeAddress({ actor, ...back, expectedSom: p2.newSom });

  // And from there once more, after arriving: everything so far + the next road.
  await markCourierArrived({ courierId, deliveryId: o.deliveryId, ...back });
  const leg3 = (await kmLeg(db, [back.lat, back.lng], [FAR.lat, FAR.lng]))!;
  const p3 = await previewAddressChange({ actor, ...FAR });
  assert.equal(p3.newSom, p2.newSom + leg3.som);
  await changeAddress({ actor, ...FAR, expectedSom: p3.newSom });

  // Delivered at the new door: not suspicious, and nothing can be changed any more.
  const done = await completeCourierDelivery({ courierId, deliveryId: o.deliveryId, ...FAR });
  assert.ok(done.changed && !done.suspicious);
  await assert.rejects(() => previewAddressChange({ actor, ...NEAR }), /YETKAZISH_ESKIRGAN/);
});

test('"Yetib keldim" pressed at the right place, far from the wrong pin: the way to the wrong pin is not owed', async () => {
  const o = await onTheWay('COURIER', NEAR);
  const actor = byCourier(o.deliveryId);
  await markCourierArrived({ courierId, deliveryId: o.deliveryId, ...FAR });
  const p = await previewAddressChange({ actor, ...FAR });
  assert.deepEqual([p.arrived, p.newSom], [false, await taxiFareSom(db, REST, FAR)]);
  await close(o);
  const there = await onTheWay('COURIER', NEAR);
  await markCourierArrived({ courierId, deliveryId: there.deliveryId, ...NEAR });
  assert.equal((await previewAddressChange({ actor: byCourier(there.deliveryId), ...FAR })).arrived, true);
  await close(there);
});

test('refused: a stranger, a price already on the card, no road, a wrong state', async () => {
  const o = await onTheWay('COURIER');
  await assert.rejects(() => previewAddressChange({ actor: byCourier(o.deliveryId, strangerId), ...FAR }), /KURYER_RUXSAT_YOQ/);
  await assert.rejects(() => previewAddressChange({ actor: byAdmin(o.code, '1'), ...FAR }), /RUXSAT_YOQ/);
  await assert.rejects(() => previewAddressChange({ actor: byCourier(o.deliveryId), ...NOWHERE }), /YANGI_NARX_YOQ/);
  await assert.rejects(() => previewAddressChange({ actor: byCourier(o.deliveryId), lat: 200, lng: 1 }), /NUQTA_NOTOGRI/);
  await db.order.update({ where: { id: o.id }, data: { status: 'CANCELLED' } });
  await assert.rejects(() => previewAddressChange({ actor: byCourier(o.deliveryId), ...FAR }), /MANZIL_OZGARMAYDI/);
  await close(o);
  const card = await onTheWay('COURIER', NEAR, { onCard: true });
  await assert.rejects(() => previewAddressChange({ actor: byCourier(card.deliveryId), ...FAR }), /HAQ_KARTADA_TOLANGAN/);
  await close(card);
});

test('taxi: the administrator does it over the API; the operator sees the new place and price', async () => {
  const o = await onTheWay('TAXI', NEAR, { arrived: true });
  const app = buildApp(engine);
  const post = (path: string, payload: object, auth = token) => app.inject({ method: 'POST', url: `/api/v1/admin/orders/${o.code}/address${path}`, headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  assert.equal((await post('/preview', { ...FAR, arrived: true }, 'x'.repeat(43))).statusCode, 401);
  const look = await post('/preview', { ...FAR, arrived: true });
  assert.equal(look.statusCode, 200, look.body);
  const leg = (await kmLeg(db, [NEAR.lat, NEAR.lng], [FAR.lat, FAR.lng]))!;
  const newSom = look.json().newSom as number;
  assert.equal(newSom, o.fee + leg.som);
  assert.equal((await post('/preview', { ...FAR, arrived: false })).json().newSom, await taxiFareSom(db, REST, FAR), 'the administrator knows better than the button');
  const stale = await post('', { ...FAR, arrived: true, expectedSom: 1 });
  assert.deepEqual([stale.statusCode, stale.json()], [409, { error: 'PRICE_CHANGED', currentSom: newSom }]);
  assert.deepEqual((await post('', { ...FAR, arrived: true, expectedSom: newSom })).json(), { changed: true, newSom });
  assert.deepEqual((await post('', { ...FAR, arrived: true, expectedSom: newSom })).json(), { changed: false, newSom });
  const view = (await getRequest(companyId, o.dispatchId))!;
  assert.deepEqual([view.fare.som, view.delivery.lat, view.arrivedAt, view.canArrive], [newSom, FAR.lat, null, true]);
  assert.match(view.delivery.address, /Yangi manzil/);
  assert.equal(await db.adminAuditEvent.count({ where: { actorId: ADMIN, action: 'ORDER_ADDRESS_CHANGED', targetId: o.id } }), 1);

  await db.taxiDispatch.update({ where: { id: o.dispatchId }, data: { status: 'REQUESTED' } });
  assert.equal((await post('/preview', { ...NEAR, arrived: true })).json().error, 'NOT_ON_WAY');
  await app.close();
});
