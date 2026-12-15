import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { toRequestView } from '../taxi-app/service.js';
import { DrivingMap, distanceText, drivingMeters } from './driving.js';
import type { RoadGraph } from './walking.js';

/** A drawing in metres around the town. flags: 1 = cars; +8 per road class. `oneway` gives a single direction. */
const at = (x: number, y: number) => ({ lat: 40.03 + y / 111_195, lng: 65.66 + x / (111_195 * Math.cos((40.03 * Math.PI) / 180)) });
function draw(points: Array<[number, number]>, streets: Array<{ a: number; b: number; flags?: number; oneway?: boolean }>): DrivingMap {
  const g: RoadGraph = { nodes: points.flatMap(([x, y]) => [at(x, y).lat, at(x, y).lng]), edges: [] };
  for (const { a, b, flags = 7, oneway } of streets) {
    const m = Math.round(Math.hypot(points[a]![0] - points[b]![0], points[a]![1] - points[b]![1]));
    g.edges.push(a, b, m, flags);
    if (!oneway) g.edges.push(b, a, m, flags);
  }
  return new DrivingMap(g);
}
const close = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) <= 5, `${a} is not about ${b}`);

test('a car goes round by the crossing; a footpath over the railway does not count', () => {
  // two streets 100 m apart; on the left a footpath joins them, on the right (2 km away) a road
  const map = draw([[0, 0], [2000, 0], [0, 100], [2000, 100]], [{ a: 0, b: 1 }, { a: 2, b: 3 }, { a: 0, b: 2, flags: 4 }, { a: 1, b: 3 }]);
  close(map.distance(at(100, 0), at(100, 100)), 1900 + 100 + 1900);
});

test('a one-way street is driven only its own way', () => {
  const map = draw([[0, 0], [1000, 0], [1000, 1000], [0, 1000]], [{ a: 0, b: 1, oneway: true }, { a: 1, b: 2 }, { a: 2, b: 3 }, { a: 3, b: 0 }]);
  close(map.distance(at(200, 0), at(700, 0)), 500);
  close(map.distance(at(700, 0), at(200, 0)), 300 + 1000 + 1000 + 1000 + 200);
});

test('a little longer by the main road beats a field track', () => {
  const map = draw([[0, 0], [1000, 0], [500, 300], [-300, 0], [1300, 0]], [{ a: 0, b: 1, flags: 1 + 4 * 8 }, { a: 0, b: 2 }, { a: 2, b: 1 }, { a: 3, b: 0 }, { a: 1, b: 4 }]);
  close(map.distance(at(-200, 0), at(1200, 0)), 200 + 1166 + 200);
});

test('no road near, no way between, or a missing point: nothing is said rather than a guess', async () => {
  const map = draw([[0, 0], [500, 0], [0, 9000], [500, 9000]], [{ a: 0, b: 1 }, { a: 2, b: 3 }]);
  assert.equal(map.distance(at(0, 0), at(0, 4000)), null);
  assert.equal(map.distance(at(0, 0), at(0, 9000)), null);
  assert.equal(await drivingMeters(40.03, 65.66, null, null), null);
});

test('the real map gives what the courier map shows', async () => {
  // the courier app's own route finder, loaded at run time: it lives outside this package's source folder
  const { RoadIndex } = await import(new URL('../../../apps/customer-miniapp/src/courier-route/router.ts', import.meta.url).href) as
    { RoadIndex: new (g: RoadGraph) => { route(a: object, b: object, mode: string): { distanceM: number } } };
  const router = new RoadIndex(JSON.parse(await readFile('apps/customer-miniapp/public/map/paxtachi-roads.json', 'utf8')) as RoadGraph);
  const from = { lat: 40.02904, lng: 65.658476 };
  for (const to of [{ lat: 40.036526, lng: 65.705471 }, { lat: 40.029693, lng: 65.673037 }, { lat: 40.110569, lng: 65.690682 }, { lat: 39.976188, lng: 65.775143 }]) {
    const m = await drivingMeters(from.lat, from.lng, to.lat, to.lng);
    const shown = router.route(from, to, 'CAR').distanceM;
    assert.ok(m !== null && Math.abs(m - shown) <= 20, `${to.lat}: ${m} against ${shown}`);
  }
  assert.equal(await drivingMeters(from.lat, from.lng, 40.152054, 65.718976), null, 'no car road is drawn near this village');
});

test('texts, and the line the taxi operator reads under the address', async () => {
  assert.deepEqual([4, 847, 994, 996, 2349, 10_263].map(distanceText), ['10 m', '850 m', '990 m', '1.0 km', '2.3 km', '10.3 km']);
  const row = { id: 'd', status: 'REQUESTED', attemptNo: 1, createdAt: new Date(), updatedAt: new Date(), sentAt: null, expiresAt: null, deliveredAt: null, order: {
    code: 'A1', status: 'READY', addressText: 'Omon berja', deliveryLat: 40.036526, deliveryLng: 65.705471, phoneSnapshot: null, totalSom: 1, readyAt: null, paymentIsTest: false,
    restaurant: { name: 'R', pickupAddress: null, pickupPhone: null, pickupLat: 40.02904, pickupLng: 65.658476 }, payment: { method: 'CARD' } } };
  assert.equal((await toRequestView(row as never, [])).delivery.address, 'Omon berja\n🚗 Restorandan mashina yo‘li: 10.3 km');
});
