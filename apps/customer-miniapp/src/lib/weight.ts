import type { CartLine, LineWeight, Product } from './types';

/** Goods sold by weight (owner 2026-12-30): port of src/modules/pricing/weight.ts, both run tests/weight-fixtures.json. The server prices the piece again. */
export const MAX_GRAMS = 10_000;
export const GRAM_STEP = 10;
const SOM_STEP = 100;

export const priceOfGrams = (kgPriceSom: number, grams: number): number => Math.max(SOM_STEP, Math.round((kgPriceSom * grams) / 1000 / SOM_STEP) * SOM_STEP);
export const gramsForSum = (kgPriceSom: number, sumSom: number): number => Math.floor((sumSom * 100) / kgPriceSom) * GRAM_STEP;

/** The limits of what may be asked: grams when picked by weight, so'm when picked by a sum. */
export const limitsOf = (w: Pick<LineWeight, 'by' | 'kgSom' | 'minGrams'>): { min: number; max: number } =>
  w.by === 'g' ? { min: w.minGrams, max: MAX_GRAMS } : { min: priceOfGrams(w.kgSom, w.minGrams), max: priceOfGrams(w.kgSom, MAX_GRAMS) };
/** Into the limits and onto the scale's (or the money's) step. */
export const fitValue = (w: LineWeight): number => {
  const { min, max } = limitsOf(w);
  const step = w.by === 'g' ? GRAM_STEP : SOM_STEP;
  return Math.min(max, Math.max(min, Math.round(w.value / step) * step));
};
export const pieceGrams = (w: LineWeight): number => (w.by === 'g' ? w.value : Math.min(MAX_GRAMS, Math.max(w.minGrams, gramsForSum(w.kgSom, w.value))));
export const piecePrice = (w: LineWeight): number => (w.by === 'g' ? priceOfGrams(w.kgSom, w.value) : w.value);

/** One tap on + or −: 100 g, or 1 000 so'm, landing on round numbers; at the smallest piece one more − gives null (the line goes away). */
export function stepValue(w: LineWeight, dir: 1 | -1): number | null {
  const { min, max } = limitsOf(w);
  const step = w.by === 'g' ? 100 : 1000;
  if (dir < 0 && w.value <= min) return null;
  const next = dir > 0 ? (Math.floor(w.value / step) + 1) * step : (Math.ceil(w.value / step) - 1) * step;
  return Math.min(max, Math.max(min, next));
}
export const gramsText = (g: number, units: { kg: string; g: string }): string => (g >= 1000 ? `${String(g / 1000).replace('.', ',')}\u00a0${units.kg}` : `${g}\u00a0${units.g}`);
export const looseName = (name: string): string => name.replace(/\s*\(1 kg\)\s*$/i, '').trim() || name;

/** What the first tap offers: half a kilo, or the smallest piece when that is bigger. */
export const firstWeight = (p: Pick<Product, 'priceSom' | 'weight'>): LineWeight => ({ by: 'g', value: Math.max(500, p.weight!.minGrams), kgSom: p.priceSom, minGrams: p.weight!.minGrams });

/** The lines as the server takes them (quote and checkout). */
export const orderItems = (lines: readonly CartLine[]): Array<{ productId: string; quantity: number; grams?: number; sumSom?: number }> =>
  lines.map(l => ({ productId: l.productId, quantity: l.quantity, ...(l.weight ? (l.weight.by === 'g' ? { grams: l.weight.value } : { sumSom: l.weight.value }) : {}) }));
/** Changes whenever the server has to be asked again. */
export const linesKey = (lines: readonly CartLine[]): string => lines.map(l => `${l.productId}:${l.weight ? `${l.weight.by}${l.weight.value}` : l.quantity}`).join(',');
