import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { db as appDb } from '../lib/db.js';
import { bindFromBot, botDecision } from '../modules/miniapp/telegram-link.js';
import { hashToken } from '../modules/miniapp/guest.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';

// The customer app in a plain browser (cookie session) against ds_delivery_test. Telegram is never contacted. Every guest made here is deleted by id.
process.env.BOT_TOKEN = '123456789:AAFakeWebAppTokenLocalOnly_01234567890';
process.env.MINIAPP_ENABLED = 'true';
process.env.ANDROID_GUEST_ENABLED = 'true';
process.env.BOT_USERNAME = 'ds_fake_bot';
process.env.WEB_GUEST_PER_IP_HOUR = '1000';
const ORIGIN = 'https://ds.web-test.uz';
process.env.WEB_APP_ORIGIN = ORIGIN;
const dist = await mkdtemp(path.join(tmpdir(), 'ds-web-'));
process.env.MINIAPP_DIST_DIR = dist;
const { buildApp } = await import('../app.js');

const db = new PrismaClient();
const engine = new PaymentEngineV3(db, defaultOptions, () => {});
const app = buildApp(engine);
const customerIds = new Set<string>();
const tg = String(1_900_000_000_000 + Math.floor(Math.random() * 1e9));

type Over = { cookie?: string | undefined; origin?: string | null; web?: string | null; auth?: string; body?: object };
const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, o: Over = {}, server = app) => server.inject({
  method, url: `/api/v1/miniapp${url}`, ...(method === 'GET' ? {} : { payload: o.body ?? {} }),
  headers: {
    ...(o.web === null ? {} : { 'x-ds-web': o.web ?? '1' }), ...(o.cookie ? { cookie: `other=1; ${o.cookie}` } : {}), ...(o.auth ? { authorization: o.auth } : {}),
    ...(o.origin === null || (o.origin === undefined && method === 'GET') ? {} : { origin: o.origin ?? ORIGIN }),
  },
});
const setCookie = (res: { headers: Record<string, unknown> }): string => String(res.headers['set-cookie'] ?? '');
async function visitor(server = app): Promise<{ cookie: string; token: string; id: string }> {
  const res = await call('POST', '/guest/web-session', {}, server);
  assert.equal(res.statusCode, 201, res.body);
  const cookie = setCookie(res).split(';')[0]!;
  const token = cookie.split('=')[1]!;
  const s = await db.guestSession.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
  customerIds.add(s.customerId);
  return { cookie, token, id: s.customerId };
}

before(async () => {
  await db.$connect();
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  await mkdir(path.join(dist, 'assets'));
  await writeFile(path.join(dist, 'index.html'), 'TELEGRAM PAGE');
  await writeFile(path.join(dist, 'web.html'), 'WEB PAGE');
  await writeFile(path.join(dist, 'assets', 'a.js'), '1');
  await writeFile(path.join(dist, 'manifest.webmanifest'), '{}');
});
after(async () => {
  const c = await db.customer.findUnique({ where: { telegramUserId: tg }, select: { id: true } });
  if (c) customerIds.add(c.id);
  const ids = [...customerIds];
  await db.telegramLinkAttempt.deleteMany({ where: { guestCustomerId: { in: ids } } });
  await db.guestSession.deleteMany({ where: { customerId: { in: ids } } });
  await db.customer.updateMany({ where: { id: { in: ids } }, data: { mergedIntoId: null } });
  await db.customer.deleteMany({ where: { id: { in: ids } } });
  await app.close(); await db.$disconnect(); await appDb.$disconnect();
  await rm(dist, { recursive: true, force: true });
});

test('web: the credential is only ever in an HttpOnly cookie of this host, and it opens the same guest again', async () => {
  const res = await call('POST', '/guest/web-session');
  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.json(), { created: true }, 'no credential in the body');
  assert.match(setCookie(res), /^__Host-ds_web=dsg_[A-Za-z0-9_-]{43}; Max-Age=\d+; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  const cookie = setCookie(res).split(';')[0]!;
  const s = await db.guestSession.findUniqueOrThrow({ where: { tokenHash: hashToken(cookie.split('=')[1]!) } });
  customerIds.add(s.customerId);
  assert.match(s.installationId!, /^web-/);

  assert.equal((await call('PUT', '/me/phone', { cookie, body: { phone: '+998901112233' } })).statusCode, 200);
  const me = await call('GET', '/me', { cookie });
  assert.equal(me.json().phone, '+998901112233');
  assert.ok(setCookie(me).startsWith(`${cookie};`), 'every start moves the end of the cookie');
  // asking again with a live session keeps the customer
  const again = await call('POST', '/guest/web-session', { cookie });
  assert.equal(again.statusCode, 200);
  assert.deepEqual(again.json(), { created: false });
  assert.equal(await db.guestSession.count({ where: { customerId: s.customerId } }), 1);
});

test('web: another page, another origin or a missing header gets nothing, cookie or not', async () => {
  const v = await visitor();
  const phone = { phone: '+998907776655' };
  for (const origin of ['https://evil.example', 'https://api.web-test.uz', 'null', null]) {
    assert.equal((await call('PUT', '/me/phone', { cookie: v.cookie, origin, body: phone })).statusCode, 403, String(origin));
    assert.equal((await call('POST', '/guest/web-session', { origin })).statusCode, 403, String(origin));
  }
  assert.equal((await call('GET', '/me', { cookie: v.cookie, origin: 'https://evil.example' })).statusCode, 403);
  assert.equal((await call('GET', '/me', { cookie: v.cookie, web: null })).statusCode, 401, 'the cookie alone (a plain form or image request) is not a sign-in');
  assert.equal((await call('POST', '/guest/web-session', { web: null })).statusCode, 403);
  assert.equal((await db.customer.findUniqueOrThrow({ where: { id: v.id } })).phone, null, 'nothing was written');
  // no CORS answer: a browser on another site cannot even send the header
  const pre = await app.inject({ method: 'OPTIONS', url: '/api/v1/miniapp/me/phone', headers: { origin: 'https://evil.example', 'access-control-request-method': 'PUT', 'access-control-request-headers': 'x-ds-web' } });
  assert.equal(pre.headers['access-control-allow-origin'], undefined);
});

test('web: one credential type per request; a broken cookie never becomes somebody', async () => {
  const v = await visitor();
  assert.equal((await call('GET', '/me', { cookie: v.cookie, auth: 'tma broken' })).statusCode, 401, 'a failed Telegram header does not fall back to the cookie');
  assert.equal((await call('GET', '/me', { cookie: v.cookie, auth: 'Bearer dsg_' + 'A'.repeat(43) })).statusCode, 401);
  assert.equal((await call('GET', '/me')).statusCode, 401);
  assert.equal((await call('GET', '/me', { cookie: '__Host-ds_web=dsg_' + 'B'.repeat(43) })).statusCode, 401);
  assert.equal((await call('GET', '/me', { cookie: '__Host-ds_web=junk' })).statusCode, 401);
  // an expired session: refused, and the next bootstrap makes a new guest instead of reviving it
  await db.guestSession.updateMany({ where: { customerId: v.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await call('GET', '/me', { cookie: v.cookie })).statusCode, 401);
  const next = await call('POST', '/guest/web-session', { cookie: v.cookie });
  assert.equal(next.statusCode, 201);
  customerIds.add((await db.guestSession.findUniqueOrThrow({ where: { tokenHash: hashToken(setCookie(next).split(';')[0]!.split('=')[1]!) } })).customerId);
});

test('web: sign-out and account deletion clear the cookie', async () => {
  const a = await visitor();
  const out = await call('DELETE', '/guest/session', { cookie: a.cookie });
  assert.equal(out.statusCode, 204);
  assert.match(setCookie(out), /^__Host-ds_web=; Max-Age=0;/);
  assert.equal((await call('GET', '/me', { cookie: a.cookie })).statusCode, 401);
  const b = await visitor();
  const del = await call('DELETE', '/me', { cookie: b.cookie });
  assert.equal(del.statusCode, 200, del.body);
  assert.match(setCookie(del), /Max-Age=0/);
});

test('web: a Telegram link rotates the cookie and never shows the new credential to the page', async () => {
  const v = await visitor();
  const started = (await call('POST', '/me/telegram-link', { cookie: v.cookie })).json() as { id: string; deepLink: string };
  const bound = await bindFromBot(started.deepLink.split('?start=lnk_')[1]!, { id: tg, name: 'Web User', username: 'webuser' });
  assert.equal(bound.result, 'BOUND');
  assert.equal(await botDecision(started.id, tg, true), 'CONFIRMED');
  const done = await call('POST', `/me/telegram-link/${started.id}/confirm`, { cookie: v.cookie });
  assert.equal(done.statusCode, 200, done.body);
  assert.equal(done.json().session, null);
  assert.ok(!done.body.includes('dsg_'));
  const fresh = setCookie(done).split(';')[0]!;
  assert.notEqual(fresh, v.cookie);
  assert.equal((await call('GET', '/me', { cookie: v.cookie })).statusCode, 401, 'the old credential is dead');
  assert.equal((await call('GET', '/me', { cookie: fresh })).json().telegramLinked, true);
});

test('web: a limit per address, and everything is off without WEB_APP_ORIGIN', async () => {
  process.env.WEB_GUEST_PER_IP_HOUR = '2';
  const small = buildApp(engine);
  try {
    const v = await visitor(small); await visitor(small);
    const refused = await call('POST', '/guest/web-session', {}, small);
    assert.equal(refused.statusCode, 429);
    assert.ok(Number(refused.headers['retry-after']) > 0);
    assert.equal((await call('POST', '/guest/web-session', { cookie: v.cookie }, small)).statusCode, 200, 'a returning customer is not counted');
  } finally { process.env.WEB_GUEST_PER_IP_HOUR = '1000'; await small.close(); }
  const v = await visitor();
  delete process.env.WEB_APP_ORIGIN;
  try {
    assert.equal((await call('POST', '/guest/web-session')).statusCode, 404);
    assert.equal((await call('GET', '/me', { cookie: v.cookie })).statusCode, 404);
    assert.equal((await app.inject({ url: '/', headers: { host: 'ds.web-test.uz' } })).statusCode, 404);
    assert.equal((await app.inject({ url: '/app/', headers: { host: 'ds.web-test.uz' } })).body, 'TELEGRAM PAGE');
  } finally { process.env.WEB_APP_ORIGIN = ORIGIN; }
});

test('web: its host opens its own page; the Telegram address is unchanged', async () => {
  const at = (url: string, host: string) => app.inject({ url, headers: { host } });
  const root = await at('/', 'ds.web-test.uz');
  assert.equal(root.statusCode, 302); assert.equal(root.headers.location, '/app/');
  const web = await at('/app/', 'DS.web-test.uz');
  assert.equal(web.body, 'WEB PAGE');
  const csp = String(web.headers['content-security-policy']);
  assert.ok(csp.includes("script-src 'self';") && csp.includes("frame-ancestors 'none'") && !csp.includes('telegram.org'), csp);
  assert.equal((await at('/app/some/path', 'ds.web-test.uz')).body, 'WEB PAGE');
  assert.equal((await at('/app/assets/a.js', 'ds.web-test.uz')).body, '1');
  assert.match(String((await at('/app/manifest.webmanifest', 'ds.web-test.uz')).headers['content-type']), /^application\/manifest\+json/);
  const tgPage = await at('/app/', 'api.web-test.uz');
  assert.equal(tgPage.body, 'TELEGRAM PAGE');
  assert.ok(String(tgPage.headers['content-security-policy']).includes('https://telegram.org'));
  assert.equal((await at('/', 'api.web-test.uz')).statusCode, 404);
});
