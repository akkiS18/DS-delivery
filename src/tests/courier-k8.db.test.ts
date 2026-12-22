import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { setAdminMessenger } from '../modules/admin-auth/messenger.js';
import { adminMarkCourierLost, createCourier } from '../modules/courier/admin.js';
import { _resetLiveLocations } from '../modules/courier/live-location.js';
import { acceptCourierOffer, completeCourierDelivery, getCourierState, markCourierPickedUp, setCourierDuty } from '../modules/courier/runtime.js';
import { adminAddCourierStrike, adminRevokeCourierStrike, adminUnblockCourier, listCourierStrikes } from '../modules/courier/strikes.js';
import { createCourierTestOrder } from '../modules/courier/test-order.js';
import { computePendingDeliveryStats, recordCourierTrack, STATS_DELAY_MS } from '../modules/courier/track.js';
import { runCourierWatchdogCycle, switchOffIfMissedOffers } from '../modules/courier/watchdog.js';
import { BLOCK_FOREVER, SILENT_ALERT_MS, SILENT_ESCALATE_ASSIGNED_MS, SILENT_ESCALATE_MS } from '../modules/courier/watchdog-rules.js';

// DS Kuryer K8 DB tests: silent courier alert -> automatic return to the search (+ strike, once, also under concurrency), silent after
// pickup -> escalation, "Kuryer yo'qoldi" (LOST, debt in the ledger, block, redispatch, idempotent), strikes and blocks, missed offers,
// GPS track window filtering + dedupe + mock flag, and the route summary.
const ADMIN = String(randomInt(600000000001, 700000000000));
const savedAdmin = process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;

const db = new PrismaClient();
const nonce = randomUUID().slice(0, 8);
const phone = () => `+99894${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;
const courierIds: string[] = [];
const orderIds: string[] = [];
const restaurantIds: string[] = [];
const sent: string[] = [];
const T0 = new Date(Date.now() - 2 * 3_600_000);
const at = (ms: number): Date => new Date(T0.getTime() + ms);

const BASE_LAT = 30 + randomInt(0, 20_000) / 1000;
const BASE_LNG = 100 + randomInt(0, 20_000) / 1000;
const r6 = (n: number): number => Number(n.toFixed(6));
let restaurantId = '';

before(async () => {
  await db.$connect();
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  setAdminMessenger(async (_to, text) => { sent.push(text); });
  const r = await db.restaurant.create({
    data: {
      slug: `k8-${nonce}`, name: `K8 Rest ${nonce}`, pickupAddress: 'Navoiy 8', pickupPhone: '+998901234568',
      pickupLat: r6(BASE_LAT), pickupLng: r6(BASE_LNG),
    },
  });
  restaurantId = r.id;
  restaurantIds.push(r.id);
});

after(async () => {
  setAdminMessenger(null);
  _resetLiveLocations();
  if (savedAdmin === undefined) delete process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
  else process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = savedAdmin;
  await db.$transaction(async tx => {
    await tx.$executeRaw`SELECT set_config('ds.ledger_cleanup', 'on', true)`;
    await tx.courierLedgerEntry.deleteMany({ where: { OR: [{ orderId: { in: orderIds } }, { courierId: { in: courierIds } }] } });
    await tx.commissionEvent.deleteMany({ where: { entry: { orderId: { in: orderIds } } } });
    await tx.commissionEntry.deleteMany({ where: { orderId: { in: orderIds } } });
  });
  await db.courierStrike.deleteMany({ where: { courierId: { in: courierIds } } });
  await db.courierTrackPoint.deleteMany({ where: { courierId: { in: courierIds } } });
  await db.courierOffer.deleteMany({ where: { OR: [{ courierId: { in: courierIds } }, { delivery: { orderId: { in: orderIds } } }] } });
  await db.courierDelivery.deleteMany({ where: { orderId: { in: orderIds } } });
  await db.paymentEvent.deleteMany({ where: { payment: { orderId: { in: orderIds } } } });
  await db.payment.deleteMany({ where: { orderId: { in: orderIds } } });
  await db.orderEvent.deleteMany({ where: { orderId: { in: orderIds } } });
  await db.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
  await db.order.deleteMany({ where: { id: { in: orderIds } } });
  await db.courier.deleteMany({ where: { id: { in: courierIds } } });
  await db.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
  await db.$disconnect();
});

async function makeCourier(now: Date) {
  const c = await createCourier({ adminId: ADMIN, name: `K8 ${nonce}`, phone: phone(), transport: 'MOTO' });
  courierIds.push(c.id);
  await setCourierDuty({ courierId: c.id, online: true, lat: r6(BASE_LAT + 0.001), lng: r6(BASE_LNG + 0.001), now });
  return c;
}

async function assignedOrder(courierId: string, now: Date, paymentMethod: 'CARD' | 'CASH' = 'CARD') {
  const o = await createCourierTestOrder({ adminId: ADMIN, paymentMethod, restaurantId, courierId, now, totalSom: 50_000, deliveryFeeSom: 10_000, env: { NODE_ENV: 'test', BOT_PAYMENT_MODE: 'MOCK' } });
  orderIds.push(o.orderId);
  // A test order for a named courier is only offered to them (since 27bc75a); these tests start from an accepted one.
  assert.equal(o.deliveryStatus, 'OFFERED');
  const offer = await db.courierOffer.findFirstOrThrow({ where: { courierId, delivery: { orderId: o.orderId } }, select: { id: true } });
  await acceptCourierOffer({ courierId, offerId: offer.id, now });
  return o;
}

test('silent after "Olaman": alert at 3 min, ONE stronger alert at 5 min even when two cycles race; nothing changes automatically (owner 2026-12-05)', async () => {
  _resetLiveLocations();
  const c = await makeCourier(T0);
  const o = await assignedOrder(c.id, T0);

  await runCourierWatchdogCycle(at(SILENT_ALERT_MS - 1000));
  let d = await db.courierDelivery.findUniqueOrThrow({ where: { id: o.deliveryId } });
  assert.equal(d.silentAlertedAt, null);

  await runCourierWatchdogCycle(at(SILENT_ALERT_MS + 1000));
  d = await db.courierDelivery.findUniqueOrThrow({ where: { id: o.deliveryId } });
  assert.ok(d.silentAlertedAt, 'first silence alert stamped');
  assert.ok(sent.some(t => t.includes('Kuryer jim') && t.includes(o.orderCode)));

  await Promise.all([runCourierWatchdogCycle(at(SILENT_ESCALATE_ASSIGNED_MS + 1000)), runCourierWatchdogCycle(at(SILENT_ESCALATE_ASSIGNED_MS + 1000))]);
  d = await db.courierDelivery.findUniqueOrThrow({ where: { id: o.deliveryId } });
  assert.equal(d.status, 'ASSIGNED', 'still his: the admin decides');
  assert.equal(d.courierId, c.id);
  assert.ok(d.silentEscalatedAt);
  assert.equal(await db.orderEvent.count({ where: { orderId: o.orderId, action: 'COURIER_SILENT_ESCALATED' } }), 1);
  assert.ok(sent.some(t => t.includes('taomni hali olmagan') && t.includes('Qaror sizda')));
  assert.equal(await db.courierStrike.count({ where: { courierId: c.id } }), 0, 'no automatic strike');
  const courier = await db.courier.findUniqueOrThrow({ where: { id: c.id } });
  assert.equal(courier.isOnline, true);
  assert.equal(courier.dutyOffReason, null);

  // Much later still silent: no more alerts for this episode.
  const before = sent.length;
  await runCourierWatchdogCycle(at(30 * 60_000));
  const later = sent.filter((t, i) => i >= before && t.includes(o.orderCode));
  assert.deepEqual(later.filter(t => !t.startsWith('⏰')), [], `no more silence alerts: ${later.join(' | ')}`);

  // The admin chooses "Kuryer yo'qoldi" before pickup: back to the search with one strike.
  const r = await adminMarkCourierLost({ adminId: ADMIN, deliveryId: o.deliveryId, redispatch: true, now: at(31 * 60_000) });
  assert.equal(r.outcome, 'RESEARCH');
  d = await db.courierDelivery.findUniqueOrThrow({ where: { id: o.deliveryId } });
  assert.equal(d.status, 'SEARCHING');
  assert.equal(d.courierId, null);
  const strikes = await db.courierStrike.findMany({ where: { courierId: c.id } });
  assert.equal(strikes.length, 1);
  assert.equal(strikes[0].kind, 'SILENT_ABANDON');
  const state = await getCourierState(c.id, at(31 * 60_000 + 1000));
  assert.equal(state.duty.offReason, 'SILENT');
  assert.equal(state.duty.activeStrikes, 1);
});

test('a fresh GPS ping inside the window prevents the escalation; GPS back after an alert sends "qaytdi"', async () => {
  _resetLiveLocations();
  const c = await makeCourier(T0);
  const o = await assignedOrder(c.id, T0);
  await runCourierWatchdogCycle(at(SILENT_ALERT_MS + 1000));
  await db.courier.update({ where: { id: c.id }, data: { lastLocationAt: at(SILENT_ALERT_MS + 20_000) } });
  await runCourierWatchdogCycle(at(SILENT_ALERT_MS + 30_000));
  const d = await db.courierDelivery.findUniqueOrThrow({ where: { id: o.deliveryId } });
  assert.equal(d.status, 'ASSIGNED');
  assert.equal(d.silentAlertedAt, null);
  assert.equal(await db.orderEvent.count({ where: { orderId: o.orderId, action: 'COURIER_BACK' } }), 1);
});

test('silent after "Taomni oldim": never unassigned, escalated at 15 min; then "Kuryer yo\'qoldi" with redispatch (card debt, block, idempotent)', async () => {
  _resetLiveLocations();
  const c = await makeCourier(T0);
  const o = await assignedOrder(c.id, T0, 'CARD');
  await markCourierPickedUp({ courierId: c.id, deliveryId: o.deliveryId, now: at(60_000) });

  await runCourierWatchdogCycle(at(60_000 + SILENT_ESCALATE_ASSIGNED_MS + 1000));
  let d = await db.courierDelivery.findUniqueOrThrow({ where: { id: o.deliveryId } });
  assert.equal(d.status, 'PICKED_UP');
  assert.ok(d.silentAlertedAt);
  await runCourierWatchdogCycle(at(60_000 + SILENT_ESCALATE_MS + 1000));
  d = await db.courierDelivery.findUniqueOrThrow({ where: { id: o.deliveryId } });
  assert.ok(d.silentEscalatedAt);

  const lostAt = at(60_000 + SILENT_ESCALATE_MS + 5000);
  const [r1, r2] = await Promise.all([
    adminMarkCourierLost({ adminId: ADMIN, deliveryId: o.deliveryId, redispatch: true, now: lostAt }),
    adminMarkCourierLost({ adminId: ADMIN, deliveryId: o.deliveryId, redispatch: true, now: lostAt }),
  ]);
  assert.equal([r1, r2].filter(r => r.changed).length, 1, 'exactly one call marks it lost');
  const won = r1.changed ? r1 : r2;
  assert.equal(won.outcome, 'LOST');
  assert.equal(won.debtSom, 50_000);
  assert.equal(won.redispatched, true);

  d = await db.courierDelivery.findUniqueOrThrow({ where: { id: o.deliveryId } });
  assert.equal(d.status, 'LOST');
  assert.equal(d.lostDebtSom, 50_000);
  const ledger = await db.courierLedgerEntry.findMany({ where: { deliveryId: o.deliveryId } });
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].kind, 'LOST_ORDER');
  assert.equal(ledger[0].dsShareDebtDeltaSom, 50_000);
  const fresh = await db.courierDelivery.findMany({ where: { orderId: o.orderId, status: 'SEARCHING' } });
  assert.equal(fresh.length, 1, 'one new search for the same order');
  const courier = await db.courier.findUniqueOrThrow({ where: { id: c.id } });
  assert.equal(courier.blockedUntil?.getTime(), BLOCK_FOREVER.getTime());

  await assert.rejects(setCourierDuty({ courierId: c.id, online: true, lat: BASE_LAT, lng: BASE_LNG, now: lostAt }), /KURYER_BLOKLANGAN/);
  const again = await adminMarkCourierLost({ adminId: ADMIN, deliveryId: o.deliveryId, redispatch: true, now: lostAt });
  assert.equal(again.changed, false);
  assert.equal(await db.courierDelivery.count({ where: { orderId: o.orderId } }), 2);

  assert.equal((await adminUnblockCourier({ adminId: ADMIN, courierId: c.id, now: lostAt })).changed, true);
  await setCourierDuty({ courierId: c.id, online: true, lat: BASE_LAT, lng: BASE_LNG, now: lostAt });
});

test('"Kuryer yo\'qoldi" on a cash order writes no debt (he paid the restaurant himself)', async () => {
  const c = await makeCourier(T0);
  const o = await assignedOrder(c.id, T0, 'CASH');
  await markCourierPickedUp({ courierId: c.id, deliveryId: o.deliveryId, now: at(60_000) });
  const r = await adminMarkCourierLost({ adminId: ADMIN, deliveryId: o.deliveryId, redispatch: false, now: at(120_000) });
  assert.equal(r.debtSom, 0);
  assert.equal(r.redispatched, false);
  assert.equal(await db.courierLedgerEntry.count({ where: { deliveryId: o.deliveryId } }), 0);
});

test('strikes: 2 in 30 days = 24 h block, revoke does not unblock by itself, unauthorized admin refused', async () => {
  const c = await makeCourier(T0);
  const now = at(0);
  const s1 = await adminAddCourierStrike({ adminId: ADMIN, courierId: c.id, kind: 'LATE', now });
  assert.equal(s1.level, 'WARN');
  assert.equal(s1.blockedUntil, null);
  const s2 = await adminAddCourierStrike({ adminId: ADMIN, courierId: c.id, kind: 'CUSTOMER_COMPLAINT', note: 'qo‘pol', now });
  assert.equal(s2.level, 'BLOCK_24H');
  assert.equal(s2.blockedUntil?.getTime(), now.getTime() + 24 * 3_600_000);
  const list = await listCourierStrikes(ADMIN, c.id, now);
  assert.equal(list.activeStrikes, 2);
  assert.equal(list.blocked, true);
  const revoked = await adminRevokeCourierStrike({ adminId: ADMIN, strikeId: list.strikes[0].id, now });
  assert.equal(revoked.changed, true);
  assert.equal((await adminRevokeCourierStrike({ adminId: ADMIN, strikeId: list.strikes[0].id, now })).changed, false);
  assert.equal((await listCourierStrikes(ADMIN, c.id, now)).blocked, true);
  await assert.rejects(adminAddCourierStrike({ adminId: '1', courierId: c.id, kind: 'LATE', now }), /ADMIN_RUXSAT_YOQ/);
  await assert.rejects(adminAddCourierStrike({ adminId: ADMIN, courierId: c.id, kind: 'NOPE', now }), /STRIKE_TURI_NOTOGRI/);
});

test('3 unanswered offers in a row switch the courier off; offers before he came back online do not count', async () => {
  const c = await makeCourier(T0);
  const o = await assignedOrder(c.id, T0);
  const mk = (ms: number, status: string, attemptNo: number) => db.courierOffer.create({
    data: { deliveryId: o.deliveryId, courierId: c.id, attemptNo, roundNo: 50 + attemptNo, status, offeredAt: at(ms), expiresAt: at(ms + 40_000), respondedAt: at(ms + 40_000) },
  });
  await mk(-60_000, 'EXPIRED', 1); // before onlineSince (T0): must not count
  await mk(1_000, 'EXPIRED', 2);
  await mk(2_000, 'EXPIRED', 3);
  assert.equal(await switchOffIfMissedOffers(c.id, at(100_000)), false);
  await mk(3_000, 'EXPIRED', 4);
  assert.equal(await switchOffIfMissedOffers(c.id, at(100_000)), true);
  const courier = await db.courier.findUniqueOrThrow({ where: { id: c.id } });
  assert.equal(courier.isOnline, false);
  assert.equal(courier.dutyOffReason, 'MISSED_OFFERS');
  await setCourierDuty({ courierId: c.id, online: true, lat: BASE_LAT, lng: BASE_LNG, now: at(200_000) });
  assert.equal((await db.courier.findUniqueOrThrow({ where: { id: c.id } })).dutyOffReason, null);
  assert.equal(await switchOffIfMissedOffers(c.id, at(210_000)), false, 'old misses do not switch him off again');
});

test('track: only points inside his delivery window are kept, a re-sent batch adds nothing, mock marks the delivery; route summary after close', async () => {
  _resetLiveLocations();
  const c = await makeCourier(T0);
  const o = await assignedOrder(c.id, T0);
  const pts = Array.from({ length: 30 }, (_, i) => ({
    lat: r6(BASE_LAT + i * 0.0005), lng: r6(BASE_LNG), at: at(i * 10_000).getTime(), accuracy: 8, speed: 6, mock: i === 25,
  }));
  const idle = { lat: BASE_LAT, lng: BASE_LNG, at: at(-600_000).getTime(), accuracy: 5 };
  const now = at(400_000);
  const r1 = await recordCourierTrack({ courierId: c.id, points: [idle, ...pts], now });
  assert.equal(r1.accepted, 30);
  assert.equal(r1.dropped, 1, 'idle-time point is not stored');
  assert.equal(r1.mock, true);
  await recordCourierTrack({ courierId: c.id, points: pts, now });
  assert.equal(await db.courierTrackPoint.count({ where: { courierId: c.id } }), 30);
  const marked = await db.courierDelivery.findUniqueOrThrow({ where: { id: o.deliveryId } });
  assert.equal(marked.mockDetected, true);
  assert.ok((await db.courier.findUniqueOrThrow({ where: { id: c.id } })).mockSeenAt);

  await markCourierPickedUp({ courierId: c.id, deliveryId: o.deliveryId, now: at(100_000) });
  const done = await completeCourierDelivery({
    courierId: c.id, deliveryId: o.deliveryId, lat: (await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).deliveryLat!,
    lng: (await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).deliveryLng!, now: at(290_000),
  });
  assert.equal(done.changed, true);
  assert.equal(done.suspicious, true, 'mock during the delivery makes it suspicious even at the door');

  await db.courierDelivery.update({ where: { id: o.deliveryId }, data: { updatedAt: at(290_000) } });
  await computePendingDeliveryStats(new Date(at(290_000).getTime() + STATS_DELAY_MS + 1000), 500);
  const d = await db.courierDelivery.findUniqueOrThrow({ where: { id: o.deliveryId } });
  assert.ok(d.statsComputedAt);
  assert.equal(d.toRestaurantSec, 100);
  assert.equal(d.toCustomerSec, 190);
  assert.equal(d.transport, 'MOTO');
  assert.ok(d.toCustomerDistanceM && d.toCustomerDistanceM > 900, `leg 2 ${d.toCustomerDistanceM}`);
  assert.equal(d.mockPoints, 1);
  assert.ok(d.toCustomerRoute);
});
