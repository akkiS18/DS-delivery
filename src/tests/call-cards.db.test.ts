import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { syncCallCards, withContacts } from '../bot/call-cards.js';

// The owner's phone cards against ds_delivery_test with a fake Telegram. Own rows only, deleted in after(); the /telefon switch is put back.
const db = new PrismaClient();
const nonce = randomUUID().slice(0, 8);
const admin = String(randomInt(800000000001, 900000000000));
const second = String(randomInt(900000000001, 999999999999));
let restaurantId = ''; let customerId = ''; let savedSwitch: string | undefined;
const orderIds: string[] = [];
type Call = { method: string; chat: string; id?: number; text: string };
const calls: Call[] = []; let seq = 900;
const bot = { telegram: {
  async sendMessage(chat: string, text: string) { calls.push({ method: 'send', chat, text }); return { message_id: ++seq }; },
  async editMessageText(chat: string, id: number, _i: undefined, text: string) { calls.push({ method: 'edit', chat, id, text }); return true; },
} } as never;

async function newOrder(status: 'PAYMENT_PENDING' | 'PAYMENT_CONFIRMED') {
  const o = await db.order.create({ data: { restaurantId, customerId, createdViaBot: true, status, addressText: 'Manzil', totalSom: 30_000, phoneSnapshot: '+998901112233',
    items: { create: [{ name: 'Osh', unitSom: 30_000, quantity: 1, subtotalSom: 30_000 }] } } });
  orderIds.push(o.id); calls.length = 0;
  return o;
}
const sync = (id: string) => syncCallCards(bot, new Date(), [id]);

before(async () => {
  await db.$connect();
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = admin; process.env.SUPPORT_ADMIN_2_TELEGRAM_ID = second;
  savedSwitch = (await db.platformSetting.findUnique({ where: { key: 'admin_call_cards' } }))?.value;
  await db.platformSetting.deleteMany({ where: { key: 'admin_call_cards' } });
  restaurantId = (await db.restaurant.create({ data: { slug: `cc-${nonce}`, name: `CC ${nonce}`, pickupPhone: '+998910000001' } })).id;
  customerId = (await db.customer.create({ data: { telegramUserId: String(randomInt(700000000001, 800000000000)), displayName: 'Ali' } })).id;
});
after(async () => {
  await db.notificationLog.deleteMany({ where: { orderId: { in: orderIds } } });
  await db.platformSetting.deleteMany({ where: { key: 'admin_call_cards' } });
  if (savedSwitch !== undefined) await db.platformSetting.create({ data: { key: 'admin_call_cards', value: savedSwitch, updatedBy: 'test' } });
  await db.order.deleteMany({ where: { id: { in: orderIds } } });
  await db.customer.deleteMany({ where: { id: customerId } });
  await db.restaurant.deleteMany({ where: { id: restaurantId } });
  await db.$disconnect();
});

test('one card for the first administrator only, edited when the order moves, quiet when nothing changed', async () => {
  const o = await newOrder('PAYMENT_CONFIRMED');
  await Promise.all([sync(o.id), sync(o.id), sync(o.id)]);
  assert.deepEqual(calls.map(c => [c.method, c.chat]), [['send', admin]], 'parallel workers send once, the second administrator gets nothing');
  assert.ok(calls[0]!.text.includes('+998910000001') && calls[0]!.text.includes('+998901112233'));
  assert.equal(await sync(o.id), 0);
  await db.order.update({ where: { id: o.id }, data: { status: 'PREPARING', prepChosenMinutes: 20 } });
  assert.equal(await sync(o.id), 1);
  assert.equal(await sync(o.id), 0);
  await db.order.update({ where: { id: o.id }, data: { status: 'COMPLETED' } });
  assert.equal(await sync(o.id), 1, 'the end of the order is drawn too');
  assert.deepEqual(calls.map(c => c.method), ['send', 'edit', 'edit']);
  assert.ok(calls.at(-1)!.id === seq && calls.at(-1)!.text.includes('yetkazildi'));
});

test('an unpaid card checkout and an already closed order have no card', async () => {
  const unpaid = await newOrder('PAYMENT_PENDING');
  assert.equal(await sync(unpaid.id), 0);
  const closed = await newOrder('PAYMENT_CONFIRMED');
  await db.order.update({ where: { id: closed.id }, data: { status: 'COMPLETED' } });
  assert.equal(await sync(closed.id), 0);
  assert.equal(calls.length, 0);
});

test('switched off = nothing; alerts get the numbers for the first administrator only', async () => {
  const o = await newOrder('PAYMENT_CONFIRMED');
  const alert = `⚠️ Kuryer topilmadi #${o.code} (CC): qayta taklif.`;
  const rich = await withContacts(admin, alert);
  assert.ok(rich.startsWith(alert) && rich.includes('+998910000001') && rich.includes('+998901112233'));
  assert.equal(await withContacts(second, alert), alert);
  assert.equal(await withContacts(admin, '➕ Restoran qo‘shildi'), '➕ Restoran qo‘shildi');
  assert.equal(await withContacts(admin, '⚠️ #ZZZZ9 yo‘q buyurtma'), '⚠️ #ZZZZ9 yo‘q buyurtma');
  await db.platformSetting.create({ data: { key: 'admin_call_cards', value: 'off', updatedBy: admin } });
  assert.equal(await sync(o.id), 0);
  assert.equal(await withContacts(admin, alert), alert);
  assert.equal(calls.length, 0);
  await db.platformSetting.deleteMany({ where: { key: 'admin_call_cards' } });
  assert.equal(await sync(o.id), 1, 'on again: the running order gets its card');
});
