import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { buildJwtAssertion, classifyFcmError, createFcmClient, isFcmEnabled, parseServiceAccount } from './fcm.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const SAMPLE_SA = {
  project_id: 'ds-delivery-test',
  client_email: 'firebase-adminsdk@ds-delivery-test.iam.gserviceaccount.com',
  private_key: privateKey,
  token_uri: 'https://oauth2.googleapis.com/token',
};

test('parseServiceAccount validates required fields and rejects broken JSON', () => {
  const parsed = parseServiceAccount(JSON.stringify(SAMPLE_SA));
  assert.equal(parsed.project_id, 'ds-delivery-test');
  assert.equal(parsed.client_email, SAMPLE_SA.client_email);
  assert.throws(() => parseServiceAccount('{"project_id":"x"}'), /invalid/i);
});

test('buildJwtAssertion produces a verifiable RS256 JWT with Firebase messaging scope', () => {
  const nowSec = 1_750_000_000;
  const jwt = buildJwtAssertion(SAMPLE_SA, nowSec);
  const parts = jwt.split('.');
  assert.equal(parts.length, 3);
  const [h, p, s] = parts as [string, string, string];
  const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
  assert.equal(header.alg, 'RS256');
  assert.equal(payload.iss, SAMPLE_SA.client_email);
  assert.equal(payload.scope, 'https://www.googleapis.com/auth/firebase.messaging');
  assert.equal(payload.iat, nowSec);
  assert.equal(payload.exp, nowSec + 3600);

  const verifier = createVerify('RSA-SHA256');
  verifier.update(`${h}.${p}`);
  verifier.end();
  assert.equal(verifier.verify(publicKey, Buffer.from(s, 'base64url')), true);
});

test('classifyFcmError distinguishes unregistered tokens, auth failures, and transient errors', () => {
  assert.equal(classifyFcmError(404, '{"error":{"status":"NOT_FOUND"}}'), 'UNREGISTERED');
  assert.equal(classifyFcmError(400, '{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}'), 'UNREGISTERED');
  assert.equal(classifyFcmError(400, 'The registration token is not a valid FCM registration token'), 'UNREGISTERED');
  assert.equal(classifyFcmError(401, 'unauthorized'), 'CONFIG');
  assert.equal(classifyFcmError(403, 'forbidden'), 'CONFIG');
  assert.equal(classifyFcmError(503, 'unavailable'), 'TRANSIENT');
});

test('isFcmEnabled requires FCM_ENABLED=true and a service account path or JSON', () => {
  assert.equal(isFcmEnabled({}), false);
  assert.equal(isFcmEnabled({ FCM_ENABLED: 'true' }), false);
  assert.equal(isFcmEnabled({ FCM_ENABLED: 'false', FCM_SERVICE_ACCOUNT_FILE: '/tmp/sa.json' }), false);
  assert.equal(isFcmEnabled({ FCM_ENABLED: 'true', FCM_SERVICE_ACCOUNT_FILE: '/tmp/sa.json' }), true);
  assert.equal(isFcmEnabled({ FCM_ENABLED: 'true', FCM_SERVICE_ACCOUNT_JSON: '{}' }), true);
});

test('createFcmClient caches OAuth access token and maps SENT / UNREGISTERED / FAILED', async () => {
  let oauthCalls = 0;
  let nextPushStatus = 200;
  let nextPushBody = JSON.stringify({ name: 'projects/ds-delivery-test/messages/msg-1' });

  const mockFetch = (async (url: string | URL) => {
    const u = String(url);
    if (u.includes('oauth2.googleapis.com/token')) {
      oauthCalls++;
      return new Response(JSON.stringify({ access_token: 'ya29.test-token', expires_in: 3600 }), { status: 200 });
    }
    return new Response(nextPushBody, { status: nextPushStatus });
  }) as typeof fetch;

  const client = createFcmClient({
    FCM_ENABLED: 'true',
    FCM_SERVICE_ACCOUNT_JSON: JSON.stringify(SAMPLE_SA),
  }, mockFetch);

  const r1 = await client.sendData('device-token-1234567890', { type: 'NEW_ORDER', orderCode: 'AB12C' });
  assert.deepEqual(r1, { status: 'SENT', messageId: 'projects/ds-delivery-test/messages/msg-1' });

  nextPushStatus = 404;
  nextPushBody = JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } });
  const r2 = await client.sendData('device-token-expired-12345', { type: 'NEW_ORDER', orderCode: 'AB12C' });
  assert.equal(r2.status, 'UNREGISTERED');

  nextPushStatus = 500;
  nextPushBody = 'internal error';
  const r3 = await client.sendData('device-token-1234567890', { type: 'NEW_ORDER', orderCode: 'AB12C' });
  assert.equal(r3.status, 'FAILED');
  assert.equal(oauthCalls, 1, 'OAuth access token must be cached across requests');
});
