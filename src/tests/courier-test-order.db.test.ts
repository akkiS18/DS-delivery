import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../app.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { hashToken } from '../modules/admin-auth/service.js';
import { setAdminMessenger } from '../modules/admin-auth/messenger.js';
import { createCourier, listAdminCourierDeliveries } from '../modules/courier/admin.js';
import { runCourierDispatchCycle } from '../modules/courier/dispatch.js';
import { loadBalancesForCouriers } from '../modules/courier/ledger.js';
import { acceptCourierOffer, completeCourierDelivery, markCourierPickedUp, setCourierDuty } from '../modules/courier/runtime.js';
import { loadCourierSettings, setCourierSettings } from '../modules/courier/settings.js';
import { createCourierTestOrder } from '../modules/courier/test-order.js';
import { listOrders } from '../modules/restaurant-orders/service.js';
import { stagingAutoLoginEnabled } from '../modules/admin-auth/service.js';

const ADMIN = String(randomInt(500000000001, 600000000000));
const savedAdmin = process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
const savedAdminApp = process.env.ADMIN_APP_ENABLED;
const savedNodeEnv = process.env.NODE_ENV;
const savedPayMode = process.env.BOT_PAYMENT_MODE;
const savedCourierApp = process.env.COURIER_APP_ENABLED;
const savedAutoLogin = process.env.STAGING_ADMIN_AUTO_LOGIN;
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
process.env.NODE_ENV = 'staging';
process.env.BOT_PAYMENT_MODE = 'MOCK';

const db = new PrismaClient();
const nonce = randomUUID().slice(0, 8);
const phone = () => `+99893${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;
const adminToken = randomBytes(32).toString('base64url');

const courierIds: string[] = [];
const orderIds: string[] = [];
const customerIds: string[] = [];
const restaurantIds: string[] = [];

before(async () => {
  await db.$connect();
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  await db.adminSession.create({ data: { tokenHash: hashToken(adminToken), telegramUserId: ADMIN, expiresAt: new Date(Date.now() + 3_600_000) } });
  setAdminMessenger(async () => undefined);
});

after(async () => {
  setAdminMessenger(null);
  if (savedAdmin === undefined) delete process.env.SUPPORT_ADMIN_1_TELEGRAM_ID; else process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = savedAdmin;
  if (savedAdminApp === undefined) delete process.env.ADMIN_APP_ENABLED; else process.env.ADMIN_APP_ENABLED = savedAdminApp;
  if (savedNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = savedNodeEnv;
  if (savedPayMode === undefined) delete process.env.BOT_PAYMENT_MODE; else process.env.BOT_PAYMENT_MODE = savedPayMode;
  if (savedCourierApp === undefined) delete process.env.COURIER_APP_ENABLED; else process.env.COURIER_APP_ENABLED = savedCourierApp;
  if (savedAutoLogin === undefined) delete process.env.STAGING_ADMIN_AUTO_LOGIN; else process.env.STAGING_ADMIN_AUTO_LOGIN = savedAutoLogin;

  await db.adminSession.deleteMany({ where: { telegramUserId: ADMIN } });
  if (orderIds.length || courierIds.length) {
    await db.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL ds.ledger_cleanup = 'on'`;
      await tx.courierLedgerEntry.deleteMany({
        where: {
          OR: [
            ...(courierIds.length ? [{ courierId: { in: courierIds } }] : []),
            ...(orderIds.length ? [{ orderId: { in: orderIds } }] : []),
          ],
        },
      });
    });
  }
  if (orderIds.length) {
    const deliveries = await db.courierDelivery.findMany({ where: { orderId: { in: orderIds } }, select: { id: true } });
    const dIds = deliveries.map(d => d.id);
    if (dIds.length) await db.courierOffer.deleteMany({ where: { deliveryId: { in: dIds } } });
    await db.courierDelivery.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.orderEvent.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  if (customerIds.length) await db.customer.deleteMany({ where: { id: { in: customerIds } } });
  if (courierIds.length) {
    await db.courierSession.deleteMany({ where: { courierId: { in: courierIds } } });
    await db.courier.deleteMany({ where: { id: { in: courierIds } } });
  }
  if (restaurantIds.length) await db.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
  await db.$disconnect();
});

test('staging courier test-order generator blocks production/REAL and runs end-to-end on CARD + CASH', async () => {
  await assert.rejects(
    createCourierTestOrder({ adminId: ADMIN, paymentMethod: 'CARD', env: { NODE_ENV: 'production', BOT_PAYMENT_MODE: 'REAL' } }),
    /PRODDA_MUMKIN_EMAS/,
  );
  await assert.rejects(
    createCourierTestOrder({ adminId: ADMIN, paymentMethod: 'CARD', env: { NODE_ENV: 'staging', BOT_PAYMENT_MODE: 'REAL' } }),
    /PRODDA_MUMKIN_EMAS/,
  );

  const r = await db.restaurant.create({
    data: {
      slug: `test-rest-${nonce}`,
      name: `Test Oshxona ${nonce}`,
      isActive: true,
      pickupLat: 40.0304,
      pickupLng: 65.6672,
    },
  });
  restaurantIds.push(r.id);

  const c = await createCourier({ adminId: ADMIN, name: `Sinov Kuryer ${nonce}`, phone: phone(), transport: 'MOTO' });
  courierIds.push(c.id);
  const now = new Date();
  await setCourierDuty({ courierId: c.id, online: true, lat: 40.0305, lng: 65.6673, now });

  process.env.ADMIN_APP_ENABLED = 'true';
  const app = buildApp(new PaymentEngineV3(db, defaultOptions, () => {}));
  await app.ready();

  try {
    // 1. CARD test order via HTTP route: offered automatically to online courier, completed through courier runtime
    const resCard = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/courier-test-orders',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { paymentMethod: 'CARD', restaurantId: r.id, totalSom: 50_000, deliveryFeeSom: 12_000 },
    });
    assert.equal(resCard.statusCode, 201, resCard.body);
    const cardBody = resCard.json();
    orderIds.push(cardBody.orderId);
    assert.equal(cardBody.deliveryStatus, 'OFFERED');
    assert.equal(cardBody.offeredToName, c.name);
    assert.equal(cardBody.deliveryFeeSom, 12_000);

    const ord = await db.order.findUniqueOrThrow({ where: { id: cardBody.orderId }, select: { customerId: true } });
    customerIds.push(ord.customerId);

    const offer = await db.courierOffer.findFirstOrThrow({
      where: { deliveryId: cardBody.deliveryId, courierId: c.id, status: 'PENDING' },
    });
    await acceptCourierOffer({ courierId: c.id, offerId: offer.id, now });
    await markCourierPickedUp({ courierId: c.id, deliveryId: cardBody.deliveryId, lat: 40.0304, lng: 65.6672, now });
    const done = await completeCourierDelivery({ courierId: c.id, deliveryId: cardBody.deliveryId, lat: 40.0332, lng: 65.67, now });
    assert.equal(done.changed, true);

    const rowsAfterCard = await listAdminCourierDeliveries(ADMIN, now);
    const cardRow = rowsAfterCard.find(row => row.id === cardBody.deliveryId);
    assert.ok(cardRow);
    assert.equal(cardRow.paymentMethod, 'CARD');
    assert.equal(cardRow.foodTotalSom, 50_000);
    assert.equal(cardRow.isTest, true);
    assert.equal(cardRow.status, 'DELIVERED');

    // 2. CASH test order with explicit courier selection -> sends a 40s PENDING offer first (not auto-assigned)
    const resCash = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/courier-test-orders',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { paymentMethod: 'CASH', restaurantId: r.id, totalSom: 35_000, deliveryFeeSom: 8_000, courierId: c.id },
    });
    assert.equal(resCash.statusCode, 201, resCash.body);
    const cashBody = resCash.json();
    orderIds.push(cashBody.orderId);
    assert.equal(cashBody.deliveryStatus, 'OFFERED');
    assert.equal(cashBody.offeredToName, c.name);
    const cashOffer = await db.courierOffer.findFirstOrThrow({
      where: { deliveryId: cashBody.deliveryId, courierId: c.id, status: 'PENDING' },
    });
    await acceptCourierOffer({ courierId: c.id, offerId: cashOffer.id, now });

    const resList = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/courier-deliveries',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resList.statusCode, 200);
    const listJson = resList.json();
    assert.equal(listJson.testOrdersEnabled, true);
    const cashRow = listJson.deliveries.find((d: { id: string }) => d.id === cashBody.deliveryId);
    assert.ok(cashRow);
    assert.equal(cashRow.paymentMethod, 'CASH');
    assert.equal(cashRow.foodTotalSom, 35_000);

    // 3. Staging admin auto-login: strictly disabled in production or REAL mode or when flag unset
    assert.equal(stagingAutoLoginEnabled({ NODE_ENV: 'production', BOT_PAYMENT_MODE: 'MOCK', STAGING_ADMIN_AUTO_LOGIN: 'true' }), false);
    assert.equal(stagingAutoLoginEnabled({ NODE_ENV: 'staging', BOT_PAYMENT_MODE: 'REAL', STAGING_ADMIN_AUTO_LOGIN: 'true' }), false);
    assert.equal(stagingAutoLoginEnabled({ NODE_ENV: 'staging', BOT_PAYMENT_MODE: 'MOCK' }), false);

    delete process.env.STAGING_ADMIN_AUTO_LOGIN;
    const offRes = await app.inject({ method: 'POST', url: '/api/v1/admin/auth/staging-enter', payload: {} });
    assert.equal(offRes.statusCode, 404);

    process.env.STAGING_ADMIN_AUTO_LOGIN = 'true';
    const enterRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/staging-enter',
      payload: { deviceName: 'Pixel Test' },
    });
    assert.equal(enterRes.statusCode, 200, enterRes.body);
    const enterJson = enterRes.json();
    assert.equal(enterJson.admin.telegramUserId, ADMIN);
    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/auth/me',
      headers: { authorization: `Bearer ${enterJson.accessToken}` },
    });
    assert.equal(meRes.statusCode, 200);
  } finally {
    await app.close();
  }
});

test('production/REAL with COURIER_APP_ENABLED=true allows admin test order even when modeEnabled=false, isolated from money/taxi/kitchen', async () => {
  const prevSettings = await loadCourierSettings();
  const prevNodeEnv = process.env.NODE_ENV;
  const prevPayMode = process.env.BOT_PAYMENT_MODE;
  const prevCourierApp = process.env.COURIER_APP_ENABLED;

  const r = await db.restaurant.create({
    data: {
      slug: `prod-test-rest-${nonce}`,
      name: `Prod Test Oshxona ${nonce}`,
      isActive: true,
      pickupLat: 40.0304,
      pickupLng: 65.6672,
    },
  });
  restaurantIds.push(r.id);

  const c = await createCourier({ adminId: ADMIN, name: `Prod Sinov Kuryer ${nonce}`, phone: phone(), transport: 'MOTO' });
  courierIds.push(c.id);
  const now = new Date();
  await setCourierDuty({ courierId: c.id, online: true, lat: 40.0305, lng: 65.6673, now });

  process.env.ADMIN_APP_ENABLED = 'true';
  process.env.NODE_ENV = 'production';
  process.env.BOT_PAYMENT_MODE = 'REAL';
  process.env.COURIER_APP_ENABLED = 'true';

  const app = buildApp(new PaymentEngineV3(db, defaultOptions, () => {}));
  await app.ready();

  try {
    await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: false, taxiBackup: true } });

    const couriersRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/couriers',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(couriersRes.statusCode, 200);
    assert.equal(couriersRes.json().testOrdersEnabled, true);

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/courier-test-orders',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { paymentMethod: 'CARD', restaurantId: r.id, totalSom: 60_000, deliveryFeeSom: 10_000 },
    });
    assert.equal(createRes.statusCode, 201, createRes.body);
    const body = createRes.json();
    orderIds.push(body.orderId);
    assert.equal(body.deliveryStatus, 'OFFERED');

    const ord = await db.order.findUniqueOrThrow({ where: { id: body.orderId }, select: { customerId: true } });
    customerIds.push(ord.customerId);

    // Restaurant kitchen list must NOT show admin test orders on production
    const kitchen = await listOrders(r.id, { filter: 'all', limit: 20 });
    assert.equal(kitchen.orders.some(o => o.id === body.orderId), false);

    // Complete delivery -> 0 ledger entries, 0 commission entries, 0 earnedTodaySom
    const offer = await db.courierOffer.findFirstOrThrow({
      where: { deliveryId: body.deliveryId, courierId: c.id, status: 'PENDING' },
    });
    await acceptCourierOffer({ courierId: c.id, offerId: offer.id, now });
    await markCourierPickedUp({ courierId: c.id, deliveryId: body.deliveryId, lat: 40.0304, lng: 65.6672, now });
    const done = await completeCourierDelivery({ courierId: c.id, deliveryId: body.deliveryId, lat: 40.0332, lng: 65.67, now });
    assert.equal(done.changed, true);

    assert.equal(await db.courierLedgerEntry.count({ where: { deliveryId: body.deliveryId } }), 0);
    assert.equal(await db.commissionEntry.count({ where: { orderId: body.orderId } }), 0);

    const bals = await loadBalancesForCouriers(db, [{ id: c.id, cashLimitSom: 300_000 }], now);
    const bal = bals.get(c.id)!;
    assert.equal(bal.earnedTodaySom, 0);
    assert.equal(bal.netPayoutDueSom, 0);

    // Unaccepted test order with no online courier and taxiBackup=true must NOT fall back to taxi
    await setCourierDuty({ courierId: c.id, online: false, now });
    const unaccepted = await createCourierTestOrder({
      adminId: ADMIN,
      paymentMethod: 'CARD',
      restaurantId: r.id,
      totalSom: 40_000,
      deliveryFeeSom: 10_000,
      now,
    });
    orderIds.push(unaccepted.orderId);
    await runCourierDispatchCycle(now, { onlyOrderId: unaccepted.orderId });
    const d2 = await db.courierDelivery.findUniqueOrThrow({ where: { id: unaccepted.deliveryId } });
    assert.notEqual(d2.status, 'FALLBACK_TAXI');
  } finally {
    await app.close();
    await setCourierSettings({
      adminId: ADMIN,
      patch: { modeEnabled: prevSettings.modeEnabled, taxiBackup: prevSettings.taxiBackup },
    }).catch(() => undefined);
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevNodeEnv;
    if (prevPayMode === undefined) delete process.env.BOT_PAYMENT_MODE; else process.env.BOT_PAYMENT_MODE = prevPayMode;
    if (prevCourierApp === undefined) delete process.env.COURIER_APP_ENABLED; else process.env.COURIER_APP_ENABLED = prevCourierApp;
  }
});
