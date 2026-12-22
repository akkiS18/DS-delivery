import { t } from '../i18n';
import { whenText } from './format';
import type { OpensNext, Product, SaleInfo } from './types';

/** "11:00 dan" today, "Ertaga 11:00 dan" or "Juma 11:00 dan" later. */
export function fromText(next: OpensNext): string {
  return next.dayOffset === 0 ? t('{time} dan', { time: next.time }) : t('{when} {time} dan', { when: whenText(next), time: next.time });
}

/** The badge of a dish that cannot be ordered now. `later` = it only has not started yet (shown with a clock). Null = it can be ordered. */
export function saleBadge(d: { isAvailable: boolean } & SaleInfo): { text: string; later: boolean } | null {
  if (d.isAvailable) return null;
  if (d.saleNote === 'LATER' && d.saleNext) return { text: fromText(d.saleNext), later: true };
  if (d.saleNote === 'SOLD_OUT') return { text: t('Tugab qoldi'), later: false };
  return { text: t('Mavjud emas'), later: false };
}

/** What the cart says under a dish whose hours ended (or have not begun) while it was in the cart. */
export function cartSaleText(d: SaleInfo): string {
  if (d.saleNote === 'LATER' && d.saleNext) return t('{from} sotiladi — hozircha olib tashlang.', { from: fromText(d.saleNext) });
  if (d.saleNote === 'SOLD_OUT') return t('Tugab qoldi — olib tashlang.');
  return t('Bu mahsulot mavjud emas — olib tashlang.');
}

/** Dishes that can be ordered first; the restaurant's own order is kept inside both parts. */
export const onSaleFirst = (products: Product[]): Product[] => [...products.filter(p => p.isAvailable), ...products.filter(p => !p.isAvailable)];

/** The restaurant is open but every dish is waiting for its hours: the earliest start, else null. */
export function menuStartsAt(products: Product[]): OpensNext | null {
  if (products.length === 0 || products.some(p => p.isAvailable)) return null;
  const starts = products.flatMap(p => (p.saleNext && p.saleNote !== 'OFF' ? [p.saleNext] : []));
  return starts.sort((a, b) => a.dayOffset - b.dayOffset || a.time.localeCompare(b.time))[0] ?? null;
}
