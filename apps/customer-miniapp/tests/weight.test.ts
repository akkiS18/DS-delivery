import { describe, expect, it } from 'vitest';
import cases from './weight-fixtures.json';
import { cartReducer, cartView, emptyCart, loadCart } from '../src/lib/cart';
import { planReorder } from '../src/lib/reorder';
import type { CartState, LineWeight, Product } from '../src/lib/types';
import { fitValue, limitsOf, looseName, orderItems, pieceGrams, piecePrice, stepValue } from '../src/lib/weight';

const kg = (by: 'g' | 's', value: number, kgSom = 30_000, minGrams = 100): LineWeight => ({ by, value, kgSom, minGrams });
const put = (c: CartState, weight: LineWeight, id = 'banan'): CartState => cartReducer(c, { type: 'weigh', restaurantId: 't', restaurantName: 'Tinchlik', restaurantKind: 'SHOP', product: { id, name: 'Banan (1 kg)' }, weight });

describe('goods sold by weight', () => {
  it('counts the same piece as the server', () => {
    for (const c of cases as Array<{ kg: number; min: number; ask: { grams?: number; sumSom?: number }; piece: { grams: number; priceSom: number } | null }>) {
      const w = kg(c.ask.grams !== undefined ? 'g' : 's', (c.ask.grams ?? c.ask.sumSom)!, c.kg, c.min);
      if (c.piece) expect([fitValue(w), pieceGrams(w), piecePrice(w)]).toEqual([w.value, c.piece.grams, c.piece.priceSom]);
      else expect(fitValue(w)).not.toBe(w.value); // what the server refuses, the app never sends
    }
  });
  it('steps land on round numbers, stop at the limits and end the line at the smallest piece', () => {
    expect(stepValue(kg('g', 500), 1)).toBe(600);
    expect(stepValue(kg('g', 330), 1)).toBe(400);
    expect(stepValue(kg('g', 330), -1)).toBe(300);
    expect(stepValue(kg('g', 150), -1)).toBe(100);
    expect(stepValue(kg('g', 100), -1)).toBeNull();
    expect(stepValue(kg('g', 10_000), 1)).toBe(10_000);
    expect(stepValue(kg('s', 7_500), 1)).toBe(8_000);
    expect(stepValue(kg('s', 3_500), -1)).toBe(3_000);
    expect(limitsOf(kg('s', 0))).toEqual({ min: 3_000, max: 300_000 });
  });
  it('is one cart line at the price of the piece; asking again changes it', () => {
    let c = put(emptyCart(), kg('g', 500));
    expect(cartView(c)).toMatchObject({ totalSom: 15_000, lines: [{ name: 'Banan', quantity: 1, subtotalSom: 15_000 }] });
    c = put(c, kg('s', 10_000));
    expect(c.lines).toHaveLength(1);
    expect(cartView(c).totalSom).toBe(10_000);
    expect(orderItems(c.lines)).toEqual([{ productId: 'banan', quantity: 1, sumSom: 10_000 }]);
    c = cartReducer(c, { type: 'inc', productId: 'banan' });
    expect(cartView(c).totalSom).toBe(11_000);
    c = cartReducer(put(c, kg('g', 100)), { type: 'dec', productId: 'banan' });
    expect(c.lines).toHaveLength(0);
  });
  it('sends pieces and units side by side and survives a reload', () => {
    let c = put(emptyCart(), kg('g', 500));
    c = cartReducer(c, { type: 'add', restaurantId: 't', restaurantName: 'Tinchlik', product: { id: 'non', name: 'Non', priceSom: 5_000 } });
    c = cartReducer(c, { type: 'inc', productId: 'non' });
    expect(orderItems(c.lines)).toEqual([{ productId: 'banan', quantity: 1, grams: 500 }, { productId: 'non', quantity: 2 }]);
    expect(loadCart({ getItem: () => JSON.stringify(c) }).lines).toEqual(c.lines);
    const broken = { ...c, lines: [{ ...c.lines[0], weight: { by: 'x', value: -1 } }] };
    expect(loadCart({ getItem: () => JSON.stringify(broken) }).lines).toHaveLength(0);
  });
  it('a new price of the kilogram moves the piece, or the grams of a named sum', () => {
    const byGram = cartReducer(put(emptyCart(), kg('g', 500)), { type: 'reprice', lines: [{ productId: 'banan', unitSom: 16_000, kgSom: 32_000 }] });
    expect(cartReducer(byGram, { type: 'inc', productId: 'banan' }).lines[0]!.priceSom).toBe(19_200);
    const bySum = cartReducer(put(emptyCart(), kg('s', 10_000)), { type: 'reprice', lines: [{ productId: 'banan', unitSom: 10_000, kgSom: 40_000 }] });
    expect(pieceGrams(bySum.lines[0]!.weight!)).toBe(250);
  });
  it('a repeated order asks for the same piece at today\'s price', () => {
    const banan: Product = { id: 'banan', name: 'Banan (1 kg)', description: null, priceSom: 32_000, isAvailable: true, categoryId: null, imageUrl: null, weight: { minGrams: 100 } };
    const plan = planReorder({ products: [banan] }, [{ productId: 'banan', quantity: 1, grams: 500 }]);
    expect(piecePrice(plan.adds[0]!.weight!)).toBe(16_000);
    expect(planReorder({ products: [banan] }, [{ productId: 'banan', quantity: 2 }]).adds[0]!.weight).toMatchObject({ by: 'g', value: 2000 });
  });
  it('drops "(1 kg)" only from the end of a name', () => {
    expect(looseName('Banan (1 kg)')).toBe('Banan');
    expect(looseName('Shakar 1 kg')).toBe('Shakar 1 kg');
  });
});
