import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ORDER_PREFS, isProblem, orderRestaurants, parseOrderPrefs, problemScore, type OrderOutcome, type RestaurantSignals } from './restaurant-order.js';

const now = new Date('2026-12-22T16:00:00Z');
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
const r = (slug: string) => ({ id: slug, slug, name: slug });
const o = (status: string, h = 1, cancelReason: string | null = null, cash = true): OrderOutcome => ({ at: ago(h), status, cancelReason, cash });
const sig = (outcomes: OrderOutcome[], seenH = 0): RestaurantSignals => ({ outcomes, lastSeenAt: ago(seenH) });
const slugs = (xs: Array<{ slug: string }>) => xs.map(x => x.slug);

test('only the restaurant\'s own failures count as problems', () => {
  assert.equal(isProblem(o('COMPLETED')), false);
  assert.equal(isProblem(o('RESTAURANT_REJECTED')), true);
  assert.equal(isProblem(o('CANCELLED', 1, 'RESTAURANT_OUT_OF_STOCK')), true);
  assert.equal(isProblem(o('CANCELLED', 1, 'CUSTOMER_UNPAID')), null);
  assert.equal(isProblem(o('PAYMENT_EXPIRED', 1, null, true)), true, 'cash nobody answered');
  assert.equal(isProblem(o('PAYMENT_EXPIRED', 1, null, false)), null, 'card nobody paid');
  assert.equal(isProblem(o('PREPARING')), null);
});

test('pins hold whatever the numbers say: Turon first, Asl Market then Sifat Food last', () => {
  const signals = new Map([
    ['turon', sig([o('RESTAURANT_REJECTED'), o('RESTAURANT_REJECTED')])],
    ['sifat-food', sig(Array.from({ length: 20 }, () => o('COMPLETED')))],
    ['muslima', sig([o('RESTAURANT_REJECTED')])],
  ]);
  assert.deepEqual(slugs(orderRestaurants(['sifat-food', 'muslima', 'asl-market', 'turon'].map(r), signals, now)), ['turon', 'muslima', 'asl-market', 'sifat-food']);
});

test('the rest go by fewest problems, and equal ones by name', () => {
  const signals = new Map([
    ['good', sig([o('COMPLETED'), o('COMPLETED')])],
    ['new-a', sig([o('PREPARING')])], // still running: says nothing
    ['bad', sig([o('RESTAURANT_REJECTED'), o('COMPLETED')])],
  ]);
  assert.deepEqual(slugs(orderRestaurants(['bad', 'new-b', 'good', 'new-a'].map(r), signals, now)), ['good', 'new-a', 'new-b', 'bad']);
});

test('a few seconds between orders never decide the order', () => {
  const signals = new Map([['a', sig([o('COMPLETED', 2)])], ['b', sig([o('COMPLETED', 1.99)])]]);
  assert.deepEqual(slugs(orderRestaurants(['b', 'a'].map(r), signals, now)), ['a', 'b']);
});

test('old problems fade, so an improving restaurant climbs back', () => {
  const fresh = problemScore(sig([o('RESTAURANT_REJECTED', 2)]), now);
  const old = problemScore(sig([o('RESTAURANT_REJECTED', 24 * 21)]), now);
  assert.ok(fresh > old && old > problemScore(undefined, now));
});

test('a night offline costs nothing, days offline cost up to 0.4, never signed in costs nothing', () => {
  const base = problemScore(undefined, now);
  assert.equal(problemScore(sig([], 11), now), base);
  assert.ok(Math.abs(problemScore(sig([], 42), now) - base - 0.2) < 1e-9);
  assert.ok(Math.abs(problemScore(sig([], 500), now) - base - 0.4) < 1e-9);
  assert.equal(problemScore({ outcomes: [], lastSeenAt: null }, now), base);
});

test('the boost lifts Tengsiz food only a little', () => {
  const same = sig([o('COMPLETED')]);
  assert.deepEqual(slugs(orderRestaurants(['muslima', 'tengsiz-food'].map(r), new Map([['muslima', same], ['tengsiz-food', same]]), now)), ['tengsiz-food', 'muslima']);
  const awful = sig(Array.from({ length: 6 }, () => o('RESTAURANT_REJECTED')));
  assert.deepEqual(slugs(orderRestaurants(['muslima', 'tengsiz-food'].map(r), new Map([['muslima', same], ['tengsiz-food', awful]]), now)), ['muslima', 'tengsiz-food']);
});

test('stored preferences: valid JSON is used, broken parts fall back', () => {
  assert.deepEqual(parseOrderPrefs(null), DEFAULT_ORDER_PREFS);
  assert.deepEqual(parseOrderPrefs('{bad'), DEFAULT_ORDER_PREFS);
  assert.deepEqual(parseOrderPrefs('null'), DEFAULT_ORDER_PREFS);
  assert.deepEqual(parseOrderPrefs('{"first":[],"last":["x"],"boost":{"y":"1"}}'), { first: [], last: ['x'], boost: DEFAULT_ORDER_PREFS.boost });
});
