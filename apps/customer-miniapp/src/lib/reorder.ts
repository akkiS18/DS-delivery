import { MAX_LINES, MAX_QTY } from './cart';
import type { LineWeight, MenuResponse, Product } from './types';
import { fitValue } from './weight';

export interface ReorderLine { productId: string; quantity: number; /** A weighed good: the piece that was asked for. */ grams?: number; sumSom?: number }
export interface ReorderAdd { product: Product; quantity: number; weight?: LineWeight }

/**
 * What of a past order can go back into the basket from the restaurant's menu today: dishes that are still on the menu and available, with their
 * earlier quantity (up to the basket limit). `missing` counts the earlier dishes that are gone or switched off, so the customer is told.
 */
export function planReorder(menu: Pick<MenuResponse, 'products'>, lines: readonly ReorderLine[]): { adds: ReorderAdd[]; missing: number } {
  const byId = new Map(menu.products.map(p => [p.id, p]));
  const adds: ReorderAdd[] = [];
  let missing = 0;
  for (const l of lines) {
    const product = byId.get(l.productId);
    if (!product || !product.isAvailable || adds.length >= MAX_LINES) { missing++; continue; }
    if (product.weight) {
      // Today's price of 1 kg. An order made by the kilogram (before weights) comes back as that many kilograms.
      const w: LineWeight = { by: l.sumSom ? 's' : 'g', value: l.sumSom ?? l.grams ?? Math.max(1, Math.trunc(l.quantity)) * 1000, kgSom: product.priceSom, minGrams: product.weight.minGrams };
      adds.push({ product, quantity: 1, weight: { ...w, value: fitValue(w) } });
      continue;
    }
    adds.push({ product, quantity: Math.min(MAX_QTY, Math.max(1, Math.trunc(l.quantity))) });
  }
  return { adds, missing };
}
