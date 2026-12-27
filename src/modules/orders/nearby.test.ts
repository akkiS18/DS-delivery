import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nearbyOf, nearbyOn, walkingOffered } from './nearby.js';
import { WalkingMap, type RoadGraph } from './walking.js';

/** A drawing in metres around the town; every street is walkable unless `flags` says otherwise. */
const at = (x: number, y: number) => ({ lat: 40.03 + y / 111_195, lng: 65.66 + x / (111_195 * Math.cos((40.03 * Math.PI) / 180)) });
function draw(points: Array<[number, number]>, streets: Array<[number, number, number?]>): WalkingMap {
  const g: RoadGraph = { nodes: points.flatMap(([x, y]) => [at(x, y).lat, at(x, y).lng]), edges: [] };
  for (const [a, b, flags = 7] of streets) g.edges.push(a, b, Math.round(Math.hypot(points[a]![0] - points[b]![0], points[a]![1] - points[b]![1])), flags);
  return new WalkingMap(g);
}
const rest = (x: number, y: number) => ({ pickupLat: at(x, y).lat, pickupLng: at(x, y).lng });
const close = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) <= 2, `${a} is not about ${b}`);

test('round the block, not through the buildings', () => {
  // two parallel streets 100 m apart, joined only at their left end
  const map = draw([[0, 0], [200, 0], [0, 100], [200, 100]], [[0, 1], [0, 2], [2, 3]]);
  close(map.distance(at(80, 0), at(80, 100), 1000), 260);
  assert.deepEqual(nearbyOn(map, rest(80, 0), at(80, 100)), { meters: 260, walkMinutes: 4 });
  assert.equal(nearbyOn(map, rest(150, 0), at(150, 100)), null, '100 m by air, 400 m on foot');
});

test('a railway between them: no way across, so not near', () => {
  const map = draw([[0, 0], [200, 0], [0, 60], [200, 60]], [[0, 1], [2, 3]]);
  assert.equal(nearbyOn(map, rest(100, 0), at(100, 60)), null);
});

test('along one street, with the steps from each door to it', () => {
  const map = draw([[0, 0], [400, 0]], [[0, 1]]);
  close(map.distance(at(50, 20), at(200, -10), 300), 180);
  close(map.distance(at(50, 0), at(50, 0), 300), 0);
  assert.deepEqual(nearbyOn(map, rest(50, 0), at(50, 0)), { meters: 10, walkMinutes: 1 }, 'never "0 m, 0 minutes"');
  assert.ok(nearbyOn(map, rest(10, 0), at(308, 0)), '298 m');
  assert.equal(nearbyOn(map, rest(10, 0), at(315, 0)), null, '305 m');
});

test('a one-way street is walked both ways; a road closed to people is not a way', () => {
  const points: Array<[number, number]> = [[0, 0], [200, 0]];
  close(draw(points, [[0, 1]]).distance(at(150, 0), at(50, 0), 300), 100); // drawn only left to right
  assert.equal(draw(points, [[0, 1, 1]]).distance(at(50, 0), at(150, 0), 300), null);
});

test('a pin far from every street, or a missing point, is never "near"', async () => {
  const map = draw([[0, 0], [400, 0]], [[0, 1]]);
  assert.equal(nearbyOn(map, rest(50, 0), at(50, 90)), null);
  assert.equal(nearbyOn(map, { pickupLat: null, pickupLng: null }, at(0, 0)), null);
  assert.equal(await nearbyOf(rest(0, 0), {}), null);
});

test('the real map: the order that started this is about 170 m on foot; across the railway is far', async () => {
  const bobur = { pickupLat: 40.029163, pickupLng: 65.658661 };
  assert.deepEqual(await nearbyOf(bobur, { lat: 40.030122, lng: 65.660035 }), { meters: 170, walkMinutes: 3 });
  assert.equal(await nearbyOf(bobur, { lat: 40.04, lng: 65.66 }), null);
});

test('on foot is offered only next door, only where it is switched on, and never when the distance is unknown', () => {
  const near = { meters: 170, walkMinutes: 3 };
  assert.equal(walkingOffered({ walkingDeliveryEnabled: true }, near), true);
  assert.equal(walkingOffered({ walkingDeliveryEnabled: true }, null), false);
  assert.equal(walkingOffered({ walkingDeliveryEnabled: false }, near), false);
});
