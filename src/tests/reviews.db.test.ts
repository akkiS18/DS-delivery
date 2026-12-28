import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../app.js';
import { hashToken } from '../modules/miniapp/guest.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { db as appDb } from '../lib/db.js';

// Public reviews against the *_test database: anybody signed in may write one, one per customer per restaurant, what strangers see, and hiding.
const ADMIN = String(randomInt(100000000000, 400000000000));
process.env.MINIAPP_ENABLED = 'true';
process.env.ANDROID_GUEST_ENABLED = 'true';
process.env.GUEST_BOOTSTRAP_PER_IP_HOUR = '1000';
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
const { SCORE_EXCLUDED_KEY, maskNote, parseScoreExcluded, recentReviews, setReviewHidden } = await import('../modules/ratings/reviews.js');
const { restaurantReport } = await import('../modules/ratings/service.js');

const db = new PrismaClient();
const app = buildApp(new PaymentEngineV3(db, defaultOptions, () => {}));
const nonce = randomUUID().slice(0, 8);
const rids: string[] = [];
const cids = new Set<string>();
let ipN = 0;

const call = (method: 'GET' | 'PUT', url: string, auth: string, payload?: unknown, ip = '10.9.0.1') =>
  app.inject({ method, url: `/api/v1/miniapp${url}`, payload: payload as object | undefined, headers: { authorization: auth }, remoteAddress: ip });
async function guest() {
  const res = await app.inject({ method: 'POST', url: '/api/v1/miniapp/guest/session', payload: { installationId: `rv${nonce}-${randomUUID()}` } });
  assert.equal(res.statusCode, 201, res.body);
  const token = res.json().token as string;
  const g = await db.guestSession.findFirstOrThrow({ where: { tokenHash: hashToken(token) } });
  cids.add(g.customerId);
  return { auth: `Bearer ${token}`, id: g.customerId, ip: `10.9.1.${++ipN}` };
}
async function restaurant(label: string) {
  const r = await db.restaurant.create({ data: { slug: `rv-${label}-${nonce}`, name: `Sharh ${label} ${nonce}` } });
  rids.push(r.id);
  return r.id;
}
const order = async (restaurantId: string, customerId: string) => (await db.order.create({ data: { restaurantId, customerId, addressText: 'x', totalSom: 10_000, createdViaBot: true, status: 'COMPLETED', items: { create: [{ name: 'Lag‘mon', unitSom: 10_000, quantity: 1, subtotalSom: 10_000 }] } } })).id;

before(async () => { await db.$connect(); });
after(async () => {
  await db.order.deleteMany({ where: { restaurantId: { in: rids } } });
  await db.restaurant.deleteMany({ where: { id: { in: rids } } }); // cascades reviews
  await db.guestSession.deleteMany({ where: { customerId: { in: [...cids] } } });
  await db.customer.deleteMany({ where: { id: { in: [...cids] } } });
  await app.close(); await db.$disconnect(); await appDb.$disconnect();
});

test('phone numbers, links and @names are masked for strangers; prices and times are not', () => {
  assert.equal(maskNote('Tel: +998 90 123-45-67 yoki @ds_user, t.me/abc https://x.uz/a'), 'Tel: ••• yoki •••, ••• •••');
  assert.equal(maskNote('25 000 so‘m, 18:30 da keldi, 2 ta lavash'), '25 000 so‘m, 18:30 da keldi, 2 ta lavash');
});

test('a customer without any order writes a review; a second one changes it; six at once leave one row', async () => {
  const rid = await restaurant('a');
  const g = await guest();
  assert.equal((await call('GET', `/restaurants/${rid}/reviews`, g.auth)).json().rating, null);
  const r = await call('PUT', `/restaurants/${rid}/review`, g.auth, { stars: 4, note: '  Joyi shinam  ' }, g.ip);
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json().rating, { avg: 4.3, count: 1, reviews: 1 });
  assert.equal(r.json().items[0].note, 'Joyi shinam');
  assert.equal(r.json().items[0].ordered, false);
  assert.equal('customerId' in r.json().items[0], false, 'the author is never identified');
  const again = (await call('PUT', `/restaurants/${rid}/review`, g.auth, { stars: 2, reasons: ['COLD'] }, g.ip)).json();
  assert.deepEqual(again.rating, { avg: 4.1, count: 1, reviews: 0 });
  assert.deepEqual(again.mine, { stars: 2, note: null, reasons: ['COLD'] });
  const all = await Promise.all([1, 2, 3, 4, 5, 5].map(stars => call('PUT', `/restaurants/${rid}/review`, g.auth, { stars }, g.ip)));
  assert.ok(all.every(x => x.statusCode === 200), all.map(x => x.statusCode).join());
  assert.equal(await db.restaurantReview.count({ where: { restaurantId: rid } }), 1);
});

test('refused: no session, bad stars, unknown or switched-off restaurant, blocked customer, too many in an hour', async () => {
  const rid = await restaurant('b');
  const g = await guest();
  assert.equal((await call('PUT', `/restaurants/${rid}/review`, 'Bearer x', { stars: 5 })).statusCode, 401);
  assert.equal((await call('PUT', `/restaurants/${rid}/review`, g.auth, { stars: 6 }, g.ip)).statusCode, 400);
  assert.equal((await call('PUT', '/restaurants/nope/review', g.auth, { stars: 5 }, g.ip)).statusCode, 404);
  await db.customer.update({ where: { id: g.id }, data: { blockedAt: new Date(), blockedBy: ADMIN } });
  assert.equal((await call('PUT', `/restaurants/${rid}/review`, g.auth, { stars: 5 }, g.ip)).statusCode, 403);
  await db.customer.update({ where: { id: g.id }, data: { blockedAt: null, blockedBy: null } });
  await db.restaurant.update({ where: { id: rid }, data: { isActive: false } });
  assert.equal((await call('PUT', `/restaurants/${rid}/review`, g.auth, { stars: 5 }, g.ip)).statusCode, 404);
  let last = 0;
  for (let i = 0; i < 16; i++) last = (await call('PUT', '/restaurants/nope/review', g.auth, { stars: 5 }, g.ip)).statusCode;
  assert.equal(last, 429);
});

test('stars of an order count publicly; its text only when the form said so; the badge and the dish come from the order', async () => {
  const rid = await restaurant('c');
  const g = await guest();
  const oid = await order(rid, g.id);
  assert.equal((await call('PUT', `/orders/${oid}/rating`, g.auth, { stars: 2, reasons: ['COLD'], note: 'maxfiy izoh' })).statusCode, 200);
  let v = (await call('GET', `/restaurants/${rid}/reviews`, g.auth)).json();
  assert.deepEqual(v.rating, { avg: 4.1, count: 1, reviews: 0 }, 'an older app: stars only');
  assert.equal(JSON.stringify(v).includes('maxfiy'), false);
  assert.equal((await call('PUT', `/orders/${oid}/rating`, g.auth, { stars: 5, note: 'Zo‘r', publicText: true })).statusCode, 200);
  v = (await call('GET', `/restaurants/${rid}/reviews`, g.auth)).json();
  assert.deepEqual([v.items[0].note, v.items[0].ordered, v.items[0].dishes], ['Zo‘r', true, ['Lag‘mon']]);
  assert.equal((await restaurantReport(rid)).count, 1, 'an order rating is not counted twice in the restaurant report');
  const menu = (await call('GET', `/restaurants/${rid}/menu`, g.auth)).json().restaurant;
  assert.deepEqual(menu.rating, { avg: 4.4, count: 1, reviews: 1 });
  assert.equal(menu.latestReview.note, 'Zo‘r');
});

test('an administrator hides a review (audited); it stays hidden when its author edits it; others cannot hide', async () => {
  const rid = await restaurant('d');
  const g = await guest();
  await call('PUT', `/restaurants/${rid}/review`, g.auth, { stars: 1, note: 'yomon so‘z' }, g.ip);
  const id = (await db.restaurantReview.findFirstOrThrow({ where: { restaurantId: rid } })).id;
  await assert.rejects(setReviewHidden({ adminId: '1', reviewId: id, hidden: true }));
  assert.equal(await setReviewHidden({ adminId: ADMIN, reviewId: id, hidden: true }), 'CHANGED');
  assert.equal(await setReviewHidden({ adminId: ADMIN, reviewId: id, hidden: true }), 'UNCHANGED');
  const v = (await call('PUT', `/restaurants/${rid}/review`, g.auth, { stars: 1, note: 'yana yomon' }, g.ip)).json();
  assert.equal(v.rating, null);
  assert.equal(v.items.length, 0);
  assert.ok((await recentReviews({ adminId: ADMIN })).find(x => x.id === id)?.hidden);
  assert.equal(await db.adminAuditEvent.count({ where: { targetId: id, action: 'REVIEW_HIDDEN' } }), 1);
});

test('a review taken out of the score stays on the page and in the counts; it counts again when its author changes the stars', async () => {
  assert.equal(parseScoreExcluded('not json').size + parseScoreExcluded(null).size + parseScoreExcluded('[1]').size + parseScoreExcluded('{"a":"1"}').size, 0);
  const rid = await restaurant('x');
  const [happy, angry] = [await guest(), await guest()];
  await call('PUT', `/restaurants/${rid}/review`, happy.auth, { stars: 5 }, happy.ip);
  const view = async () => (await call('GET', `/restaurants/${rid}/reviews`, happy.auth)).json();
  await call('PUT', `/restaurants/${rid}/review`, angry.auth, { stars: 1, note: 'yoqmadi' }, angry.ip);
  assert.deepEqual((await view()).rating, { avg: 4.1, count: 2, reviews: 1 });
  const { id } = await db.restaurantReview.findFirstOrThrow({ where: { restaurantId: rid, stars: 1 } });
  const saved = await db.platformSetting.findUnique({ where: { key: SCORE_EXCLUDED_KEY } });
  const value = JSON.stringify({ [id]: 1 });
  await db.platformSetting.upsert({ where: { key: SCORE_EXCLUDED_KEY }, create: { key: SCORE_EXCLUDED_KEY, value }, update: { value } });
  try {
    const v = await view();
    assert.deepEqual(v.rating, { avg: 4.4, count: 2, reviews: 1 });
    assert.deepEqual([v.stars[1], v.stars[5], v.items[0].note], [1, 1, 'yoqmadi']);
    await call('PUT', `/restaurants/${rid}/review`, angry.auth, { stars: 2 }, angry.ip);
    assert.deepEqual((await view()).rating, { avg: 4.2, count: 2, reviews: 0 });
  } finally {
    if (saved) await db.platformSetting.update({ where: { key: SCORE_EXCLUDED_KEY }, data: { value: saved.value } });
    else await db.platformSetting.delete({ where: { key: SCORE_EXCLUDED_KEY } });
  }
});

test('pages: 20 at a time, newest first, nothing repeated', async () => {
  const rid = await restaurant('e');
  for (let i = 0; i < 23; i++) {
    const c = await db.customer.create({ data: {} });
    cids.add(c.id);
    await db.restaurantReview.create({ data: { restaurantId: rid, customerId: c.id, stars: 5, note: `n${i}`, ratedAt: new Date(1_790_000_000_000 + Math.floor(i / 2) * 1000) } });
  }
  const g = await guest();
  const a = (await call('GET', `/restaurants/${rid}/reviews`, g.auth)).json();
  const b = (await call('GET', `/restaurants/${rid}/reviews?cursor=${a.nextCursor}`, g.auth)).json();
  assert.deepEqual([a.items.length, b.items.length, b.nextCursor], [20, 3, null]);
  assert.equal(new Set([...a.items, ...b.items].map((x: { id: string }) => x.id)).size, 23);
});
