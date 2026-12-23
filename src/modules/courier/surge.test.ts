import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeSurge, surgeExtraSom, surgeUntil, type Surge } from './surge.js';

const now = new Date('2026-12-23T10:00:00Z'); // 15:00 in Tashkent
const on: Surge = { percent: 20, reason: 'LOAD', term: '3H', since: now.toISOString(), until: '2026-12-23T13:00:00.000Z' };

test('the raised price is a round 500 and never lower than the normal one', () => {
  assert.equal(surgeExtraSom(14_500, on), 3_000); // 17 400 -> 17 500
  assert.equal(surgeExtraSom(10_000, { percent: 10 }), 1_000);
  assert.equal(surgeExtraSom(12_500, { percent: 50 }), 6_500); // 18 750 -> 19 000, half up
  assert.equal(surgeExtraSom(0, on), 0);
  assert.equal(surgeExtraSom(14_500, null), 0);
  for (let p = 0; p <= 100_000; p += 500) for (const percent of [10, 20, 30, 50]) {
    const extra = surgeExtraSom(p, { percent });
    assert.ok(extra >= 0 && (p + extra) % 500 === 0, `${p} +${percent}%`);
  }
  assert.throws(() => surgeExtraSom(-1, on));
  assert.throws(() => surgeExtraSom(10.5, on));
});

test('it ends by itself; "today" ends at 04:00 in Tashkent, also when switched on after midnight', () => {
  assert.equal(surgeUntil('1H', now)!.toISOString(), '2026-12-23T11:00:00.000Z');
  assert.equal(surgeUntil('3H', now)!.toISOString(), '2026-12-23T13:00:00.000Z');
  assert.equal(surgeUntil('DAY', now)!.toISOString(), '2026-12-23T23:00:00.000Z');
  assert.equal(surgeUntil('DAY', new Date('2026-12-23T20:30:00Z'))!.toISOString(), '2026-12-23T23:00:00.000Z'); // 01:30 at night: the same shift
  assert.equal(surgeUntil('DAY', new Date('2026-12-31T10:00:00Z'))!.toISOString(), '2026-12-31T23:00:00.000Z');
  assert.equal(surgeUntil('MANUAL', now), null);
});

test('only a complete, running row raises prices', () => {
  assert.deepEqual(activeSurge(JSON.stringify(on), now), on);
  assert.equal(activeSurge(JSON.stringify(on), new Date(on.until!)), null, 'the last moment is already off');
  const manual = { ...on, term: 'MANUAL', until: null };
  assert.deepEqual(activeSurge(JSON.stringify(manual), new Date('2027-06-01T00:00:00Z')), manual);
  for (const bad of [undefined, null, '', 'null', '{', '[]', '7', JSON.stringify({ ...on, percent: 500 }), JSON.stringify({ ...on, percent: '20' }), JSON.stringify({ ...on, reason: 'X' }),
    JSON.stringify({ ...on, until: null }), JSON.stringify({ ...on, until: 'soon' }), JSON.stringify({ ...on, since: undefined })]) assert.equal(activeSurge(bad, now), null, String(bad));
});
