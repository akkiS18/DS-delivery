import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { sendCustomerNews, syncOrderCards } from '../bot/order-card.js';
import { withAdminTopic } from '../bot/admin-topics.js';

// The order card (one message, edited) and the administrator topics, against ds_delivery_test with a fake Telegram. Own rows only, deleted in after().
const db = new PrismaClient();
const nonce = randomUUID().slice(0, 8);
const tg = String(randomInt(700000000001, 800000000000));
const admin = String(randomInt(800000000001, 900000000000));
let restaurantId = ''; let customerId = '';
const orderIds: string[] = [];

type Call = { method: string; chat: string; id?: number; text: string; extra?: Record<string, unknown> };
const calls: Call[] = [];
let failEdit: string | null = null; let failThread = false; let refuseTopics = false; let seq = 500;
const bot = { telegram: {
  async sendMessage(chat: string, text: string, extra?: Record<string, unknown>) {
    if (failThread && extra?.message_thread_id) throw new Error('400: Bad Request: message thread not found');
    calls.push({ method: 'send', chat, text, ...(extra ? { extra } : {}) }); return { message_id: ++seq };
  },
  async editMessageText(chat: string, id: number, _i: undefined, text: string) { if (failEdit) throw new Error(failEdit); calls.push({ method: 'edit', chat, id, text }); return true; },
  async callApi(method: string, p: { name: string; chat_id: string }) {
    if (refuseTopics) throw new Error('400: Bad Request: the chat is not a forum');
    calls.push({ method, chat: p.chat_id, text: p.name }); await new Promise(r => setTimeout(r, 20)); return { message_thread_id: ++seq };
  },
} } as never;

async function newOrder() {
  const o = await db.order.create({ data: { restaurantId, customerId, createdViaBot: true, status: 'PAYMENT_CONFIRMED', addressText: 'M', totalSom: 30_000,
    items: { create: [{ name: 'Osh', unitSom: 30_000, quantity: 1, subtotalSom: 30_000 }] } } });
  orderIds.push(o.id);
  calls.length = 0;
  return o;
}
const news = (id: string, status: string, text: string, card = true) => sendCustomerNews(bot, { orderId: id, status, chatId: tg, text, card });
const sync = (id: string) => syncOrderCards(bot, new Date(), [id]);

before(async () => {
  await db.$connect();
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  restaurantId = (await db.restaurant.create({ data: { slug: `oc-${nonce}`, name: `OC ${nonce}`, pickupAddress: 'P' } })).id;
  customerId = (await db.customer.create({ data: { telegramUserId: tg } })).id;
});
after(async () => {
  await db.notificationLog.deleteMany({ where: { orderId: { in: orderIds } } });
  await db.platformSetting.deleteMany({ where: { key: { startsWith: `admin_topic:${admin}:` } } });
  await db.order.deleteMany({ where: { id: { in: orderIds } } });
  await db.customer.deleteMany({ where: { id: customerId } });
  await db.restaurant.deleteMany({ where: { id: restaurantId } });
  await db.$disconnect();
});

test('one card per order; later news are separate messages and the card is edited once per state', async () => {
  const o = await newOrder();
  assert.equal(await news(o.id, 'PAYMENT_CONFIRMED', 'to‘lov keldi'), 'SENT');
  assert.equal(await news(o.id, 'PAYMENT_CONFIRMED', 'to‘lov keldi'), 'ALREADY_SENT');
  assert.equal(await sync(o.id), 0, 'the card already shows this state');
  assert.ok(calls.length === 1 && calls[0]!.text.startsWith('to‘lov keldi\n') && calls[0]!.text.includes('1 × Osh'));
  const cardId = seq;
  await db.order.update({ where: { id: o.id }, data: { status: 'PREPARING', prepChosenMinutes: 20 } });
  assert.equal(await news(o.id, 'PREPARING', 'tayyorlanmoqda'), 'SENT');
  assert.equal(calls.at(-1)!.text, 'tayyorlanmoqda', 'a short text, not a second card');
  await Promise.all([sync(o.id), sync(o.id), sync(o.id)]);
  assert.equal(await sync(o.id), 0);
  const edits = calls.filter(c => c.method === 'edit');
  assert.equal(edits.length, 1, 'parallel workers edit once');
  assert.ok(edits[0]!.id === cardId && edits[0]!.chat === tg && edits[0]!.text.includes('🟢 <b>Tayyorlanmoqda</b>'));
});

test('a state that comes back is drawn again (refused cancellation)', async () => {
  const o = await newOrder();
  await db.order.update({ where: { id: o.id }, data: { status: 'PREPARING', prepChosenMinutes: 20 } });
  await news(o.id, 'PREPARING', 'x');
  for (const status of ['CANCELLATION_REQUESTED', 'PREPARING'] as const) { await db.order.update({ where: { id: o.id }, data: { status } }); assert.equal(await sync(o.id), 1, status); }
  assert.ok(calls.at(-1)!.text.includes('tayyorlanmoqda'));
});

test('a deleted card is settled, a Telegram failure is retried', async () => {
  const o = await newOrder();
  await news(o.id, 'PAYMENT_CONFIRMED', 'x');
  await db.order.update({ where: { id: o.id }, data: { status: 'PREPARING', prepChosenMinutes: 20 } });
  failEdit = '500: Internal'; assert.equal(await sync(o.id), 0);
  failEdit = null; assert.equal(await sync(o.id), 1, 'retried');
  await db.order.update({ where: { id: o.id }, data: { status: 'COMPLETED' } });
  failEdit = '400: Bad Request: message to edit not found'; assert.equal(await sync(o.id), 1); assert.equal(await sync(o.id), 0);
  failEdit = null;
});

test('ORDER_CARD=false and orders without a card keep the plain texts', async () => {
  const o = await newOrder();
  process.env.ORDER_CARD = 'false';
  try { await news(o.id, 'PAYMENT_CONFIRMED', 'oddiy matn'); assert.equal(await sync(o.id), 0); } finally { delete process.env.ORDER_CARD; }
  assert.deepEqual(calls.map(c => c.text), ['oddiy matn']);
  assert.equal(await sync(o.id), 0, 'a plain text is never turned into a card');
});

test('admin topics: off = untouched; on = one topic, remembered; deleted or refused = the ordinary chat, never lost', async () => {
  calls.length = 0;
  const send = (t: string, topic: 'MONEY' | 'SUPPORT' = 'MONEY') => (withAdminTopic(bot as never, topic) as { telegram: { sendMessage(c: string, t: string, e?: object): Promise<unknown> } }).telegram.sendMessage(admin, t, { parse_mode: 'HTML' });
  await send('a');
  assert.equal(JSON.stringify(calls), JSON.stringify([{ method: 'send', chat: admin, text: 'a', extra: { parse_mode: 'HTML' } }]));
  process.env.ADMIN_TOPICS_ENABLED = 'true';
  try {
    calls.length = 0;
    await Promise.all([send('b'), send('c')]);
    assert.equal(calls.filter(c => c.method === 'createForumTopic').length, 1);
    const threads = new Set(calls.filter(c => c.method === 'send').map(c => c.extra?.message_thread_id));
    assert.ok(threads.size === 1 && !threads.has(undefined));
    failThread = true; calls.length = 0;
    await send('d');
    assert.ok(calls.length === 1 && calls[0]!.text === 'd' && calls[0]!.extra?.message_thread_id === undefined);
    assert.equal(await db.platformSetting.count({ where: { key: `admin_topic:${admin}:MONEY` } }), 0);
    failThread = false; refuseTopics = true; calls.length = 0;
    await send('e', 'SUPPORT');
    assert.ok(calls.length === 1 && calls.some(c => c.text === 'e') && calls[0]!.extra?.message_thread_id === undefined);
  } finally { delete process.env.ADMIN_TOPICS_ENABLED; failThread = false; refuseTopics = false; }
});
