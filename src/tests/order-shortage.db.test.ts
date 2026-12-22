import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../app.js';
import { computeAttention } from '../modules/admin-attention/service.js';
import { adminOrderAction } from '../modules/admin-orders/service.js';
import { accrueCommissionTx } from '../modules/commission/ledger.js';
import { customerOrderView, loadCustomerOrder } from '../modules/miniapp/views.js';
import { cancelForShortage, keepRest, leaveTopUp, quoteChange, sweepShortages, type Answerer } from '../modules/order-shortage/service.js';
import { placeOrder } from '../modules/orders/service.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { attemptKey, setRestaurantPassword } from '../modules/restaurant-auth/service.js';
import { advanceMockOrder } from '../modules/restaurant-orders/auto.js';
import { getOrderView } from '../modules/restaurant-orders/service.js';

// "Bitta taom tugagan": ask, change, pay the difference, cancel. ds_delivery_test only, MOCK payments; deletes only its own rows.
delete process.env.RESTAURANT_MANUAL_ACCEPTANCE;
delete process.env.COMMISSION_FLAT_SOM;
process.env.MAX_OPEN_UNPAID_ORDERS = '0';
process.env.RESTAURANT_LOGIN_MAX_FAILURES = '50';
process.env.RESTAURANT_LOGIN_IP_MAX_FAILURES = '1000';
const db = new PrismaClient();
const engine = new PaymentEngineV3(db, { ...defaultOptions, amountCooldownMs: 0 } as typeof defaultOptions, () => {});
const app = buildApp(engine);
const nonce = randomUUID().slice(0, 8);
const slugs = [`short-a-${nonce}`, `short-b-${nonce}`];
const PW = `Short-${randomUUID()}`;
const ip = `10.79.${randomInt(1, 250)}.${randomInt(1, 250)}`;
const ADMIN = String(randomInt(100000000001, 200000000000));
const savedAdmin = process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
const tgs: string[] = [];
const r: string[] = []; const tokens: string[] = []; const last4: string[] = [];
const p: Record<string, string> = {};
let taxiId = '';
const none = { quantities: {}, add: [] };

const newTg = () => { const t = String(randomInt(700000000001, 800000000000)); tgs.push(t); return t; };
const me = (tg: string): Answerer => ({ kind: 'CUSTOMER', owner: tg, label: tg });
const post = (id: string, path: string, body: object = {}, i = 0) => app.inject({ method: 'POST', url: `/api/v1/restaurant/orders/${id}/${path}`, headers: { authorization: `Bearer ${tokens[i]}` }, payload: body });
const code = async (x: Promise<unknown>) => x.then(() => 'OK', (e: Error) => e.message);
const row = (id: string) => db.order.findUniqueOrThrow({ where: { id }, include: { payment: true, items: { where: { supersededAt: null } }, shortages: { orderBy: { askedAt: 'asc' } }, refundRequests: { orderBy: { number: 'asc' } } } });
const item = async (id: string, name: string) => (await row(id)).items.find(i => i.name === `${name}-${nonce}`)!.id;

/** 2 osh (25 000) + 1 salat (17 000) + 1 non (3 000) = 70 000 + whatever fee this database charges. */
async function paid(opts: { cash?: boolean } = {}) {
  const tg = newTg();
  const o = (await placeOrder(engine, {
    restaurantId: r[0]!, telegramUserId: tg, customerName: 'T', phone: '+998901234567', addressText: 'Test manzil', taxiCompanyId: taxiId, checkoutKey: randomUUID(), createdViaBot: true,
    paymentMode: 'MOCK', items: [{ productId: p.osh!, quantity: 2 }, { productId: p.salat!, quantity: 1 }, { productId: p.non!, quantity: 1 }], ...(opts.cash ? { paymentMethod: 'CASH' as const } : {}),
  }))!;
  if (!opts.cash) {
    const pay = await db.payment.findUniqueOrThrow({ where: { orderId: o.id }, include: { card: true } });
    assert.equal(pay.status, 'AWAITING');
    await engine.ingestMock(pay.amountTiyin, pay.card!.last4);
    await advanceMockOrder(o.id);
    assert.equal((await row(o.id)).status, 'PREPARING');
  }
  return { id: o.id, code: o.code, tg };
}
const view = async (o: { id: string; tg: string }) => customerOrderView((await loadCustomerOrder(o.tg, o.id))!);

before(async () => {
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
  for (const [i, slug] of slugs.entries()) {
    r.push((await db.restaurant.create({ data: { slug, name: `Short ${i} ${nonce}`, pickupAddress: 'P', pickupPhone: '+998900000001', defaultPrepMinutes: 30 } })).id);
    await setRestaurantPassword({ slug, password: PW });
    const login = await app.inject({ method: 'POST', url: '/api/v1/restaurant/auth/login', payload: { slug, password: PW }, remoteAddress: ip });
    assert.equal(login.statusCode, 200); tokens.push(login.json().accessToken);
  }
  for (const [k, priceSom] of [['osh', 25_000], ['salat', 17_000], ['non', 3_000], ['manti', 40_000], ['sho', 9_000]] as const) p[k] = (await db.product.create({ data: { restaurantId: r[0]!, name: `${k}-${nonce}`, priceSom } })).id;
  p.alien = (await db.product.create({ data: { restaurantId: r[1]!, name: `alien-${nonce}`, priceSom: 5_000 } })).id;
  taxiId = (await db.taxiCompany.create({ data: { name: `Short Taxi ${nonce}`, operatorTelegramUserId: String(randomInt(900000000001, 990000000000)), isActive: true } })).id;
  while (last4.length < 8) { // each order of the same amount needs its own card (cooldown)
    const c = String(randomInt(1000, 9999));
    if (last4.includes(c) || await db.card.findUnique({ where: { last4: c } })) continue;
    last4.push(c); await engine.addCard(c, true, r[0]!);
  }
});
after(async () => {
  const orders = (await db.order.findMany({ where: { restaurantId: { in: r } }, select: { id: true } })).map(o => o.id);
  await db.$transaction(async tx => {
    await tx.$executeRaw`SELECT set_config('ds.ledger_cleanup', 'on', true)`;
    await tx.adminAuditEvent.deleteMany({ where: { actorId: ADMIN } });
    await tx.commissionEvent.deleteMany({ where: { entry: { restaurantId: { in: r } } } });
    await tx.commissionEntry.deleteMany({ where: { restaurantId: { in: r } } });
  });
  await db.notificationLog.deleteMany({ where: { orderId: { in: orders } } });
  await db.orderShortage.deleteMany({ where: { orderId: { in: orders } } });
  await db.refundRequest.deleteMany({ where: { orderId: { in: orders } } });
  await db.taxiDispatch.deleteMany({ where: { orderId: { in: orders } } });
  const pays = await db.payment.findMany({ where: { OR: [{ orderId: { in: orders } }, { restaurantId: { in: r } }] }, select: { id: true } });
  await db.payment.deleteMany({ where: { id: { in: pays.map(x => x.id) } } });
  await db.incomingTransaction.deleteMany({ where: { cardLast4: { in: last4 } } });
  await db.order.deleteMany({ where: { id: { in: orders } } });
  const cards = (await db.card.findMany({ where: { last4: { in: last4 } }, select: { id: true } })).map(c => c.id);
  await db.cardCooldown.deleteMany({ where: { cardId: { in: cards } } });
  await db.card.deleteMany({ where: { id: { in: cards } } });
  await db.customer.deleteMany({ where: { telegramUserId: { in: tgs } } });
  await db.product.deleteMany({ where: { restaurantId: { in: r } } });
  await db.taxiCompany.deleteMany({ where: { id: taxiId } });
  await db.restaurantLoginAttempt.deleteMany({ where: { keyHash: { in: [...slugs.map(s => attemptKey('slug', s)), attemptKey('ip', ip)] } } });
  await db.restaurant.deleteMany({ where: { id: { in: r } } });
  if (savedAdmin === undefined) delete process.env.SUPPORT_ADMIN_1_TELEGRAM_ID; else process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = savedAdmin;
  await app.close(); await db.$disconnect();
});

test('ask: one question per order, own restaurant only, a real dish line only; the kitchen can neither accept nor finish meanwhile', async () => {
  const o = await paid();
  const salat = await item(o.id, 'salat');
  assert.equal((await post(o.id, 'shortage', { itemIds: [salat] }, 1)).statusCode, 404, 'another restaurant');
  assert.equal((await post(o.id, 'shortage', { itemIds: ['nope'] })).statusCode, 400);
  assert.equal((await getOrderView(r[0]!, o.id))!.canAskShortage, true);
  const all = await Promise.all([1, 2, 3].map(() => post(o.id, 'shortage', { itemIds: [salat], menu: 'TODAY' })));
  assert.deepEqual(all.map(x => x.statusCode).sort(), [200, 409, 409]);
  const v = (await getOrderView(r[0]!, o.id))!;
  assert.equal(v.shortage!.state, 'ASKED'); assert.deepEqual(v.allowedActions, ['CANCEL_ORDER']); assert.equal(v.canAskShortage, false);
  assert.equal((await post(o.id, 'prep-time', {})).statusCode, 409);
  assert.equal((await post(o.id, 'ready', {})).statusCode, 409);
  assert.deepEqual([(await row(o.id)).status, (await row(o.id)).prepChosenMinutes], ['PREPARING', null], 'a refused accept leaves nothing behind');
  const dish = await db.product.findUniqueOrThrow({ where: { id: p.salat! } });
  assert.equal(dish.saleOverride, 'OFF', 'off until the end of the day'); assert.equal(dish.isAvailable, true);
  await db.product.update({ where: { id: p.salat! }, data: { saleOverride: null, saleOverrideUntil: null } });
  // Withdrawn: the kitchen goes on.
  assert.equal((await post(o.id, 'shortage/withdraw')).statusCode, 200);
  assert.equal((await post(o.id, 'shortage/withdraw')).statusCode, 409);
  assert.equal((await post(o.id, 'prep-time', {})).statusCode, 200);
});

test('card, the rest is kept: a partial refund, totals of the charge untouched, one winner, the order goes on and is delivered with its commission', async () => {
  const o = await paid();
  const before = await row(o.id);
  await post(o.id, 'shortage', { itemIds: [await item(o.id, 'salat')], menu: 'NONE' });
  assert.equal(await code(quoteChange(o.id, me(newTg()), none)), 'NOT_FOUND', 'another customer');
  const q = await quoteChange(o.id, me(o.tg), none);
  assert.ok(q.diffSom <= -17_000);
  assert.equal(await code(keepRest(engine, o.id, me(o.tg), { ...none, expectedTotalSom: q.newTotalSom + 1 })), 'TOTAL_CHANGED');
  const res = await Promise.all([keepRest(engine, o.id, me(o.tg), { ...none, expectedTotalSom: q.newTotalSom }), keepRest(engine, o.id, me(o.tg), { ...none, expectedTotalSom: q.newTotalSom }), cancelForShortage(o.id, me(o.tg))].map(code));
  assert.equal(res.filter(x => x === 'OK').length, 1, res.join());
  let a = await row(o.id);
  if (a.status === 'CANCELLED') return; // cancel won the race: covered by its own test
  assert.equal(a.totalSom, before.totalSom); assert.equal(a.payment!.amountTiyin, before.payment!.amountTiyin);
  assert.deepEqual(a.refundRequests.map(x => [x.kind, x.status, x.approvedAmountTiyin]), [['PARTIAL', 'APPROVED', BigInt(-q.diffSom) * 100n]]);
  assert.equal(a.items.some(i => i.productId === p.salat), false);
  const v = await view(o);
  assert.equal(v.foodTotalSom, q.newTotalSom); assert.equal(v.refund, null, 'the order is not "being refunded"'); assert.equal(v.shortage!.refundSom, -q.diffSom);
  assert.equal((await getOrderView(r[0]!, o.id))!.totalSom, q.newTotalSom);
  const answers = async (i = 0) => (await app.inject({ method: 'GET', url: '/api/v1/restaurant/shortage-answers', headers: { authorization: `Bearer ${tokens[i]}` } })).json().answers as Array<{ orderId: string }>;
  assert.equal((await answers()).filter(x => x.orderId === o.id).length, 1); assert.deepEqual(await answers(1), []);
  assert.equal((await post(o.id, 'shortage/seen', {}, 1)).statusCode, 404);
  assert.equal((await post(o.id, 'shortage/seen')).statusCode, 200);
  assert.equal((await answers()).filter(x => x.orderId === o.id).length, 0);
  assert.equal((await post(o.id, 'prep-time', {})).statusCode, 200);
  assert.equal((await post(o.id, 'ready', {})).statusCode, 200);
  // Delivered for real money: the open partial refund does not block the platform fee.
  await db.order.update({ where: { id: o.id }, data: { status: 'COMPLETED', paymentIsTest: false } });
  await db.payment.update({ where: { orderId: o.id }, data: { isTest: false } });
  await db.orderEvent.create({ data: { orderId: o.id, actorTelegramId: 'test', actorType: 'SYSTEM', action: 'TEST_DELIVERY', fromStatus: 'READY', toStatus: 'COMPLETED' } });
  await db.$transaction(tx => accrueCommissionTx(tx, o.id, { id: 'system', type: 'SYSTEM' }));
  assert.equal(await db.commissionEntry.count({ where: { orderId: o.id } }), 1);
  a = await row(o.id);
  await db.order.update({ where: { id: o.id }, data: { paymentIsTest: true } });
});

test('a later cancellation gives back only what is left', async () => {
  const o = await paid();
  await post(o.id, 'shortage', { itemIds: [await item(o.id, 'salat')], menu: 'NONE' });
  const q = await quoteChange(o.id, me(o.tg), none);
  await keepRest(engine, o.id, me(o.tg), { ...none, expectedTotalSom: q.newTotalSom });
  // A second dish runs out too, then the restaurant gives up.
  assert.equal((await post(o.id, 'shortage', { itemIds: [await item(o.id, 'non')], menu: 'NONE' })).statusCode, 200);
  const q2 = await quoteChange(o.id, me(o.tg), none);
  assert.equal(q2.oldTotalSom, q.newTotalSom);
  await keepRest(engine, o.id, me(o.tg), { ...none, expectedTotalSom: q2.newTotalSom });
  assert.equal((await post(o.id, 'cancel', { reason: 'OUT_OF_STOCK' })).statusCode, 200);
  const a = await row(o.id);
  assert.equal(a.status, 'CANCELLED');
  const back = a.refundRequests.reduce((s, x) => s + x.approvedAmountTiyin!, 0n);
  assert.deepEqual(a.refundRequests.map(x => x.kind), ['PARTIAL', 'PARTIAL', 'RESTAURANT_CANCEL']);
  assert.equal(back, a.payment!.amountTiyin, 'together exactly what was paid');
});

test('cancel: a full refund at once, nothing to approve; the old "cancel" button does the same; the restaurant sees it', async () => {
  const o = await paid();
  await post(o.id, 'shortage', { itemIds: [await item(o.id, 'osh')], menu: 'NONE' });
  assert.deepEqual((await view(o)).cancel, { allowed: true, kind: 'REFUND_REQUEST' }, 'an old app can still say no');
  await cancelForShortage(o.id, me(o.tg));
  assert.equal(await code(cancelForShortage(o.id, me(o.tg))), 'STALE');
  const a = await row(o.id);
  assert.equal(a.status, 'CANCELLED'); assert.equal(a.shortages[0]!.status, 'CANCELLED');
  assert.deepEqual(a.refundRequests.map(x => [x.status, x.requestedByType, x.approvedAmountTiyin]), [['APPROVED', 'CUSTOMER', a.payment!.amountTiyin]]);
  assert.equal((await getOrderView(r[0]!, o.id))!.shortage!.state, 'CANCELLED');
});

test('dearer dishes: the order changes only when the difference is paid; back, unpaid, and a second payment', async () => {
  const o = await paid();
  await post(o.id, 'shortage', { itemIds: [await item(o.id, 'salat')], menu: 'NONE' });
  assert.equal(await code(quoteChange(o.id, me(o.tg), { quantities: {}, add: [{ productId: p.alien!, quantity: 1 }] })), 'DISH_UNAVAILABLE', "another restaurant's dish");
  assert.equal(await code(quoteChange(o.id, me(o.tg), { quantities: { [await item(o.id, 'osh')]: 3 }, add: [] })), 'BAD_LINE', 'more of a line is an added dish');
  const change = { quantities: { [await item(o.id, 'osh')]: 1 }, add: [{ productId: p.manti!, quantity: 2 }] };
  const q = await quoteChange(o.id, me(o.tg), change);
  assert.ok(q.diffSom > 0);
  assert.equal(await code(keepRest(engine, o.id, { kind: 'ADMIN', label: 'admin:1' }, { ...change, expectedTotalSom: q.newTotalSom })), 'EXTRA_NOT_ALLOWED');
  const both = await Promise.all([1, 2].map(() => code(keepRest(engine, o.id, me(o.tg), { ...change, expectedTotalSom: q.newTotalSom }))));
  assert.deepEqual(both.sort(), ['OK', 'STALE']);
  let s = (await row(o.id)).shortages[0]!;
  assert.equal(s.status, 'PAYING');
  assert.equal(await db.payment.count({ where: { restaurantId: r[0]!, orderId: null } }), 1, 'the loser left no payment');
  assert.equal((await post(o.id, 'cancel', { reason: 'OTHER' })).statusCode, 409, 'not while money may be on its way');
  assert.deepEqual((await getOrderView(r[0]!, o.id))!.allowedActions, []);
  const v = await view(o);
  assert.equal(v.shortage!.payment!.amountSom, q.diffSom); assert.ok(v.shortage!.payment!.instructions); assert.equal(v.cancel.allowed, false);
  assert.equal((await row(o.id)).items.length, 3, 'nothing changed yet');
  // Back to the choice, then the same change again.
  await leaveTopUp(engine, o.id, me(o.tg)); await leaveTopUp(engine, o.id, me(o.tg));
  assert.equal((await row(o.id)).shortages[0]!.status, 'ASKED');
  await keepRest(engine, o.id, me(o.tg), { ...change, expectedTotalSom: q.newTotalSom });
  s = (await row(o.id)).shortages[0]!;
  // It runs out unpaid.
  await db.payment.update({ where: { id: s.topUpPaymentId! }, data: { status: 'EXPIRED' } });
  await sweepShortages();
  assert.equal((await row(o.id)).shortages[0]!.status, 'ASKED');
  await keepRest(engine, o.id, me(o.tg), { ...change, expectedTotalSom: q.newTotalSom });
  const pay = await db.payment.findUniqueOrThrow({ where: { id: (await row(o.id)).shortages[0]!.topUpPaymentId! }, include: { card: true } });
  assert.equal(pay.status, 'AWAITING');
  await engine.ingestMock(pay.amountTiyin, pay.card!.last4);
  assert.equal(await code(leaveTopUp(engine, o.id, me(o.tg))), 'STALE', 'money that came is never dropped');
  await Promise.all([sweepShortages(), sweepShortages()]);
  const a = await row(o.id);
  assert.equal(a.shortages[0]!.status, 'KEPT'); assert.equal(a.shortages[0]!.extraSom, q.diffSom); assert.equal(a.refundRequests.length, 0);
  assert.deepEqual(a.items.map(i => [i.name.split('-')[0], i.quantity]).sort(), [['manti', 2], ['non', 1], ['osh', 1]]);
  assert.equal((await view(o)).foodTotalSom, q.newTotalSom);
  // Now everything that was paid comes back on a cancel.
  assert.equal((await post(o.id, 'cancel', { reason: 'OTHER' })).statusCode, 200);
  const c = await row(o.id);
  assert.equal(c.refundRequests[0]!.approvedAmountTiyin, c.payment!.amountTiyin + BigInt(q.diffSom) * 100n);
});

test('cash: before the accept the total is corrected, accept waits for the answer; nothing left means cancel', async () => {
  const o = await paid({ cash: true });
  const b = await row(o.id);
  assert.equal((await post(o.id, 'shortage', { itemIds: [await item(o.id, 'salat')], menu: 'NONE' })).statusCode, 200);
  assert.ok((await row(o.id)).payment!.expiresAt! > b.payment!.expiresAt!, 'the accept window waits too');
  assert.equal((await post(o.id, 'accept')).statusCode, 409);
  const q = await quoteChange(o.id, me(o.tg), { quantities: {}, add: [{ productId: p.sho!, quantity: 1 }] });
  await keepRest(engine, o.id, me(o.tg), { quantities: {}, add: [{ productId: p.sho!, quantity: 1 }], expectedTotalSom: q.newTotalSom });
  const a = await row(o.id);
  assert.equal(a.totalSom, q.newTotalSom); assert.equal(a.payment!.amountTiyin, BigInt(q.newTotalSom) * 100n); assert.equal(a.refundRequests.length, 0);
  assert.equal((await post(o.id, 'accept')).statusCode, 200);
  await post(o.id, 'shortage', { itemIds: await Promise.all(['osh', 'non', 'sho'].map(n => item(o.id, n))), menu: 'NONE' });
  assert.equal(await code(quoteChange(o.id, me(o.tg), none)), 'NOTHING_LEFT');
  await cancelForShortage(o.id, me(o.tg));
  assert.deepEqual([(await row(o.id)).status, (await row(o.id)).payment!.status], ['CANCELLED', 'CANCELLED']);
  const n = await paid({ cash: true });
  await post(n.id, 'shortage', { itemIds: [await item(n.id, 'osh')], menu: 'NONE' });
  await cancelForShortage(n.id, me(n.tg));
  assert.equal((await row(n.id)).status, 'RESTAURANT_REJECTED');
});

test('no answer in time: the administrator is told whom to call and can answer for the customer; the kitchen is not blamed', async () => {
  const o = await paid();
  await post(o.id, 'shortage', { itemIds: [await item(o.id, 'salat')], menu: 'NONE' });
  await db.order.update({ where: { id: o.id }, data: { paymentIsTest: false } });
  const late = new Date(Date.now() + 11 * 60_000);
  const mine = (await computeAttention(late)).items.filter(i => i.orderCode === o.code);
  assert.deepEqual(mine.map(i => i.kind), ['SHORTAGE_NO_ANSWER']); assert.match(mine[0]!.detail, /998901234567/);
  await db.order.update({ where: { id: o.id }, data: { paymentIsTest: true } });
  const act = (action: 'SHORTAGE_KEEP' | 'MARK_READY') => adminOrderAction(engine, { adminTelegramId: ADMIN, code: o.code, action, expectedStatus: 'PREPARING', reason: 'PHONE_CONFIRMED' });
  assert.equal((await act('MARK_READY')).ok, false);
  assert.equal((await act('SHORTAGE_KEEP')).ok, true);
  const a = await row(o.id);
  assert.equal(a.shortages[0]!.status, 'KEPT'); assert.equal(a.shortages[0]!.answeredBy, `admin:${ADMIN}`);
});
