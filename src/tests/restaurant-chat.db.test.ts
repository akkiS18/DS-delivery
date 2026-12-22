import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../app.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { attemptKey, setRestaurantPassword } from '../modules/restaurant-auth/service.js';
import { collectNews } from '../modules/admin-attention/news.js';
import { askRefund, feedbackOptions, moveToDs, transcript, writeFeedback } from '../modules/restaurant-chat/feedback.js';
import { deliverChatPushes } from '../modules/restaurant-chat/push.js';
import { MAX_UNANSWERED_CUSTOMER, chatThread, closeCall, listChats, requestCall, sendToChat, sendToDs, supportPhone } from '../modules/restaurant-chat/service.js';

// Restaurant conversations: DS support and customer feedback. Needs a *_test database; deletes only its own rows.
const db = new PrismaClient();
const app = buildApp(new PaymentEngineV3(db, defaultOptions, () => {}));
const tag = randomUUID().slice(0, 8);
const ADMIN = `9${randomInt(100_000_000, 999_999_999)}${randomInt(100, 999)}`;
const saved = process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
const PW = `Chat-${randomUUID()}`;
const ip = `10.78.${randomInt(1, 250)}.${randomInt(1, 250)}`;
const ids = { a: '', b: '', c1: '', c2: '', o1: '', oB: '', old: '' };
const key = () => randomUUID();

async function order(restaurantId: string, customerId: string, doneAt: Date) {
  const o = await db.order.create({ data: { restaurantId, customerId, addressText: 'x', totalSom: 50_000, createdViaBot: true, status: 'COMPLETED', items: { create: [{ name: 'Lavash', quantity: 2, unitSom: 25_000, subtotalSom: 50_000 }] } } });
  await db.orderEvent.create({ data: { orderId: o.id, actorTelegramId: 'test', actorType: 'SYSTEM', action: 'TEST_DELIVERY', fromStatus: 'READY', toStatus: 'COMPLETED', createdAt: doneAt } });
  return o.id;
}
before(async () => {
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
  ids.a = (await db.restaurant.create({ data: { slug: `chat-a-${tag}`, name: `Chat A ${tag}`, chatAppSeenAt: new Date() } })).id;
  ids.b = (await db.restaurant.create({ data: { slug: `chat-b-${tag}`, name: `Chat B ${tag}` } })).id; // still on the old app
  ids.c1 = (await db.customer.create({ data: { displayName: `Maxfiy ${tag}`, phone: '+998901112233', telegramUserId: String(randomInt(900000000001, 990000000000)) } })).id;
  ids.c2 = (await db.customer.create({ data: { telegramUserId: String(randomInt(900000000001, 990000000000)) } })).id;
  ids.o1 = await order(ids.a, ids.c1, new Date());
  ids.oB = await order(ids.b, ids.c1, new Date());
  ids.old = await order(ids.a, ids.c1, new Date(Date.now() - 4 * 86_400_000));
  await setRestaurantPassword({ slug: `chat-a-${tag}`, password: PW });
});
after(async () => {
  const customers = [ids.c1, ids.c2]; const rids = [ids.a, ids.b];
  await db.restaurantChat.deleteMany({ where: { restaurantId: { in: rids } } });
  await db.supportTicket.deleteMany({ where: { customerId: { in: customers } } });
  await db.order.deleteMany({ where: { restaurantId: { in: rids } } });
  await db.customer.deleteMany({ where: { id: { in: customers } } });
  await db.notificationLog.deleteMany({ where: { kind: 'chat-fcm', chatId: { in: (await db.restaurantSession.findMany({ where: { restaurantId: { in: rids } }, select: { id: true } })).map(s => s.id) } } });
  await db.restaurantLoginAttempt.deleteMany({ where: { keyHash: { in: [attemptKey('slug', `chat-a-${tag}`), attemptKey('ip', ip)] } } });
  await db.restaurant.deleteMany({ where: { id: { in: rids } } });
  if (saved === undefined) delete process.env.SUPPORT_ADMIN_1_TELEGRAM_ID; else process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = saved;
  await app.close(); await db.$disconnect();
});
const asA = () => ({ as: 'RESTAURANT' as const, restaurantId: ids.a });

test('DS chat: one conversation per subject, parallel taps, retries and foreign orders', async () => {
  const k = key();
  const draft = { sender: 'RESTAURANT' as const, actorId: `s-${tag}`, text: 'Salom', clientKey: k };
  const r = await Promise.all([1, 2, 3, 4].map(() => sendToDs(ids.a, null, draft)));
  assert.equal(r.filter(x => x.result === 'SENT').length, 1);
  assert.equal(r.filter(x => x.result === 'DUPLICATE').length, 3);
  await Promise.all([1, 2, 3].map(i => sendToDs(ids.a, ids.o1, { ...draft, clientKey: key(), text: `Taksi ${i}`, topic: 'TAXI_LATE' })));
  const chats = await listChats(asA(), { kind: 'DS' });
  assert.equal(chats.length, 2);
  assert.equal((await sendToDs(ids.a, ids.oB, { ...draft, clientKey: key() })).result, 'NOT_FOUND'); // another restaurant's order
  assert.equal(await chatThread({ as: 'RESTAURANT', restaurantId: ids.b }, chats[0]!.id), null);
  assert.equal((await sendToChat({ as: 'RESTAURANT', restaurantId: ids.b }, chats[0]!.id, { ...draft, clientKey: key() })).result, 'NOT_FOUND');
});

test('DS chat: unread counts, an administrator answers, seen marks', async () => {
  const chat = (await listChats(asA(), { kind: 'DS' })).find(c => c.orderId === ids.o1)!;
  assert.equal((await listChats({ as: 'ADMIN' }, { kind: 'DS' })).find(c => c.id === chat.id)!.unread, 3);
  const t = await chatThread({ as: 'ADMIN' }, chat.id);
  assert.equal(t!.messages.length, 3); assert.equal(t!.order!.items, '2× Lavash'); assert.equal(t!.messages[0]!.topic, 'Taksi kelmayapti');
  await sendToChat({ as: 'ADMIN' }, chat.id, { sender: 'ADMIN', actorId: ADMIN, actorName: 'Ali', text: 'Kelyapti', clientKey: key() });
  assert.equal((await listChats(asA())).find(c => c.id === chat.id)!.unread, 1);
  const mine = await chatThread(asA(), chat.id);
  assert.equal(mine!.messages[0]!.seen, true);
  assert.equal((await listChats(asA())).find(c => c.id === chat.id)!.unread, 0);
});

test('"call me": one waiting request, taken back or answered once', async () => {
  const ask = () => requestCall(ids.a, null, { phone: '+998905551020', actorId: `s-${tag}`, clientKey: key() });
  const r = await Promise.all([ask(), ask(), ask()]);
  assert.equal(r.filter(x => x.result === 'SENT').length, 1);
  const waiting = () => db.restaurantChatMessage.findFirst({ where: { chat: { restaurantId: ids.a }, callState: 'WAITING' } });
  const m = (await waiting())!;
  assert.ok((await collectNews()).some(n => n.kind === 'RESTAURANT_CALL' && n.key.endsWith(m.id)));
  assert.equal((await closeCall({ as: 'RESTAURANT', restaurantId: ids.b }, m.id, 'x')).result, 'NOT_FOUND');
  await assert.rejects(closeCall({ as: 'ADMIN' }, m.id, '1'));
  const done = await Promise.all([closeCall({ as: 'ADMIN' }, m.id, ADMIN), closeCall({ as: 'ADMIN' }, m.id, ADMIN)]);
  assert.deepEqual(done.map(x => x.result).sort(), ['DONE', 'STALE']);
  assert.equal((await ask()).result, 'SENT'); // a new one is possible again
  assert.equal(supportPhone({ SUPPORT_PHONE: '+998 90 111 22 33' }), '+998901112233');
  assert.equal(supportPhone({}), null);
});

test('feedback: only delivered orders of the last three days and restaurants that can read it', async () => {
  const o = await feedbackOptions(ids.c1);
  assert.deepEqual(o.orders.map(x => x.id), [ids.o1]);
  assert.ok(o.restaurants.some(r => r.id === ids.a) && !o.restaurants.some(r => r.id === ids.b));
  const w = (target: { orderId: string } | { restaurantId: string }, who = ids.c1) => writeFeedback(who, target, { text: 'Sovuq keldi', clientKey: key() });
  assert.equal((await w({ orderId: ids.o1 }, ids.c2)).result, 'NOT_FOUND');
  assert.equal((await w({ orderId: ids.old })).result, 'NOT_ALLOWED');
  assert.equal((await w({ restaurantId: ids.b })).result, 'NOT_FOUND');
  const both = await Promise.all([w({ orderId: ids.o1 }), w({ orderId: ids.o1 })]);
  assert.ok(both.every(x => x.result === 'SENT'));
  assert.equal(await db.restaurantChat.count({ where: { orderId: ids.o1, kind: 'FEEDBACK' } }), 1);
  assert.equal((await w({ restaurantId: ids.a }, ids.c2)).result, 'SENT');
});

test('feedback: the restaurant never sees who wrote; an administrator reads, is not pinged and cannot write', async () => {
  const chat = (await listChats(asA(), { kind: 'FEEDBACK' })).find(c => c.orderId === ids.o1)!;
  const json = JSON.stringify([chat, await chatThread(asA(), chat.id)]);
  assert.ok(!json.includes('Maxfiy') && !json.includes('998901112233') && !json.includes(ids.c1));
  assert.equal(await chatThread({ as: 'CUSTOMER', customerId: ids.c2 }, chat.id), null);
  const admin = (await listChats({ as: 'ADMIN' }, { kind: 'FEEDBACK' })).find(c => c.id === chat.id)!;
  assert.equal(admin.unread, 0);
  assert.equal((await sendToChat({ as: 'ADMIN' }, chat.id, { sender: 'ADMIN', actorId: ADMIN, text: 'x', clientKey: key() })).result, 'NOT_ALLOWED');
  const messages = await db.restaurantChatMessage.findMany({ where: { chatId: chat.id }, select: { id: true } });
  assert.ok(!(await collectNews()).some(n => messages.some(m => n.key.endsWith(m.id))));
  // The restaurant answers, then the customer may write again; without an answer only so many in a row.
  await sendToChat(asA(), chat.id, { sender: 'RESTAURANT', actorId: `s-${tag}`, text: 'Uzr', clientKey: key() });
  assert.equal((await listChats({ as: 'CUSTOMER', customerId: ids.c1 })).find(c => c.id === chat.id)!.unread, 1);
  const say = () => sendToChat({ as: 'CUSTOMER', customerId: ids.c1 }, chat.id, { sender: 'CUSTOMER', actorId: `app:${ids.c1}`, text: 'Rahmat', clientKey: key() });
  for (let i = 0; i < MAX_UNANSWERED_CUSTOMER; i++) assert.equal((await say()).result, 'SENT');
  assert.equal((await say()).result, 'TOO_MANY');
});

test('feedback -> DS: the refund question and "not about the food" make one ticket', async () => {
  const chat = (await listChats(asA(), { kind: 'FEEDBACK' })).find(c => c.orderId === ids.o1)!;
  assert.equal((await askRefund(ids.c2, chat.id)).result, 'NOT_FOUND');
  const a = await askRefund(ids.c1, chat.id); const b = await askRefund(ids.c1, chat.id);
  assert.equal(a.result, 'DONE'); assert.deepEqual(a, b);
  assert.equal(await db.supportTicketMessage.count({ where: { ticket: { orderId: ids.o1 } } }), 1); // the repeat is written once
  assert.equal((await moveToDs(ids.b, chat.id, 'APP')).result, 'NOT_FOUND');
  const moved = await Promise.all([moveToDs(ids.a, chat.id, 'DELIVERY'), moveToDs(ids.a, chat.id, 'DELIVERY')]);
  assert.ok(moved.some(m => m.result === 'DONE'));
  assert.equal(await db.supportTicket.count({ where: { orderId: ids.o1 } }), 1);
  assert.ok(!(await listChats(asA())).some(c => c.id === chat.id));
  assert.equal((await writeFeedback(ids.c1, { orderId: ids.o1 }, { text: 'yana', clientKey: key() })).result, 'CLOSED');
  const long = transcript('Bosh', Array.from({ length: 50 }, (_, i) => ({ sender: 'CUSTOMER', text: `${i} ${'x'.repeat(60)}` })));
  assert.ok(long.length <= 1000 && long.includes('49 x') && !long.includes('Mijoz: 0 x'));
});

test('HTTP: session required, own restaurant only, push once per unread message', async () => {
  assert.equal((await app.inject({ method: 'GET', url: '/api/v1/restaurant/chats' })).statusCode, 401);
  const login = await app.inject({ method: 'POST', url: '/api/v1/restaurant/auth/login', remoteAddress: ip, payload: { slug: `chat-a-${tag}`, password: PW } });
  const headers = { authorization: `Bearer ${login.json().accessToken}` };
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url: `/api/v1/restaurant${url}`, headers, payload });
  assert.equal((await post('/chats/ds', { text: ' ', clientKey: key() })).statusCode, 400);
  assert.equal((await post('/chats/ds', { text: 'x', clientKey: key(), restaurantId: ids.b })).statusCode, 400);
  const sent = await post('/chats/ds', { text: 'Menyu haqida', clientKey: key() });
  assert.equal(sent.statusCode, 201, sent.body);
  const list = (await app.inject({ method: 'GET', url: '/api/v1/restaurant/chats', headers })).json();
  assert.ok(list.chats.length >= 2);

  await db.restaurantSession.updateMany({ where: { restaurantId: ids.a }, data: { fcmToken: `tok-${tag}` } });
  await sendToChat({ as: 'ADMIN' }, sent.json().chatId, { sender: 'ADMIN', actorId: ADMIN, text: 'Yangi javob', clientKey: key() });
  const got: Array<Record<string, string>> = [];
  const sender = async (token: string, data: Record<string, string>) => { if (token === `tok-${tag}`) got.push(data); return { status: 'SENT' as const }; };
  await deliverChatPushes({ sender }); const n = got.length; await deliverChatPushes({ sender });
  assert.ok(n >= 1 && got.length === n && got.every(d => d.type === 'CHAT'));
});
