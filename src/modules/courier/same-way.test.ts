import assert from 'node:assert/strict';
import test from 'node:test';
import { TOWN_CENTER } from '../landmarks/geo.js';
import { isSameWay, type WayOrder } from './same-way.js';

const REST = { pickupLat: 40.0, pickupLng: 65.6 };
/** `km` along one straight road from the restaurant; `customer` differs unless said. */
const at = (km: number, customerId = `c${km}`, addressText = `uy ${km}`): WayOrder => ({ customerId, addressText, deliveryLat: 40 + km / 100, deliveryLng: 65.6 });
const line = async (a?: number | null, _x?: number | null, b?: number | null): Promise<number | null> => (a == null || b == null ? null : Math.round(Math.abs(a - b) * 100_000));

test('two customers on one road go together, however far the farther one is', async () => {
  assert.equal(await isSameWay(REST, at(1), at(5), line), true);
  assert.equal(await isSameWay(REST, at(5), at(1), line), true);
});

test('opposite ends of the town do not', async () => {
  assert.equal(await isSameWay(REST, at(3), at(-3), line), false);
  assert.equal(await isSameWay(REST, at(3), at(-0.4), line), true, '800 m there and back');
  assert.equal(await isSameWay(REST, at(3), at(-0.6), line), false, '1200 m there and back');
});

test('one customer, one address: always together, even without a pin', async () => {
  const none = { deliveryLat: null, deliveryLng: null };
  assert.equal(await isSameWay(REST, { ...at(1, 'c', 'Ped kollej, 3-uy'), ...none }, { ...at(1, 'c', 'ped kollej 3 uy'), ...none }, line), true);
  assert.equal(await isSameWay(REST, at(1, 'c', 'uy'), at(-5, 'c', 'ish'), line), false, 'the same customer elsewhere is another place');
  assert.equal(await isSameWay(REST, { ...at(1, 'a', 'bozor'), ...none }, { ...at(1, 'b', 'bozor'), ...none }, line), false, 'two customers, no pins');
});

test('the middle of the town is not a place: it matches nobody', async () => {
  const lost = (customerId: string): WayOrder => ({ customerId, addressText: customerId, deliveryLat: TOWN_CENTER.lat, deliveryLng: TOWN_CENTER.lng });
  assert.equal(await isSameWay(REST, lost('a'), lost('b'), line), false);
});

test('no road on the map: the straight line decides', async () => {
  const noRoad = async (): Promise<null> => null;
  assert.equal(await isSameWay(REST, at(3), at(3.5), noRoad), true);
  assert.equal(await isSameWay(REST, at(3), at(4), noRoad), false);
});
