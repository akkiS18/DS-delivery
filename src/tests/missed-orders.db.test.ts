import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import type { OrderStatus } from '@prisma/client';
import { buildApp } from '../app.js';
import { db } from '../lib/db.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { authenticate, login, setRestaurantPassword } from '../modules/restaurant-auth/service.js';
import { clockRange, missedReport, noteOfflineGap, periodStart, wasOffline } from '../modules/restaurant-operations/missed.js';

// Missed orders report. Needs a *_test database; deletes only its own rows.
const app = buildApp(new PaymentEngineV3(db, defaultOptions, () => {}));
const tag = randomUUID().slice(0, 8);
const ids = { a: '', b: '', c: '' };
const PW = `Miss-${randomUUID()}`;
const at = (min: number) => new Date(Date.now() - min * 60_000);

async function order(restaurantId: string, x: { status: OrderStatus; totalSom?: number; ageMin?: number; cancelReason?: string; rejectReason?: string; cash?: boolean; demo?: boolean; closedMin?: number }) {
  const o = await db.order.create({ data: {
    restaurantId, customerId: ids.c, addressText: 'x', totalSom: x.totalSom ?? 10_000, createdViaBot: true, status: x.status, createdAt: at(x.ageMin ?? 1), isDemo: x.demo ?? false,
    cancelReason: x.cancelReason ?? null, rejectReason: x.rejectReason ?? null,
    ...(x.cash ? { payment: { create: { method: 'CASH', status: 'EXPIRED', amountTiyin: BigInt(x.totalSom ?? 10_000) * 100n, expiresAt: at(0) } } } : {}),
  } });
  if (x.closedMin !== undefined) await db.orderEvent.create({ data: { orderId: o.id, actorTelegramId: 'test', actorType: 'SYSTEM', action: 'EXPIRED', fromStatus: 'WAITING_RESTAURANT', toStatus: x.status, createdAt: at(x.closedMin) } });
  return o;
}
before(async () => {
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  ids.a = (await db.restaurant.create({ data: { slug: `miss-a-${tag}`, name: `Miss A ${tag}` } })).id;
  ids.b = (await db.restaurant.create({ data: { slug: `miss-b-${tag}`, name: `Miss B ${tag}` } })).id;
  ids.c = (await db.customer.create({ data: { telegramUserId: String(randomInt(900000000001, 990000000000)) } })).id;
  await setRestaurantPassword({ slug: `miss-a-${tag}`, password: PW });
});
after(async () => {
  const w = { restaurantId: { in: [ids.a, ids.b] } };
  await db.orderEvent.deleteMany({ where: { order: w } });
  await db.payment.deleteMany({ where: { order: w } });
  await db.order.deleteMany({ where: w });
  await db.restaurant.deleteMany({ where: { id: { in: [ids.a, ids.b] } } });
  await db.customer.deleteMany({ where: { id: ids.c } });
  await app.close(); await db.$disconnect();
});

test('period start: local midnight in Tashkent, not UTC', () => {
  const now = new Date('2026-12-22T20:30:15.500Z'); // 23 December 01:30 there
  assert.equal(periodStart('TODAY', now, 'Asia/Tashkent').toISOString(), '2026-12-22T19:00:00.000Z');
  assert.equal(periodStart('WEEK', now, 'Asia/Tashkent').toISOString(), '2026-12-16T19:00:00.000Z');
  assert.equal(periodStart('MONTH', now, 'Asia/Tashkent').toISOString(), '2026-11-30T19:00:00.000Z');
});
test('offline only when the silence covers at least half of the wait; the clock range is named only when narrow', () => {
  const o = { from: at(20), to: at(10) };
  assert.equal(wasOffline(o, [{ fromAt: at(60), toAt: at(15) }]), true);
  assert.equal(wasOffline(o, [{ fromAt: at(60), toAt: at(16) }]), false);
  assert.equal(wasOffline(o, []), false);
  assert.deepEqual(clockRange([new Date('2026-12-21T08:12:00Z'), new Date('2026-12-21T08:40:00Z')], 'Asia/Tashkent'), { from: '13:00', to: '14:00' });
  assert.equal(clockRange([new Date('2026-12-21T05:00:00Z'), new Date('2026-12-21T12:00:00Z')], 'Asia/Tashkent'), null);
});
test('counts only what the restaurant lost by itself, with the reason, and never another restaurant', async () => {
  await order(ids.a, { status: 'RESTAURANT_EXPIRED', totalSom: 92_000, ageMin: 3, closedMin: 1 });
  await order(ids.a, { status: 'PAYMENT_EXPIRED', totalSom: 64_000, ageMin: 3, cash: true, closedMin: 1 });
  await order(ids.a, { status: 'CANCELLED', cancelReason: 'RESTAURANT_OUT_OF_STOCK', totalSom: 58_000 });
  await order(ids.a, { status: 'RESTAURANT_REJECTED', rejectReason: 'UNAVAILABLE', totalSom: 1_000 });
  await order(ids.a, { status: 'COMPLETED' }); await order(ids.a, { status: 'PREPARING' });
  // None of these is the restaurant's fault.
  await order(ids.a, { status: 'PAYMENT_EXPIRED' }); await order(ids.a, { status: 'CUSTOMER_CANCELLED' });
  await order(ids.a, { status: 'CANCELLED', cancelReason: 'CUSTOMER_UNPAID' }); await order(ids.a, { status: 'RESTAURANT_EXPIRED', demo: true });
  await order(ids.a, { status: 'RESTAURANT_EXPIRED', ageMin: 40 * 1440 });
  await order(ids.b, { status: 'RESTAURANT_EXPIRED', totalSom: 777_000 });
  const r = await missedReport(ids.a, 'WEEK');
  assert.equal(r.lostSom, 215_000); assert.equal(r.lostCount, 4); assert.equal(r.acceptedCount, 2);
  assert.deepEqual(Object.fromEntries(r.reasons.map(x => [x.reason, x.count])), { NO_ANSWER: 2, OUT_OF_STOCK: 2 });
  assert.equal(r.offline, null);
  await db.restaurantOfflineGap.create({ data: { restaurantId: ids.a, fromAt: at(30), toAt: at(1) } });
  assert.equal((await missedReport(ids.a, 'WEEK')).offline?.count, 2);
});
test('a silence is written once when a phone speaks again; a second phone that stayed on means no silence', async () => {
  const t1 = await login({ slug: `miss-a-${tag}`, password: PW, ip: `10.79.1.${randomInt(1, 250)}` } ) as unknown as { token: string };
  const t2 = await login({ slug: `miss-a-${tag}`, password: PW, ip: `10.79.2.${randomInt(1, 250)}` } ) as unknown as { token: string };
  await db.restaurantOfflineGap.deleteMany({ where: { restaurantId: ids.a } });
  const sessions = await db.restaurantSession.findMany({ where: { restaurantId: ids.a } });
  assert.equal(sessions.length, 2);
  await db.restaurantSession.update({ where: { id: sessions[0].id }, data: { lastSeenAt: at(30) } });
  await noteOfflineGap(ids.a, new Date());
  assert.equal(await db.restaurantOfflineGap.count({ where: { restaurantId: ids.a } }), 0);
  await db.restaurantSession.updateMany({ where: { restaurantId: ids.a }, data: { lastSeenAt: at(30) } });
  const now = new Date();
  const r = await Promise.all([authenticate(t1.token, now), authenticate(t2.token, now)]);
  assert.ok(r.every(x => x.ok));
  assert.equal(await db.restaurantOfflineGap.count({ where: { restaurantId: ids.a } }), 1);
  const ok = await app.inject({ url: '/api/v1/restaurant/missed-orders?period=TODAY', headers: { authorization: `Bearer ${t1.token}` } });
  assert.equal(ok.statusCode, 200);
  assert.equal((await app.inject({ url: '/api/v1/restaurant/missed-orders?period=YEAR', headers: { authorization: `Bearer ${t1.token}` } })).statusCode, 400);
  assert.equal((await app.inject({ url: '/api/v1/restaurant/missed-orders' })).statusCode, 401);
});
