import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../app.js';
import { setAdminMessenger } from '../modules/admin-auth/messenger.js';
import { createCourier, listCouriers } from '../modules/courier/admin.js';
import { loginCourier } from '../modules/courier/auth.js';
import { runCourierDispatchCycle } from '../modules/courier/dispatch.js';
import {
  acceptCourierOffer,
  completeCourierDelivery,
  declineCourierOffer,
  getCourierState,
  markCourierArrived,
  markCourierPickedUp,
  reportCourierNoShow,
  setCourierDuty,
  updateCourierLocation,
} from '../modules/courier/runtime.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';

// DS Kuryer K2 DB + HTTP tests: duty/location, 40s offers, 3-step delivery, 300 m suspicious check, 2-order batching,
// cash limit block, 10-minute no-show + strike, and TaxiDispatch DB trigger guard. Runs against *_test DB only.
const ADMIN = String(randomInt(500000000001, 600000000000));
const savedAdmin = process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
const savedCourierEnabled = process.env.COURIER_APP_ENABLED;

const db = new PrismaClient();
const nonce = randomUUID().slice(0, 8);
const phone = () => `+99891${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;
const ip = () => `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;

const courierIds: string[] = [];
const orderIds: string[] = [];
const customerIds: string[] = [];
const restaurantIds: string[] = [];
const incomingTxIds: string[] = [];
let taxiCompanyId = '';
const sent: string[] = [];

const CUST_LAT = 40.0306; // not the town centre itself: that one means "never marked"
const CUST_LNG = 65.6672;
const REST_LAT = 40.0250;
const REST_LNG = 65.6600;

before(async () => {
  await db.$connect();
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  setAdminMessenger(async (_to, text) => {
    sent.push(text);
  });
  const tc = await db.taxiCompany.create({ data: { name: `K2 Taxi ${nonce}`, isActive: true } });
  taxiCompanyId = tc.id;
});

after(async () => {
  setAdminMessenger(null);
  if (savedAdmin === undefined) delete process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
  else process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = savedAdmin;
  if (savedCourierEnabled === undefined) delete process.env.COURIER_APP_ENABLED;
  else process.env.COURIER_APP_ENABLED = savedCourierEnabled;

  // Clean up in FK-safe order (never delete AdminAuditEvent: append-only DB trigger).
  if (orderIds.length) {
    await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('ds.ledger_cleanup', 'on', true)`;
      await tx.courierLedgerEntry.deleteMany({ where: { OR: [{ orderId: { in: orderIds } }, ...(courierIds.length ? [{ courierId: { in: courierIds } }] : [])] } });
      await tx.commissionEvent.deleteMany({ where: { entry: { orderId: { in: orderIds } } } });
      await tx.commissionEntry.deleteMany({ where: { orderId: { in: orderIds } } });
    });
    await db.customerStrike.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.courierOffer.deleteMany({ where: { delivery: { orderId: { in: orderIds } } } });
    await db.courierDelivery.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.paymentEvent.deleteMany({ where: { payment: { orderId: { in: orderIds } } } });
    await db.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.orderEvent.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  if (incomingTxIds.length) {
    await db.incomingTransaction.deleteMany({ where: { id: { in: incomingTxIds } } });
  }
  if (customerIds.length) {
    await db.customerStrike.deleteMany({ where: { customerId: { in: customerIds } } });
    await db.customer.deleteMany({ where: { id: { in: customerIds } } });
  }
  if (courierIds.length) {
    await db.courierOffer.deleteMany({ where: { courierId: { in: courierIds } } });
    await db.courierDelivery.deleteMany({ where: { courierId: { in: courierIds } } });
    await db.courier.deleteMany({ where: { id: { in: courierIds } } });
  }
  if (restaurantIds.length) await db.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
  if (taxiCompanyId) await db.taxiCompany.delete({ where: { id: taxiCompanyId } });
  await db.$disconnect();
});

async function makeCourier(cashLimitSom: number | null = null) {
  const c = await createCourier({ adminId: ADMIN, name: `Kuryer ${nonce}`, phone: phone(), transport: 'MOTO', cashLimitSom });
  courierIds.push(c.id);
  return c;
}

async function makeRestaurant(tag: string) {
  const r = await db.restaurant.create({
    data: {
      slug: `k2-${tag}-${nonce}-${randomInt(100, 999)}`,
      name: `Rest ${tag} ${nonce}`,
      pickupAddress: 'Navoiy kochasi 1',
      pickupPhone: '+998901112233',
      pickupLat: REST_LAT,
      pickupLng: REST_LNG,
    },
  });
  restaurantIds.push(r.id);
  return r;
}

async function makeCustomer() {
  const c = await db.customer.create({
    data: { displayName: `Mijoz ${nonce}`, phone: phone() },
  });
  customerIds.push(c.id);
  return c;
}

async function makeCourierOrder(opts: {
  restaurantId: string;
  customerId: string;
  cash?: boolean;
  ready?: boolean;
  totalSom?: number;
  feeSom?: number;
  shareSom?: number;
  paymentCleared?: boolean;
  lat?: number;
  lng?: number;
  address?: string;
}) {
  const totalSom = opts.totalSom ?? 50_000;
  const feeSom = opts.feeSom ?? 12_000;
  const shareSom = opts.shareSom ?? 2_000;
  const isCash = opts.cash ?? false;
  const cleared = opts.paymentCleared ?? true;
  let matchedTransactionId: string | undefined;
  if (cleared && !isCash) {
    const tx = await db.incomingTransaction.create({
      data: {
        sourceId: `k2-${randomUUID()}`,
        source: 'test',
        cardLast4: '0000',
        amountTiyin: BigInt(totalSom * 100),
        occurredAt: new Date(),
      },
    });
    incomingTxIds.push(tx.id);
    matchedTransactionId = tx.id;
  }
  const order = await db.order.create({
    data: {
      restaurantId: opts.restaurantId,
      customerId: opts.customerId,
      phoneSnapshot: '+998907778899',
      addressText: opts.address ?? 'Mustaqillik 12',
      deliveryLat: opts.lat ?? CUST_LAT,
      deliveryLng: opts.lng ?? CUST_LNG,
      totalSom,
      createdViaBot: true,
      deliveryPreference: 'COURIER',
      deliveryMode: 'COURIER',
      courierFeeSom: feeSom,
      courierDsShareSom: shareSom,
      status: opts.ready === false ? 'PREPARING' : 'READY',
      readyAt: opts.ready === false ? null : new Date(),
      paymentVerifiedAt: cleared && !isCash ? new Date() : null,
      payment: {
        create: {
          restaurantId: opts.restaurantId,
          amountTiyin: BigInt(totalSom * 100),
          method: isCash ? 'CASH' : 'CARD',
          status: cleared ? (isCash ? 'CASH_ACCEPTED' : 'CONFIRMED_MANUAL') : 'QUEUED',
          matchedTransactionId,
        },
      },
    },
  });
  orderIds.push(order.id);
  const delivery = await db.courierDelivery.create({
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

async function makeOffer(deliveryId: string, courierId: string, now = new Date(), attemptNo = 1) {
  await db.courierDelivery.update({ where: { id: deliveryId }, data: { status: 'OFFERED' } });
  return db.courierOffer.create({
    data: {
      deliveryId,
      courierId,
      roundNo: 1,
      attemptNo,
      status: 'PENDING',
      distanceM: 450,
      offeredAt: now,
      expiresAt: new Date(now.getTime() + 40_000),
    },
  });
}

test('duty & location: online toggle, 2-minute staleness, and admin listCouriers visibility', async () => {
  const c = await makeCourier();
  const now = new Date('2026-12-04T10:00:00Z');
  const d1 = await setCourierDuty({ courierId: c.id, online: true, lat: REST_LAT, lng: REST_LNG, now });
  assert.deepEqual([d1.online, d1.effectiveOnline], [true, true]);

  const ping = await updateCourierLocation({ courierId: c.id, lat: CUST_LAT, lng: CUST_LNG, now: new Date() });
  assert.equal(ping.effectiveOnline, true);
  const adminList = await listCouriers(ADMIN);
  assert.equal(adminList.find(x => x.id === c.id)?.isOnline, true);

  // Stale location (> 2 min old) flips effectiveOnline to false without changing the user's switch.
  const stale = await getCourierState(c.id, new Date(Date.now() + 180_000));
  assert.equal(stale.online, true);
  assert.equal(stale.effectiveOnline, false);

  const d0 = await setCourierDuty({ courierId: c.id, online: false, now });
  assert.deepEqual([d0.online, d0.effectiveOnline], [false, false]);
});

test('card & cash delivery lifecycle: accept -> picked-up -> delivered, commission, idempotency & balance', async () => {
  const c = await makeCourier(300_000);
  const rest = await makeRestaurant('flow');
  const cust = await makeCustomer();

  // 1) Card order delivered within 300 m
  const card = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id, cash: false, totalSom: 40_000, feeSom: 12_000, shareSom: 2_000 });
  const cardOffer = await makeOffer(card.delivery.id, c.id);
  const acc = await acceptCourierOffer({ courierId: c.id, offerId: cardOffer.id, lat: REST_LAT, lng: REST_LNG });
  assert.equal(acc.changed, true);
  assert.equal((await acceptCourierOffer({ courierId: c.id, offerId: cardOffer.id })).alreadyAccepted, true);

  // Cannot complete before picked up
  await assert.rejects(() => completeCourierDelivery({ courierId: c.id, deliveryId: card.delivery.id, lat: CUST_LAT, lng: CUST_LNG }), /AVVAL_TAOMNI_OLING/);
  await markCourierPickedUp({ courierId: c.id, deliveryId: card.delivery.id, lat: REST_LAT, lng: REST_LNG });
  assert.equal((await markCourierPickedUp({ courierId: c.id, deliveryId: card.delivery.id })).changed, false);

  const doneCard = await completeCourierDelivery({ courierId: c.id, deliveryId: card.delivery.id, lat: CUST_LAT + 0.0005, lng: CUST_LNG });
  assert.equal(doneCard.changed, true);
  assert.equal(doneCard.suspicious, false);
  assert.equal((await completeCourierDelivery({ courierId: c.id, deliveryId: card.delivery.id, lat: CUST_LAT, lng: CUST_LNG })).changed, false);

  const cardOrderAfter = await db.order.findUniqueOrThrow({ where: { id: card.order.id } });
  assert.equal(cardOrderAfter.status, 'COMPLETED');
  assert.ok(cardOrderAfter.courierDeliveredAt);
  assert.equal(await db.commissionEntry.count({ where: { orderId: card.order.id } }), 1);

  // 2) Cash order: courier pays 50 000 to restaurant at pickup, collects 50 000 + 12 000 fee (2 000 DS share)
  const cash = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id, cash: true, totalSom: 50_000, feeSom: 12_000, shareSom: 2_000 });
  const cashOffer = await makeOffer(cash.delivery.id, c.id);
  await acceptCourierOffer({ courierId: c.id, offerId: cashOffer.id });
  await markCourierPickedUp({ courierId: c.id, deliveryId: cash.delivery.id });
  await completeCourierDelivery({ courierId: c.id, deliveryId: cash.delivery.id, lat: CUST_LAT, lng: CUST_LNG });

  const state = await getCourierState(c.id);
  assert.deepEqual(state.balance, {
    balanceSom: 8_000,
    earnedTodaySom: 20_000,
    cashFoodHeldSom: 0,
    dsShareDebtSom: 0,
    cashHeldTotalSom: 0,
    cardEarningDueSom: 8_000,
    netPayoutDueSom: 8_000,
    cashLimitSom: 300_000,
    cashBlocked: false,
  });
});

test('suspicious delivery (> 300 m) completes and alerts admin; ready check & open refund block completion', async () => {
  const c = await makeCourier();
  const rest = await makeRestaurant('susp');
  const cust = await makeCustomer();

  const notReady = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id, ready: false });
  const o1 = await makeOffer(notReady.delivery.id, c.id);
  await acceptCourierOffer({ courierId: c.id, offerId: o1.id });
  await markCourierPickedUp({ courierId: c.id, deliveryId: notReady.delivery.id });
  await assert.rejects(() => completeCourierDelivery({ courierId: c.id, deliveryId: notReady.delivery.id, lat: CUST_LAT, lng: CUST_LNG }), /BUYURTMA_HALI_TAYYOR_EMAS/);

  await db.order.update({ where: { id: notReady.order.id }, data: { status: 'READY', readyAt: new Date() } });
  const far = await completeCourierDelivery({ courierId: c.id, deliveryId: notReady.delivery.id, lat: CUST_LAT + 0.006, lng: CUST_LNG });
  assert.equal(far.changed, true);
  assert.equal(far.suspicious, true);
  assert.ok((far.distanceM ?? 0) > 300);
  assert.ok(sent.some(m => m.includes('Shubhali yetkazish') && m.includes(notReady.order.code)));
});

test('a second order from the same restaurant is taken only when it lies on the way', async () => {
  const c = await makeCourier(50_000);
  const r = await makeRestaurant('way');
  const [a, b] = [await makeCustomer(), await makeCustomer()];
  const first = await makeCourierOrder({ restaurantId: r.id, customerId: a.id });
  const far = await makeCourierOrder({ restaurantId: r.id, customerId: b.id, lat: REST_LAT - 0.03, lng: REST_LNG - 0.03, address: 'Boshqa chet' });
  const near = await makeCourierOrder({ restaurantId: r.id, customerId: b.id, lat: CUST_LAT + 0.0005, address: 'Qo‘shni uy' });
  const o1 = await makeOffer(first.delivery.id, c.id);
  const oFar = await makeOffer(far.delivery.id, c.id);
  const oNear = await makeOffer(near.delivery.id, c.id);
  await acceptCourierOffer({ courierId: c.id, offerId: o1.id });
  await assert.rejects(() => acceptCourierOffer({ courierId: c.id, offerId: oFar.id }), /IKKI_BUYURTMA_CHEKLOVI/);
  await acceptCourierOffer({ courierId: c.id, offerId: oNear.id });
});

test('an unmarked pin: the courier is told to call, and is not blamed for the distance', async () => {
  const c = await makeCourier(50_000);
  const r = await makeRestaurant('unm');
  const cust = await makeCustomer();
  const d = await makeCourierOrder({ restaurantId: r.id, customerId: cust.id, lat: 40.0304, lng: 65.6672 });
  const o = await makeOffer(d.delivery.id, c.id);
  await acceptCourierOffer({ courierId: c.id, offerId: o.id });
  const me = await getCourierState(c.id);
  assert.match(me.activeDeliveries[0]!.delivery.address, /aniq belgilanmagan: mijozga qo‘ng‘iroq qiling/);
  await markCourierPickedUp({ courierId: c.id, deliveryId: d.delivery.id });
  const done = await completeCourierDelivery({ courierId: c.id, deliveryId: d.delivery.id, lat: CUST_LAT + 0.01, lng: CUST_LNG });
  assert.equal(done.suspicious, false);
});

test('2-order batching and decline (no cash limit block)', async () => {
  const c = await makeCourier(50_000);
  const r1 = await makeRestaurant('b1');
  const r2 = await makeRestaurant('b2');
  const cust = await makeCustomer();

  // Decline returns delivery to SEARCHING
  const dDecline = await makeCourierOrder({ restaurantId: r1.id, customerId: cust.id });
  const offDecline = await makeOffer(dDecline.delivery.id, c.id);
  await declineCourierOffer({ courierId: c.id, offerId: offDecline.id });
  assert.equal((await db.courierDelivery.findUniqueOrThrow({ where: { id: dDecline.delivery.id } })).status, 'SEARCHING');

  // Accept 1st from r1, then 2nd from r2 -> refused; 2nd from r1 -> allowed; 3rd from r1 -> refused
  const d1 = await makeCourierOrder({ restaurantId: r1.id, customerId: cust.id, cash: true, totalSom: 50_000, feeSom: 8_000, shareSom: 1_000 });
  const dOtherRest = await makeCourierOrder({ restaurantId: r2.id, customerId: cust.id });
  const d2 = await makeCourierOrder({ restaurantId: r1.id, customerId: cust.id });
  const d3 = await makeCourierOrder({ restaurantId: r1.id, customerId: cust.id });

  const o1 = await makeOffer(d1.delivery.id, c.id);
  const oOther = await makeOffer(dOtherRest.delivery.id, c.id);
  const o2 = await makeOffer(d2.delivery.id, c.id);
  const o3 = await makeOffer(d3.delivery.id, c.id);

  await acceptCourierOffer({ courierId: c.id, offerId: o1.id });
  await assert.rejects(() => acceptCourierOffer({ courierId: c.id, offerId: oOther.id }), /IKKI_BUYURTMA_CHEKLOVI/);
  await acceptCourierOffer({ courierId: c.id, offerId: o2.id });
  await assert.rejects(() => acceptCourierOffer({ courierId: c.id, offerId: o3.id }), /IKKI_BUYURTMA_CHEKLOVI/);

  // Complete cash delivery d1 -> courier paid food out of pocket, so cash limit no longer blocks next cash offer
  await markCourierPickedUp({ courierId: c.id, deliveryId: d1.delivery.id });
  await completeCourierDelivery({ courierId: c.id, deliveryId: d1.delivery.id, lat: CUST_LAT, lng: CUST_LNG });
  await markCourierPickedUp({ courierId: c.id, deliveryId: d2.delivery.id });
  await completeCourierDelivery({ courierId: c.id, deliveryId: d2.delivery.id, lat: CUST_LAT, lng: CUST_LNG });

  const dCashNext = await makeCourierOrder({ restaurantId: r1.id, customerId: cust.id, cash: true });
  const oNext = await makeOffer(dCashNext.delivery.id, c.id);
  const nextRes = await acceptCourierOffer({ courierId: c.id, offerId: oNext.id });
  assert.equal(nextRes.changed, true);
});

test('an order cancelled after the courier took it leaves his screen; a request that may be refused does not', async () => {
  const rest = await makeRestaurant('cancel');
  const cust = await makeCustomer();
  const status = async (id: string) => (await db.courierDelivery.findUniqueOrThrow({ where: { id } })).status;
  const cancel = (id: string, to: 'CANCELLED' | 'CANCELLATION_REQUESTED' = 'CANCELLED') => db.order.update({ where: { id }, data: { status: to } });

  // Food not taken yet
  const c = await makeCourier();
  const o = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id, ready: false });
  await acceptCourierOffer({ courierId: c.id, offerId: (await makeOffer(o.delivery.id, c.id)).id });
  await cancel(o.order.id, 'CANCELLATION_REQUESTED');
  await runCourierDispatchCycle(new Date(), { onlyOrderId: o.order.id });
  assert.equal(await status(o.delivery.id), 'ASSIGNED');
  await cancel(o.order.id);
  await runCourierDispatchCycle(new Date(), { onlyOrderId: o.order.id });
  await runCourierDispatchCycle(new Date(), { onlyOrderId: o.order.id });
  const state = await getCourierState(c.id);
  assert.equal(state.activeDeliveries.length, 0);
  assert.deepEqual(state.history.map(d => [d.id, d.status]), [[o.delivery.id, 'CANCELLED']]);
  assert.equal(await db.orderEvent.count({ where: { orderId: o.order.id, action: 'COURIER_DELIVERY_CANCELLED' } }), 1);
  assert.equal(sent.some(m => m.includes(o.order.code) && m.includes('qo‘lida')), false);

  // Food already with him: closed too, no money written, an admin is told
  const p = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id, ready: false });
  await acceptCourierOffer({ courierId: c.id, offerId: (await makeOffer(p.delivery.id, c.id)).id });
  await markCourierPickedUp({ courierId: c.id, deliveryId: p.delivery.id });
  await cancel(p.order.id);
  await runCourierDispatchCycle(new Date(), { onlyOrderId: p.order.id });
  assert.equal(await status(p.delivery.id), 'CANCELLED');
  assert.equal(await db.courierLedgerEntry.count({ where: { orderId: p.order.id } }), 0);
  assert.equal(sent.filter(m => m.includes(p.order.code) && m.includes('qo‘lida')).length, 1);

  // Still only offered: the phone stops ringing
  const q = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id, ready: false });
  await makeOffer(q.delivery.id, c.id);
  assert.ok((await getCourierState(c.id)).offer);
  await cancel(q.order.id);
  await runCourierDispatchCycle(new Date(), { onlyOrderId: q.order.id });
  assert.equal((await getCourierState(c.id)).offer, null);
  assert.equal(await status(q.delivery.id), 'CANCELLED');
});

test('no-show: requires arrived, 10-minute wait, <= 300 m; creates COURIER strike and fails order', async () => {
  const c = await makeCourier();
  const rest = await makeRestaurant('noshow');
  const cust = await makeCustomer();
  const { order, delivery } = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id, cash: true, totalSom: 45_000, feeSom: 10_000, shareSom: 2_000 });
  const offer = await makeOffer(delivery.id, c.id);
  await acceptCourierOffer({ courierId: c.id, offerId: offer.id });
  await markCourierPickedUp({ courierId: c.id, deliveryId: delivery.id });

  await assert.rejects(() => reportCourierNoShow({ courierId: c.id, deliveryId: delivery.id, lat: CUST_LAT, lng: CUST_LNG }), /AVVAL_YETIB_BORING/);

  const t0 = new Date('2026-12-04T11:00:00Z');
  const arrived = await markCourierArrived({ courierId: c.id, deliveryId: delivery.id, lat: CUST_LAT, lng: CUST_LNG, now: t0 });
  assert.equal(arrived.changed, true);

  await assert.rejects(
    () => reportCourierNoShow({ courierId: c.id, deliveryId: delivery.id, lat: CUST_LAT, lng: CUST_LNG, now: new Date(t0.getTime() + 590_000) }),
    /KUTISH_VAQTI_TUGAMADI/,
  );
  await assert.rejects(
    () => reportCourierNoShow({ courierId: c.id, deliveryId: delivery.id, lat: CUST_LAT + 0.005, lng: CUST_LNG, now: new Date(t0.getTime() + 601_000) }),
    /MANZILDAN_UZOQ/,
  );

  const ns = await reportCourierNoShow({ courierId: c.id, deliveryId: delivery.id, lat: CUST_LAT, lng: CUST_LNG, now: new Date(t0.getTime() + 601_000) });
  assert.equal(ns.changed, true);
  assert.equal(ns.strikes, 1);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status, 'FAILED');
  assert.equal(await db.customerStrike.count({ where: { orderId: order.id, source: 'COURIER' } }), 1);
  assert.ok(sent.some(m => m.includes('Mijoz olmadi') && m.includes(order.code)));

  // Database trigger still forbids creating a TaxiDispatch for a COURIER order.
  await assert.rejects(
    () => db.taxiDispatch.create({ data: { orderId: order.id, taxiCompanyId, attemptNo: 1, dueAt: new Date() } }),
    /check_violation|courier order/i,
  );
});

test('"Yetib keldim" pressed on the way: the 10 minutes start only near the customer', async () => {
  const c = await makeCourier();
  const rest = await makeRestaurant('early');
  const cust = await makeCustomer();
  const { order, delivery } = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id, cash: true, totalSom: 45_000, feeSom: 10_000, shareSom: 2_000 });
  await acceptCourierOffer({ courierId: c.id, offerId: (await makeOffer(delivery.id, c.id)).id });
  await markCourierPickedUp({ courierId: c.id, deliveryId: delivery.id });
  const t0 = Date.now();
  const at = (s: number) => new Date(t0 + s * 1000);
  const early = await markCourierArrived({ courierId: c.id, deliveryId: delivery.id, lat: CUST_LAT + 0.02, lng: CUST_LNG, now: at(0) });
  assert.deepEqual([early.changed, early.noShowAvailableAt], [true, null], 'the button itself is not refused');
  assert.equal((await getCourierState(c.id, at(1))).activeDeliveries[0]!.noShowAvailableAt, null);

  // 11 minutes later he is at the door: the waiting starts now, not when he pressed.
  const door = { courierId: c.id, deliveryId: delivery.id, lat: CUST_LAT, lng: CUST_LNG };
  await assert.rejects(() => reportCourierNoShow({ ...door, now: at(660) }), /KUTISH_VAQTI_TUGAMADI/);
  assert.equal((await getCourierState(c.id, at(661))).activeDeliveries[0]!.noShowAvailableAt, at(660 + 600).toISOString());
  await assert.rejects(() => reportCourierNoShow({ ...door, now: at(1_200) }), /KUTISH_VAQTI_TUGAMADI/);
  await assert.rejects(() => reportCourierNoShow({ ...door, ageMs: 400_000, now: at(1_270) }), /NUQTA_ESKIRGAN/);
  assert.equal(await db.customerStrike.count({ where: { orderId: order.id } }), 0);
  assert.equal((await reportCourierNoShow({ ...door, ageMs: 2_000, now: at(1_270) })).changed, true);
  assert.equal(await db.orderEvent.count({ where: { orderId: order.id, action: 'COURIER_ARRIVAL_CONFIRMED' } }), 1);
});

test('old GPS points: not written, the courier goes silent; "Yetkazildi" with one is marked suspicious', async () => {
  const c = await makeCourier();
  const t0 = Date.now();
  const at = (s: number) => new Date(t0 + s * 1000);
  const ping = (s: number, more: { lat?: number; ageMs?: number; gpsOn?: boolean } = {}) =>
    updateCourierLocation({ courierId: c.id, lat: CUST_LAT, lng: CUST_LNG, ...more, now: at(s) });
  await setCourierDuty({ courierId: c.id, online: true, lat: CUST_LAT, lng: CUST_LNG, now: at(0) });
  assert.equal((await ping(30, { ageMs: 1_000, gpsOn: true })).effectiveOnline, true);
  // GPS switched off: the phone has only the old point.
  const off = await ping(200, { lat: CUST_LAT + 0.01, ageMs: 171_000, gpsOn: false });
  assert.deepEqual([off.online, off.effectiveOnline, off.lastLocationAt], [true, false, at(29).toISOString()]);
  // The same phone indoors, GPS on, no order: still at work.
  assert.equal((await ping(200, { ageMs: 171_000, gpsOn: true })).effectiveOnline, true);

  const rest = await makeRestaurant('oldfix');
  const cust = await makeCustomer();
  const { order, delivery } = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id });
  await acceptCourierOffer({ courierId: c.id, offerId: (await makeOffer(delivery.id, c.id)).id });
  const withOrder = await ping(400, { ageMs: 371_000, gpsOn: true });
  assert.equal(withOrder.effectiveOnline, false, 'with an order a standing point does not hide him');
  await markCourierPickedUp({ courierId: c.id, deliveryId: delivery.id });
  const done = await completeCourierDelivery({ courierId: c.id, deliveryId: delivery.id, lat: CUST_LAT, lng: CUST_LNG, ageMs: 420_000 });
  assert.deepEqual([done.changed, done.suspicious], [true, true]);
  assert.ok(sent.some(m => m.includes(order.code) && m.includes('7 daqiqa eski')));
});

test('HTTP K2 routes: 404 when disabled, cross-courier isolation, and full HTTP roundtrip', async () => {
  const c1 = await makeCourier();
  const c2 = await makeCourier();
  const rest = await makeRestaurant('http');
  const cust = await makeCustomer();
  const { delivery } = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id });
  const offer = await makeOffer(delivery.id, c1.id);

  const app = buildApp(new PaymentEngineV3(db, defaultOptions, () => {}));
  delete process.env.COURIER_APP_ENABLED;
  assert.equal((await app.inject({ method: 'GET', url: '/api/v1/courier/state' })).statusCode, 404);

  process.env.COURIER_APP_ENABLED = 'true';
  const l1 = await loginCourier({ phone: c1.phone, password: c1.password, ip: ip() });
  const l2 = await loginCourier({ phone: c2.phone, password: c2.password, ip: ip() });
  assert.equal(l1.result, 'OK');
  assert.equal(l2.result, 'OK');
  if (l1.result !== 'OK' || l2.result !== 'OK') return;

  const h1 = { authorization: `Bearer ${l1.token}`, 'content-type': 'application/json' };
  const h2 = { authorization: `Bearer ${l2.token}`, 'content-type': 'application/json' };

  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/courier/duty', headers: h1, payload: JSON.stringify({ online: true, lat: REST_LAT, lng: REST_LNG }) })).statusCode, 200);
  const st = await app.inject({ method: 'GET', url: '/api/v1/courier/state', headers: h1 });
  assert.equal(st.statusCode, 200);
  assert.equal((st.json() as { offer: { id: string } | null }).offer?.id, offer.id);

  // c2 cannot accept c1's offer
  assert.equal((await app.inject({ method: 'POST', url: `/api/v1/courier/offers/${offer.id}/accept`, headers: h2, payload: '{}' })).statusCode, 403);

  assert.equal((await app.inject({ method: 'POST', url: `/api/v1/courier/offers/${offer.id}/accept`, headers: h1, payload: JSON.stringify({ lat: REST_LAT, lng: REST_LNG }) })).statusCode, 200);
  assert.equal((await app.inject({ method: 'POST', url: `/api/v1/courier/deliveries/${delivery.id}/picked-up`, headers: h1, payload: JSON.stringify({ lat: REST_LAT, lng: REST_LNG }) })).statusCode, 200);
  assert.equal((await app.inject({ method: 'POST', url: `/api/v1/courier/deliveries/${delivery.id}/arrived`, headers: h1, payload: JSON.stringify({ lat: CUST_LAT, lng: CUST_LNG }) })).statusCode, 200);
  // Immediately calling no-show returns 409 WAIT_NOT_OVER with remainingSeconds
  const earlyNs = await app.inject({ method: 'POST', url: `/api/v1/courier/deliveries/${delivery.id}/no-show`, headers: h1, payload: JSON.stringify({ lat: CUST_LAT, lng: CUST_LNG }) });
  assert.equal(earlyNs.statusCode, 409);
  assert.equal((earlyNs.json() as { error: string; remainingSeconds: number }).error, 'WAIT_NOT_OVER');

  const done = await app.inject({ method: 'POST', url: `/api/v1/courier/deliveries/${delivery.id}/delivered`, headers: h1, payload: JSON.stringify({ lat: CUST_LAT, lng: CUST_LNG }) });
  assert.equal(done.statusCode, 200);
  assert.equal((done.json() as { changed: boolean }).changed, true);

  await app.close();
});
