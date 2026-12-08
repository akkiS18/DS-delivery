import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanTrack,
  decodePolyline,
  encodePolyline,
  groupDeliveryStats,
  maxGapSec,
  simplifyRoute,
  sortTrack,
  summarizeDeliveryTrack,
  type TrackPoint,
} from './track-stats.js';

const T0 = Date.parse('2026-12-05T12:00:00Z');
// Moving north ~111 m per 0.001 deg latitude; one point every 10 s = ~40 km/h.
const pt = (i: number, o: Partial<TrackPoint> = {}): TrackPoint => ({
  lat: 40.0 + i * 0.001, lng: 65.6, accuracyM: 10, speedMps: 11, mock: false, atMs: T0 + i * 10_000, ...o,
});

test('encodePolyline matches the Google reference example and round-trips', () => {
  const pts: Array<[number, number]> = [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]];
  assert.equal(encodePolyline(pts), '_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  assert.deepEqual(decodePolyline(encodePolyline(pts)), pts);
});

test('sortTrack orders by time, drops duplicates and invalid points', () => {
  const s = sortTrack([pt(2), pt(1), pt(1), { ...pt(3), lat: 999 }]);
  assert.deepEqual(s.map(p => p.atMs), [T0 + 10_000, T0 + 20_000]);
});

test('cleanTrack drops inaccurate fixes and GPS jumps', () => {
  const jump = { ...pt(2), lat: 41.5 }; // 160+ km in 10 s
  const blurry = { ...pt(3), accuracyM: 500 };
  const c = cleanTrack(sortTrack([pt(0), pt(1), jump, blurry, pt(4)]));
  assert.deepEqual(c.map(p => p.atMs), [pt(0).atMs, pt(1).atMs, pt(4).atMs]);
});

test('maxGapSec counts the edges (phone off before the first point)', () => {
  const raw = sortTrack([pt(1), pt(2), pt(8)]);
  // from T0 to T0+100s: edge 10 s, 10 s, 60 s, edge 20 s
  assert.equal(maxGapSec(raw, T0, T0 + 100_000), 60);
  assert.equal(maxGapSec([], T0, T0 + 30_000), 30);
});

test('summary: legs split at "Taomni oldim", times from the buttons, distances from points', () => {
  const points = Array.from({ length: 31 }, (_, i) => pt(i));
  const s = summarizeDeliveryTrack({
    points,
    assignedAt: new Date(T0),
    pickedUpAt: new Date(T0 + 100_000),
    endAt: new Date(T0 + 300_000),
    completed: true,
  });
  assert.equal(s.toRestaurantSec, 100);
  assert.equal(s.toCustomerSec, 200);
  assert.ok(Math.abs(s.toRestaurantDistanceM! - 1112) < 20, `leg 1 ${s.toRestaurantDistanceM}`);
  assert.ok(Math.abs(s.toCustomerDistanceM! - 2224) < 40, `leg 2 ${s.toCustomerDistanceM}`);
  assert.ok(Math.abs(s.avgSpeedKmh! - 40) < 1.5, `avg ${s.avgSpeedKmh}`);
  assert.equal(s.maxSpeedKmh, 39.6);
  assert.equal(s.maxGapSec, 10);
  assert.equal(s.trackPoints, 31);
  assert.equal(s.mockPoints, 0);
  // A straight line simplifies to its two ends.
  assert.equal(decodePolyline(s.toCustomerRoute!).length, 2);
});

test('summary of a lost delivery: no delivery time (must not enter ETA statistics), mock points counted', () => {
  const points = [pt(0), pt(1, { mock: true }), pt(2), pt(3)];
  const s = summarizeDeliveryTrack({
    points, assignedAt: new Date(T0), pickedUpAt: new Date(T0 + 10_000), endAt: new Date(T0 + 30_000), completed: false,
  });
  assert.equal(s.toCustomerSec, null);
  assert.equal(s.avgSpeedKmh, null);
  assert.equal(s.mockPoints, 1);
});

test('summary without points keeps the button times and null distances', () => {
  const s = summarizeDeliveryTrack({ points: [], assignedAt: new Date(T0), pickedUpAt: new Date(T0 + 60_000), endAt: new Date(T0 + 600_000), completed: true });
  assert.equal(s.toRestaurantSec, 60);
  assert.equal(s.toCustomerSec, 540);
  assert.equal(s.toCustomerDistanceM, null);
  assert.equal(s.toCustomerRoute, null);
  assert.equal(s.maxGapSec, 600);
});

test('maxSpeed falls back to point-to-point speed when the phone reports none', () => {
  const points = Array.from({ length: 5 }, (_, i) => pt(i, { speedMps: null }));
  const s = summarizeDeliveryTrack({ points, assignedAt: new Date(T0), pickedUpAt: new Date(T0 + 1), endAt: new Date(T0 + 40_000), completed: true });
  assert.ok(Math.abs(s.maxSpeedKmh! - 40) < 1.5, `max ${s.maxSpeedKmh}`);
});

test('simplifyRoute keeps corners', () => {
  const l: Array<[number, number]> = [[40, 65], [40.001, 65], [40.002, 65], [40.002, 65.001], [40.002, 65.002]];
  const s = simplifyRoute(l, 5);
  assert.deepEqual(s, [[40, 65], [40.002, 65], [40.002, 65.002]]);
});

test('groupDeliveryStats: medians per zone pair and transport', () => {
  const rows = [
    { fromZoneId: 'a', toZoneId: 'b', transport: 'MOTO', toRestaurantSec: 300, toCustomerSec: 600, toCustomerDistanceM: 3000, avgSpeedKmh: 18 },
    { fromZoneId: 'a', toZoneId: 'b', transport: 'MOTO', toRestaurantSec: 600, toCustomerSec: 900, toCustomerDistanceM: 3200, avgSpeedKmh: 20 },
    { fromZoneId: 'a', toZoneId: 'b', transport: 'MOTO', toRestaurantSec: 420, toCustomerSec: 720, toCustomerDistanceM: null, avgSpeedKmh: null },
    { fromZoneId: 'a', toZoneId: 'b', transport: 'FOOT', toRestaurantSec: 60, toCustomerSec: 1800, toCustomerDistanceM: 2000, avgSpeedKmh: 4 },
  ];
  const g = groupDeliveryStats(rows);
  assert.equal(g.length, 2);
  assert.deepEqual(g[0], {
    fromZoneId: 'a', toZoneId: 'b', transport: 'MOTO', deliveries: 3,
    medianToRestaurantMin: 7, medianToCustomerMin: 12, medianDistanceM: 3100, medianSpeedKmh: 19,
  });
  assert.equal(g[1].transport, 'FOOT');
});
