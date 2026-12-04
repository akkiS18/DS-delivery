import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../app.js';
import { hashToken } from '../modules/admin-auth/service.js';
import { setAdminMessenger } from '../modules/admin-auth/messenger.js';
import {
  adminAssignCourier,
  createCourier,
  createZone,
  listAdminCourierDeliveries,
  setRestaurantPoint,
  setZonePrices,
} from '../modules/courier/admin.js';
import { checkCourierCheckoutAvailability, runCourierDispatchCycle } from '../modules/courier/dispatch.js';
import { acceptCourierOffer, declineCourierOffer, markCourierPickedUp, setCourierDuty } from '../modules/courier/runtime.js';
import { setCourierSettings } from '../modules/courier/settings.js';
import { placeOrder } from '../modules/orders/service.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { takeStaffAction } from '../modules/restaurant/service.js';
import { listRequests } from '../modules/taxi-app/service.js';

// DS Kuryer K3 DB tests: nearest-courier 40s chain, decline, 2-order batching, concurrency safety,
// re-offer loop + 10-min escalation, taxiBackup fallback ("yo'l haqini DS to'laydi"), admin assign/reassign,
// offerAt (ACCEPTED vs READY) + WALK_OK declined, and checkout gate (HOZIR_KURYER_YOQ).
const ADMIN = String(randomInt(500000000001, 600000000000));
const savedAdmin = process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
const savedAdminApp = process.env.ADMIN_APP_ENABLED;

const db = new PrismaClient();
const nonce = randomUUID().slice(0, 8);
const phone = () => `+99893${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;
const adminToken = randomBytes(32).toString('base64url');

const SETTING_KEYS = [
  'courier_mode_enabled',
  'courier_taxi_backup',
  'courier_share_percent',
  'courier_offer_at',
  'courier_default_cash_limit_som',
];
let savedSettings: Array<{ key: string; value: string }> = [];

const courierIds: string[] = [];
const orderIds: string[] = [];
const customerIds: string[] = [];
const restaurantIds: string[] = [];
const zoneIds: string[] = [];
const incomingTxIds: string[] = [];
let taxiCompanyId = '';
const sent: string[] = [];

const BASE_LAT = 25 + randomInt(0, 30_000) / 1000;
const BASE_LNG = 95 + randomInt(0, 30_000) / 1000;
const r6 = (n: number): number => Number(n.toFixed(6));
const sq = (dLat: number, dLng: number, size = 0.02): Array<[number, number]> => {
  const la = r6(BASE_LAT + dLat), ln = r6(BASE_LNG + dLng);
  return [[la, ln], [la, r6(ln + size)], [r6(la + size), r6(ln + size)], [r6(la + size), ln]];
};

const REST_LAT = r6(BASE_LAT + 0.005);
const REST_LNG = r6(BASE_LNG + 0.005);
const CUST_LAT = r6(BASE_LAT + 0.012);
const CUST_LNG = r6(BASE_LNG + 0.012);

before(async () => {
  await db.$connect();
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  savedSettings = await db.platformSetting.findMany({ where: { key: { in: SETTING_KEYS } }, select: { key: true, value: true } });
  await db.adminSession.create({ data: { tokenHash: hashToken(adminToken), telegramUserId: ADMIN, expiresAt: new Date(Date.now() + 3_600_000) } });
  setAdminMessenger(async (_to, text) => {
    sent.push(text);
  });
  const tc = await db.taxiCompany.create({ data: { name: `K3 Taxi ${nonce}`, isActive: true } });
  taxiCompanyId = tc.id;
});

after(async () => {
  setAdminMessenger(null);
  if (savedAdmin === undefined) delete process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
  else process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = savedAdmin;
  if (savedAdminApp === undefined) delete process.env.ADMIN_APP_ENABLED;
  else process.env.ADMIN_APP_ENABLED = savedAdminApp;

  await db.adminSession.deleteMany({ where: { telegramUserId: ADMIN } });
  await db.platformSetting.deleteMany({ where: { key: { in: SETTING_KEYS } } });
  for (const s of savedSettings) await db.platformSetting.create({ data: s });

  if (orderIds.length) {
    await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('ds.ledger_cleanup', 'on', true)`;
      await tx.courierLedgerEntry.deleteMany({ where: { OR: [{ orderId: { in: orderIds } }, ...(courierIds.length ? [{ courierId: { in: courierIds } }] : [])] } });
      await tx.commissionEvent.deleteMany({ where: { entry: { orderId: { in: orderIds } } } });
      await tx.commissionEntry.deleteMany({ where: { orderId: { in: orderIds } } });
    });
    await db.taxiDispatch.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.courierOffer.deleteMany({ where: { delivery: { orderId: { in: orderIds } } } });
    await db.courierDelivery.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.paymentEvent.deleteMany({ where: { payment: { orderId: { in: orderIds } } } });
    await db.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.orderEvent.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  if (incomingTxIds.length) await db.incomingTransaction.deleteMany({ where: { id: { in: incomingTxIds } } });
  if (customerIds.length) await db.customer.deleteMany({ where: { id: { in: customerIds } } });
  if (courierIds.length) {
    await db.courierOffer.deleteMany({ where: { courierId: { in: courierIds } } });
    await db.courierDelivery.deleteMany({ where: { courierId: { in: courierIds } } });
    await db.courier.deleteMany({ where: { id: { in: courierIds } } });
  }
  if (restaurantIds.length) {
    await db.product.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
    await db.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
  }
  if (zoneIds.length) await db.deliveryZone.deleteMany({ where: { id: { in: zoneIds } } });
  if (taxiCompanyId) await db.taxiCompany.delete({ where: { id: taxiCompanyId } });
  await db.$disconnect();
});

async function resetCouriersOffline() {
  if (courierIds.length) {
    await db.courier.updateMany({ where: { id: { in: courierIds } }, data: { isOnline: false, onlineSince: null } });
  }
}

async function makeCourier(lat: number, lng: number, now = new Date()) {
  const c = await createCourier({ adminId: ADMIN, name: `K3 ${nonce}`, phone: phone(), transport: 'MOTO' });
  courierIds.push(c.id);
  await setCourierDuty({ courierId: c.id, online: true, lat, lng, now });
  return c;
}

async function makeRestaurant(tag: string) {
  const r = await db.restaurant.create({
    data: {
      slug: `k3-${tag}-${nonce}-${randomInt(100, 999)}`,
      name: `K3 Rest ${tag} ${nonce}`,
      pickupAddress: 'Navoiy 5',
      pickupPhone: '+998901234567',
      pickupLat: REST_LAT,
      pickupLng: REST_LNG,
    },
  });
  restaurantIds.push(r.id);
  return r;
}

async function makeCustomer() {
  const c = await db.customer.create({ data: { displayName: `K3 Cust ${nonce}`, phone: phone() } });
  customerIds.push(c.id);
  return c;
}

async function makeSearchingOrder(opts: {
  restaurantId: string;
  customerId: string;
  cash?: boolean;
  status?: 'PREPARING' | 'READY';
  deliveryMode?: 'COURIER' | 'TAXI';
  deliveryPreference?: 'COURIER' | 'WALK_OK' | 'TAXI';
  withDelivery?: boolean;
  feeSom?: number;
}) {
  const totalSom = 40_000;
  const feeSom = opts.feeSom ?? 10_000;
  const shareSom = 2_000;
  const isCash = opts.cash ?? false;
  let matchedTransactionId: string | undefined;
  if (!isCash) {
    const tx = await db.incomingTransaction.create({
      data: { sourceId: `k3-${randomUUID()}`, source: 'test', cardLast4: '0000', amountTiyin: BigInt(totalSom * 100), occurredAt: new Date() },
    });
    incomingTxIds.push(tx.id);
    matchedTransactionId = tx.id;
  }
  const order = await db.order.create({
    data: {
      restaurantId: opts.restaurantId,
      customerId: opts.customerId,
      taxiCompanyId,
      phoneSnapshot: '+998907771122',
      addressText: 'Amir Temur 10',
      deliveryLat: CUST_LAT,
      deliveryLng: CUST_LNG,
      totalSom,
      createdViaBot: true,
      deliveryPreference: opts.deliveryPreference ?? 'COURIER',
      deliveryMode: opts.deliveryMode ?? 'COURIER',
      courierFeeSom: feeSom,
      courierDsShareSom: shareSom,
      status: opts.status ?? 'PREPARING',
      preparingStartedAt: new Date(),
      prepMinutes: 20,
      paymentVerifiedAt: isCash ? null : new Date(),
      payment: {
        create: {
          restaurantId: opts.restaurantId,
          amountTiyin: BigInt(totalSom * 100),
          method: isCash ? 'CASH' : 'CARD',
          status: isCash ? 'CASH_ACCEPTED' : 'CONFIRMED_MANUAL',
          matchedTransactionId,
        },
      },
    },
  });
  orderIds.push(order.id);
  const delivery =
    opts.withDelivery === false
      ? null
      : await db.courierDelivery.create({
          data: {
            orderId: order.id,
            status: 'SEARCHING',
            deliveryFeeSom: feeSom,
            dsShareSom: shareSom,
            foodCashSom: isCash ? totalSom : 0,
            feeCashSom: isCash ? feeSom : 0,
          },
        });
  return { order, delivery };
}

test('nearest courier + 40s expiry chain + decline + concurrent cycle safety', async () => {
  await resetCouriersOffline();
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true, taxiBackup: false, offerAt: 'ACCEPTED' } });
  const t0 = new Date();
  const near = await makeCourier(REST_LAT + 0.001, REST_LNG, t0);
  const far = await makeCourier(REST_LAT + 0.015, REST_LNG, t0);
  const rest = await makeRestaurant('chain');
  const cust = await makeCustomer();
  const { order, delivery } = await makeSearchingOrder({ restaurantId: rest.id, customerId: cust.id });

  // Two cycles at once: partial unique index + lock ensure only 1 offer is created.
  await Promise.all([runCourierDispatchCycle(t0, { onlyOrderId: order.id }), runCourierDispatchCycle(t0, { onlyOrderId: order.id })]);
  const offers1 = await db.courierOffer.findMany({ where: { deliveryId: delivery!.id } });
  assert.equal(offers1.length, 1);
  assert.equal(offers1[0]!.courierId, near.id);
  assert.equal(offers1[0]!.status, 'PENDING');

  // After 40s, offer expires and moves to the far courier in the next cycle.
  const t40 = new Date(t0.getTime() + 41_000);
  // Keep `far` fresh at t40 while letting `near` stay fresh too (already tried in round 1).
  await setCourierDuty({ courierId: near.id, online: true, lat: REST_LAT + 0.001, lng: REST_LNG, now: t40 });
  await setCourierDuty({ courierId: far.id, online: true, lat: REST_LAT + 0.015, lng: REST_LNG, now: t40 });
  await runCourierDispatchCycle(t40, { onlyOrderId: order.id });

  const offers2 = await db.courierOffer.findMany({ where: { deliveryId: delivery!.id }, orderBy: { attemptNo: 'asc' } });
  assert.equal(offers2.length, 2);
  assert.equal(offers2[0]!.status, 'EXPIRED');
  assert.equal(offers2[1]!.courierId, far.id);
  assert.equal(offers2[1]!.status, 'PENDING');

  // Far courier declines -> delivery returns to SEARCHING; next cycle starts round 2 and re-offers to near.
  await declineCourierOffer({ courierId: far.id, offerId: offers2[1]!.id, now: t40 });
  const round2 = await runCourierDispatchCycle(t40, { onlyOrderId: order.id });
  assert.equal(round2.reofferedRounds, 1);
  assert.equal(round2.adminAlerts, 1);
  // In the next cycle, round 2 offers to `near` again.
  const r2Offer = await runCourierDispatchCycle(t40, { onlyOrderId: order.id });
  assert.equal(r2Offer.offered, 1);
  const latestOffer = await db.courierOffer.findFirstOrThrow({ where: { deliveryId: delivery!.id, status: 'PENDING' } });
  assert.equal(latestOffer.roundNo, 2);
  assert.equal(latestOffer.courierId, near.id);
});

test('2-order batching in dispatch: same restaurant before pickup yes, after pickup no', async () => {
  await resetCouriersOffline();
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true, taxiBackup: false } });
  const now = new Date();
  const c = await makeCourier(REST_LAT + 0.001, REST_LNG, now);
  const r1 = await makeRestaurant('b1');
  const r2 = await makeRestaurant('b2');
  const cust = await makeCustomer();

  const o1 = await makeSearchingOrder({ restaurantId: r1.id, customerId: cust.id });
  const o2 = await makeSearchingOrder({ restaurantId: r1.id, customerId: cust.id });
  const oOther = await makeSearchingOrder({ restaurantId: r2.id, customerId: cust.id });

  await runCourierDispatchCycle(now, { onlyOrderId: o1.order.id });
  const off1 = await db.courierOffer.findFirstOrThrow({ where: { deliveryId: o1.delivery!.id, status: 'PENDING' } });
  await acceptCourierOffer({ courierId: c.id, offerId: off1.id, now });

  // Different restaurant cannot be offered to `c`
  await runCourierDispatchCycle(now, { onlyOrderId: oOther.order.id });
  assert.equal(await db.courierOffer.count({ where: { deliveryId: oOther.delivery!.id } }), 0);

  // Same restaurant before PICKED_UP CAN be offered to `c`
  await runCourierDispatchCycle(now, { onlyOrderId: o2.order.id });
  const off2 = await db.courierOffer.findFirstOrThrow({ where: { deliveryId: o2.delivery!.id, status: 'PENDING' } });
  assert.equal(off2.courierId, c.id);

  // If `c` marks o1 as PICKED_UP, o2 offer expires/declines -> o2 is NOT re-offered to `c`
  await markCourierPickedUp({ courierId: c.id, deliveryId: o1.delivery!.id, now });
  await declineCourierOffer({ courierId: c.id, offerId: off2.id, now });
  await runCourierDispatchCycle(now, { onlyOrderId: o2.order.id }); // bumps roundNo
  await runCourierDispatchCycle(now, { onlyOrderId: o2.order.id }); // tries round 2 -> still 0 offers because PICKED_UP
  assert.equal(await db.courierOffer.count({ where: { deliveryId: o2.delivery!.id, status: 'PENDING' } }), 0);
});

test('10-minute escalation with taxiBackup=false vs taxiBackup=true fallback + dsPaysTaxi note', async () => {
  await resetCouriersOffline();
  sent.length = 0;
  const rest = await makeRestaurant('esc');
  const cust = await makeCustomer();

  // 1) taxiBackup=false: alerts once immediately and escalates once at >= 10 min
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true, taxiBackup: false } });
  const old = new Date(Date.now() - 11 * 60_000);
  const oEsc = await makeSearchingOrder({ restaurantId: rest.id, customerId: cust.id });
  await db.courierDelivery.update({ where: { id: oEsc.delivery!.id }, data: { searchStartedAt: old } });
  const rEsc = await runCourierDispatchCycle(new Date(), { onlyOrderId: oEsc.order.id });
  assert.equal(rEsc.adminAlerts, 1);
  assert.equal(rEsc.adminEscalations, 1);
  assert.ok(sent.some(m => m.includes('10 daqiqadan beri') && m.includes(oEsc.order.code)));

  // Repeat cycle does NOT spam alerts again
  const rEsc2 = await runCourierDispatchCycle(new Date(), { onlyOrderId: oEsc.order.id });
  assert.equal(rEsc2.adminAlerts, 0);
  assert.equal(rEsc2.adminEscalations, 0);

  // 2) taxiBackup=true on CARD order: falls back to TAXI with dsPaysTaxi note in Taxi app view
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true, taxiBackup: true } });
  const oFb = await makeSearchingOrder({ restaurantId: rest.id, customerId: cust.id, cash: false });
  const rFb = await runCourierDispatchCycle(new Date(), { onlyOrderId: oFb.order.id });
  assert.equal(rFb.fallbacksToTaxi, 1);
  assert.equal((await db.courierDelivery.findUniqueOrThrow({ where: { id: oFb.delivery!.id } })).status, 'FALLBACK_TAXI');
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: oFb.order.id } })).deliveryMode, 'TAXI');
  const td = await db.taxiDispatch.findFirstOrThrow({ where: { orderId: oFb.order.id } });
  assert.equal(td.status, 'SCHEDULED');

  // Set dispatch to REQUESTED so listRequests shows it with dsPaysTaxi
  await db.taxiDispatch.update({ where: { id: td.id }, data: { status: 'REQUESTED', sentAt: new Date(), expiresAt: new Date(Date.now() + 60_000) } });
  const taxiView = await listRequests(taxiCompanyId);
  const req = taxiView.active.find(r => r.orderCode === oFb.order.code);
  assert.ok(req);
  assert.match(req!.delivery.address, /Yo‘l haqini DS to‘laydi/);
  assert.equal((req!.payment as { dsPaysTaxi?: boolean }).dsPaysTaxi, true);
});

test('admin manual assign & reassign (HTTP + service); refused once PICKED_UP', async () => {
  await resetCouriersOffline();
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true, taxiBackup: false } });
  const now = new Date();
  const c1 = await makeCourier(REST_LAT, REST_LNG, now);
  const c2 = await makeCourier(REST_LAT + 0.01, REST_LNG, now);
  const rest = await makeRestaurant('adm');
  const cust = await makeCustomer();
  const { order, delivery } = await makeSearchingOrder({ restaurantId: rest.id, customerId: cust.id });

  // Offer to c1 first
  await runCourierDispatchCycle(now, { onlyOrderId: order.id });
  assert.equal(await db.courierOffer.count({ where: { deliveryId: delivery!.id, status: 'PENDING' } }), 1);

  // Admin assigns directly via HTTP to c2 -> cancels pending offer to c1
  process.env.ADMIN_APP_ENABLED = 'true';
  const app = buildApp(new PaymentEngineV3(db, defaultOptions, () => {}));
  const headers = { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' };
  const listRes = await app.inject({ method: 'GET', url: '/api/v1/admin/courier-deliveries', headers: { authorization: `Bearer ${adminToken}` } });
  assert.equal(listRes.statusCode, 200);
  const found = (listRes.json() as { deliveries: Array<{ id: string }> }).deliveries.find(d => d.id === delivery!.id);
  assert.ok(found);

  const assignRes = await app.inject({
    method: 'POST',
    url: `/api/v1/admin/courier-deliveries/${delivery!.id}/assign`,
    headers,
    payload: JSON.stringify({ courierId: c2.id }),
  });
  assert.equal(assignRes.statusCode, 200);
  assert.equal((await db.courierOffer.findFirstOrThrow({ where: { deliveryId: delivery!.id } })).status, 'CANCELLED');
  assert.equal((await db.courierDelivery.findUniqueOrThrow({ where: { id: delivery!.id } })).courierId, c2.id);

  // c2 picks up -> admin can no longer reassign
  await markCourierPickedUp({ courierId: c2.id, deliveryId: delivery!.id, now });
  const rejectRes = await app.inject({
    method: 'POST',
    url: `/api/v1/admin/courier-deliveries/${delivery!.id}/assign`,
    headers,
    payload: JSON.stringify({ courierId: c1.id }),
  });
  assert.equal(rejectRes.statusCode, 409);
  assert.equal((rejectRes.json() as { error: string }).error, 'CANNOT_REASSIGN');
  await assert.rejects(() => adminAssignCourier({ adminId: ADMIN, deliveryId: delivery!.id, courierId: c1.id }), /ALMASHTIRIB_BOLMAYDI/);
  assert.equal((await listAdminCourierDeliveries(ADMIN)).some(d => d.id === delivery!.id), true);
  await app.close();
});

test('restaurant hooks (offerAt ACCEPTED vs READY, WALK_OK declined) & checkout no-courier gate', async () => {
  await resetCouriersOffline();
  const rest = await makeRestaurant('hooks');
  const cust = await makeCustomer();
  const z = await createZone({ adminId: ADMIN, name: `Z3 ${nonce}`, points: sq(0, 0) });
  zoneIds.push(z.id);
  await setZonePrices({ adminId: ADMIN, prices: [{ fromZoneId: z.id, toZoneId: z.id, priceSom: 9_000 }] });
  await setRestaurantPoint({ adminId: ADMIN, restaurantId: rest.id, point: { lat: REST_LAT, lng: REST_LNG } });
  const prod = await db.product.create({ data: { restaurantId: rest.id, name: 'Plov', priceSom: 35_000 } });

  // 1) modeEnabled=true, taxiBackup=false, no online courier -> delivery checkout blocked, PICKUP & WALK_OK allowed
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true, taxiBackup: false, offerAt: 'READY' } });
  assert.deepEqual(await checkCourierCheckoutAvailability(db, { deliveryPreference: 'COURIER' }), { ok: false, reason: 'HOZIR_KURYER_YOQ' });
  assert.deepEqual(await checkCourierCheckoutAvailability(db, { deliveryPreference: 'PICKUP' }), { ok: true });
  assert.deepEqual(await checkCourierCheckoutAvailability(db, { deliveryPreference: 'WALK_OK' }), { ok: true });

  const engine = new PaymentEngineV3(db, defaultOptions, () => {});
  await assert.rejects(
    () =>
      placeOrder(engine, {
        restaurantId: rest.id,
        customerId: cust.id,
        phone: '+998901234567',
        addressText: 'Test address',
        deliveryPreference: 'COURIER',
        items: [{ productId: prod.id, quantity: 1 }],
        paymentMode: 'MOCK',
        paymentMethod: 'CARD',
      }),
    /HOZIR_KURYER_YOQ/,
  );

  // 2) offerAt = 'READY': START_PREPARING does NOT create CourierDelivery yet; MARK_READY creates it (and NO TaxiDispatch).
  const c = await makeCourier(REST_LAT, REST_LNG, new Date());
  assert.ok(c.id);
  const oReady = await makeSearchingOrder({
    restaurantId: rest.id,
    customerId: cust.id,
    status: 'PREPARING',
    withDelivery: false,
  });
  await db.order.update({ where: { id: oReady.order.id }, data: { status: 'PAYMENT_CONFIRMED' } });
  await takeStaffAction({ actorRestaurantId: rest.id, orderId: oReady.order.id, action: 'START_PREPARING', prepMinutes: 15 });
  assert.equal(await db.courierDelivery.count({ where: { orderId: oReady.order.id } }), 0);
  assert.equal(await db.taxiDispatch.count({ where: { orderId: oReady.order.id } }), 0);

  await takeStaffAction({ actorRestaurantId: rest.id, orderId: oReady.order.id, action: 'MARK_READY' });
  assert.equal(await db.courierDelivery.count({ where: { orderId: oReady.order.id } }), 1);

  // 3) WALK_OK order declined at MARK_READY -> creates COURIER delivery with cash fee from zone table
  const oWalk = await makeSearchingOrder({
    restaurantId: rest.id,
    customerId: cust.id,
    status: 'PREPARING',
    deliveryMode: 'TAXI',
    deliveryPreference: 'WALK_OK',
    withDelivery: false,
  });
  await takeStaffAction({ actorRestaurantId: rest.id, orderId: oWalk.order.id, action: 'MARK_READY', delivery: 'TAXI' });
  const walkDel = await db.courierDelivery.findFirstOrThrow({ where: { orderId: oWalk.order.id } });
  assert.equal(walkDel.deliveryFeeSom, 9_000);
  assert.equal(walkDel.feeCashSom, 9_000);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: oWalk.order.id } })).deliveryMode, 'COURIER');
});
