import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ZoneShape } from './geo.js';
import type { Surge } from './surge.js';
import { courierQuoteOf, fareOf, KM_TARIFF_DEFAULTS, type KmTariff } from './km-tariff.js';

const T: KmTariff = { ...KM_TARIFF_DEFAULTS, enabled: true };
const centre: ZoneShape[] = [{ id: 'markaz', polygon: [[40, 65], [40, 65.1], [40.1, 65.1], [40.1, 65]] }];
const IN = [40.05, 65.05] as const, OUT = [40.2, 65.05] as const;
const som = (t: KmTariff, m: number, p: readonly [number, number]) => fareOf(t, m, p, centre).som;

test('the table the owner agreed to: the customer’s place decides the rate of the whole way', () => {
  assert.deepEqual([1000, 2100, 2500, 3000, 4000, 5000, 6000, 10_000].map(m => [som(T, m, IN), som(T, m, OUT)]), [
    [10_000, 10_000], [10_000, 10_000], [10_000, 11_500], [10_500, 13_500], [14_000, 18_000], [17_500, 22_500], [21_000, 27_000], [35_000, 45_000]]);
});

test('rounded to 500, half up; the minimum also holds next door', () => {
  const t = { ...T, minSom: 0, insideSom: 1000 };
  assert.deepEqual([0, 249, 250, 749, 750].map(m => som(t, m, IN)), [0, 0, 500, 500, 1000]);
  assert.equal(som(T, 0, IN), 10_000);
  assert.throws(() => fareOf(T, NaN, IN, centre));
});

test('the surcharge comes on top, says why, and is all the courier’s', () => {
  const surge: Surge = { percent: 20, reason: 'FUEL', term: 'MANUAL', since: '2026-12-23T10:00:00.000Z', until: null };
  const high = fareOf(T, 4000, IN, centre, surge);
  assert.deepEqual([high.som, high.baseSom, high.surchargeSom, high.reason], [17_000, 14_000, 3_000, 'FUEL']);
  assert.equal(fareOf(T, 1000, IN, centre, surge).som, 12_000, 'also on the minimum price');
  assert.deepEqual([fareOf(T, 4000, IN, centre).surchargeSom, fareOf(T, 4000, IN, centre).reason], [0, null]);
  const dry = courierQuoteOf(T, fareOf(T, 4000, IN, centre), 15), wet = courierQuoteOf(T, high, 15);
  assert.ok(dry.ok && wet.ok);
  assert.equal(wet.dsShareSom, dry.dsShareSom);
  assert.equal(wet.courierSom, dry.courierSom + 3000);
});

test('a courier goes only as far as allowed; an administrator may send him further', () => {
  const t: KmTariff = { ...T, courierMaxM: 6000 };
  assert.equal(courierQuoteOf(t, fareOf(t, 6000, OUT, centre), 15).ok, true);
  assert.deepEqual(courierQuoteOf(t, fareOf(t, 6001, OUT, centre), 15), { ok: false, reason: 'TOO_FAR' });
  assert.equal(courierQuoteOf(t, fareOf(t, 6001, OUT, centre), 15, true).ok, true);
  assert.equal(courierQuoteOf(T, fareOf(T, 60_000, OUT, centre), 15).ok, true, '0 = no limit');
});
