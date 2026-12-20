import assert from 'node:assert/strict';
import test from 'node:test';
import { HumoHealth } from './humo-health.js';

const T = 1_800_000_000_000;

test('no reader = disabled; a reader is ok only after a finished poll', () => {
  const h = new HumoHealth();
  assert.equal(h.status(T), 'disabled');
  h.reader('');
  assert.equal(h.status(T), 'starting');
  h.reader('').succeeded(T);
  assert.equal(h.status(T), 'ok');
});

test('the worst account decides: one account down means its cards go unseen', () => {
  const h = new HumoHealth();
  h.reader('').succeeded(T);
  h.reader('2');
  assert.equal(h.status(T), 'starting', 'the second account has not polled yet');
  h.reader('2').succeeded(T);
  assert.equal(h.status(T), 'ok');
  h.reader('2').failed('network', T);
  assert.equal(h.status(T), 'degraded');
  h.reader('2').failed('auth', T);
  assert.equal(h.status(T), 'down', 'a revoked session is down at once');
  h.reader('2').succeeded(T);
  assert.equal(h.status(T), 'ok');
});

test('a poll that hangs is not ok', () => {
  const h = new HumoHealth();
  h.reader('').enable(30_000);
  h.reader('').succeeded(T);
  assert.equal(h.status(T + 60_000), 'ok');
  assert.equal(h.status(T + 400_000), 'down');
});
