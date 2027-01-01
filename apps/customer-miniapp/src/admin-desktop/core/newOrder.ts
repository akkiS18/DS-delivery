import { piecePrice } from '../../lib/weight';
import type { LineWeight, QuoteResponse } from '../../lib/types';
import { fold } from './format';
import type { CustomerProfile, MenuProduct } from './types';

/** "Yangi buyurtma": what the form may offer, taken from the server's own quote. The rules are the customer app's (Checkout.tsx); the server decides again. */
export type Way = 'COURIER' | 'TAXI' | 'WALK_OK' | 'PICKUP';
export type Pay = 'CARD' | 'CASH';
export type AdminQuote = QuoteResponse & { roadM?: number | null };
export interface Line { product: MenuProduct; quantity: number; weight: LineWeight | null }
export interface Custom { key: number; name: string; priceSom: number; quantity: number }
export interface Spot { text: string; lat: number | null; lng: number | null }
export interface Option { ok: boolean; som: number | null; note: string }
export interface Form { customerId: string; phone: string | null; restaurantId: string; lines: Line[]; custom: Custom[]; spot: Spot | null; way: Way | null; pay: Pay | null }

export const CUSTOM_MIN = 1_000, CUSTOM_MAX = 5_000_000, MAX_LINES = 20;
export const lineSom = (l: Line): number => (l.weight ? piecePrice(l.weight) : l.product.priceSom * l.quantity);

const items = (f: Pick<Form, 'lines'>): object[] => f.lines.map(l => ({ productId: l.product.id, quantity: l.weight ? 1 : l.quantity, ...(l.weight ? { grams: l.weight.value } : {}) }));
const custom = (f: Pick<Form, 'custom'>): object[] => f.custom.map(({ name, priceSom, quantity }) => ({ name, priceSom, quantity }));
const point = (s: Spot | null): object => (s && s.lat !== null && s.lng !== null ? { lat: s.lat, lng: s.lng } : {});
/** null = nothing to ask a price for yet. */
export const quoteBody = (f: Pick<Form, 'restaurantId' | 'lines' | 'custom' | 'spot'>): object | null =>
  (f.restaurantId && f.lines.length + f.custom.length ? { restaurantId: f.restaurantId, items: items(f), custom: custom(f), ...point(f.spot) } : null);

const NONE: Option = { ok: false, som: null, note: '' };
const WHY: Record<string, string> = { NO_COURIER: 'liniyada kuryer yöq', NO_POINT: 'joyni xaritada belgilang' };
export function waysOf(q: AdminQuote | null): Record<Way, Option> {
  if (!q?.ok) return { COURIER: NONE, TAXI: NONE, WALK_OK: NONE, PICKUP: NONE };
  const c = q.courier, fare = q.fare?.ok ? q.fare.som : null;
  const near = Boolean(q.nearby);
  const priced = Boolean(c?.modeEnabled && c.available), closed = Boolean(c?.modeEnabled && !c.available && c.reason === 'NO_COURIER');
  return {
    COURIER: near ? { ...NONE, note: 'juda yaqin' } : c?.modeEnabled && c.available ? { ok: true, som: fare ?? c.priceSom, note: '' } : { ...NONE, note: c?.modeEnabled && !c.available ? WHY[c.reason] ?? 'bu joyga narx yöq' : 'yoqilmagan' },
    TAXI: near ? { ...NONE, note: 'juda yaqin' } : priced ? { ...NONE, note: 'DS kuryer bor' } : closed ? { ...NONE, note: 'hozir yopiq' } : { ok: true, som: fare, note: fare === null ? 'narxi taksida' : '' },
    WALK_OK: q.walkingAvailable ? { ok: true, som: 0, note: 'bepul' } : { ...NONE, note: 'uzoq' },
    PICKUP: q.pickupAvailable ? { ok: true, som: 0, note: 'bepul' } : { ...NONE, note: 'bu yerda yöq' },
  };
}
/** The chosen way while it is possible; otherwise the first possible one, so the form is ready as soon as the price is. */
export function wayNow(q: AdminQuote | null, chosen: Way | null): Way | null {
  const w = waysOf(q);
  return chosen && w[chosen].ok ? chosen : (['COURIER', 'TAXI', 'WALK_OK', 'PICKUP'] as const).find(k => w[k].ok) ?? null;
}

export function paysOf(q: AdminQuote | null, who: Pick<CustomerProfile, 'cashAllowed'> | null): Record<Pay, Option> {
  if (!q?.ok) return { CARD: NONE, CASH: NONE };
  const o = q.paymentOptions;
  const card = o?.card.state ?? 'FREE';
  return {
    CARD: card === 'FREE' ? { ok: true, som: null, note: '' } : { ...NONE, note: card === 'BUSY' ? 'kartalar band' : 'karta yöq' },
    CASH: who && !who.cashAllowed ? { ...NONE, note: 'bu mijozga yopiq' } : o && !o.cash.available ? { ...NONE, note: o.cash.reason === 'TOO_LARGE' ? 'summa katta' : 'yopiq' } : { ok: true, som: null, note: '' },
  };
}
export function payNow(q: AdminQuote | null, who: Pick<CustomerProfile, 'cashAllowed'> | null, chosen: Pay | null): Pay | null {
  const p = paysOf(q, who);
  return chosen && p[chosen].ok ? chosen : chosen === null || !p[chosen].ok ? (p.CASH.ok ? 'CASH' : p.CARD.ok ? 'CARD' : null) : null;
}

/** food = the dishes, extra = the box and the service, way = null when nobody knows it (the taxi names it). */
export function billOf(q: AdminQuote | null, way: Way | null): { food: number; extra: number; way: number | null; total: number } | null {
  if (!q?.ok) return null;
  const food = q.lines.filter(l => !l.packaging).reduce((n, l) => n + l.subtotalSom, 0);
  const som = way ? waysOf(q)[way].som : 0;
  return { food, extra: q.totalSom - food, way: som, total: q.totalSom + (som ?? 0) };
}

export function issueText(q: AdminQuote | null, lines: Line[]): string | null {
  if (!q || q.ok) return null;
  const i = q.issues[0];
  if (i?.kind === 'RESTAURANT_CLOSED') return 'Restoran hozir yopiq.';
  if (i?.kind === 'RESTAURANT_UNAVAILABLE') return 'Restoran hozir buyurtma olmayapti.';
  if (i?.kind === 'PRODUCT_UNAVAILABLE') return `${lines.find(l => l.product.id === i.productId)?.product.name ?? 'Taomlardan biri'}: hozir sotuvda yöq.`;
  return i?.kind === 'TOTAL_TOO_LARGE' ? 'Buyurtma summasi juda katta.' : 'Narx özgardi. Taomlarni qayta tanlang.';
}

export const phoneOf = (raw: string): string | null => { const d = raw.replace(/\D/g, ''); return d.length === 9 ? `+998${d}` : /^998\d{9}$/.test(d) ? `+${d}` : null; };

/** The one thing that is still missing, in the order the form is filled; null = may be sent. */
export function missingOf(f: Form, q: AdminQuote | null, who: CustomerProfile | null): string | null {
  if (!f.customerId || !who) return 'Mijozni tanlang';
  if (who.blocked) return 'Mijoz bloklangan';
  if (!who.phone && !f.phone) return 'Mijozning telefonini yozing';
  if (!f.restaurantId) return 'Restoranni tanlang';
  if (!f.lines.length && !f.custom.length) return 'Taom qöşing';
  if (f.lines.length + f.custom.length > MAX_LINES) // the server's own limit
    return `${MAX_LINES} qatordan köp bölmasin`;
  if (q && !q.ok) return issueText(q, f.lines);
  if (!q) return 'Narx hisoblanmoqda';
  const way = wayNow(q, f.way);
  if (!way) return f.spot ? 'Bu joyga yetkaziş yöq' : 'Manzilni tanlang';
  if (way !== 'PICKUP' && (!f.spot || f.spot.text.trim().length < 3)) return 'Manzilni tanlang';
  return payNow(q, who, f.pay) ? null : 'Hozir tölov usuli yöq';
}

/** [checkoutKey]: the same for a repeated try of the same form. The sums are what the administrator said to the customer; the server refuses when they moved. */
export function createBody(f: Form, q: Extract<AdminQuote, { ok: true }>, who: CustomerProfile, checkoutKey: string): object {
  const way = wayNow(q, f.way)!, pay = payNow(q, who, f.pay)!;
  const carrier = way === 'COURIER' || way === 'TAXI', fee = waysOf(q)[way].som;
  return {
    checkoutKey, customerId: f.customerId, restaurantId: f.restaurantId, items: items(f), custom: custom(f), delivery: way, paymentMethod: pay, expectedTotalSom: q.totalSom,
    ...(way === 'PICKUP' ? {} : { address: { text: f.spot!.text.trim(), ...point(f.spot) } }),
    ...(!who.phone && f.phone ? { phone: f.phone } : {}),
    ...(carrier && fee !== null ? { expectedDeliveryFeeSom: fee } : {}),
    ...(carrier && pay === 'CARD' && q.fare?.ok && q.fare.onCard ? { deliveryFeeOnCard: true } : {}),
  };
}

export type Indexed = MenuProduct & { words: string };
export const indexMenu = (list: MenuProduct[]): Indexed[] => list.map(p => ({ ...p, words: fold(p.name) }));
/** Every written word must be in the name; a name that starts with it comes first. What cannot be ordered now goes last. */
export function findProducts(menu: Indexed[], q: string, max = 8): Indexed[] {
  const parts = fold(q).split(' ').filter(Boolean);
  if (!parts.length) return [];
  const rank = (p: Indexed): number => (p.isAvailable ? 0 : 10) + (p.words.startsWith(parts[0]!) ? 0 : p.words.includes(` ${parts[0]}`) ? 1 : 2);
  return menu.filter(p => parts.every(w => p.words.includes(w))).map(p => [rank(p), p] as const).sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length).slice(0, max).map(x => x[1]);
}
/** Things people add to almost any meal, offered as one press. */
export const extras = (menu: Indexed[], taken: Set<string>): Indexed[] =>
  ['non', 'choy', 'kola', 'coca', 'suv', 'salat'].flatMap(w => menu.find(p => p.isAvailable && !p.weight && (p.words === w || p.words.startsWith(`${w} `))) ?? []).filter((p, i, all) => !taken.has(p.id) && all.indexOf(p) === i).slice(0, 4);
