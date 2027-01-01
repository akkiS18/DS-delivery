import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { connect, type AddressInfo } from 'node:net';
import { PrismaClient } from '@prisma/client';
import WebSocket from 'ws';
import { buildApp } from '../app.js';
import { hashToken } from '../modules/admin-auth/service.js';
import { createCourier } from '../modules/courier/admin.js';
import { loginCourier } from '../modules/courier/auth.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';

// Live positions over WebSocket with a real server and real sockets: who is let in, who hears whom, and when a socket is closed.
// Local PostgreSQL (*_test) only; creates and deletes its own rows.

const db = new PrismaClient();
const nonce = randomUUID().slice(0, 8);
const ADMIN = String(randomInt(100_000_000, 999_999_999));
const adminToken = `t${randomUUID().replace(/-/g, '')}${randomUUID().replace(/-/g, '')}`.slice(0, 43);
const phone = () => `+99890${randomInt(1_000_000, 9_999_999)}`;
const AT = { lat: 40.0304, lng: 65.6606 };
const saved = { ...process.env };
Object.assign(process.env, {
  COURIER_APP_ENABLED: 'true', ADMIN_APP_ENABLED: 'true', SUPPORT_ADMIN_1_TELEGRAM_ID: ADMIN,
});
const app = buildApp(new PaymentEngineV3(db, defaultOptions, () => {}), { live: { scopeMs: 100, recheckMs: 150, minPointMs: 1, pingMs: 200 } });
let base = '';
let restaurantId = '';
const orderIds: string[] = [];
const customerIds: string[] = [];
const courierIds: string[] = [];

before(async () => {
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/v1`;
  restaurantId = (await db.restaurant.create({ data: { slug: `live-${nonce}`, name: `Live ${nonce}`, pickupLat: 40.03, pickupLng: 65.66 } })).id;
  await db.adminSession.create({ data: { tokenHash: hashToken(adminToken), telegramUserId: ADMIN, expiresAt: new Date(Date.now() + 3_600_000) } });
});
after(async () => {
  await app.close();
  await db.adminSession.deleteMany({ where: { telegramUserId: ADMIN } });
  await db.courierDelivery.deleteMany({ where: { orderId: { in: orderIds } } });
  await db.orderEvent.deleteMany({ where: { orderId: { in: orderIds } } });
  await db.payment.deleteMany({ where: { orderId: { in: orderIds } } });
  await db.order.deleteMany({ where: { id: { in: orderIds } } });
  await db.courier.deleteMany({ where: { id: { in: courierIds } } });
  await db.customer.deleteMany({ where: { id: { in: customerIds } } });
  await db.restaurant.deleteMany({ where: { id: restaurantId } });
  await db.$disconnect();
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
});

interface Line { ws: WebSocket; got: Array<Record<string, unknown>>; closed: Promise<number>; say(m: unknown): void }
function open(path: string, token?: string): Promise<Line> {
  const ws = new WebSocket(base + path, token ? { headers: { authorization: `Bearer ${token}` } } : {});
  const got: Line['got'] = [];
  ws.on('message', d => got.push(JSON.parse(String(d)) as Record<string, unknown>));
  const closed = new Promise<number>(r => ws.on('close', r));
  return new Promise((yes, no) => {
    ws.on('open', () => yes({ ws, got, closed, say: m => ws.send(JSON.stringify(m)) }));
    ws.on('error', no);
  });
}
async function until(what: string, ok: () => boolean): Promise<void> {
  for (let i = 0; i < 150; i++) { if (ok()) return; await new Promise(r => setTimeout(r, 20)); }
  assert.fail(`timed out: ${what}`);
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const closeCode = (l: Line) => Promise.race([l.closed, wait(3_000).then(() => 'still open')]);

async function courier() {
  const c = await createCourier({ adminId: ADMIN, name: `Jonli ${nonce}`, phone: phone(), transport: 'MOTO', cashLimitSom: null });
  courierIds.push(c.id);
  await db.courier.update({ where: { id: c.id }, data: { isOnline: true, onlineSince: new Date() } });
  const l = await loginCourier({ phone: c.phone, password: c.password, ip: `10.${randomInt(255)}.${randomInt(255)}.${randomInt(255)}` });
  assert.ok(l.result === 'OK');
  return { id: c.id, token: l.token };
}
async function order(courierId: string) {
  const customerId = (await db.customer.create({ data: { displayName: `Live ${nonce}`, phone: phone() } })).id;
  customerIds.push(customerId);
  const o = await db.order.create({ data: {
    restaurantId, customerId, phoneSnapshot: '+998907778899', addressText: 'Mustaqillik 12', deliveryLat: AT.lat, deliveryLng: AT.lng, totalSom: 50_000,
    createdViaBot: true, deliveryPreference: 'COURIER', deliveryMode: 'COURIER', courierFeeSom: 12_000, courierDsShareSom: 2_000, status: 'READY', readyAt: new Date(),
    payment: { create: { restaurantId, amountTiyin: 5_000_000n, method: 'CASH', status: 'CASH_ACCEPTED' } },
  } });
  orderIds.push(o.id);
  const d = await db.courierDelivery.create({ data: { orderId: o.id, courierId, status: 'PICKED_UP', assignedAt: new Date(), pickedUpAt: new Date(), deliveryFeeSom: 12_000, dsShareSom: 2_000, foodCashSom: 50_000, feeCashSom: 12_000 } });
  return { orderId: o.id, deliveryId: d.id };
}

test('a point reaches the administrator at once, only from couriers on duty or with an order', async () => {
  const [a, b] = [await courier(), await courier()];
  const o = await order(a.id);
  await db.courier.update({ where: { id: a.id }, data: { isOnline: false } }); // off duty, but the order is still with him
  const [ca, cb, admin] = [await open('/courier/live', a.token), await open('/courier/live', b.token), await open('/admin/courier-live', adminToken)];
  await wait(150); // the administrator's list of couriers is read

  ca.say({ ...AT, heading: 90, ageMs: 500, gpsOn: true });
  cb.say({ lat: 40.05, lng: 65.7 });
  await until('both heard', () => ca.got.length > 0 && cb.got.length > 0 && admin.got.length > 1);
  assert.deepEqual([cb.got[0]!.ok, cb.got[0]!.online, cb.got[0]!.effectiveOnline], [true, true, true]);
  const heard = admin.got.find(m => m.id === a.id)!;
  assert.deepEqual([heard.lat, heard.lng, heard.heading], [AT.lat, AT.lng, 90]);
  assert.ok(Date.now() - Date.parse(String(heard.at)) >= 500, 'the time it was measured');

  // Neither on duty nor with an order: nobody follows him.
  await db.courierDelivery.update({ where: { id: o.deliveryId }, data: { status: 'DELIVERED', deliveredAt: new Date() } });
  await db.courier.update({ where: { id: b.id }, data: { isOnline: false } });
  await wait(300);
  const n = admin.got.length;
  ca.say({ lat: 40.04, lng: 65.67 });
  cb.say({ lat: 40.051, lng: 65.7 });
  await until('stored', () => ca.got.length > 1 && cb.got.length > 1);
  assert.equal(admin.got.length, n);
  assert.equal(await open('/miniapp/live').then(() => 'open', e => String(e).includes('404') ? 404 : e), 404, 'customers have no live line now');
  for (const l of [ca, cb, admin]) l.ws.terminate();
});

test('sessions: no token = 401 at the door, a closed session ends an open socket, bad points change nothing', async () => {
  for (const path of ['/courier/live', '/admin/courier-live']) {
    await assert.rejects(open(path), /401/);
    await assert.rejects(open(path, 'x'.repeat(43)), /401/);
  }
  const c = await courier();
  await assert.rejects(open('/admin/courier-live', c.token), /401/, 'a courier is not an administrator');
  const line = await open('/courier/live', c.token);
  line.say({ lat: 999, lng: 65 });
  line.say({ lat: 40, lng: 65, extra: 1 });
  await until('refused', () => line.got.length === 2);
  assert.ok(line.got.every(m => m.ok === false));
  assert.equal((await db.courier.findUniqueOrThrow({ where: { id: c.id } })).lastLocationAt, null);
  await wait(700);
  assert.equal(line.ws.readyState, WebSocket.OPEN, 'pings are answered, the session is good');
  await db.courierSession.updateMany({ where: { courierId: c.id }, data: { revokedAt: new Date() } });
  assert.equal(await closeCode(line), 4401);

  process.env.COURIER_APP_ENABLED = 'false';
  await assert.rejects(open('/courier/live', c.token), /404/);
  process.env.COURIER_APP_ENABLED = 'true';
});

test('a WebSocket knock at any other address is answered and closed, nothing stays open', async () => {
  const { port } = app.server.address() as AddressInfo;
  const count = () => new Promise<number>((yes, no) => app.server.getConnections((e, c) => e ? no(e) : yes(c)));
  const before = await count();
  for (const path of ['/health', '/no-such-page', '/api/v1/courier/live', '/api/v1/courier/me']) {
    // The client never hangs up by itself: the server has to.
    const s = connect(port, '127.0.0.1');
    s.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
    let text = '';
    s.on('data', d => { text += String(d); });
    const ended = await Promise.race([new Promise(r => s.on('close', () => r('closed'))), wait(2_000).then(() => 'left open')]);
    assert.equal(ended, 'closed', path);
    assert.match(text, /^HTTP\/1\.1 (200|401|404) [\s\S]*\r\n\r\n[\s\S]+/, 'the whole answer came first');
  }
  assert.ok(await count() <= before);
});

test('many points at once: the newest one wins; a dead phone leaves no more than three sockets; closing the server closes everything', async () => {
  const c = await courier();
  const line = await open('/courier/live', c.token);
  for (let i = 0; i < 50; i++) line.say({ lat: 40 + i / 10_000, lng: 65.6, ageMs: 0 });
  await until('the last one is stored', () => line.got.length > 0 && line.got.length < 50);
  await wait(200);
  const admin = await open('/admin/courier-live', adminToken);
  const { getLiveLocation } = await import('../modules/courier/live-location.js');
  assert.equal(getLiveLocation(c.id)?.lat, 40 + 49 / 10_000);
  const more = [await open('/courier/live', c.token), await open('/courier/live', c.token), await open('/courier/live', c.token)];
  assert.equal(await closeCode(line), 4429);
  const t0 = Date.now();
  await app.close();
  assert.ok(Date.now() - t0 < 3_000, 'a release is not held up');
  assert.deepEqual(await Promise.all([...more, admin].map(closeCode)), [1001, 1001, 1001, 1001]);
});
