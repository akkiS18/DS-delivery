import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPolygon, distanceMeters, overlappingZones, pointInPolygon, zoneOf, type LatLng } from './geo.js';
import { courierEarningSom, dsShareSom, quoteCourier } from './pricing.js';

// DS Kuryer K0 pure helpers. No database.
// Rounded like the editor will send them, so two zones drawn side by side share EXACTLY the same border numbers.
const r6 = (n: number): number => Number(n.toFixed(6));
const square = (lat: number, lng: number, d: number): LatLng[] => [[lat, lng], [lat, r6(lng + d)], [r6(lat + d), r6(lng + d)], [r6(lat + d), lng]];

test('DS share: 15% rounded to the NEAREST 1 000, 500 rounds up, never above the price (owner examples)', () => {
  assert.equal(dsShareSom(8_000, 15), 1_000);   // 1 200 -> 1 000
  assert.equal(dsShareSom(12_000, 15), 2_000);  // 1 800 -> 2 000
  assert.equal(dsShareSom(10_000, 15), 2_000);  // 1 500 -> 2 000 (half up)
  assert.equal(dsShareSom(9_000, 15), 1_000);   // 1 350 -> 1 000
  assert.equal(dsShareSom(3_000, 15), 0);       // 450 -> 0
  assert.equal(dsShareSom(1_000, 50), 1_000);   // 500 -> 1 000, capped at the price
  assert.equal(dsShareSom(16_000, 0), 0);
  assert.equal(courierEarningSom(12_000, 15), 10_000);
  assert.throws(() => dsShareSom(10_000, 51), /ULUSH_NOTOGRI/);
  assert.throws(() => dsShareSom(10_000, 15.5), /ULUSH_NOTOGRI/);
  assert.throws(() => dsShareSom(-1, 15), /NARX_NOTOGRI/);
});

test('polygon check: closing point dropped; bad count, bad point, duplicates, a line and a figure eight are refused', () => {
  const sq = square(39.6, 66.9, 0.01);
  const closed = checkPolygon([...sq, sq[0]]);
  assert.equal(closed.ok && closed.polygon.length, 4);
  assert.deepEqual(checkPolygon(sq.slice(0, 2)), { ok: false, reason: 'POINTS_COUNT' });
  assert.deepEqual(checkPolygon('x'), { ok: false, reason: 'POINTS_COUNT' });
  assert.deepEqual(checkPolygon([[91, 0], [0, 1], [1, 1]]), { ok: false, reason: 'POINT_INVALID' });
  assert.deepEqual(checkPolygon([[0, 0], [0, 1], [0, 1], [1, 1]]), { ok: false, reason: 'DUPLICATE_POINT' });
  assert.deepEqual(checkPolygon([[0, 0], [0, 0.5], [0, 1]]), { ok: false, reason: 'TOO_SMALL' });
  assert.deepEqual(checkPolygon([[0, 0], [1, 1], [0, 1], [1, 0]]), { ok: false, reason: 'SELF_INTERSECTING' });
  assert.deepEqual(checkPolygon([[0, 0], [0, 'a'], [1, 1]]), { ok: false, reason: 'POINT_INVALID' });
});

test('zone lookup: inside, outside, a shared border lands in exactly one zone, an overlap is AMBIGUOUS', () => {
  const a = { id: 'A', polygon: square(39.60, 66.90, 0.01) };
  const b = { id: 'B', polygon: square(39.60, 66.91, 0.01) }; // shares the edge lng = 66.91 with A
  assert.deepEqual(zoneOf([39.605, 66.905], [a, b]), { result: 'ZONE', zoneId: 'A' });
  assert.deepEqual(zoneOf([39.605, 66.915], [a, b]), { result: 'ZONE', zoneId: 'B' });
  assert.deepEqual(zoneOf([39.7, 66.9], [a, b]), { result: 'NONE' });
  const onBorder = zoneOf([39.605, 66.91], [a, b]);
  assert.equal(onBorder.result, 'ZONE', 'a point on the shared border is in one zone, not two');
  assert.deepEqual(overlappingZones([a, b]), [], 'a shared border is not an overlap');

  const c = { id: 'C', polygon: square(39.605, 66.905, 0.01) }; // overlaps both
  assert.deepEqual(zoneOf([39.608, 66.908], [a, c]), { result: 'AMBIGUOUS', zoneIds: ['A', 'C'] });
  assert.deepEqual(overlappingZones([a, b, c]), [['A', 'C'], ['B', 'C']]);
  const inner = { id: 'D', polygon: square(39.602, 66.902, 0.002) }; // fully inside A, no edge crossing
  assert.deepEqual(overlappingZones([a, inner]), [['A', 'D']]);
  assert.equal(pointInPolygon([39.6025, 66.9025], inner.polygon), true);
});

test('quote: zone-to-zone price with the DS share, and every doubtful case returns no price', () => {
  const a = { id: 'A', polygon: square(39.60, 66.90, 0.01) };
  const b = { id: 'B', polygon: square(39.60, 66.91, 0.01) };
  const prices = [{ fromZoneId: 'A', toZoneId: 'B', priceSom: 12_000 }, { fromZoneId: 'A', toZoneId: 'A', priceSom: 8_000 }];
  const base = { zones: [a, b], prices, sharePercent: 15 };
  assert.deepEqual(quoteCourier({ ...base, restaurant: [39.605, 66.905], customer: [39.605, 66.915] }),
    { ok: true, priceSom: 12_000, fromZoneId: 'A', toZoneId: 'B', dsShareSom: 2_000, courierSom: 10_000 });
  assert.equal(quoteCourier({ ...base, restaurant: [39.605, 66.905], customer: [39.606, 66.906] }).ok && 8_000, 8_000);
  assert.deepEqual(quoteCourier({ ...base, restaurant: null, customer: [39.605, 66.915] }), { ok: false, reason: 'RESTAURANT_NO_POINT' });
  assert.deepEqual(quoteCourier({ ...base, restaurant: [39.9, 66.9], customer: [39.605, 66.915] }), { ok: false, reason: 'RESTAURANT_OUTSIDE' });
  assert.deepEqual(quoteCourier({ ...base, restaurant: [39.605, 66.905], customer: [39.9, 66.9] }), { ok: false, reason: 'CUSTOMER_OUTSIDE' });
  assert.deepEqual(quoteCourier({ ...base, restaurant: [39.605, 66.915], customer: [39.605, 66.905] }), { ok: false, reason: 'NO_PRICE' }, 'B -> A has no row: no guess');
  const c = { id: 'C', polygon: square(39.605, 66.905, 0.01) };
  assert.deepEqual(quoteCourier({ ...base, zones: [a, b, c], restaurant: [39.601, 66.901], customer: [39.608, 66.908] }), { ok: false, reason: 'CUSTOMER_AMBIGUOUS' });
});

test('distance: about 1.11 km per 0.01 degree of latitude', () => {
  const d = distanceMeters([39.60, 66.90], [39.61, 66.90]);
  assert.ok(d > 1100 && d < 1120, String(d));
});
