import { t, T } from '../i18n';
import { som } from './format';
import type { DeliveryFare, FareReason, KnownFare, OrderView } from './types';

/**
 * The price of the way, shown before ordering (owner 2026-12-23). It comes from the server, by car-road kilometres, and is always handed to the
 * courier at the door: it is never a part of a card transfer.
 */
export const knownFare = (f: DeliveryFare | null | undefined): KnownFare | null => (f?.ok ? f : null);

/** 3600 -> "3,6 km"; the unit never drops to the next line without its number. */
export const kmText = (m: number): string => t('{km} km', { km: (Math.round(m / 100) / 10).toFixed(1).replace('.', ',').replace(',0', '') }).replace(' ', '\u00a0');

/** The second line of the courier tile. */
export function fareLine(f: DeliveryFare | null | undefined): string {
  if (!f) return t('Yo‘l haqini kuryerga berasiz'); // no tariff on this server
  if (f.ok) return `${som(f.som)} · ${kmText(f.roadM)}`;
  return f.reason === 'NO_POINT' ? t('Narxi manzilingizga qarab chiqadi') : t('Narxni kuryer o‘zi aytadi');
}

const REASONS: Record<FareReason, { short: string; name: string; why: string }> = {
  LOAD: { short: T('Ortiqcha yuklama sababli narx baland'), name: T('Ortiqcha yuklama'), why: T('Hozir kuryerlarning yuklamasi katta. Yuklama kamaysa, narx odatdagiga qaytadi.') },
  FUEL: { short: T('Yoqilg‘i tanqisligi sababli narx baland'), name: T('Yoqilg‘i tanqisligi'), why: T('Hozir benzin va gaz topish qiyin. Vaziyat tuzalsa, narx odatdagiga qaytadi.') },
  WEATHER: { short: T('Yomon ob-havo sababli narx baland'), name: T('Yomon ob-havo'), why: T('Hozir ob-havo yomon, yo‘l og‘ir. Ob-havo tuzalsa, narx odatdagiga qaytadi.') },
};
export interface SurgeTexts { short: string; name: string; why: string }
/** null = the normal price. A reason this app does not know yet reads as the general one. */
export function surgeTexts(f: KnownFare | null): SurgeTexts | null {
  if (!f || f.surchargeSom <= 0) return null;
  const r = REASONS[f.reason ?? 'LOAD'] ?? REASONS.LOAD;
  return { short: t(r.short), name: t(r.name), why: t(r.why) };
}

export interface MoneySplit { food: string; way: string }
/** The line over the button: what goes to the card, what to the courier. null = nobody is paid for the way (pickup, on foot). */
export function moneySplit(x: { carrier: boolean; cash: boolean; foodSom: number; fare: KnownFare | null }): MoneySplit | null {
  if (!x.carrier) return null;
  return {
    food: x.cash ? t('Taom {sum}', { sum: som(x.foodSom) }) : t('Kartaga {sum}', { sum: som(x.foodSom) }),
    way: !x.fare ? t('Yo‘l haqi alohida') : x.cash ? t('Yo‘l haqi {sum}', { sum: som(x.fare.som) }) : t('Kuryerga {sum}', { sum: som(x.fare.som) }),
  };
}

/** The server refused because only the price of the way moved since the customer saw it. null = something else changed too (the food). */
export function fareChange(x: { seen: KnownFare | null; foodSom: number; currentTotalSom?: number | undefined; currentDeliveryFeeSom?: number | null | undefined }): { from: number; to: number } | null {
  if (!x.seen || typeof x.currentDeliveryFeeSom !== 'number' || x.currentDeliveryFeeSom === x.seen.som) return null;
  if (x.currentTotalSom !== undefined && x.currentTotalSom !== x.foodSom) return null;
  return { from: x.seen.som, to: x.currentDeliveryFeeSom };
}

/** What the customer hands to the courier at the door, in one or two short lines. Empty = nothing to pay. */
export function doorPay(o: Pick<OrderView, 'delivery' | 'payment' | 'foodTotalSom'>, dueSom: number): string[] {
  const cash = o.payment?.method === 'CASH';
  const way = o.delivery.feeSom;
  if (o.delivery.note === 'DS_COURIER' && !o.delivery.payAtDoor) return cash ? [t('Taomga {sum} naqd berasiz', { sum: som(dueSom) })] : [];
  if (way === null) return cash ? [t('Taomga {sum} naqd berasiz', { sum: som(dueSom) }), t('Yo‘l haqi alohida')] : [t('Yo‘l haqini o‘ziga berasiz')];
  return cash ? [t('Unga taom uchun {food}, yo‘l uchun {way} berasiz', { food: som(o.foodTotalSom), way: som(way) })] : [t('Unga {sum} berasiz', { sum: som(way) })];
}

/** After the courier was called to another place: the price now and, when it moved, the old one. null = there is no price to say. */
export function addressChangeText(o: Pick<OrderView, 'delivery' | 'addressChange'>): string | null {
  const now = o.delivery.feeSom, old = o.addressChange?.oldFeeSom ?? null;
  if (now === null) return null;
  return old === null || old === now ? t('Yo‘l haqi: {sum}', { sum: som(now) }) : t('Yo‘l haqi: {sum} (avval {old})', { sum: som(now), old: som(old) });
}
