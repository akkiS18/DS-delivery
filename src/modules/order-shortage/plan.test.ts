import test from 'node:test';
import assert from 'node:assert/strict';
import { planChange, type AddedDish, type OldLine } from './plan.js';

const dish = (id: string, unitSom: number, quantity = 1, x: Partial<OldLine> = {}): OldLine => ({ id, productId: `p-${id}`, name: id, unitSom, baseUnitSom: null, quantity, packaging: false, packagingProductId: null, ...x });
const plan = (lines: OldLine[], missingIds: string[], quantities: Record<string, number> = {}, add: AddedDish[] = [], x: Partial<Parameters<typeof planChange>[0]> = {}) =>
  planChange({ totalSom: lines.reduce((s, l) => s + l.unitSom * l.quantity, 0), lines, missingIds, quantities, add, sizes: new Map(), packs: new Map(), ...x });
const ok = (r: ReturnType<typeof planChange>) => { assert.equal(r.ok, true); return (r as Extract<typeof r, { ok: true }>).plan; };
const code = (r: ReturnType<typeof planChange>) => (r.ok ? 'ok' : r.error);

test('the rest is kept: only the missing line goes and the sum falls by exactly its price', () => {
  const p = ok(plan([dish('a', 32_000, 2), dish('b', 18_000), dish('c', 9_000)], ['b']));
  assert.deepEqual(p.removeIds, ['b']); assert.deepEqual(p.create, []); assert.equal(p.diffSom, -18_000); assert.equal(p.newTotalSom, 73_000);
});
test('fewer of a dish and another one instead: one difference for everything', () => {
  const add: AddedDish = { productId: 'g', name: 'g', unitSom: 22_500, baseUnitSom: null, quantity: 1, packagingProductId: null };
  const p = ok(plan([dish('a', 32_000, 2), dish('b', 18_000)], ['b'], { a: 1 }, [add]));
  assert.equal(p.diffSom, 22_500 - 18_000 - 32_000); assert.deepEqual(p.added, [{ name: 'g', quantity: 1 }]);
  assert.equal(p.create.find(l => l.name === 'a')?.quantity, 1);
});
test('a line can only get smaller; the missing dish and unknown lines cannot be named', () => {
  const ls = [dish('a', 10_000, 2), dish('b', 5_000)];
  const bad: Array<Record<string, number>> = [{ a: 3 }, { a: -1 }, { a: 1.5 }, { b: 1 }, { zzz: 1 }];
  for (const q of bad) assert.equal(code(plan(ls, ['b'], q)), 'BAD_LINE');
});
test('nothing left to cook is not a change; a new dish alone is', () => {
  assert.equal(code(plan([dish('b', 5_000)], ['b'])), 'NOTHING_LEFT');
  assert.equal(code(plan([dish('a', 5_000), dish('b', 5_000)], ['b'], { a: 0 })), 'NOTHING_LEFT');
  assert.equal(code(plan([dish('b', 5_000)], ['b'], {}, [{ productId: 'g', name: 'g', unitSom: 1_000, baseUnitSom: null, quantity: 1, packagingProductId: null }])), 'ok');
});
test('a 1+1 order is kept as it is or cancelled, never edited; the free unit alone is not an order', () => {
  const ls = [dish('a', 32_000), dish('free', 0), dish('c', 9_000)];
  assert.equal(code(plan(ls, ['c'])), 'ok'); assert.equal(code(plan(ls, ['c'], { a: 0 })), 'PROMO_ORDER'); assert.equal(code(plan(ls, ['a', 'c'])), 'NOTHING_LEFT');
});
test('packaging goes with its dish and stays when the packed portions did not change', () => {
  const box = dish('box', 2_000, 2, { productId: 'pk', packaging: true });
  const soup = dish('soup', 30_000, 1, { packagingProductId: 'pk' }); const osh = dish('osh', 25_000, 1, { packagingProductId: 'pk' }); const cola = dish('cola', 9_000);
  assert.deepEqual(ok(plan([soup, osh, cola, box], ['cola'])).removeIds, ['cola']);
  const p = ok(plan([soup, osh, cola, box], ['soup'])); assert.equal(p.diffSom, -32_000); assert.equal(p.create.find(l => l.productId === 'pk')?.quantity, 1);
});
test('two lines of one box (dishes were added to an open order): only the boxes that are still needed are paid for', () => {
  const box = (id: string) => dish(id, 2_000, 1, { productId: 'pk', packaging: true });
  const soup = dish('soup', 30_000, 1, { packagingProductId: 'pk' }); const more = dish('more', 30_000, 1, { packagingProductId: 'pk' });
  const p = ok(plan([soup, box('b1'), more, box('b2')], ['more']));
  assert.equal(p.diffSom, -32_000); assert.deepEqual([...p.removeIds].sort(), ['b1', 'b2', 'more']);
  assert.deepEqual(p.create.map(l => [l.productId, l.quantity]), [['pk', 1]]);
});
test('the platform fee hidden in the prices follows the lines', () => {
  const p = ok(plan([dish('a', 11_000, 2, { baseUnitSom: 10_000 }), dish('b', 5_500, 1, { baseUnitSom: 5_000 })], ['b'], { a: 1 }));
  assert.equal(p.diffSom, -16_500); assert.equal(p.feeDeltaSom, -1_500);
});
