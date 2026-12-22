import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { placeOrder } from '../modules/orders/service.js';
import { performOrderAction } from '../modules/restaurant-orders/service.js';
import { autoConfirmRealOrders } from '../modules/restaurant-orders/auto.js';
import { completeDelivery } from '../modules/taxi/service.js';

// DS Admin "Boshqarish" (owner decision 2026-12-16): the administrator presses the restaurant's and the taxi operator's buttons through
// the same services, with the state guard, a race loser that changes nothing, and an audit that names him. ds_delivery_test only.
delete process.env.GMAIL_AUTO_CONFIRM;
process.env.MAX_OPEN_UNPAID_ORDERS = '0';
const ADMIN = String(randomInt(100000000000, 400000000000));
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
const { adminOrderAction } = await import('../modules/admin-orders/service.js');
const { mapOrderRows, ORDER_SELECT } = await import('../modules/admin-today/orders.js');

const db = new PrismaClient();
const engine = new PaymentEngineV3(db, defaultOptions, () => {});
const nonce = randomUUID().slice(0, 8);
const customerTg = String(randomInt(700000000001, 800000000000));
const operatorTg = String(randomInt(900000000001, 990000000000));
let restaurantId = '';
let taxiId = '';
let courierId = '';
let last4 = '';

async function paidOrder(): Promise<{ id: string; code: string }> {
  await db.payment.updateMany({ where: { restaurantId, status: { in: ['AWAITING', 'QUEUED'] } }, data: { status: 'CANCELLED' } });
  const p = await db.product.create({ data: { restaurantId, name: `P${randomUUID().slice(0, 6)}`, priceSom: randomInt(10_000, 900_000), isAvailable: true } });
  const o = await placeOrder(engine, {
    restaurantId, telegramUserId: customerTg, customerName: 'T', phone: '+998901234567', addressText: 'Manzil', deliveryLat: 41.3, deliveryLng: 69.2,
    taxiCompanyId: taxiId, checkoutKey: randomUUID(), createdViaBot: true, paymentMode: 'REAL', items: [{ productId: p.id, quantity: 1 }],
  });
  const pay = await db.payment.findFirstOrThrow({ where: { orderId: o!.id } });
  const m = await engine.ingestGmail(`ao-${randomUUID()}`, { cardLast4: last4, amountTiyin: pay.amountTiyin, occurredAt: new Date(), emailReceivedAt: new Date(Date.now() + 1000), minutePrecision: true, trustedSender: true });
  assert.equal(m.status, 'MATCHED_UNVERIFIED', String(m.reason));
  assert.ok((await autoConfirmRealOrders(100)).confirmed.includes(o!.id));
  const row = await order(o!.id);
  assert.equal(row.status, 'PREPARING');
  return { id: row.id, code: row.code };
}
const order = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const act = (
  code: string,
  action: Parameters<typeof adminOrderAction>[1]['action'],
  expectedStatus: string,
  admin = ADMIN,
  extra: Partial<Parameters<typeof adminOrderAction>[1]> = {},
) => adminOrderAction(engine, { adminTelegramId: admin, code, action, expectedStatus, reason: 'APP_DOWN', note: 'Restoran ilovasi ochilmayapti', ...extra });
const view = async (id: string) => (await mapOrderRows(await db.order.findMany({ where: { id }, select: ORDER_SELECT })))[0]!;

before(async () => {
  await db.$connect();
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  restaurantId = (await db.restaurant.create({ data: { slug: `ao-${nonce}`, name: `AO ${nonce}`, pickupAddress: 'P' } })).id;
  taxiId = (await db.taxiCompany.create({ data: { name: `AO Taxi ${randomUUID()}`, operatorTelegramUserId: operatorTg, isActive: true } })).id;
  courierId = (await db.courier.create({ data: { name: `AO Courier ${nonce}`, phone: `+99890${randomInt(1000000, 9999999)}`, transport: 'FOOT', passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$test$test', createdBy: ADMIN, isActive: true } })).id;
  for (;;) { last4 = String(randomInt(1000, 10000)); if (!(await db.card.findUnique({ where: { last4 } }))) break; }
  await db.card.create({ data: { restaurantId, last4, isTest: false } });
});

after(async () => {
  const orders = (await db.order.findMany({ where: { restaurantId }, select: { id: true } })).map(o => o.id);
  const pays = await db.payment.findMany({ where: { restaurantId }, select: { id: true } });
  const cards = await db.card.findMany({ where: { restaurantId }, select: { id: true } });
  await db.$transaction(async tx => {
    await tx.$executeRaw`SELECT set_config('ds.ledger_cleanup', 'on', true)`;
    await tx.courierLedgerEntry.deleteMany({ where: { courierId } });
    await tx.commissionEvent.deleteMany({ where: { entry: { restaurantId } } });
    await tx.commissionEntry.deleteMany({ where: { restaurantId } });
    await tx.adminAuditEvent.deleteMany({ where: { targetId: { in: orders } } }); // the audit trail is append-only too
  });
  await db.courierOffer.deleteMany({ where: { delivery: { orderId: { in: orders } } } });
  await db.courierDelivery.deleteMany({ where: { orderId: { in: orders } } });
  await db.courier.deleteMany({ where: { id: courierId } });
  await db.notificationLog.deleteMany({ where: { orderId: { in: orders } } });
  await db.taxiDispatch.deleteMany({ where: { orderId: { in: orders } } });
  await db.refundRequest.deleteMany({ where: { orderId: { in: orders } } });
  await db.paymentEvent.deleteMany({ where: { paymentId: { in: pays.map(p => p.id) } } });
  await db.payment.deleteMany({ where: { id: { in: pays.map(p => p.id) } } });
  await db.incomingTransaction.deleteMany({ where: { cardLast4: last4 } });
  await db.cardCooldown.deleteMany({ where: { cardId: { in: cards.map(c => c.id) } } });
  await db.card.deleteMany({ where: { restaurantId } });
  await db.order.deleteMany({ where: { restaurantId } });
  await db.customer.deleteMany({ where: { telegramUserId: customerTg } });
  await db.product.deleteMany({ where: { restaurantId } });
  await db.restaurant.deleteMany({ where: { id: restaurantId } });
  await db.taxiCompany.deleteMany({ where: { id: taxiId } });
  await db.$disconnect();
});

test('only administrators; the order must still be as he saw it and the button must be on offer', async () => {
  const o = await paidOrder();
  await assert.rejects(act(o.code, 'MARK_READY', 'PREPARING', String(randomInt(500000000000, 600000000000))), /ADMIN_RUXSAT_YOQ/);
  assert.deepEqual(await act('ZZZZZZZ', 'MARK_READY', 'PREPARING'), { ok: false, httpStatus: 404, error: 'NOT_FOUND' });
  assert.deepEqual(await act(o.code, 'MARK_READY', 'PAYMENT_CONFIRMED'), { ok: false, httpStatus: 409, error: 'STALE', status: 'PREPARING' });
  assert.deepEqual(await act(o.code, 'TAXI_DELIVERED', 'PREPARING'), { ok: false, httpStatus: 409, error: 'INVALID_STATE', status: 'PREPARING' });
  assert.equal((await order(o.id)).status, 'PREPARING', 'nothing changed');
  assert.equal(await db.orderEvent.count({ where: { orderId: o.id, actorType: 'ADMIN' } }), 0);
});

test('"Tayyor" for the restaurant: same transition, audited with the administrator and his reason', async () => {
  const o = await paidOrder();
  assert.deepEqual((await view(o.id)).adminActions, ['MARK_READY', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  assert.deepEqual(await act(o.code, 'MARK_READY', 'PREPARING'), { ok: true, status: 'READY' });
  const row = await order(o.id);
  assert.equal(row.status, 'READY');
  const mine = await db.orderEvent.findFirstOrThrow({ where: { orderId: o.id, action: 'ADMIN_ACTION' } });
  assert.equal(mine.actorTelegramId, `admin:${ADMIN}`);
  assert.deepEqual([mine.fromStatus, mine.toStatus], ['PREPARING', 'READY']);
  assert.deepEqual(mine.details, { action: 'MARK_READY', reason: 'APP_DOWN', note: 'Restoran ilovasi ochilmayapti' });
  const ready = await db.orderEvent.findFirstOrThrow({ where: { orderId: o.id, toStatus: 'READY', action: { not: 'ADMIN_ACTION' } } });
  assert.equal(ready.actorTelegramId, `admin:${ADMIN}`, 'the restaurant transition itself names the administrator');
  assert.equal(await db.adminAuditEvent.count({ where: { targetId: o.id, action: 'ORDER_MARK_READY', actorId: ADMIN } }), 1);
});

test('administrator and restaurant press "Tayyor" together: the order becomes READY once', async () => {
  const o = await paidOrder();
  const [a, r] = await Promise.all([
    act(o.code, 'MARK_READY', 'PREPARING'),
    performOrderAction(engine, restaurantId, o.id, 'MARK_READY', { expectedStatus: 'PREPARING' }),
  ]);
  assert.ok(a.ok || r.ok);
  assert.equal((await order(o.id)).status, 'READY');
  assert.equal(await db.orderEvent.count({ where: { orderId: o.id, fromStatus: 'PREPARING', toStatus: 'READY', action: { not: 'ADMIN_ACTION' } } }), 1);
  assert.ok(await db.orderEvent.count({ where: { orderId: o.id, action: 'ADMIN_ACTION' } }) <= 1);
});

test('taxi buttons for a silent operator: accepted, driver sent, delivered; the delivery is the administrator\'s', async () => {
  const o = await paidOrder();
  assert.deepEqual(await act(o.code, 'MARK_READY', 'PREPARING'), { ok: true, status: 'READY' });
  let d = await db.taxiDispatch.findFirst({ where: { orderId: o.id }, orderBy: { attemptNo: 'desc' } });
  if (!d) d = await db.taxiDispatch.create({ data: { orderId: o.id, taxiCompanyId: taxiId, attemptNo: 1, dueAt: new Date(), status: 'SCHEDULED' } });
  await db.taxiDispatch.update({ where: { id: d.id }, data: { status: 'REQUESTED' } }); // the request reached the operator, who is silent
  assert.deepEqual((await view(o.id)).adminActions, ['TAXI_ACCEPT', 'BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  assert.deepEqual(await act(o.code, 'TAXI_ACCEPT', 'READY'), { ok: true, status: 'READY' });
  assert.deepEqual((await view(o.id)).adminActions, ['TAXI_SENT', 'BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  assert.deepEqual(await act(o.code, 'TAXI_SENT', 'READY'), { ok: true, status: 'READY' });
  assert.deepEqual(await act(o.code, 'TAXI_SENT', 'READY'), { ok: false, httpStatus: 409, error: 'INVALID_STATE', status: 'READY' }, 'a second tap changes nothing');
  assert.deepEqual((await view(o.id)).adminActions, ['TAXI_DELIVERED', 'BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  assert.deepEqual(await act(o.code, 'TAXI_DELIVERED', 'READY'), { ok: true, status: 'COMPLETED' });
  const dispatch = await db.taxiDispatch.findUniqueOrThrow({ where: { id: d.id } });
  assert.equal(dispatch.status, 'DELIVERED');
  assert.equal(dispatch.deliveredBy, `admin:${ADMIN}`);
  const delivered = await db.orderEvent.findFirstOrThrow({ where: { orderId: o.id, action: 'DELIVERY_CONFIRMED' } });
  assert.equal(delivered.actorType, 'ADMIN');
  assert.deepEqual(await act(o.code, 'TAXI_DELIVERED', 'COMPLETED'), { ok: false, httpStatus: 409, error: 'INVALID_STATE', status: 'COMPLETED' });
  assert.equal(await db.orderEvent.count({ where: { orderId: o.id, action: 'DELIVERY_CONFIRMED' } }), 1);
});

test('declined taxi dispatch: admin can mark delivered directly (operator still cannot) or mark driver sent first', async () => {
  const o1 = await paidOrder();
  assert.deepEqual(await act(o1.code, 'MARK_READY', 'PREPARING'), { ok: true, status: 'READY' });
  const d1 = await db.taxiDispatch.findFirst({ where: { orderId: o1.id }, orderBy: { attemptNo: 'desc' } })
    ?? await db.taxiDispatch.create({ data: { orderId: o1.id, taxiCompanyId: taxiId, attemptNo: 1, dueAt: new Date(), status: 'DECLINED' } });
  await db.taxiDispatch.update({ where: { id: d1.id }, data: { status: 'DECLINED' } });
  assert.deepEqual((await view(o1.id)).adminActions, ['TAXI_SENT', 'TAXI_DELIVERED', 'BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
  await assert.rejects(completeDelivery({ actorTelegramId: operatorTg, dispatchId: d1.id }), /TAKSI_HALI_YUBORILMAGAN/);
  assert.deepEqual(await act(o1.code, 'TAXI_DELIVERED', 'READY'), { ok: true, status: 'COMPLETED' });
  const done1 = await db.taxiDispatch.findUniqueOrThrow({ where: { id: d1.id } });
  assert.equal(done1.status, 'DELIVERED');
  assert.equal(done1.deliveredBy, `admin:${ADMIN}`);
  const ev1 = await db.orderEvent.findFirstOrThrow({ where: { orderId: o1.id, action: 'DELIVERY_CONFIRMED' } });
  assert.equal(ev1.actorType, 'ADMIN');
  assert.equal(await db.orderEvent.count({ where: { orderId: o1.id, action: 'ADMIN_ACTION' } }), 2);

  const o2 = await paidOrder();
  assert.deepEqual(await act(o2.code, 'MARK_READY', 'PREPARING'), { ok: true, status: 'READY' });
  const d2 = await db.taxiDispatch.findFirst({ where: { orderId: o2.id }, orderBy: { attemptNo: 'desc' } })
    ?? await db.taxiDispatch.create({ data: { orderId: o2.id, taxiCompanyId: taxiId, attemptNo: 1, dueAt: new Date(), status: 'DECLINED' } });
  await db.taxiDispatch.update({ where: { id: d2.id }, data: { status: 'DECLINED' } });
  assert.deepEqual(await act(o2.code, 'TAXI_SENT', 'READY'), { ok: true, status: 'READY' });
  assert.equal((await db.taxiDispatch.findUniqueOrThrow({ where: { id: d2.id } })).status, 'ASSIGNED');
  assert.deepEqual((await view(o2.id)).adminActions, ['TAXI_DELIVERED', 'BACK_TO_PREPARING', 'ASSIGN_COURIER', 'SWITCH_TO_TAXI']);
});

test('full control: switch taxi -> courier -> deliver -> reopen -> switch to taxi -> deliver', async () => {
  const o = await paidOrder();
  assert.deepEqual(await act(o.code, 'MARK_READY', 'PREPARING'), { ok: true, status: 'READY' });
  assert.deepEqual(await act(o.code, 'ASSIGN_COURIER', 'READY', ADMIN, { courierId, deliveryFeeSom: 10_000 }), { ok: true, status: 'READY' });
  let row = await order(o.id);
  assert.equal(row.deliveryMode, 'COURIER');
  assert.equal(row.courierFeeSom, 10_000);
  assert.deepEqual(await act(o.code, 'COURIER_DELIVERED', 'READY'), { ok: true, status: 'COMPLETED' });
  assert.equal((await order(o.id)).status, 'COMPLETED');
  assert.deepEqual((await view(o.id)).adminActions, ['REOPEN_ORDER']);

  assert.deepEqual(await act(o.code, 'REOPEN_ORDER', 'COMPLETED'), { ok: true, status: 'READY' });
  assert.equal((await order(o.id)).status, 'READY');
  assert.deepEqual(await act(o.code, 'SWITCH_TO_TAXI', 'READY', ADMIN, { taxiCompanyId: taxiId }), { ok: true, status: 'READY' });
  row = await order(o.id);
  assert.equal(row.deliveryMode, 'TAXI');
  const d = await db.taxiDispatch.findFirstOrThrow({ where: { orderId: o.id }, orderBy: { attemptNo: 'desc' } });
  await db.taxiDispatch.update({ where: { id: d.id }, data: { status: 'ASSIGNED' } });
  assert.deepEqual(await act(o.code, 'TAXI_DELIVERED', 'READY'), { ok: true, status: 'COMPLETED' });
  assert.equal((await order(o.id)).status, 'COMPLETED');
});
