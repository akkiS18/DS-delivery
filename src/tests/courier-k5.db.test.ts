import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../app.js';
import { hashToken } from '../modules/admin-auth/service.js';
import { setAdminMessenger } from '../modules/admin-auth/messenger.js';
import { dateKey, payoutDayDetail, payoutReport } from '../modules/admin-payouts/service.js';
import { commissionFlatSom } from '../modules/commission/rules.js';
import { commissionStatements } from '../modules/commission/settlement.js';
import { createCourier, createZone, setZonePrices } from '../modules/courier/admin.js';
import { runCourierDispatchCycle } from '../modules/courier/dispatch.js';
import {
  acceptCourierOffer,
  completeCourierDelivery,
  getCourierState,
  markCourierArrived,
  markCourierPickedUp,
  reportCourierNoShow,
  setCourierDuty,
} from '../modules/courier/runtime.js';
import { setCourierSettings } from '../modules/courier/settings.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';

// DS Kuryer K5 DB + HTTP tests: every so'm in CourierLedgerEntry (CARD, CASH, NO_SHOW),
// limit block + handover unlock, end-of-day payout + expectedSom conflict, append-only DB trigger,
// DS-paid taxi fallback + settle expense, cash food inclusion + delivery fee exclusion in restaurant payouts,
// weekly commission skip for cash courier orders, and bulk platform-card migration helper.
const ADMIN = String(randomInt(500000000001, 600000000000));
const savedAdmin = process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
const savedAdminApp = process.env.ADMIN_APP_ENABLED;
process.env.ADMIN_APP_ENABLED = 'true';

const db = new PrismaClient();
const nonce = randomUUID().slice(0, 8);
const adminToken = randomBytes(32).toString('base64url');
const phone = () => `+99895${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;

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
const cardIds: string[] = [];
let taxiCompanyId = '';

const BASE_LAT = 26 + randomInt(0, 20_000) / 1000;
const BASE_LNG = 96 + randomInt(0, 20_000) / 1000;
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
  setAdminMessenger(async () => {});
  const tc = await db.taxiCompany.create({ data: { name: `K5 Taxi ${nonce}`, isActive: true } });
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

  if (orderIds.length || courierIds.length) {
    await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('ds.ledger_cleanup', 'on', true)`;
      await tx.courierLedgerEntry.deleteMany({
        where: { OR: [...(orderIds.length ? [{ orderId: { in: orderIds } }] : []), ...(courierIds.length ? [{ courierId: { in: courierIds } }] : [])] },
      });
      if (orderIds.length) {
        await tx.commissionEvent.deleteMany({ where: { entry: { orderId: { in: orderIds } } } });
        await tx.commissionEntry.deleteMany({ where: { orderId: { in: orderIds } } });
      }
    });
  }
  if (orderIds.length) {
    await db.courierTaxiFallback.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.taxiDispatch.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.courierOffer.deleteMany({ where: { delivery: { orderId: { in: orderIds } } } });
    await db.courierDelivery.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.customerStrike.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.paymentEvent.deleteMany({ where: { payment: { orderId: { in: orderIds } } } });
    await db.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.orderEvent.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  if (incomingTxIds.length) await db.incomingTransaction.deleteMany({ where: { id: { in: incomingTxIds } } });
  if (cardIds.length) await db.card.deleteMany({ where: { id: { in: cardIds } } });
  if (customerIds.length) {
    await db.customerStrike.deleteMany({ where: { customerId: { in: customerIds } } });
    await db.customer.deleteMany({ where: { id: { in: customerIds } } });
  }
  if (courierIds.length) {
    await db.courierOffer.deleteMany({ where: { courierId: { in: courierIds } } });
    await db.courierDelivery.deleteMany({ where: { courierId: { in: courierIds } } });
    await db.courier.deleteMany({ where: { id: { in: courierIds } } });
  }
  if (zoneIds.length) {
    await db.zonePrice.deleteMany({ where: { OR: [{ fromZoneId: { in: zoneIds } }, { toZoneId: { in: zoneIds } }] } });
    await db.deliveryZone.deleteMany({ where: { id: { in: zoneIds } } });
  }
  if (restaurantIds.length) await db.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
  if (taxiCompanyId) await db.taxiCompany.delete({ where: { id: taxiCompanyId } });
  await db.$disconnect();
});

async function makePoolCard() {
  const last4 = String(randomInt(5000, 6999));
  const c = await db.card.create({
    data: { last4, label: 'K5 POOL', isTest: false, active: true, approvalStatus: 'APPROVED', restaurantId: null },
  });
  cardIds.push(c.id);
  return c;
}

async function makeCourierOrder(opts: {
  restaurantId: string;
  customerId: string;
  cash: boolean;
  totalSom: number;
  feeSom: number;
  shareSom: number;
  poolCardId?: string;
  status?: 'READY' | 'PREPARING';
}) {
  const txRow = opts.cash
    ? null
    : await db.incomingTransaction.create({
        data: {
          source: 'MOCK',
          sourceId: `k5-${randomUUID()}`,
          fingerprint: randomUUID(),
          cardLast4: '5555',
          amountTiyin: BigInt(opts.totalSom + opts.feeSom) * 100n,
          occurredAt: new Date(),
          trustedSender: true,
        },
      });
  if (txRow) incomingTxIds.push(txRow.id);

  const order = await db.order.create({
    data: {
      restaurantId: opts.restaurantId,
      customerId: opts.customerId,
      addressText: 'K5 ko‘chasi 1',
      deliveryLat: CUST_LAT,
      deliveryLng: CUST_LNG,
      totalSom: opts.totalSom,
      courierFeeSom: opts.feeSom,
      courierDsShareSom: opts.shareSom,
      status: opts.status ?? 'READY',
      readyAt: (opts.status ?? 'READY') === 'READY' ? new Date() : null,
      createdViaBot: true,
      paymentIsTest: false,
      deliveryPreference: 'COURIER',
      deliveryMode: 'COURIER',
      payment: {
        create: {
          amountTiyin: BigInt(opts.cash ? opts.totalSom : opts.totalSom + opts.feeSom) * 100n,
          isTest: false,
          method: opts.cash ? 'CASH' : 'CARD',
          status: opts.cash ? 'CASH_ACCEPTED' : 'CONFIRMED_MANUAL',
          restaurantId: opts.restaurantId,
          ...(opts.poolCardId ? { cardId: opts.poolCardId } : {}),
          ...(txRow ? { matchedTransactionId: txRow.id } : {}),
        },
      },
    },
  });
  orderIds.push(order.id);
  const delivery = await db.courierDelivery.create({
    data: {
      orderId: order.id,
      status: 'SEARCHING',
      deliveryFeeSom: opts.feeSom,
      dsShareSom: opts.shareSom,
      foodCashSom: opts.cash ? opts.totalSom : 0,
      feeCashSom: opts.cash ? opts.feeSom : 0,
    },
  });
  return { order, delivery };
}

test('K5 ledger, handover, daily payout, append-only guard, and restaurant payouts reconcile per som', async () => {
  const poolCard = await makePoolCard();
  const rest = await db.restaurant.create({
    data: {
      slug: `k5-${nonce}`,
      name: `K5 Oshxona ${nonce}`,
      pickupAddress: 'Navoiy 10',
      pickupLat: REST_LAT,
      pickupLng: REST_LNG,
      collectsToPlatform: true,
    },
  });
  restaurantIds.push(rest.id);
  const cust = await db.customer.create({ data: { displayName: `K5 Mijoz ${nonce}`, phone: phone() } });
  customerIds.push(cust.id);
  const c = await createCourier({ adminId: ADMIN, name: `Sanjar ${nonce}`, phone: phone(), transport: 'MOTO', cashLimitSom: 50_000 });
  courierIds.push(c.id);
  await setCourierDuty({ courierId: c.id, online: true, lat: REST_LAT, lng: REST_LNG });

  const now = new Date();
  const app = await buildApp(new PaymentEngineV3(db, defaultOptions, () => {}));
  const authHeader = { authorization: `Bearer ${adminToken}` };

  // Helper to offer, accept, pick up, and deliver one order via courier runtime
  async function deliverOne(dId: string, noShow = false) {
    const off = await db.courierOffer.create({
      data: { deliveryId: dId, courierId: c.id, roundNo: 1, attemptNo: 1, status: 'PENDING', expiresAt: new Date(now.getTime() + 40_000) },
    });
    await db.courierDelivery.update({ where: { id: dId }, data: { status: 'OFFERED' } });
    await acceptCourierOffer({ courierId: c.id, offerId: off.id, lat: REST_LAT, lng: REST_LNG, now });
    await markCourierPickedUp({ courierId: c.id, deliveryId: dId, lat: REST_LAT, lng: REST_LNG, now });
    if (noShow) {
      const arrivedAt = new Date(now.getTime() - 11 * 60_000);
      await markCourierArrived({ courierId: c.id, deliveryId: dId, lat: CUST_LAT, lng: CUST_LNG, now: arrivedAt });
      await reportCourierNoShow({ courierId: c.id, deliveryId: dId, lat: CUST_LAT, lng: CUST_LNG, now });
    } else {
      await completeCourierDelivery({ courierId: c.id, deliveryId: dId, lat: CUST_LAT, lng: CUST_LNG, now });
    }
  }

  // 1) CARD delivery: food 40_000, fee 12_000, share 2_000 -> courier earns +10_000
  const oCard = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id, cash: false, totalSom: 40_000, feeSom: 12_000, shareSom: 2_000, poolCardId: poolCard.id });
  await deliverOne(oCard.delivery.id);

  // 2) NO_SHOW on cash order (while under cash limit): fee 8_000, share 1_000 -> food returned, courier earns +7_000
  const oNoShow = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id, cash: true, totalSom: 25_000, feeSom: 8_000, shareSom: 1_000 });
  await deliverOne(oNoShow.delivery.id, true);

  // 3) CASH delivery: food 50_000, fee 8_000, share 1_000 -> courier holds 50_000 food + 1_000 share = 51_000 (>= 50_000 limit!)
  const oCash = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id, cash: true, totalSom: 50_000, feeSom: 8_000, shareSom: 1_000 });
  await deliverOne(oCash.delivery.id);

  // Blocked from accepting another cash order until handover
  const oBlocked = await makeCourierOrder({ restaurantId: rest.id, customerId: cust.id, cash: true, totalSom: 20_000, feeSom: 8_000, shareSom: 1_000 });
  const blockedOffer = await db.courierOffer.create({
    data: { deliveryId: oBlocked.delivery.id, courierId: c.id, roundNo: 1, attemptNo: 1, status: 'PENDING', expiresAt: new Date(now.getTime() + 40_000) },
  });
  await db.courierDelivery.update({ where: { id: oBlocked.delivery.id }, data: { status: 'OFFERED' } });
  await assert.rejects(() => acceptCourierOffer({ courierId: c.id, offerId: blockedOffer.id, now }), /NAQD_LIMIT_OSHDI/);

  // Check courier balance from persistent ledger:
  // earnedToday = 10k + 7k + 7k = 24k; cashFoodHeld = 50k; dsShareDebt = 1k; cashHeldTotal = 51k (BLOCKED >= 50k); cardDue = 17k; netPayoutDue = 16k.
  const s1 = await getCourierState(c.id, now);
  assert.deepEqual(s1.balance, {
    earnedTodaySom: 24_000,
    cashFoodHeldSom: 50_000,
    dsShareDebtSom: 1_000,
    cashHeldTotalSom: 51_000,
    cardEarningDueSom: 17_000,
    netPayoutDueSom: 16_000,
    cashLimitSom: 50_000,
    cashBlocked: true,
  });

  // 4) Append-only DB trigger blocks UPDATE and DELETE on CourierLedgerEntry
  const ledgerRow = await db.courierLedgerEntry.findFirstOrThrow({ where: { courierId: c.id } });
  await assert.rejects(
    () => db.$executeRaw`UPDATE "CourierLedgerEntry" SET "cashFoodDeltaSom" = 0 WHERE "id" = ${ledgerRow.id}`,
    /LEDGER_APPEND_ONLY/,
  );
  await assert.rejects(() => db.courierLedgerEntry.delete({ where: { id: ledgerRow.id } }), /LEDGER_APPEND_ONLY/);

  // 5) Restaurant daily payout: CARD 40k (NOT 52k!) + CASH 50k = 90k collected, 2 * flat commission; weekly statement skips cash courier order!
  const flat = commissionFlatSom();
  const po = await payoutReport(1, now, rest.id);
  const todayRow = po.days[0]?.restaurants.find(r => r.restaurantId === rest.id);
  assert.ok(todayRow);
  assert.equal(todayRow.orders, 2);
  assert.equal(todayRow.collectedSom, 90_000);
  assert.equal(todayRow.commissionSom, flat * 2);
  assert.equal(todayRow.payableSom, 90_000 - flat * 2);

  const detail = await payoutDayDetail(dateKey(now), rest.id);
  assert.ok(detail);
  assert.deepEqual(detail.orders.map(o => o.collectedSom).sort((a, b) => a - b), [40_000, 50_000]);

  const weekly = await commissionStatements(new Date(now.getTime() + 8 * 86_400_000));
  assert.equal(weekly.some(w => w.restaurantId === rest.id), false);

  // 6) Admin GET /courier-money + Cash handover (50_500 -> clears 50k food + 500 share, leaves 500 share -> unlocked!)
  const overviewRes = await app.inject({ method: 'GET', url: '/api/v1/admin/courier-money', headers: authHeader });
  assert.equal(overviewRes.statusCode, 200);
  const ov = overviewRes.json() as { couriers: Array<{ id: string; balance: typeof s1.balance }>; totals: { cashHeldTotalSom: number; netPayoutDueSom: number } };
  assert.ok(ov.couriers.some(x => x.id === c.id && x.balance.cashHeldTotalSom === 51_000));

  const badHo = await app.inject({ method: 'POST', url: `/api/v1/admin/courier-money/${c.id}/handover`, headers: authHeader, payload: { amountSom: 52_000 } });
  assert.equal(badHo.statusCode, 409);

  const hoRes = await app.inject({ method: 'POST', url: `/api/v1/admin/courier-money/${c.id}/handover`, headers: authHeader, payload: { amountSom: 50_500, note: 'Qo‘lda olindi' } });
  assert.equal(hoRes.statusCode, 200);
  const hoBody = hoRes.json() as { balanceAfter: typeof s1.balance };
  assert.deepEqual(hoBody.balanceAfter, {
    earnedTodaySom: 24_000,
    cashFoodHeldSom: 0,
    dsShareDebtSom: 500,
    cashHeldTotalSom: 500,
    cardEarningDueSom: 17_000,
    netPayoutDueSom: 16_500,
    cashLimitSom: 50_000,
    cashBlocked: false,
  });

  // 6b) Handover unlocked cash orders again: courier can accept previously blocked cash offer!
  const unblocked = await acceptCourierOffer({ courierId: c.id, offerId: blockedOffer.id, now });
  assert.equal(unblocked.changed, true);

  // 7) Daily payout: stale expectedSom fails 409 AMOUNT_CHANGED; exact 16_500 clears cardDue & remaining 500 debt!
  const stalePay = await app.inject({ method: 'POST', url: `/api/v1/admin/courier-money/${c.id}/payout`, headers: authHeader, payload: { expectedSom: 16_000 } });
  assert.equal(stalePay.statusCode, 409);
  assert.equal(stalePay.json().error, 'AMOUNT_CHANGED');
  assert.equal(stalePay.json().payoutSom, 16_500);

  const payRes = await app.inject({ method: 'POST', url: `/api/v1/admin/courier-money/${c.id}/payout`, headers: authHeader, payload: { expectedSom: 16_500, note: 'Kunlik to‘lov' } });
  assert.equal(payRes.statusCode, 200);
  assert.equal((payRes.json() as { payoutSom: number; balanceAfter: { netPayoutDueSom: number; dsShareDebtSom: number } }).balanceAfter.netPayoutDueSom, 0);
  assert.equal((payRes.json() as { balanceAfter: { dsShareDebtSom: number } }).balanceAfter.dsShareDebtSom, 0);

  const repeatPay = await app.inject({ method: 'POST', url: `/api/v1/admin/courier-money/${c.id}/payout`, headers: authHeader, payload: { expectedSom: 16_500 } });
  assert.equal(repeatPay.statusCode, 409);
  assert.equal(repeatPay.json().error, 'NOTHING_DUE');

  await app.close();
});

test('K5 DS-paid taxi fallback expense tracking + bulk platform-cards switch helper', async () => {
  const poolCard = await makePoolCard();
  const app = await buildApp(new PaymentEngineV3(db, defaultOptions, () => {}));
  const authHeader = { authorization: `Bearer ${adminToken}` };

  // 1) Taxi fallback records CourierTaxiFallback on CARD order; settle records actualTaxiSom & dsLossSom
  const z = await createZone({ adminId: ADMIN, name: `K5 Zona ${nonce}`, points: sq(0, 0) });
  zoneIds.push(z.id);
  await setZonePrices({ adminId: ADMIN, prices: [{ fromZoneId: z.id, toZoneId: z.id, priceSom: 9_000 }] });
  const rFallback = await db.restaurant.create({
    data: { slug: `k5-fb-${nonce}`, name: `K5 FB ${nonce}`, pickupAddress: 'Amir Temur 1', pickupLat: REST_LAT, pickupLng: REST_LNG, collectsToPlatform: true },
  });
  restaurantIds.push(rFallback.id);
  const cust = await db.customer.create({ data: { displayName: `K5 FB Mijoz ${nonce}`, phone: phone() } });
  customerIds.push(cust.id);

  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true, taxiBackup: true, sharePercent: 15, offerAt: 'ACCEPTED' } });
  const oFb = await makeCourierOrder({ restaurantId: rFallback.id, customerId: cust.id, cash: false, totalSom: 35_000, feeSom: 9_000, shareSom: 1_000, poolCardId: poolCard.id });
  const cycleStats = await runCourierDispatchCycle(new Date(), { onlyOrderId: oFb.order.id });
  assert.equal(cycleStats.fallbacksToTaxi, 1);

  const fbRow = await db.courierTaxiFallback.findFirstOrThrow({ where: { orderId: oFb.order.id } });
  assert.equal(fbRow.customerPaidFeeSom, 9_000);
  assert.equal(fbRow.actualTaxiSom, null);

  const settleRes = await app.inject({
    method: 'POST',
    url: `/api/v1/admin/courier-taxi-fallbacks/${fbRow.id}/settle`,
    headers: authHeader,
    payload: { actualTaxiSom: 14_000, note: 'Kechki tarif' },
  });
  assert.equal(settleRes.statusCode, 200);
  assert.equal(settleRes.json().dsLossSom, 5_000);

  // 2) Bulk platform cards helper: switches manual/own-card active restaurants, skips restaurant with open real CARD payment
  const rOwn = await db.restaurant.create({
    data: { slug: `k5-own-${nonce}`, name: `K5 Own ${nonce}`, collectsToPlatform: false, manualPaymentCheck: true, isActive: true },
  });
  const rBusy = await db.restaurant.create({
    data: { slug: `k5-busy-${nonce}`, name: `K5 Busy ${nonce}`, collectsToPlatform: false, manualPaymentCheck: false, isActive: true },
  });
  restaurantIds.push(rOwn.id, rBusy.id);

  const openCust = await db.customer.create({ data: { displayName: `K5 Open ${nonce}`, phone: phone() } });
  customerIds.push(openCust.id);
  const openOrder = await db.order.create({
    data: {
      restaurantId: rBusy.id,
      customerId: openCust.id,
      addressText: 'K5 Open',
      totalSom: 20_000,
      status: 'PAYMENT_PENDING',
      createdViaBot: true,
      paymentIsTest: false,
      payment: {
        create: { amountTiyin: 2_000_000n, isTest: false, method: 'CARD', status: 'QUEUED', restaurantId: rBusy.id },
      },
    },
  });
  orderIds.push(openOrder.id);

  // Snapshot other pre-existing active restaurants' collectsToPlatform/manualPaymentCheck so test leaves DB clean
  const preExisting = await db.restaurant.findMany({
    where: { isActive: true, id: { notIn: restaurantIds } },
    select: { id: true, collectsToPlatform: true, manualPaymentCheck: true },
  });
  try {
    const bulkRes = await app.inject({ method: 'POST', url: '/api/v1/admin/courier-settings/platform-cards', headers: authHeader, payload: {} });
    assert.equal(bulkRes.statusCode, 200);
    const bulk = bulkRes.json() as { switched: Array<{ id: string }>; skipped: Array<{ id: string; openPayments: number }> };
    assert.ok(bulk.switched.some(s => s.id === rOwn.id));
    assert.ok(bulk.skipped.some(s => s.id === rBusy.id && s.openPayments === 1));

    const rOwnAfter = await db.restaurant.findUniqueOrThrow({ where: { id: rOwn.id } });
    assert.deepEqual([rOwnAfter.collectsToPlatform, rOwnAfter.manualPaymentCheck], [true, false]);
    const rBusyAfter = await db.restaurant.findUniqueOrThrow({ where: { id: rBusy.id } });
    assert.equal(rBusyAfter.collectsToPlatform, false);
  } finally {
    for (const r of preExisting) {
      await db.restaurant.update({
        where: { id: r.id },
        data: { collectsToPlatform: r.collectsToPlatform, manualPaymentCheck: r.manualPaymentCheck },
      });
    }
  }

  await app.close();
});
