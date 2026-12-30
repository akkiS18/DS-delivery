/**
 * Goods sold by weight (owner decision 2026-12-30). Product.priceSom is the price of 1 kg; the customer picks grams, or names a sum ("10 000 so'mlik") and gets
 * the grams that fit in it. The shop weighs out exactly what is asked, so the price is final at checkout. Pure, no I/O.
 * The app has a port of this file (apps/customer-miniapp/src/lib/weight.ts); both run apps/customer-miniapp/tests/weight-fixtures.json.
 */
export const MAX_GRAMS = 10_000;
/** The scale of a shop shows 10 g steps at best; prices are multiples of 100 so'm like every other price. */
export const GRAM_STEP = 10;
const SOM_STEP = 100;

export type WeightAsk = { grams: number } | { sumSom: number };
export interface WeighedPiece { grams: number; askedSom: number | null; priceSom: number }

export const priceOfGrams = (kgPriceSom: number, grams: number): number => Math.max(SOM_STEP, Math.round((kgPriceSom * grams) / 1000 / SOM_STEP) * SOM_STEP);
/** Never more than the sum pays for: rounded down to the scale's step. */
export const gramsForSum = (kgPriceSom: number, sumSom: number): number => Math.floor((sumSom * 100) / kgPriceSom) * GRAM_STEP;

/** null = cannot be sold so: under the smallest piece, over the biggest, or not on the steps. */
export function weighedPiece(p: { priceSom: number; minGrams: number }, ask: WeightAsk): WeighedPiece | null {
  if ('grams' in ask) {
    if (!Number.isInteger(ask.grams) || ask.grams % GRAM_STEP !== 0 || ask.grams < p.minGrams || ask.grams > MAX_GRAMS) return null;
    return { grams: ask.grams, askedSom: null, priceSom: priceOfGrams(p.priceSom, ask.grams) };
  }
  const { sumSom } = ask;
  if (!Number.isInteger(sumSom) || sumSom % SOM_STEP !== 0 || sumSom < priceOfGrams(p.priceSom, p.minGrams) || sumSom > priceOfGrams(p.priceSom, MAX_GRAMS)) return null;
  // Rounding the smallest price to 100 so'm may put the sum a few grams under the minimum: the shop still weighs the minimum.
  return { grams: Math.min(MAX_GRAMS, Math.max(p.minGrams, gramsForSum(p.priceSom, sumSom))), askedSom: sumSom, priceSom: sumSom };
}

export const gramsText = (g: number): string => (g >= 1000 ? `${String(g / 1000).replace('.', ',')} kg` : `${g} g`);
/** The menu names loose goods "Banan (1 kg)"; next to a chosen weight that is wrong. */
export const looseName = (name: string): string => name.replace(/\s*\(1 kg\)\s*$/i, '').trim() || name;
/** The order line's name, so every screen (also an app that knows nothing of weights) tells the shop what to weigh. */
export const pieceName = (name: string, w: WeighedPiece): string =>
  `${looseName(name)}, ${gramsText(w.grams)}${w.askedSom === null ? '' : ` (${String(w.askedSom).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} so‘mlik)`}`;

/** quantity counts whole units; a weighed good (Product.soldByWeight) sends grams or sumSom instead and is one piece. */
export interface OrderedItem { productId: string; quantity: number; grams?: number | undefined; sumSom?: number | undefined }
/** Grams or a sum, not both; one piece; a weighed good stands on one line only (two would lose one of them). */
export const weighedItemsOk = (items: readonly OrderedItem[]): boolean => items.every(i =>
  (i.grams === undefined && i.sumSom === undefined) || ((i.grams === undefined) !== (i.sumSom === undefined) && i.quantity === 1 && items.filter(x => x.productId === i.productId).length === 1));
