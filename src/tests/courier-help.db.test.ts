import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { setAdminMessenger } from '../modules/admin-auth/messenger.js';
import { createCourier } from '../modules/courier/admin.js';
import { askCourierHelp, COURIER_HELP, HELP_REPEAT_MS } from '../modules/courier/help.js';
import { getCourierState } from '../modules/courier/runtime.js';

// The dish list and "Yordam" of DS Kuryer. *_test database only.
const ADMIN = String(randomInt(500000000001, 600000000000));
const savedAdmin = process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
const savedPhone = process.env.SUPPORT_PHONE;
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
const db = new PrismaClient();
const nonce = randomUUID().slice(0, 8);
const phone = () => `+99891${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;
const sent: string[] = [];
const ids = { r: '', c: '', other: '', cust: '', order: '', d: '' };

before(async () => {
  await db.$connect();
  const [row] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(row!.name, /test/i, 'refusing to run against a database that is not a test one');
  setAdminMessenger(async (_to, text) => { sent.push(text); });
  const courier = async (name: string) => (await createCourier({ adminId: ADMIN, name: `${name} ${nonce}`, phone: phone(), transport: 'MOTO', cashLimitSom: null })).id;
  ids.c = await courier('Kuryer <b>');
  ids.other = await courier('Boshqa');
  ids.r = (await db.restaurant.create({ data: { slug: `help-${nonce}`, name: `Rest ${nonce}`, pickupPhone: '+998901112233', pickupLat: 40.025, pickupLng: 65.66 } })).id;
  ids.cust = (await db.customer.create({ data: { displayName: `Mijoz ${nonce}`, phone: phone() } })).id;
  const order = await db.order.create({ data: {
    restaurantId: ids.r, customerId: ids.cust, phoneSnapshot: '+998907778899', addressText: 'Uy 5', deliveryLat: 40.0306, deliveryLng: 65.6672, totalSom: 95_000,
    status: 'READY', deliveryPreference: 'COURIER', deliveryMode: 'COURIER',
    items: { create: [
      { name: 'Lavash', unitSom: 35_000, quantity: 2, subtotalSom: 70_000 },
      { name: 'Hot-dog', unitSom: 25_000, quantity: 1, subtotalSom: 25_000 },
      { name: 'Eski taom', unitSom: 9_000, quantity: 1, subtotalSom: 9_000, supersededAt: new Date() },
    ] },
  } });
  ids.order = order.id;
  ids.d = (await db.courierDelivery.create({ data: { orderId: order.id, courierId: ids.c, status: 'ASSIGNED', assignedAt: new Date(), deliveryFeeSom: 10_000, dsShareSom: 2_000 } })).id;
});

after(async () => {
  setAdminMessenger(null);
  if (savedAdmin === undefined) delete process.env.SUPPORT_ADMIN_1_TELEGRAM_ID; else process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = savedAdmin;
  if (savedPhone === undefined) delete process.env.SUPPORT_PHONE; else process.env.SUPPORT_PHONE = savedPhone;
  await db.courierDelivery.deleteMany({ where: { orderId: ids.order } });
  await db.orderEvent.deleteMany({ where: { orderId: ids.order } });
  await db.order.deleteMany({ where: { id: ids.order } });
  await db.customer.deleteMany({ where: { id: ids.cust } });
  await db.courier.deleteMany({ where: { id: { in: [ids.c, ids.other] } } });
  await db.restaurant.deleteMany({ where: { id: ids.r } });
  await db.$disconnect();
});

test('the courier sees the dishes to count and the DS number', async () => {
  process.env.SUPPORT_PHONE = '+998 90 000 11 22';
  const s = await getCourierState(ids.c);
  const items = s.activeDeliveries[0]!.items.map(i => `${i.quantity} ${i.name} ${i.added}`).sort();
  assert.deepEqual(items, ['1 Hot-dog false', '2 Lavash false']); // a replaced line is not shown
  assert.equal(s.supportPhone, '+998900001122');
  delete process.env.SUPPORT_PHONE;
  assert.equal((await getCourierState(ids.c)).supportPhone, null);
});

test('help: one message per reason even when tapped twice at once, the order does not change, a stranger learns nothing', async () => {
  const ask = (courierId: string, deliveryId: string, reason: 'BREAKDOWN' | 'FOOD_LATE', now?: Date) => askCourierHelp({ courierId, deliveryId, reason, ...(now ? { now } : {}) });
  const both = await Promise.all([ask(ids.c, ids.d, 'BREAKDOWN'), ask(ids.c, ids.d, 'BREAKDOWN')]);
  assert.deepEqual(both.map(r => r.changed).sort(), [false, true]);
  const mine = () => sent.filter(t => t.includes('yordam so‘radi'));
  assert.equal(mine().length, 1);
  assert.match(mine()[0]!, /Yo‘lda qoldi/);
  assert.match(mine()[0]!, /Kuryer &lt;b&gt;/); // a name never becomes markup
  assert.equal((await ask(ids.c, ids.d, 'FOOD_LATE')).changed, true);
  assert.equal((await ask(ids.c, ids.d, 'BREAKDOWN', new Date(Date.now() + HELP_REPEAT_MS + 5_000))).changed, true);
  assert.equal(await db.orderEvent.count({ where: { orderId: ids.order, action: COURIER_HELP } }), 3);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: ids.order } })).status, 'READY');

  await assert.rejects(() => ask(ids.other, ids.d, 'BREAKDOWN'), /YETKAZISH_TOPILMADI/);
  await assert.rejects(() => ask(ids.c, 'yoq', 'BREAKDOWN'), /YETKAZISH_TOPILMADI/);
  await db.courierDelivery.update({ where: { id: ids.d }, data: { status: 'DELIVERED', deliveredAt: new Date() } });
  await assert.rejects(() => ask(ids.c, ids.d, 'BREAKDOWN'), /YETKAZISH_ESKIRGAN/);
  assert.deepEqual((await getCourierState(ids.c)).history[0]!.items, []);
});
