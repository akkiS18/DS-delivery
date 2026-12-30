import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { db } from '../lib/db.js';
import { arrivalOf, courierArrival } from '../modules/courier/arrival.js';
import { _resetLiveLocations, recordLiveLocation } from '../modules/courier/live-location.js';
import { acceptCourierOffer, getCourierState, markCourierPickedUp } from '../modules/courier/runtime.js';
import { roadGraph } from '../modules/orders/walking-map.js';
import { getOrderView } from '../modules/restaurant-orders/service.js';

// Courier arrival; the restaurant's hand-over code is gone (owner 2026-12-30). Needs a *_test database; deletes only its own rows.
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
});
test('an old or missing place gives no promise', async () => {
  _resetLiveLocations();
  const base = { courierId: ids.c, transport: 'MOTO', assignedLat: near.lat, assignedLng: near.lng, restaurant: shop };
  assert.equal(await courierArrival({ ...base, last: null }), null);
  assert.equal(await courierArrival({ ...base, last: { ...near, at: new Date(Date.now() - 10 * 60_000) } }), null);
  const a = await courierArrival({ ...base, last: { ...near, at: new Date() } });
  assert.ok(a && a.meters > 500 && a.minutes >= 1); assert.equal(a.progress, 0);
});
test('nobody is asked for a code and nobody sees one, even on a delivery that still has one from before', async () => {
  const d = await delivery('472');
  recordLiveLocation(ids.c, near);
  const v = (await getOrderView(ids.r, d.orderId))!;
  assert.equal(v.courier?.handoverCode, null); assert.ok(v.courier?.arrival && v.courier.arrival.meters > 500);
  const mine = (await getCourierState(ids.c)).activeDeliveries.find(x => x.id === d.id)!;
  assert.equal(mine.handoverCodeNeeded, false);
  await assert.rejects(markCourierPickedUp({ courierId: ids.other, deliveryId: d.id }), /KURYER_RUXSAT_YOQ/);
  const r = await Promise.all([markCourierPickedUp({ courierId: ids.c, deliveryId: d.id }), markCourierPickedUp({ courierId: ids.c, deliveryId: d.id })]);
  assert.deepEqual(r.map(x => x.changed).sort(), [false, true]);
  assert.equal(await db.orderEvent.count({ where: { orderId: d.orderId, action: 'COURIER_PICKED_UP' } }), 1);
  const done = (await getOrderView(ids.r, d.orderId))!;
  assert.equal(done.courier?.handoverCode, null); assert.equal(done.courier?.arrival, null);
});
test('a new assignment gets no code', async () => {
  const d = await delivery('111');
  await db.courierDelivery.updateMany({ where: { courierId: ids.c, id: { not: d.id }, status: 'PICKED_UP' }, data: { status: 'DELIVERED' } });
  await db.courierDelivery.update({ where: { id: d.id }, data: { status: 'OFFERED', courierId: null } });
  const offer = await db.courierOffer.create({ data: { deliveryId: d.id, courierId: ids.c, attemptNo: 1, expiresAt: new Date(Date.now() + 40_000) } });
  await acceptCourierOffer({ courierId: ids.c, offerId: offer.id });
  const row = await db.courierDelivery.findUniqueOrThrow({ where: { id: d.id } });
  assert.deepEqual([row.status, row.handoverCode], ['ASSIGNED', null]);
});
