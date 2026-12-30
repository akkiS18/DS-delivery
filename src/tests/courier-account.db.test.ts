import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';

// One account per courier (owner 2026-12-30): top-up, withdrawal, retries, races, no automatic block. Needs a *_test database; deletes only its own rows.
const ADMIN = String(randomInt(900000000001, 990000000000));
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;

const { db } = await import('../lib/db.js');
const { adminCourierAccount, courierAccount, loadCourierBalanceFromLedger, moveCourierAccount } = await import('../modules/courier/ledger.js');
const { acceptCourierOffer, setCourierDuty } = await import('../modules/courier/runtime.js');

const tag = randomUUID().slice(0, 8);
const couriers: string[] = [];
const orders: string[] = [];
let restaurantId = '';
let customerId = '';

const courier = async () => {
  const c = await db.courier.create({ data: { name: `Hisob ${tag}`, phone: `+99890${String(randomInt(0, 10_000_000)).padStart(7, '0')}`, transport: 'MOTO', passwordHash: 'x', createdBy: 'test' } });
  couriers.push(c.id);
  return c.id;
};
const balance = async (id: string) => (await loadCourierBalanceFromLedger(db, id, 0)).balanceSom;
const move = (courierId: string, m: 'TOPUP' | 'WITHDRAW', amountSom: number, requestId: string = randomUUID(), adminId = ADMIN) =>
  moveCourierAccount({ adminId, courierId, move: m, amountSom, requestId });

before(async () => {
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  restaurantId = (await db.restaurant.create({ data: { slug: `acc-${tag}`, name: `Acc ${tag}` } })).id;
  customerId = (await db.customer.create({ data: { telegramUserId: String(randomInt(900000000001, 990000000000)) } })).id;
});
after(async () => {
  await db.$transaction(async tx => {
    await tx.$executeRaw`SELECT set_config('ds.ledger_cleanup', 'on', true)`; // the ledger is append-only for everybody else
    await tx.courierLedgerEntry.deleteMany({ where: { courierId: { in: couriers } } });
  });
  await db.orderEvent.deleteMany({ where: { orderId: { in: orders } } });
  await db.courierDelivery.deleteMany({ where: { orderId: { in: orders } } });
  await db.order.deleteMany({ where: { id: { in: orders } } });
  await db.courier.deleteMany({ where: { id: { in: couriers } } });
  await db.restaurant.deleteMany({ where: { id: restaurantId } });
  await db.customer.deleteMany({ where: { id: customerId } });
  await db.$disconnect();
});

test('a top-up and a withdrawal move the balance once, however often the same tap arrives', async () => {
  const c = await courier();
  const key = randomUUID();
  const r = await Promise.all([1, 2, 3].map(() => move(c, 'TOPUP', 20_000, key)));
  assert.equal(r.filter(x => x.changed).length, 1);
  assert.equal(await balance(c), 20_000);
  assert.equal((await move(c, 'TOPUP', 20_000, key.toUpperCase())).changed, false);
  await assert.rejects(move(c, 'TOPUP', 30_000, key), /SOROV_BAND/);
  await assert.rejects(move(c, 'WITHDRAW', 20_000, key), /SOROV_BAND/);
  await assert.rejects(move(await courier(), 'TOPUP', 20_000, key), /SOROV_BAND/);
  assert.equal((await move(c, 'WITHDRAW', 5_000)).balanceAfter.balanceSom, 15_000);
  const seen = await courierAccount(c);
  assert.equal(seen.balanceSom, 15_000);
  assert.deepEqual(seen.entries.map(e => [e.kind, e.amountSom]), [['WITHDRAW', -5_000], ['TOPUP', 20_000]]);
  assert.equal((await adminCourierAccount(ADMIN, c)).courierName, `Hisob ${tag}`);
});

test('two withdrawals at one moment cannot take more than there is; strangers cannot move money', async () => {
  const c = await courier();
  await move(c, 'TOPUP', 10_000);
  const r = await Promise.allSettled([move(c, 'WITHDRAW', 7_000), move(c, 'WITHDRAW', 7_000)]);
  assert.deepEqual(r.map(x => x.status).sort(), ['fulfilled', 'rejected']);
  assert.match(String((r.find(x => x.status === 'rejected') as PromiseRejectedResult).reason), /HISOBDA_YETARLI_EMAS/);
  assert.equal(await balance(c), 3_000);
  await assert.rejects(move(c, 'TOPUP', 1_000, randomUUID(), '1'), /ADMIN_RUXSAT_YOQ/);
  await assert.rejects(adminCourierAccount('1', c), /ADMIN_RUXSAT_YOQ/);
  await assert.rejects(move('yoq', 'TOPUP', 1_000), /KURYER_TOPILMADI/);
  assert.equal(await balance(c), 3_000);
});

test('below zero the courier still goes on duty and takes an order', async () => {
  const c = await courier();
  await db.courierLedgerEntry.create({ data: { courierId: c, kind: 'DELIVERY_CASH', dsShareDebtDeltaSom: 500_000, actorId: c } });
  const b = await loadCourierBalanceFromLedger(db, c, 0);
  assert.deepEqual([b.balanceSom, b.cashBlocked], [-500_000, false]);
  await assert.rejects(move(c, 'WITHDRAW', 1), /HISOBDA_YETARLI_EMAS/);
  assert.equal((await setCourierDuty({ courierId: c, online: true, lat: 40.03, lng: 65.66 })).effectiveOnline, true);
  const o = await db.order.create({ data: { restaurantId, customerId, addressText: 'x', totalSom: 10_000, createdViaBot: true, status: 'READY', deliveryMode: 'COURIER' } });
  orders.push(o.id);
  const d = await db.courierDelivery.create({ data: { orderId: o.id, status: 'OFFERED', deliveryFeeSom: 10_000, dsShareSom: 1_000 } });
  const offer = await db.courierOffer.create({ data: { deliveryId: d.id, courierId: c, attemptNo: 1, expiresAt: new Date(Date.now() + 40_000) } });
  assert.equal((await acceptCourierOffer({ courierId: c, offerId: offer.id })).changed, true);
});
