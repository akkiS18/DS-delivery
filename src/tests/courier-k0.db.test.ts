import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { authenticateCourier, loginCourier, logoutCourier } from '../modules/courier/auth.js';
import {
  createCourier, createZone, listCouriers, previewQuote, resetCourierPassword, setRestaurantPoint, setZonePrices, updateCourier, updateZone, zoneBoard,
} from '../modules/courier/admin.js';
import { COURIER_DEFAULTS, loadCourierSettings, setCourierSettings } from '../modules/courier/settings.js';
import { buildApp } from '../app.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { hashToken } from '../modules/admin-auth/service.js';
import { setAdminMessenger } from '../modules/admin-auth/messenger.js';

// DS Kuryer K0 (docs/PLAN_COURIER_APP.md): couriers + sign-in, zones, prices, restaurant points, settings. ds_delivery_test only; every row
// this file creates carries its nonce and is deleted by id in after(); the shared courier settings are put back exactly as found.
const ADMIN = String(randomInt(500000000001, 600000000000));
const STRANGER = String(randomInt(600000000001, 700000000000));
const savedAdmin = process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;

const db = new PrismaClient();
const nonce = randomUUID().slice(0, 8);
const ip = () => `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;
const phone = () => `+99890${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;
// A private patch of map per run (zones overlap-check against every ACTIVE zone in the database).
const BASE_LAT = 20 + randomInt(0, 40_000) / 1000;
const BASE_LNG = 100 + randomInt(0, 40_000) / 1000;
const r6 = (n: number): number => Number(n.toFixed(6));
const sq = (dLat: number, dLng: number, size = 0.01): Array<[number, number]> => {
  const la = r6(BASE_LAT + dLat), ln = r6(BASE_LNG + dLng);
  return [[la, ln], [la, r6(ln + size)], [r6(la + size), r6(ln + size)], [r6(la + size), ln]];
};
const courierIds: string[] = [];
const zoneIds: string[] = [];
let restaurantId = '';
const SETTING_KEYS = ['courier_mode_enabled', 'courier_taxi_backup', 'courier_share_percent', 'courier_offer_at', 'courier_default_cash_limit_som'];
let savedSettings: Array<{ key: string; value: string }> = [];
const savedEnv = { admin: process.env.ADMIN_APP_ENABLED, courier: process.env.COURIER_APP_ENABLED };
const adminToken = randomBytes(32).toString('base64url');
const sent: string[] = [];

before(async () => {
  await db.$connect();
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  restaurantId = (await db.restaurant.create({ data: { slug: `k0-${nonce}`, name: `K0 ${nonce}`, pickupAddress: 'P' } })).id;
  savedSettings = await db.platformSetting.findMany({ where: { key: { in: SETTING_KEYS } }, select: { key: true, value: true } });
  await db.adminSession.create({ data: { tokenHash: hashToken(adminToken), telegramUserId: ADMIN, expiresAt: new Date(Date.now() + 3_600_000) } });
  setAdminMessenger(async (_to, text) => { sent.push(text); });
});

after(async () => {
  setAdminMessenger(null);
  await db.adminSession.deleteMany({ where: { telegramUserId: ADMIN } });
  for (const [k, v] of [['ADMIN_APP_ENABLED', savedEnv.admin], ['COURIER_APP_ENABLED', savedEnv.courier]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  await db.platformSetting.deleteMany({ where: { key: { in: SETTING_KEYS } } });
  for (const s of savedSettings) await db.platformSetting.create({ data: s });
  // AdminAuditEvent is append-only (DB trigger): this file's audit rows stay, under its random admin id.
  await db.courier.deleteMany({ where: { id: { in: courierIds } } }); // sessions cascade
  await db.deliveryZone.deleteMany({ where: { id: { in: zoneIds } } }); // prices cascade
  await db.restaurant.delete({ where: { id: restaurantId } });
  await db.$disconnect();
  if (savedAdmin === undefined) delete process.env.SUPPORT_ADMIN_1_TELEGRAM_ID; else process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = savedAdmin;
});

async function newCourier(extra: Partial<{ cashLimitSom: number | null }> = {}) {
  const r = await createCourier({ adminId: ADMIN, name: `Kuryer ${nonce}`, phone: phone(), transport: 'MOTO', ...extra });
  courierIds.push(r.id);
  return r;
}

test('courier: admin creates (phone normalised, password once), strangers and duplicates are refused, the DB checks hold', async () => {
  const p = phone();
  const r = await createCourier({ adminId: ADMIN, name: `  Ali   ${nonce} `, phone: p.slice(4), transport: 'FOOT' }); // "90xxxxxxx" without +998
  courierIds.push(r.id);
  assert.equal(r.phone, p);
  assert.ok(r.password.length >= 12);
  const row = await db.courier.findUniqueOrThrow({ where: { id: r.id } });
  assert.equal(row.name, `Ali ${nonce}`);
  assert.notEqual(row.passwordHash, r.password, 'never stored in clear');
  assert.equal(await db.adminAuditEvent.count({ where: { targetId: r.id, action: 'COURIER_CREATED' } }), 1);
  assert.doesNotMatch(JSON.stringify((await db.adminAuditEvent.findFirstOrThrow({ where: { targetId: r.id } })).details), new RegExp(r.password), 'password not in the audit');

  await assert.rejects(() => createCourier({ adminId: ADMIN, name: 'Boshqa', phone: p, transport: 'CAR' }), /KURYER_BOR/);
  await assert.rejects(() => createCourier({ adminId: STRANGER, name: 'X', phone: phone(), transport: 'CAR' }), /ADMIN_RUXSAT_YOQ/);
  await assert.rejects(() => createCourier({ adminId: ADMIN, name: 'Yomon', phone: '12345', transport: 'CAR' }), /TELEFON_NOTOGRI/);
  await assert.rejects(() => createCourier({ adminId: ADMIN, name: 'Yomon', phone: phone(), transport: 'PLANE' }), /TRANSPORT_NOTOGRI/);
  await assert.rejects(() => createCourier({ adminId: ADMIN, name: 'Yomon', phone: phone(), transport: 'CAR', cashLimitSom: -1 }), /NAQD_LIMIT_NOTOGRI/);
  // the database refuses what the service would never write
  await assert.rejects(() => db.courier.update({ where: { id: r.id }, data: { transport: 'PLANE' } }), /Courier_transport_valid/);
  await assert.rejects(() => db.courier.update({ where: { id: r.id }, data: { phone: '998901234567' } }), /Courier_phone_format/);
});

test('courier: three creations with the same phone at once make exactly one courier', async () => {
  const p = phone();
  const results = await Promise.allSettled([1, 2, 3].map(i => createCourier({ adminId: ADMIN, name: `Bir ${i}`, phone: p, transport: 'BIKE' })));
  const ok = results.filter(x => x.status === 'fulfilled') as Array<PromiseFulfilledResult<{ id: string }>>;
  ok.forEach(x => courierIds.push(x.value.id));
  assert.equal(ok.length, 1);
  assert.ok(results.filter(x => x.status === 'rejected').every(x => /KURYER_BOR/.test(String((x as PromiseRejectedResult).reason))));
  assert.equal(await db.courier.count({ where: { phone: p } }), 1);
});

test('sign-in: right password works, wrong one and unknown phone answer the same, at most 2 devices', async () => {
  const c = await newCourier();
  assert.deepEqual(await loginCourier({ phone: c.phone, password: 'wrong-password-1', ip: ip() }), { result: 'INVALID' });
  assert.deepEqual(await loginCourier({ phone: phone(), password: c.password, ip: ip() }), { result: 'INVALID' });
  assert.deepEqual(await loginCourier({ phone: 'not a phone', password: c.password, ip: ip() }), { result: 'INVALID' });
  const tokens: string[] = [];
  for (let i = 0; i < 3; i++) {
    const r = await loginCourier({ phone: c.phone.slice(4), password: c.password, ip: ip() });
    assert.equal(r.result, 'OK');
    if (r.result === 'OK') { tokens.push(r.token); assert.equal(r.courier.id, c.id); }
  }
  assert.equal((await authenticateCourier(tokens[0])).ok, false, 'the oldest of three devices is signed out');
  const a = await authenticateCourier(tokens[2]);
  assert.equal(a.ok && a.courier.id, c.id);
  assert.equal(await db.courierSession.count({ where: { courierId: c.id, revokedAt: null } }), 2);
  if (a.ok) assert.equal(await logoutCourier(a.sessionId), true);
  assert.equal((await authenticateCourier(tokens[2])).ok, false);
  assert.equal((await authenticateCourier('x'.repeat(43))).ok, false);
});

test('sign-in: too many wrong passwords lock the phone', async () => {
  const c = await newCourier();
  for (let i = 0; i < 6; i++) await loginCourier({ phone: c.phone, password: `wrong-${i}-password`, ip: ip() });
  const r = await loginCourier({ phone: c.phone, password: c.password, ip: ip() });
  assert.equal(r.result, 'LOCKED');
});

test('password reset and deactivation sign every device out; an inactive courier cannot sign in', async () => {
  const c = await newCourier();
  const first = await loginCourier({ phone: c.phone, password: c.password, ip: ip() });
  assert.equal(first.result, 'OK');
  const reset = await resetCourierPassword({ adminId: ADMIN, courierId: c.id });
  assert.ok(reset && reset.password !== c.password);
  if (first.result === 'OK') assert.equal((await authenticateCourier(first.token)).ok, false, 'old device out after a reset');
  assert.deepEqual(await loginCourier({ phone: c.phone, password: c.password, ip: ip() }), { result: 'INVALID' }, 'old password dead');
  const second = await loginCourier({ phone: c.phone, password: reset!.password, ip: ip() });
  assert.equal(second.result, 'OK');

  const off = await updateCourier({ adminId: ADMIN, courierId: c.id, patch: { isActive: false } });
  assert.equal(off?.isActive, false);
  if (second.result === 'OK') assert.equal((await authenticateCourier(second.token)).ok, false, 'deactivation signs out');
  assert.deepEqual(await loginCourier({ phone: c.phone, password: reset!.password, ip: ip() }), { result: 'INACTIVE' });
  assert.equal(await resetCourierPassword({ adminId: ADMIN, courierId: 'nope' }), null);
  assert.equal(await updateCourier({ adminId: ADMIN, courierId: 'nope', patch: { isActive: true } }), null);
});

test('cash limit: personal value or the platform default; the change is audited once, a repeat changes nothing', async () => {
  const c = await newCourier();
  const settings = await loadCourierSettings();
  let row = (await listCouriers(ADMIN)).find(x => x.id === c.id)!;
  assert.deepEqual([row.cashLimitSom, row.effectiveCashLimitSom], [null, settings.defaultCashLimitSom]);
  await updateCourier({ adminId: ADMIN, courierId: c.id, patch: { cashLimitSom: 100_000 } });
  await updateCourier({ adminId: ADMIN, courierId: c.id, patch: { cashLimitSom: 100_000 } });
  row = (await listCouriers(ADMIN)).find(x => x.id === c.id)!;
  assert.deepEqual([row.cashLimitSom, row.effectiveCashLimitSom], [100_000, 100_000]);
  assert.equal(await db.adminAuditEvent.count({ where: { targetId: c.id, action: 'COURIER_UPDATED' } }), 1);
  await assert.rejects(() => updateCourier({ adminId: ADMIN, courierId: c.id, patch: { cashLimitSom: 10_000_001 } }), /NAQD_LIMIT_NOTOGRI/);
  await assert.rejects(() => listCouriers(STRANGER), /ADMIN_RUXSAT_YOQ/);
});

test('zones: a shared border is fine, an overlap is refused (also when two are drawn at once), bad shapes and duplicate names too', async () => {
  const a = await createZone({ adminId: ADMIN, name: `A ${nonce}`, points: sq(0, 0) });
  zoneIds.push(a.id);
  const b = await createZone({ adminId: ADMIN, name: `B ${nonce}`, points: sq(0, 0.01) }); // shares the east edge of A
  zoneIds.push(b.id);
  await assert.rejects(() => createZone({ adminId: ADMIN, name: `C ${nonce}`, points: sq(0.005, 0.005) }), /ZONA_USTMA_UST/);
  await assert.rejects(() => createZone({ adminId: ADMIN, name: `A ${nonce}`, points: sq(0.05, 0.05) }), /ZONA_NOMI_BOR/);
  await assert.rejects(() => createZone({ adminId: ADMIN, name: `Line ${nonce}`, points: [[BASE_LAT, BASE_LNG], [BASE_LAT, BASE_LNG + 0.1]] }), /ZONA_SHAKLI_NOTOGRI/);
  await assert.rejects(() => createZone({ adminId: STRANGER, name: `S ${nonce}`, points: sq(0.1, 0.1) }), /ADMIN_RUXSAT_YOQ/);

  // two overlapping zones drawn at the same moment: the zone lock lets only one through
  const both = await Promise.allSettled([1, 2].map(i => createZone({ adminId: ADMIN, name: `Race ${i} ${nonce}`, points: sq(0.2, 0.2 + i * 0.002) })));
  both.forEach(x => { if (x.status === 'fulfilled') zoneIds.push(x.value.id); });
  assert.equal(both.filter(x => x.status === 'fulfilled').length, 1);

  // switched off, a zone no longer blocks; switching it back on while overlapping is refused
  await updateZone({ adminId: ADMIN, zoneId: b.id, patch: { isActive: false } });
  const c = await createZone({ adminId: ADMIN, name: `C ${nonce}`, points: sq(0.002, 0.012) }); // overlaps the switched-off B
  zoneIds.push(c.id);
  await assert.rejects(() => updateZone({ adminId: ADMIN, zoneId: b.id, patch: { isActive: true } }), /ZONA_USTMA_UST/);
  assert.equal((await db.deliveryZone.findUniqueOrThrow({ where: { id: b.id } })).isActive, false);
  const board = await zoneBoard(ADMIN);
  assert.deepEqual(board.overlaps.filter(p => zoneIds.includes(p[0]) || zoneIds.includes(p[1])), []);
  assert.equal(await updateZone({ adminId: ADMIN, zoneId: 'nope', patch: { name: 'x' } }), null);
});

test('prices + restaurant point + preview: zone-to-zone price with the 15% share; the table changes all or nothing', async () => {
  const from = await createZone({ adminId: ADMIN, name: `From ${nonce}`, points: sq(1, 0) });
  const to = await createZone({ adminId: ADMIN, name: `To ${nonce}`, points: sq(1, 0.01) });
  zoneIds.push(from.id, to.id);
  assert.deepEqual(await setZonePrices({ adminId: ADMIN, prices: [{ fromZoneId: from.id, toZoneId: to.id, priceSom: 12_000 }, { fromZoneId: from.id, toZoneId: from.id, priceSom: 8_000 }] }), { changed: 2 });
  assert.deepEqual(await setZonePrices({ adminId: ADMIN, prices: [{ fromZoneId: from.id, toZoneId: to.id, priceSom: 12_000 }] }), { changed: 0 }, 'a repeat changes nothing');
  // one bad cell (unknown zone) = nothing written
  await assert.rejects(() => setZonePrices({ adminId: ADMIN, prices: [{ fromZoneId: from.id, toZoneId: to.id, priceSom: 20_000 }, { fromZoneId: from.id, toZoneId: 'nope', priceSom: 9_000 }] }), /ZONA_TOPILMADI/);
  assert.equal((await db.zonePrice.findUniqueOrThrow({ where: { fromZoneId_toZoneId: { fromZoneId: from.id, toZoneId: to.id } } })).priceSom, 12_000);
  await assert.rejects(() => setZonePrices({ adminId: ADMIN, prices: [{ fromZoneId: from.id, toZoneId: to.id, priceSom: 500 }] }), /NARX_NOTOGRI/);
  await assert.rejects(() => setZonePrices({ adminId: ADMIN, prices: [{ fromZoneId: from.id, toZoneId: to.id, priceSom: 9_000 }, { fromZoneId: from.id, toZoneId: to.id, priceSom: 9_000 }] }), /NARX_TAKRORLANDI/);
  await assert.rejects(() => db.zonePrice.update({ where: { fromZoneId_toZoneId: { fromZoneId: from.id, toZoneId: to.id } }, data: { priceSom: 10 } }), /ZonePrice_price_valid/);

  const inFrom = { lat: r6(BASE_LAT + 1.005), lng: r6(BASE_LNG + 0.005) };
  assert.deepEqual(await previewQuote({ adminId: ADMIN, restaurantId, lat: r6(BASE_LAT + 1.005), lng: r6(BASE_LNG + 0.015) }), { ok: false, reason: 'RESTAURANT_NO_POINT' });
  const set = await setRestaurantPoint({ adminId: ADMIN, restaurantId, point: inFrom });
  assert.deepEqual([set?.lat, set?.lng], [inFrom.lat, inFrom.lng]);
  const q = await previewQuote({ adminId: ADMIN, restaurantId, lat: r6(BASE_LAT + 1.005), lng: r6(BASE_LNG + 0.015) });
  assert.deepEqual(q, { ok: true, priceSom: 12_000, fromZoneId: from.id, toZoneId: to.id, dsShareSom: 2_000, courierSom: 10_000 });
  // the B -> A direction has no price: no guess
  assert.deepEqual(await setZonePrices({ adminId: ADMIN, prices: [{ fromZoneId: from.id, toZoneId: to.id, priceSom: null }] }), { changed: 1 });
  assert.deepEqual(await previewQuote({ adminId: ADMIN, restaurantId, lat: r6(BASE_LAT + 1.005), lng: r6(BASE_LNG + 0.015) }), { ok: false, reason: 'NO_PRICE' });
  assert.equal(await previewQuote({ adminId: ADMIN, restaurantId: 'nope', lat: 1, lng: 1 }), null);

  await assert.rejects(() => setRestaurantPoint({ adminId: ADMIN, restaurantId, point: { lat: 95, lng: 0 } }), /NUQTA_NOTOGRI/);
  await assert.rejects(() => db.restaurant.update({ where: { id: restaurantId }, data: { pickupLat: 39.6, pickupLng: null } }), /Restaurant_pickup_point_valid/);
  assert.equal((await setRestaurantPoint({ adminId: ADMIN, restaurantId, point: null }))?.lat, null);
  assert.equal(await db.adminAuditEvent.count({ where: { targetId: restaurantId, action: 'RESTAURANT_POINT_SET' } }), 2);
});

test('settings: OFF by default, admin changes are audited per key, a repeat or a stranger changes nothing, bad values are refused', async () => {
  await db.platformSetting.deleteMany({ where: { key: { in: SETTING_KEYS } } });
  assert.deepEqual(await loadCourierSettings(), COURIER_DEFAULTS);
  assert.deepEqual(COURIER_DEFAULTS, { modeEnabled: false, taxiBackup: false, sharePercent: 15, offerAt: 'ACCEPTED', defaultCashLimitSom: 300_000 });

  const r = await setCourierSettings({ adminId: ADMIN, patch: { sharePercent: 20, offerAt: 'READY' } });
  assert.deepEqual(r.changed.sort(), ['offerAt', 'sharePercent']);
  assert.deepEqual(await loadCourierSettings(), { ...COURIER_DEFAULTS, sharePercent: 20, offerAt: 'READY' });
  const twice = await Promise.all([1, 2, 3].map(() => setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true } })));
  assert.equal(twice.filter(x => x.changed.includes('modeEnabled')).length, 1, 'three taps at once flip it once');
  assert.equal(await db.adminAuditEvent.count({ where: { actorId: ADMIN, action: 'COURIER_SETTING_CHANGED', targetId: 'courier_mode_enabled' } }), 1);

  await assert.rejects(() => setCourierSettings({ adminId: ADMIN, patch: { sharePercent: 60 } }), /ULUSH_NOTOGRI/);
  await assert.rejects(() => setCourierSettings({ adminId: ADMIN, patch: { defaultCashLimitSom: -5 } }), /NAQD_LIMIT_NOTOGRI/);
  await assert.rejects(() => setCourierSettings({ adminId: STRANGER, patch: { modeEnabled: false } }), /ADMIN_RUXSAT_YOQ/);
  assert.equal((await loadCourierSettings()).modeEnabled, true);
  // a broken stored value falls back to the default instead of crashing
  await db.platformSetting.update({ where: { key: 'courier_share_percent' }, data: { value: 'abc' } });
  assert.equal((await loadCourierSettings()).sharePercent, 15);
});

test('HTTP: the courier API is 404 until COURIER_APP_ENABLED=true; admin routes create a courier who then signs in', async () => {
  const app = buildApp(new PaymentEngineV3(db, defaultOptions, () => {}));
  const admin = { authorization: `Bearer ${adminToken}` };
  process.env.ADMIN_APP_ENABLED = 'true';
  delete process.env.COURIER_APP_ENABLED;
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/courier/auth/login', payload: { phone: '+998901234567', password: 'x' } })).statusCode, 404);

  assert.equal((await app.inject({ method: 'GET', url: '/api/v1/admin/couriers' })).statusCode, 401, 'no admin token');
  const p = phone();
  const created = await app.inject({ method: 'POST', url: '/api/v1/admin/couriers', headers: admin, payload: { name: `Http ${nonce}`, phone: p, transport: 'CAR' } });
  assert.equal(created.statusCode, 201, created.body);
  const body = created.json() as { id: string; password: string };
  courierIds.push(body.id);
  assert.ok(sent.some(t => t.includes(p)), 'admins told');
  assert.ok(sent.every(t => !t.includes(body.password)), 'the password never goes to the chat');
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/admin/couriers', headers: admin, payload: { name: 'Dup', phone: p, transport: 'CAR' } })).statusCode, 409);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/admin/couriers', headers: admin, payload: { name: 'Bad', phone: p, transport: 'CAR', extra: 1 } })).statusCode, 400, 'unknown fields refused');
  const zone = await app.inject({ method: 'POST', url: '/api/v1/admin/courier-zones', headers: admin, payload: { name: `Http zone ${nonce}`, points: [[1, 1], [1, 1.0001]] } });
  assert.equal(zone.statusCode, 400);
  assert.equal((zone.json() as { error: string }).error, 'ZONE_SHAPE_INVALID');
  assert.equal((await app.inject({ method: 'GET', url: '/api/v1/admin/courier-settings', headers: admin })).statusCode, 200);

  // K1: the bodies exactly as the DS Admin app sends them (explicit nulls clear a limit, a price or a point).
  const json = { ...admin, 'content-type': 'application/json' };
  const limited = await app.inject({ method: 'PATCH', url: `/api/v1/admin/couriers/${body.id}`, headers: json, payload: '{"cashLimitSom":50000}' });
  assert.equal((limited.json() as { courier: { cashLimitSom: number | null } }).courier.cashLimitSom, 50_000, limited.body);
  const cleared = await app.inject({ method: 'PATCH', url: `/api/v1/admin/couriers/${body.id}`, headers: json, payload: '{"cashLimitSom":null}' });
  assert.equal((cleared.json() as { courier: { cashLimitSom: number | null } }).courier.cashLimitSom, null, cleared.body);
  const z1 = await app.inject({ method: 'POST', url: '/api/v1/admin/courier-zones', headers: json, payload: JSON.stringify({ name: `Http A ${nonce}`, points: sq(5, 0) }) });
  const z2 = await app.inject({ method: 'POST', url: '/api/v1/admin/courier-zones', headers: json, payload: JSON.stringify({ name: `Http B ${nonce}`, points: sq(5, 0.01) }) });
  assert.equal(z1.statusCode, 201, z1.body);
  assert.equal(z2.statusCode, 201, 'a zone drawn on the neighbour’s exact corners is accepted');
  const [a, b] = [z1, z2].map(r => (r.json() as { zone: { id: string } }).zone.id) as [string, string];
  zoneIds.push(a, b);
  const overlap = await app.inject({ method: 'POST', url: '/api/v1/admin/courier-zones', headers: json, payload: JSON.stringify({ name: `Http C ${nonce}`, points: sq(5, -0.005) }) });
  assert.equal(overlap.statusCode, 409);
  assert.deepEqual(overlap.json(), { error: 'ZONE_OVERLAP', zoneName: `Http A ${nonce}` }, 'the app names the zone in its message');
  const priced = await app.inject({ method: 'PUT', url: '/api/v1/admin/courier-zones/prices', headers: json, payload: JSON.stringify({ prices: [{ fromZoneId: a, toZoneId: b, priceSom: 8000 }, { fromZoneId: b, toZoneId: a, priceSom: null }] }) });
  assert.deepEqual(priced.json(), { ok: true, changed: 1 }, priced.body);
  const [pLat, pLng] = sq(5, 0)[0].map(n => r6(n + 0.002)) as [number, number];
  const setPoint = await app.inject({ method: 'PUT', url: `/api/v1/admin/courier-points/${restaurantId}`, headers: json, payload: JSON.stringify({ lat: pLat, lng: pLng }) });
  assert.equal(setPoint.statusCode, 200, setPoint.body);
  const quote = await app.inject({ method: 'GET', url: `/api/v1/admin/courier-zones/quote?restaurantId=${restaurantId}&lat=${pLat}&lng=${r6(pLng + 0.01)}`, headers: admin });
  assert.deepEqual((quote.json() as { quote: { ok: boolean; priceSom?: number } }).quote.priceSom, 8000, quote.body);
  const clearPoint = await app.inject({ method: 'PUT', url: `/api/v1/admin/courier-points/${restaurantId}`, headers: json, payload: 'null' });
  assert.equal(clearPoint.statusCode, 200, clearPoint.body);
  assert.equal((clearPoint.json() as { restaurant: { lat: number | null } }).restaurant.lat, null);

  process.env.COURIER_APP_ENABLED = 'true';
  const wrong = await app.inject({ method: 'POST', url: '/api/v1/courier/auth/login', payload: { phone: p, password: 'not-the-password' }, remoteAddress: ip() });
  assert.equal(wrong.statusCode, 401);
  const ok = await app.inject({ method: 'POST', url: '/api/v1/courier/auth/login', payload: { phone: p, password: body.password }, remoteAddress: ip() });
  assert.equal(ok.statusCode, 200, ok.body);
  const token = (ok.json() as { accessToken: string }).accessToken;
  const me = await app.inject({ method: 'GET', url: '/api/v1/courier/auth/me', headers: { authorization: `Bearer ${token}` } });
  assert.equal(me.statusCode, 200);
  assert.equal((me.json() as { courier: { id: string }; cashLimitSom: number }).courier.id, body.id);
  assert.equal((await app.inject({ method: 'GET', url: '/api/v1/courier/auth/me', headers: admin })).statusCode, 401, 'an admin token is not a courier token');
  await app.close();
});
