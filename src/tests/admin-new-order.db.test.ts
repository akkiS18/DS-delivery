import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { deliverPreparedOrders, preparedText } from '../bot/prepared-orders.js';
import { hashToken } from '../modules/admin-auth/service.js';
import { standingOfCustomer } from '../modules/customer-strikes/service.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { listOrders, listQuerySchema } from '../modules/restaurant-orders/service.js';

// DS Admin "Yangi buyurtma": an order put together for a customer who phoned. A *_test database only, MOCK payments; its own rows, settings are put back.
process.env.MAX_OPEN_UNPAID_ORDERS = '0';
delete process.env.RESTAURANT_MANUAL_ACCEPTANCE;
delete process.env.BOT_PAYMENT_MODE;
delete process.env.TAXI_OPERATOR_ALLOWLIST;
process.env.ADMIN_APP_ENABLED = 'true';
const ADMIN = `9${randomInt(100_000_000, 999_999_999)}${randomInt(100, 999)}`;
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
const { buildApp } = await import('../app.js');
const { confirmPrepared, declinePrepared, preparedForCustomer } = await import('../modules/admin-new-order/service.js');
const { mergePlaces } = await import('../modules/admin-customers/directory.js');

const db = new PrismaClient();
const engine = new PaymentEngineV3(db, defaultOptions, () => {});
const app = buildApp(engine);
const tag = randomUUID().slice(0, 8);
const token = randomBytes(32).toString('base64url');
const api = async (method: 'GET' | 'POST', url: string, payload?: object, headers: Record<string, string> = { authorization: `Bearer ${token}` }) => {
  const r = await app.inject({ method, url: `/api/v1/admin${url}`, headers, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, body: r.json() as any };
};
const keys = { OR: [{ key: { startsWith: 'km_tariff_' } }, { key: 'delivery_surge' }, { key: { startsWith: 'courier_' } }, { key: { in: ['cash_on_delivery_enabled', 'cash_max_order_som', 'order_add_to_open'] } }, { key: { startsWith: 'fee_' } }] };
let saved: Array<{ key: string; value: string }> = [];
let restaurantId = '', osh = '', choy = '', companyId = '', guest = '', tgCustomer = '', stranger = '', last4 = '';
const TG = String(randomInt(700000000001, 800000000000));
const OUT = { telegramUserId: String(randomInt(800000000001, 900000000000)) };

before(async () => {
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  saved = await db.platformSetting.findMany({ where: keys, select: { key: true, value: true } });
  await db.platformSetting.deleteMany({ where: keys });
  await db.platformSetting.create({ data: { key: 'cash_on_delivery_enabled', value: 'true', updatedBy: 'test' } });
  await db.adminSession.create({ data: { tokenHash: hashToken(token), telegramUserId: ADMIN, expiresAt: new Date(Date.now() + 3_600_000) } });
  restaurantId = (await db.restaurant.create({ data: { slug: `no-${tag}`, name: `Yangi ${tag}`, pickupAddress: 'Markaz', pickupLat: 40.029, pickupLng: 65.658 } })).id;
  osh = (await db.product.create({ data: { restaurantId, name: 'Osh', priceSom: 40_000 } })).id;
  choy = (await db.product.create({ data: { restaurantId, name: 'Choy', priceSom: 5_000 } })).id;
  companyId = (await db.taxiCompany.create({ data: { name: `No taxi ${tag}`, operatorTelegramUserId: String(randomInt(900000000001, 990000000000)) } })).id;
  guest = (await db.customer.create({ data: { displayName: `Guest ${tag}`, phone: `+99893${randomInt(1000000, 9999999)}` } })).id;
  tgCustomer = (await db.customer.create({ data: { displayName: `Tg ${tag}`, telegramUserId: TG, phone: `+99894${randomInt(1000000, 9999999)}` } })).id;
  stranger = (await db.customer.create({ data: { displayName: `Nophone ${tag}` } })).id;
  for (;;) {
    last4 = String(randomInt(1000, 9999));
    if (await db.card.findUnique({ where: { last4 } })) continue;
    await engine.addCard(last4, true, restaurantId); break;
  }
});
const wipe = async () => {
  await db.preparedOrder.deleteMany({ where: { restaurantId } });
  const ids = (await db.order.findMany({ where: { restaurantId }, select: { id: true } })).map(o => o.id);
  await db.customerStrike.deleteMany({ where: { customerId: { in: [guest, tgCustomer, stranger] } } });
  await db.notificationLog.deleteMany({ where: { OR: [{ orderId: { in: ids } }, { chatId: TG }] } });
  await db.payment.deleteMany({ where: { orderId: { in: ids } } });
  await db.order.deleteMany({ where: { id: { in: ids } } });
};
beforeEach(async () => {
  await wipe();
  await db.product.update({ where: { id: osh }, data: { priceSom: 40_000, isAvailable: true } });
  await db.customer.updateMany({ where: { id: { in: [guest, tgCustomer, stranger] } }, data: { blockedAt: null, blockedBy: null, blockNote: null } });
});
after(async () => {
  const bad = (e: Error) => console.error('cleanup', e.message);
  await wipe();
  const cards = (await db.card.findMany({ where: { restaurantId }, select: { id: true } })).map(c => c.id);
  await db.cardCooldown.deleteMany({ where: { cardId: { in: cards } } }).catch(bad);
  await db.card.deleteMany({ where: { restaurantId } }).catch(bad);
  await db.product.deleteMany({ where: { restaurantId } }).catch(bad);
  await db.customer.deleteMany({ where: { id: { in: [guest, tgCustomer, stranger] } } }).catch(bad);
  await db.restaurant.deleteMany({ where: { id: restaurantId } }).catch(bad);
  await db.taxiCompany.deleteMany({ where: { id: companyId } }).catch(bad);
  await db.adminSession.deleteMany({ where: { telegramUserId: ADMIN } });
  await db.$transaction(async tx => { // the audit trail is append-only; this switch exists for exactly this cleanup
    await tx.$executeRaw`SELECT set_config('ds.ledger_cleanup', 'on', true)`;
    await tx.adminAuditEvent.deleteMany({ where: { actorId: ADMIN } });
  }).catch(bad);
  await db.platformSetting.deleteMany({ where: keys });
  for (const s of saved) await db.platformSetting.create({ data: { ...s, updatedBy: 'test' } });
  await app.close();
  await db.$disconnect();
});

const draft = (more: object = {}) => ({ checkoutKey: randomUUID(), customerId: guest, restaurantId, items: [{ productId: osh, quantity: 2 }], custom: [{ name: 'Qazi, alohida', priceSom: 15_000, quantity: 1 }],
  delivery: 'TAXI', address: { text: 'Navoiy 5', lat: 40.0297, lng: 65.673 }, paymentMethod: 'CASH', expectedTotalSom: 95_000, ...more });
const create = (more: object = {}) => api('POST', '/new-order', draft(more));
const orders = () => db.order.findMany({ where: { restaurantId }, include: { items: { orderBy: { id: 'asc' } }, payment: true } });
const prepared = (id: string) => db.preparedOrder.findUniqueOrThrow({ where: { id } });
const kitchen = async () => (await listOrders(restaurantId, listQuerySchema.parse({ filter: 'new' }))).orders.length;
const code = async (p: Promise<unknown>) => { try { await p; return 'NO_ERROR'; } catch (e) { return (e as Error).message; } };
const BLOCK = () => ({ blockedAt: new Date(), blockedBy: ADMIN, blockNote: 'Yolğon buyurtma, sinov' });
const me = { customerId: '' };

test('only an administrator, and nothing but whole bodies', async () => {
  assert.equal((await api('POST', '/new-order', draft(), {})).status, 401);
  assert.equal((await api('GET', '/new-order/prepared', undefined, {})).status, 401);
  assert.equal((await create({ items: [], custom: [] })).status, 400);
  assert.equal((await create({ custom: [{ name: 'Arzon', priceSom: 999, quantity: 1 }] })).status, 400);
  assert.equal((await create({ custom: [{ name: 'Qimmat', priceSom: 5_000_001, quantity: 1 }] })).status, 400);
  assert.equal((await create({ delivery: 'PICKUP' })).status, 400, 'pickup has no address');
  assert.equal((await create({ status: 'PAYMENT_CONFIRMED' })).status, 400, 'unknown fields are refused');
  assert.equal((await orders()).length, 0);
});

test('a cash order is only a question until the customer agrees; then it is one ordinary order', async () => {
  me.customerId = guest;
  const body = draft();
  const [a, b] = await Promise.all([api('POST', '/new-order', body), api('POST', '/new-order', body)]);
  const ok = [a, b].find(r => r.status === 201)!;
  assert.equal(ok.body.state, 'WAITING');
  const again = await api('POST', '/new-order', body);
  assert.equal(again.body.preparedId, ok.body.preparedId, 'a retry finds the same question');
  assert.equal(await db.preparedOrder.count({ where: { restaurantId } }), 1);
  assert.equal((await orders()).length, 0);
  assert.equal(await kitchen(), 0, 'the restaurant sees nothing');

  const [mine] = await preparedForCustomer(me);
  assert.deepEqual(mine!.lines.map(l => [l.name, l.quantity, l.subtotalSom]).sort(), [['Osh', 2, 80_000], ['Qazi, alohida', 1, 15_000]]);
  assert.equal(mine!.totalSom, 95_000);
  assert.equal(await confirmPrepared(engine, OUT, ok.body.preparedId), null, 'somebody else finds nothing');
  assert.equal(await declinePrepared({ customerId: tgCustomer }, ok.body.preparedId), null);

  const made = await Promise.allSettled([confirmPrepared(engine, me, ok.body.preparedId), confirmPrepared(engine, me, ok.body.preparedId)]);
  assert.ok(made.some(r => r.status === 'fulfilled' && r.value?.code));
  const list = await orders();
  assert.equal(list.length, 1, 'two taps, one order');
  const o = list[0]!;
  assert.equal(o.createdByAdminTelegramId, ADMIN);
  assert.equal(o.customerId, guest);
  assert.equal(o.totalSom, 95_000);
  assert.equal(o.payment!.status, 'CASH_PENDING');
  const byHand = o.items.find(i => i.custom)!;
  assert.equal(byHand.productId, null);
  assert.equal(byHand.name, 'Qazi, alohida');
  assert.equal(o.items.filter(i => i.custom).length, 1);
  assert.equal(await kitchen(), 1);
  assert.equal((await confirmPrepared(engine, me, ok.body.preparedId))!.orderId, o.id, 'a later tap shows the same order');
  assert.equal(await declinePrepared(me, ok.body.preparedId), 'STALE');
  const row = await prepared(ok.body.preparedId);
  assert.deepEqual([row.status, row.orderId], ['CONFIRMED', o.id]);
  assert.equal((await api('POST', '/new-order', body)).body.preparedId, ok.body.preparedId);
  assert.equal((await api('GET', '/new-order/prepared')).body.prepared.find((p: any) => p.id === row.id).orderCode, o.code);
});

test('no, a cancellation, the end of the time and a moved price make no order', async () => {
  me.customerId = guest;
  const ask = async () => (await create()).body.preparedId as string;
  const no = await ask();
  assert.equal(await declinePrepared(me, no), 'DECLINED');
  assert.equal(await declinePrepared(me, no), 'DECLINED');
  assert.equal(await code(confirmPrepared(engine, me, no)), 'TAYYOR_BUYURTMA_ESKIRGAN');

  const off = await ask();
  assert.equal((await api('POST', `/new-order/prepared/${off}/cancel`)).status, 200);
  assert.equal((await api('POST', `/new-order/prepared/${off}/cancel`)).status, 200);
  assert.equal(await code(confirmPrepared(engine, me, off)), 'TAYYOR_BUYURTMA_ESKIRGAN');
  assert.equal((await api('POST', '/new-order/prepared/nope/cancel')).status, 404);

  const late = await ask();
  assert.equal(await code(confirmPrepared(engine, me, late, new Date(Date.now() + 31 * 60_000))), 'TAYYOR_BUYURTMA_ESKIRGAN');
  assert.equal((await preparedForCustomer(me, new Date(Date.now() + 31 * 60_000))).length, 0);

  await db.product.update({ where: { id: osh }, data: { priceSom: 45_000 } });
  assert.equal(await code(confirmPrepared(engine, me, late)), 'NARX_OZGARGAN');
  assert.equal((await prepared(late)).status, 'WAITING', 'the refusal undid everything');
  await db.product.update({ where: { id: osh }, data: { priceSom: 40_000, isAvailable: false } });
  assert.equal(await code(confirmPrepared(engine, me, late)), 'MAHSULOT_MAVJUD_EMAS');
  assert.equal((await orders()).length, 0);
});

test('yes and no at the same moment: exactly one of them counts', async () => {
  me.customerId = guest;
  for (let i = 0; i < 4; i++) {
    await wipe();
    const id = (await create()).body.preparedId as string;
    const [yes, no] = await Promise.allSettled([confirmPrepared(engine, me, id), declinePrepared(me, id)]);
    const n = (await orders()).length;
    assert.equal((await prepared(id)).status, n === 1 ? 'CONFIRMED' : 'DECLINED');
    assert.equal(yes.status === 'fulfilled' && yes.value !== null, n === 1);
    assert.equal(no.status === 'fulfilled' && no.value === 'DECLINED', n === 0);
  }
});

test('a card order exists at once, unpaid; the kitchen waits for the money', async () => {
  const body = draft({ customerId: tgCustomer, paymentMethod: 'CARD', items: [], custom: [{ name: 'Faqat qolda', priceSom: 30_000, quantity: 2 }], expectedTotalSom: 60_000 });
  const r = await api('POST', '/new-order', body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.state, 'ORDER');
  assert.equal((await api('POST', '/new-order', body)).body.code, r.body.code);
  const [o, ...rest] = await orders();
  assert.equal(rest.length, 0);
  assert.equal(o!.status, 'PAYMENT_PENDING');
  assert.ok(['AWAITING', 'QUEUED'].includes(o!.payment!.status));
  assert.equal(o!.items.length, 1);
  assert.equal(await kitchen(), 0);
  assert.equal(await db.adminAuditEvent.count({ where: { actorId: ADMIN, action: 'ORDER_CREATED', targetId: o!.id } }), 1);
  assert.equal((await api('POST', '/new-order', { ...body, customerId: guest })).body.error, 'CHECKOUT_KEY_BEGONA');
});

test('the usual refusals of the checkout hold for an administrator too', async () => {
  assert.equal((await create({ expectedTotalSom: 90_000 })).body.error, 'NARX_OZGARGAN');
  assert.equal((await create({ customerId: 'nobody' })).body.error, 'XARIDOR_TOPILMADI');
  assert.equal((await create({ customerId: stranger })).body.error, 'PHONE_REQUIRED');
  assert.equal((await create({ customerId: stranger, phone: '+998971112233' })).status, 201);
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: stranger } })).phone, null, 'a question changes nobody\'s profile');
  assert.equal((await create({ delivery: 'WALK_OK' })).body.error, 'PIYODA_YETKAZISH_MAVJUD_EMAS');
  assert.equal((await create({ delivery: 'PICKUP', address: undefined })).body.error, 'OLIB_KETISH_MAVJUD_EMAS');
  await db.customerStrike.create({ data: { customerId: guest, source: 'ADMIN', reportedBy: ADMIN, note: 'Buyurtmani olmadi, sinov' } });
  assert.equal((await create()).body.error, 'NAQD_TOLOV_YOPIQ');
  await db.customer.update({ where: { id: guest }, data: BLOCK() });
  assert.equal((await create({ paymentMethod: 'CARD' })).body.error, 'MIJOZ_BLOKLANGAN');
  assert.equal((await orders()).length, 0);
});

test('the quote shows the menu, the hand-written lines and says why not', async () => {
  const q = await api('POST', '/new-order/quote', { restaurantId, items: [{ productId: osh, quantity: 1 }, { productId: choy, quantity: 1 }], custom: [{ name: 'Non', priceSom: 4_000, quantity: 1 }], lat: 40.0297, lng: 65.673 });
  assert.equal(q.status, 200, JSON.stringify(q.body));
  assert.equal(q.body.ok, true);
  assert.equal(q.body.totalSom, 49_000);
  const menu = await api('GET', `/new-order/menu/${restaurantId}`);
  assert.deepEqual(menu.body.products.map((p: any) => p.name).sort(), ['Choy', 'Osh']);
  assert.equal((await api('GET', '/new-order/menu/none')).status, 404);
  await db.product.update({ where: { id: osh }, data: { isAvailable: false } });
  const gone = await api('POST', '/new-order/quote', { restaurantId, items: [{ productId: osh, quantity: 1 }] });
  assert.equal(gone.body.ok, false);
});

test('the bot asks a Telegram customer once, with both answers', async () => {
  const sent: Array<{ chatId: string; text: string; extra: any }> = [];
  const bot = { telegram: { sendMessage: async (chatId: string, text: string, extra?: unknown) => { if (chatId === TG) sent.push({ chatId, text, extra }); return { message_id: 1 }; } } } as Parameters<typeof deliverPreparedOrders>[0];
  const id = (await create({ customerId: tgCustomer })).body.preparedId as string;
  await deliverPreparedOrders(bot); await deliverPreparedOrders(bot);
  assert.equal(sent.length, 1);
  assert.match(sent[0]!.text, /2 × Osh/);
  assert.deepEqual(sent[0]!.extra.reply_markup.inline_keyboard[0].map((b: any) => b.callback_data), [`po:ok:${id}`, `po:no:${id}`]);
  assert.ok((await confirmPrepared(engine, { telegramUserId: TG }, id))!.code);
  assert.match(preparedText({ restaurantName: 'A<b>', lines: [{ name: 'X', quantity: 1, subtotalSom: 10_000 }], totalSom: 10_000, deliveryFeeSom: null, delivery: 'TAXI', address: 'Y' }), /A&lt;b&gt;[\s\S]*Yo‘l haqi bunga kirmaydi/);
});

test('the directory counts like the rest of the app and knows who may pay cash', async () => {
  const id = (await create()).body.preparedId as string;
  me.customerId = guest;
  await confirmPrepared(engine, me, id);
  await db.order.updateMany({ where: { restaurantId }, data: { paymentIsTest: false } });
  const find = async (filter: string, q = tag) => (await api('GET', `/customers/directory?filter=${filter}&q=${encodeURIComponent(q)}`)).body.customers as any[];
  assert.ok((await find('ALL')).some(c => c.id === guest && c.cashAllowed && !c.blocked && c.lastOrderAt));
  assert.equal((await find('CASH_OFF')).length, 0);
  await db.customerStrike.create({ data: { customerId: guest, source: 'ADMIN', reportedBy: ADMIN, note: 'Buyurtmani olmadi, sinov' } });
  // the same number on another record closes cash there too, exactly as the checkout decides
  const phone = (await db.customer.findUniqueOrThrow({ where: { id: guest } })).phone!;
  const mine = (await db.customer.findUniqueOrThrow({ where: { id: tgCustomer } })).phone;
  await db.customer.update({ where: { id: tgCustomer }, data: { phone } });
  const off = await find('CASH_OFF');
  assert.deepEqual(off.map(c => c.id).sort(), [guest, tgCustomer].sort());
  await db.customer.update({ where: { id: tgCustomer }, data: { ...BLOCK(), phone: mine } });
  assert.deepEqual((await find('BLOCKED')).map(c => c.id), [tgCustomer]);
  for (const c of await find('ALL')) {
    const s = await standingOfCustomer(db, c.id);
    assert.deepEqual([c.cashAllowed, c.blocked], [s.cashAllowed, s.blocked], c.name);
  }
  assert.ok((await find('ALL', phone.slice(-7))).some(c => c.id === guest));
  const p = await api('GET', `/customers/${guest}/profile`);
  assert.equal(p.body.places[0].text, 'Navoiy 5');
  assert.equal(p.body.cashAllowed, false);
  assert.equal((await api('GET', '/customers/nobody/profile')).status, 404);
  assert.equal((await api('GET', '/customers/directory?bad=1')).status, 400);
});

test('one place is listed once', () => {
  const at = (text: string, lat: number | null = null, lng: number | null = null) => ({ text, lat, lng, lastAt: null });
  assert.deepEqual(mergePlaces([at('A', 40, 65), at('A uyi', 40.0001, 65.0001), at('B', 40.01, 65), at('c '), at('C'), at(' ')]).map(p => p.text), ['A', 'B', 'c ']);
});
