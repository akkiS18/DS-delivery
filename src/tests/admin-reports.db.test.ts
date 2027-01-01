import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../app.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { hashToken } from '../modules/admin-auth/service.js';
import { tashkentDayStart } from '../modules/admin-today/service.js';
import { tashkentTodayKey } from '../modules/admin-reports/query.js';

// DS Admin Stage B DB checks: /reports, /reports/export.csv, /orders filters, /payouts date range.
// Requires a *_test database; cleans up only the rows created by this test.
const db = new PrismaClient();
const app = buildApp(new PaymentEngineV3(db, defaultOptions, () => {}));
const tag = randomUUID().slice(0, 8);
const adminId = `9${randomInt(100_000_000, 999_999_999)}${randomInt(100, 999)}`;
const token = randomBytes(32).toString('base64url');
const auth = { authorization: `Bearer ${token}` };
const saved = { ...process.env };
const ids = { restaurants: [] as string[], customers: [] as string[], orders: [] as string[] };

before(async () => {
  await db.$connect();
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  process.env.ADMIN_APP_ENABLED = 'true';
  process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = adminId;
  delete process.env.SUPPORT_ADMIN_2_TELEGRAM_ID;

  await db.adminSession.create({
    data: { tokenHash: hashToken(token), telegramUserId: adminId, expiresAt: new Date(Date.now() + 3_600_000) },
  });
  const r1 = await db.restaurant.create({ data: { slug: `rep-a-${tag}`, name: `Rep A ${tag}` } });
  const r2 = await db.restaurant.create({ data: { slug: `rep-b-${tag}`, name: `Rep B ${tag}` } });
  ids.restaurants.push(r1.id, r2.id);

  const c1 = await db.customer.create({ data: { displayName: `rep-c1-${tag}` } });
  const c2 = await db.customer.create({ data: { displayName: `rep-c2-${tag}` } });
  ids.customers.push(c1.id, c2.id);
});

after(async () => {
  await db.payment.deleteMany({ where: { orderId: { in: ids.orders } } });
  await db.order.deleteMany({ where: { id: { in: ids.orders } } });
  await db.restaurant.deleteMany({ where: { id: { in: ids.restaurants } } });
  await db.customer.deleteMany({ where: { id: { in: ids.customers } } });
  await db.adminSession.deleteMany({ where: { telegramUserId: adminId } });
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
  await app.close();
  await db.$disconnect();
});

test('reports and csv routes enforce admin auth and feature switch', async () => {
  assert.equal((await app.inject({ method: 'GET', url: '/api/v1/admin/reports' })).statusCode, 401);
  assert.equal((await app.inject({ method: 'GET', url: '/api/v1/admin/reports/export.csv' })).statusCode, 401);
  process.env.ADMIN_APP_ENABLED = 'false';
  try {
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/admin/reports', headers: auth })).statusCode, 404);
  } finally {
    process.env.ADMIN_APP_ENABLED = 'true';
  }
});

test('reports aggregate, filter by restaurant, compare to previous day, and export BOM CSV', async () => {
  const todayStart = tashkentDayStart(new Date());
  const yesterdayStart = new Date(todayStart.getTime() - 86_400_000);
  const todayKey = tashkentTodayKey(new Date());
  const yesterdayKey = tashkentTodayKey(yesterdayStart);

  const mkOrder = async (opts: {
    restaurantId: string;
    customerId: string;
    status: string;
    totalSom: number;
    method: 'CARD' | 'CASH';
    deliveryMode: string;
    createdAt: Date;
    extra?: Record<string, unknown>;
  }) => {
    const o = await db.order.create({
      data: {
        restaurantId: opts.restaurantId,
        customerId: opts.customerId,
        addressText: `addr-${tag}`,
        totalSom: opts.totalSom,
        status: opts.status,
        deliveryMode: opts.deliveryMode,
        ...(opts.deliveryMode === 'PICKUP' ? { deliveryPreference: 'PICKUP' } : {}),
        createdViaBot: true,
        createdAt: opts.createdAt,
        items: { create: [{ name: `Dish-${tag}`, unitSom: opts.totalSom, quantity: 1, subtotalSom: opts.totalSom }] },
        ...opts.extra,
      } as never,
    });
    ids.orders.push(o.id);
    await db.payment.create({
      data: {
        orderId: o.id,
        restaurantId: opts.restaurantId,
        amountTiyin: BigInt(opts.totalSom) * 100n,
        method: opts.method,
        status: opts.method === 'CASH' ? 'CASH_ACCEPTED' : 'CONFIRMED_MANUAL',
        isTest: true,
      },
    });
    return o;
  };

  const todayR1 = await mkOrder({
    restaurantId: ids.restaurants[0]!,
    customerId: ids.customers[0]!,
    status: 'COMPLETED',
    totalSom: 50_000,
    method: 'CARD',
    deliveryMode: 'TAXI',
    createdAt: new Date(todayStart.getTime() + 60 * 60_000),
    extra: { serviceFeeSom: 3_000, baseTotalSom: 47_000, feeRuleCode: 'TEST', rating: { create: { restaurantId: ids.restaurants[0]!, customerId: ids.customers[0]!, stars: 4 } } },
  });
  await mkOrder({
    restaurantId: ids.restaurants[1]!,
    customerId: ids.customers[1]!,
    status: 'COMPLETED',
    totalSom: 30_000,
    method: 'CASH',
    deliveryMode: 'PICKUP',
    createdAt: new Date(todayStart.getTime() + 90 * 60_000),
  });
  // Demo and test orders must be ignored
  await mkOrder({
    restaurantId: ids.restaurants[0]!,
    customerId: ids.customers[0]!,
    status: 'COMPLETED',
    totalSom: 99_000,
    method: 'CARD',
    deliveryMode: 'TAXI',
    createdAt: new Date(todayStart.getTime() + 120 * 60_000),
    extra: { isDemo: true },
  });
  await mkOrder({
    restaurantId: ids.restaurants[0]!,
    customerId: ids.customers[0]!,
    status: 'COMPLETED',
    totalSom: 88_000,
    method: 'CARD',
    deliveryMode: 'TAXI',
    createdAt: new Date(yesterdayStart.getTime() + 60 * 60_000),
  });

  // Filtered by restaurant 0 for today
  const rRes = await app.inject({
    method: 'GET',
    url: `/api/v1/admin/reports?from=${todayKey}&to=${todayKey}&restaurantId=${ids.restaurants[0]}`,
    headers: auth,
  });
  assert.equal(rRes.statusCode, 200);
  const report = rRes.json();
  assert.equal(report.summary.total, 1);
  assert.equal(report.summary.delivered, 1);
  assert.equal(report.summary.revenueSom, 50_000);
  assert.equal(report.summary.dsShareSom, 3_000);
  assert.equal(report.compare.prevDelivered, 1);
  assert.equal(report.compare.prevRevenueSom, 88_000);
  assert.equal(report.compare.prevCancelled, 0);
  assert.deepEqual([report.restaurants[0].avgStars, report.restaurants[0].ratings], [4, 1]);

  // CSV export
  const csvRes = await app.inject({
    method: 'GET',
    url: `/api/v1/admin/reports/export.csv?from=${todayKey}&to=${todayKey}&restaurantId=${ids.restaurants[0]}`,
    headers: auth,
  });
  assert.equal(csvRes.statusCode, 200);
  assert.match(String(csvRes.headers['content-type']), /text\/csv/);
  assert.ok(csvRes.body.startsWith('\uFEFF'));
  assert.ok(csvRes.body.includes(`#${todayR1.code}`));

  // Extended /orders filters
  const ordRes = await app.inject({
    method: 'GET',
    url: `/api/v1/admin/orders?from=${todayKey}&to=${todayKey}&restaurantId=${ids.restaurants[0]}&payment=CARD&delivery=TAXI`,
    headers: auth,
  });
  assert.equal(ordRes.statusCode, 200);
  const ordJson = ordRes.json();
  assert.equal(ordJson.from, todayKey);
  assert.equal(ordJson.to, todayKey);
  assert.deepEqual(ordJson.list.map((x: { code: string }) => x.code), [todayR1.code]);

  // Extended /payouts range
  const payRes = await app.inject({
    method: 'GET',
    url: `/api/v1/admin/payouts?from=${yesterdayKey}&to=${todayKey}`,
    headers: auth,
  });
  assert.equal(payRes.statusCode, 200);
  assert.equal(payRes.json().days.length, 2);
});
