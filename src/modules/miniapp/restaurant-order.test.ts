import test from 'node:test';
import assert from 'node:assert/strict';
import { orderRestaurants, ROTATION_BUCKET_MS, rotationScore } from './restaurant-order.js';

const rest = (id: string, pickupLat: number | null = null, pickupLng: number | null = null) => ({ id, pickupLat, pickupLng });

test('rotationScore is deterministic within a 3h bucket and rotates across buckets', () => {
  const t0 = new Date('2026-12-17T10:00:00Z');
  const tSameBucket = new Date(t0.getTime() + 60_000);
  const tNextBucket = new Date(t0.getTime() + ROTATION_BUCKET_MS + 60_000);

  const s0 = rotationScore('tg:123', 'turon', t0);
  assert.ok(s0 >= 0 && s0 < 0.45);
  assert.equal(rotationScore('tg:123', 'turon', tSameBucket), s0);
  assert.notEqual(rotationScore('tg:123', 'turon', tNextBucket), s0);
});

test('orderRestaurants avoids fixed A->Z tie-break across time buckets', () => {
  const items = [
    rest('a-sifat'),
    rest('b-muslima'),
    rest('c-asl'),
    rest('d-tengsiz'),
    rest('e-turon'),
  ];
  const firstIds = new Set<string>();
  const base = Date.UTC(2026, 11, 17, 0, 0, 0);
  for (let b = 0; b < 16; b++) {
    const out = orderRestaurants(items, { customerKey: 'tg:user1', now: new Date(base + b * ROTATION_BUCKET_MS) });
    firstIds.add(out[0]!.id);
  }
  assert.ok(firstIds.size >= 3, `expected multiple restaurants to lead across windows, got ${[...firstIds].join(', ')}`);
});

test('orderRestaurants prioritizes nearby restaurants when customer coordinates are known', () => {
  const near = rest('turon', 40.0285, 65.6625);
  const far = rest('sifat', 40.0700, 65.7200);
  const unknown = rest('bobur', null, null);
  const out = orderRestaurants([far, unknown, near], {
    customerKey: 'tg:42',
    customerCoords: { lat: 40.0286, lng: 65.6626 },
    now: new Date('2026-12-17T12:00:00Z'),
  });
  assert.equal(out[0]!.id, 'turon');
  assert.equal(out[out.length - 1]!.id, 'sifat');
});

test('orderRestaurants boosts customer favorites and recent orders', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const fav = rest('tengsiz', 40.030, 65.665);
  const other = rest('sifat', 40.030, 65.665);
  const counts = new Map([['tengsiz', { count: 4, lastAt: new Date(now.getTime() - 2 * 86_400_000) }]]);
  const out = orderRestaurants([other, fav], {
    customerKey: 'tg:99',
    customerCoords: { lat: 40.030, lng: 65.665 },
    orderCounts: counts,
    now,
  });
  assert.equal(out[0]!.id, 'tengsiz');
});

test('orderRestaurants applies mature rating bonus without breaking favorites', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const highRated = rest('high');
  const lowRated = rest('low');
  const out = orderRestaurants([lowRated, highRated], {
    customerKey: 'tg:77',
    matureRatings: new Map([['high', 4.9], ['low', 3.4]]),
    now,
  });
  assert.equal(out[0]!.id, 'high');
});
