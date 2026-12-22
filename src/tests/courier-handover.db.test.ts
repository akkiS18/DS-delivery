import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { db } from '../lib/db.js';
import { arrivalOf, courierArrival, newHandoverCode } from '../modules/courier/arrival.js';
import { _resetLiveLocations, recordLiveLocation } from '../modules/courier/live-location.js';
import { getCourierState, markCourierPickedUp } from '../modules/courier/runtime.js';
import { roadGraph } from '../modules/orders/walking-map.js';
import { getOrderView } from '../modules/restaurant-orders/service.js';

// Courier arrival + hand-over code. Needs a *_test database; deletes only its own rows.
const tag = randomUUID().slice(0, 8);
const ids = { r: '', c: '', other: '', customer: '' };
const orders: string[] = [];
let near = { lat: 0, lng: 0 }; let shop = { lat: 0, lng: 0 };

async function delivery(code: string | null) {
  const o = await db.order.create({ data: { restaurantId: ids.r, customerId: ids.customer, addressText: 'x', totalSom: 10_000, createdViaBot: true, status: 'READY', deliveryMode: 'COURIER' } });
  orders.push(o.id);
  const d = await db.courierDelivery.create({ data: { orderId: o.id, courierId: ids.c, status: 'ASSIGNED', assignedAt: new Date(), transport: 'MOTO', deliveryFeeSom: 10_000, dsShareSom: 1_000, assignedLat: near.lat, assignedLng: near.lng, handoverCode: code } });
  return { orderId: o.id, id: d.id };
}
before(async () => {
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  const g = (await roadGraph())!;
  shop = { lat: g.nodes[0]!, lng: g.nodes[1]! };
  // The first car-reachable junction at least 500 m of road away.
  const { drivingMeters } = await import('../modules/orders/driving.js');
  for (let i = 2; i + 1 < g.nodes.length; i += 2) {
    const m = await drivingMeters(g.nodes[i]!, g.nodes[i + 1]!, shop.lat, shop.lng);
    if (m !== null && m > 500 && m < 5000) { near = { lat: g.nodes[i]!, lng: g.nodes[i + 1]! }; break; }
  }
  assert.ok(near.lat);
  ids.r = (await db.restaurant.create({ data: { slug: `hand-${tag}`, name: `Hand ${tag}`, pickupLat: shop.lat, pickupLng: shop.lng, chatAppSeenAt: new Date() } })).id;
  const courier = (n: string) => db.courier.create({ data: { name: n, phone: `+99890${String(randomInt(0, 10_000_000)).padStart(7, '0')}`, transport: 'MOTO', passwordHash: 'x', createdBy: 'test' } });
  ids.c = (await courier(`Jasur ${tag}`)).id; ids.other = (await courier(`Boshqa ${tag}`)).id;
  ids.customer = (await db.customer.create({ data: { telegramUserId: String(randomInt(900000000001, 990000000000)) } })).id;
});
after(async () => {
  await db.orderEvent.deleteMany({ where: { orderId: { in: orders } } });
  await db.courierDelivery.deleteMany({ where: { orderId: { in: orders } } });
  await db.order.deleteMany({ where: { id: { in: orders } } });
  await db.courier.deleteMany({ where: { id: { in: [ids.c, ids.other] } } });
  await db.restaurant.deleteMany({ where: { id: ids.r } });
  await db.customer.deleteMany({ where: { id: ids.customer } });
  await db.$disconnect();
});

test('arrival numbers: never 0 minutes before the door, progress stays in 0..1', () => {
  assert.deepEqual(arrivalOf(1200, 3000, 'MOTO'), { minutes: 3, meters: 1200, progress: 0.6 });
  assert.equal(arrivalOf(100, 3000, 'CAR').minutes, 1);
  assert.deepEqual(arrivalOf(40, 3000, 'CAR'), { minutes: 0, meters: 40, progress: 1 });
  assert.equal(arrivalOf(4000, 3000, 'CAR').progress, 0); assert.equal(arrivalOf(500, null, null).progress, null);
  for (let i = 0; i < 50; i++) assert.match(newHandoverCode(), /^[0-9]{3}$/);
});
test('an old or missing place gives no promise', async () => {
  _resetLiveLocations();
  const base = { courierId: ids.c, transport: 'MOTO', assignedLat: near.lat, assignedLng: near.lng, restaurant: shop };
  assert.equal(await courierArrival({ ...base, last: null }), null);
  assert.equal(await courierArrival({ ...base, last: { ...near, at: new Date(Date.now() - 10 * 60_000) } }), null);
  const a = await courierArrival({ ...base, last: { ...near, at: new Date() } });
  assert.ok(a && a.meters > 500 && a.minutes >= 1); assert.equal(a.progress, 0);
});
test('the restaurant sees the code and the arrival; the courier only learns that a code is needed; both go once the food is taken', async () => {
  const d = await delivery('472');
  recordLiveLocation(ids.c, near);
  const v = (await getOrderView(ids.r, d.orderId))!;
  assert.equal(v.courier?.handoverCode, '472'); assert.ok(v.courier?.arrival && v.courier.arrival.meters > 500);
  const state = await getCourierState(ids.c);
  const mine = state.activeDeliveries.find(x => x.id === d.id)!;
  assert.equal(mine.handoverCodeNeeded, true); assert.ok(!JSON.stringify(state).includes('472"')); assert.ok(!('handoverCode' in mine));
  await assert.rejects(markCourierPickedUp({ courierId: ids.c, deliveryId: d.id, code: '473' }), /TOPSHIRISH_KODI_NOTOGRI/);
  await assert.rejects(markCourierPickedUp({ courierId: ids.other, deliveryId: d.id, code: '472' }), /KURYER_RUXSAT_YOQ/);
  assert.equal((await db.courierDelivery.findUniqueOrThrow({ where: { id: d.id } })).status, 'ASSIGNED');
  const r = await Promise.all([markCourierPickedUp({ courierId: ids.c, deliveryId: d.id, code: '472' }), markCourierPickedUp({ courierId: ids.c, deliveryId: d.id, code: '472' })]);
  assert.deepEqual(r.map(x => x.changed).sort(), [false, true]);
  const ev = await db.orderEvent.findMany({ where: { orderId: d.orderId, action: 'COURIER_PICKED_UP' } });
  assert.equal(ev.length, 1); assert.equal((ev[0]!.details as { handoverCode: string }).handoverCode, 'OK');
  const done = (await getOrderView(ids.r, d.orderId))!;
  assert.equal(done.courier?.handoverCode, null); assert.equal(done.courier?.arrival, null);
});
test('without a code the food is still handed over and the history says so', async () => {
  const d = await delivery('111'); await markCourierPickedUp({ courierId: ids.c, deliveryId: d.id });
  const old = await delivery(null); await markCourierPickedUp({ courierId: ids.c, deliveryId: old.id, code: '999' });
  const how = async (id: string) => ((await db.orderEvent.findFirstOrThrow({ where: { orderId: id, action: 'COURIER_PICKED_UP' } })).details as { handoverCode: string }).handoverCode;
  assert.equal(await how(d.orderId), 'SKIPPED'); assert.equal(await how(old.orderId), 'NONE');
  await assert.rejects(db.courierDelivery.update({ where: { id: d.id }, data: { handoverCode: '12' } }));
});
