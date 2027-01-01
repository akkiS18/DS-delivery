/** Couriers, restaurants, offers and settings: the shapes the server sends, the small sums and the words. No screen in here (the same rules as DS Admin on the phone). */
import { clock, dayKey, dayName, ms, num, shiftDay, som, stamp } from './format';
import type { BoardCourier } from './types';

// ---------------------------------------------------------------- couriers
export interface CourierFull {
  id: string; name: string; phone: string; transport: string; isActive: boolean; vehicleModel: string | null; vehicleColor: string | null; vehiclePlate: string | null;
  driverPhotoUrl: string | null; vehiclePhotoUrl: string | null; cashLimitSom: number | null; effectiveCashLimitSom: number; isOnline: boolean; lastSeenAt: string | null; createdAt: string;
  blockedUntil: string | null; activeStrikes: number; dutyOffReason: string | null; mockSeenAt: string | null;
}
export interface Delivery {
  id: string; orderId: string; orderCode: string; orderStatus: string; status: string; roundNo: number; searchStartedAt: string; assignedAt: string | null; pickedUpAt: string | null; deliveredAt: string | null;
  deliveryFeeSom: number; dsShareSom: number; suspiciousDelivery: boolean; deliveredDistanceM: number | null; paymentMethod: string; foodTotalSom: number; isTest: boolean;
  restaurant: { id: string; name: string }; delivery: { addressText: string; phone: string | null }; courier: { id: string; name: string; phone: string } | null;
  courierLastLocationAt: string | null; silentAlertedAt: string | null; silentEscalatedAt: string | null; lateAlertedAt: string | null; lostAt: string | null; lostDebtSom: number | null; mockDetected: boolean; customerDisputeAt: string | null;
  stats: { toRestaurantDistanceM: number | null; toCustomerDistanceM: number | null; toRestaurantSec: number | null; toCustomerSec: number | null; avgSpeedKmh: number | null; maxGapSec: number | null } | null;
}
export interface Strike { id: string; kind: string; label: string; note: string | null; deliveryId: string | null; orderCode: string | null; createdBy: string; createdAt: string; revokedAt: string | null; active: boolean }
export interface Strikes { strikes: Strike[]; activeStrikes: number; blockedUntil: string | null; blocked: boolean }
export interface CourierStats {
  days: number; deliveries: number; zones: Record<string, string>;
  groups: Array<{ fromZoneId: string; toZoneId: string; transport: string; deliveries: number; medianToRestaurantMin: number | null; medianToCustomerMin: number | null; medianDistanceM: number | null; medianSpeedKmh: number | null }>;
  couriers: Array<{ courierId: string; name: string; deliveries: number; lost: number; noShow: number; suspicious: number; disputes: number; medianToCustomerMin: number | null; medianSpeedKmh: number | null }>;
}
export interface CourierSettings { modeEnabled: boolean; taxiBackup: boolean; sharePercent: number; offerAt: 'ACCEPTED' | 'READY'; defaultCashLimitSom: number }
export interface KmTariff { enabled: boolean; insideSom: number; outsideSom: number; minSom: number; courierMaxM: number }
export interface Surge { percent: number; reason: string; term: string; since: string; until: string | null }

type Words = ReadonlyArray<readonly [string, string]>;
export const TRANSPORTS: Words = [['FOOT', 'Piyoda'], ['BIKE', 'Velosiped'], ['MOTO', 'Moto'], ['CAR', 'Maşina']];
const word = (list: Words, code: string): string => list.find(x => x[0] === code)?.[1] ?? code;
export const transportText = (code: string): string => word(TRANSPORTS, code);
export const STRIKE_KINDS: Words = [['LATE', 'Keçikdi'], ['CUSTOMER_COMPLAINT', 'Mijoz şikoyati'], ['SUSPICIOUS_DELIVERY', 'Şubhali yetkaziş'], ['MOCK_GPS', 'Soxta GPS'], ['SILENT_ABANDON', 'Buyurtmani olib, jim qolib ketdi'], ['LOST_WITH_ORDER', 'Taom bilan yöqoldi'], ['OTHER', 'Boşqa']];
/** LOST_WITH_ORDER comes only from "Kuryer yöqoldi": it also closes the delivery. */
export const HAND_STRIKES: Words = STRIKE_KINDS.filter(x => x[0] !== 'LOST_WITH_ORDER' && x[0] !== 'SILENT_ABANDON');
export const strikeText = (kind: string): string => word(STRIKE_KINDS, kind);

/** Until 2100 = until an administrator lifts it. */
export function blockText(iso: string | null, now = Date.now()): string | null {
  const t = ms(iso);
  if (t === null || t <= now) return null;
  return new Date(t).getUTCFullYear() >= 2090 ? 'Bloklangan, özingiz oçguningizça' : `Bloklangan, ${stamp(iso, now)} gaça`;
}
export const dutyOffText = (r: string | null): string | null => (r === 'MISSED_OFFERS' ? '3 taklifni ötkazib yubordi: işdan çiqarildi' : r === 'SILENT' ? 'Aloqasiz qoldi: işdan çiqarildi' : r === 'BLOCKED' ? 'Blok sababli işdan çiqarildi' : null);

export interface CourierState { dot: 'blue' | 'green' | 'amber' | 'red' | 'grey'; text: string }
/** One line about what the courier does now. The order is named: that is what the administrator looks for. */
export function courierState(c: CourierFull, b: BoardCourier | null, now = Date.now()): CourierState {
  if (!c.isActive) return { dot: 'grey', text: 'Öçirilgan' };
  const block = blockText(c.blockedUntil, now);
  if (block) return { dot: 'red', text: block };
  const first = b?.active[0];
  if (first) return { dot: 'blue', text: `${first.orderCode}: ${first.status === 'PICKED_UP' ? 'mijozga ketyapti' : 'taomni olişga ketyapti'}${b!.activeCount > 1 ? `, yana ${b!.activeCount - 1} ta` : ''}` };
  if (b?.state === 'GPS_STALE') return { dot: 'amber', text: 'Liniyada, joyi eskirgan' };
  if (b ? b.state === 'ONLINE' : c.isOnline) return { dot: 'green', text: 'Böş, liniyada' };
  return { dot: 'grey', text: c.lastSeenAt ? `Liniyada emas, ${seenText(c.lastSeenAt, now)}` : 'Ilovaga hali kirmagan' };
}
export function seenText(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.floor((now - (ms(iso) ?? now)) / 60_000));
  return min < 60 ? `${Math.max(1, min)} daqiqa oldin körilgan` : min < 1440 ? `${Math.floor(min / 60)} soat oldin körilgan` : `${Math.floor(min / 1440)} kun oldin körilgan`;
}
export const vehicleText = (c: CourierFull): string => (c.transport === 'FOOT' ? '' : [c.vehicleColor, c.vehicleModel, c.vehiclePlate].filter(x => x?.trim()).join(', '));

export const DELIVERY: Record<string, readonly [text: string, chip: string]> = {
  SEARCHING: ['Kuryer qidirilmoqda', 'bad'], OFFERED: ['Taklif yuborildi', 'warnc'], ASSIGNED: ['Kuryer oldi', 'run'], PICKED_UP: ['Yölda', 'run'], DELIVERED: ['Yetkazildi', 'ok'],
  NO_SHOW: ['Mijoz çiqmadi', 'warnc'], FALLBACK_TAXI: ['Taksiga ötdi', 'warnc'], CANCELLED: ['Bekor', ''], LOST: ['Kuryer yöqoldi', 'bad'],
};
export const deliveryOpen = (d: Delivery): boolean => ['SEARCHING', 'OFFERED', 'ASSIGNED', 'PICKED_UP'].includes(d.status);
export const canAssign = (d: Delivery): boolean => ['SEARCHING', 'OFFERED', 'ASSIGNED'].includes(d.status);
export const canLose = (d: Delivery): boolean => d.courier !== null && ['ASSIGNED', 'PICKED_UP'].includes(d.status);
export function deliveryWarnings(d: Delivery): Array<{ text: string; bad: boolean }> {
  const on = d.status === 'ASSIGNED' || d.status === 'PICKED_UP', out: Array<{ text: string; bad: boolean }> = [];
  if (on && d.silentEscalatedAt) out.push({ text: 'Kuryer bilan aloqa yöq, qaror kerak', bad: true }); else if (on && d.silentAlertedAt) out.push({ text: 'Kuryer bilan aloqa yöq', bad: false });
  if (on && d.lateAlertedAt) out.push({ text: 'Keçikmoqda', bad: false });
  if (d.customerDisputeAt) out.push({ text: 'Mijoz «olmadim» dedi', bad: true });
  if (d.mockDetected) out.push({ text: 'Soxta GPS', bad: true });
  if (d.suspiciousDelivery) out.push({ text: `Mijozdan uzoqda yopilgan: ${d.deliveredDistanceM ?? 0} m`, bad: true });
  if (d.lostDebtSom) out.push({ text: `Kuryer qarzi ${som(d.lostDebtSom)}`, bad: false });
  return out;
}
/** A card order's food is lost money; on cash the courier paid the restaurant himself. */
export const lostDebt = (d: Delivery): number => (d.paymentMethod === 'CASH' ? 0 : d.foodTotalSom);

// ---------------------------------------------------------------- prices of the way (src/modules/courier/km-tariff.ts, surge.ts, pricing.ts)
export const KM_RATE = [500, 50_000] as const;
export const KM_MIN = [0, 100_000] as const;
export const SHARE_MAX = 50;
export const CASH_LIMIT_MAX = 10_000_000;
export const kmFare = (roadM: number, perKm: number, min: number): number => Math.max(min, Math.floor((roadM * perKm + 250_000) / 500_000) * 500);
export const surged = (price: number, percent: number): number => Math.max(price, Math.floor((price * (100 + percent) + 25_000) / 50_000) * 500);
export const dsShare = (price: number, percent: number): number => Math.min(price, Math.floor((price * percent + 50_000) / 100_000) * 1000);
export const SURGE_PERCENTS = [10, 20, 30, 50] as const;
export const SURGE_REASONS: Words = [['LOAD', 'Ortiqça yuklama'], ['FUEL', 'Yoqilği tanqis'], ['WEATHER', 'Yomon ob-havo']];
export const SURGE_TERMS: Words = [['1H', '1 soat'], ['3H', '3 soat'], ['DAY', 'Bugun oxirigaça'], ['MANUAL', 'Özim öçiraman']];
export const surgeSeen = (reason: string): string => (reason === 'FUEL' ? 'Yoqilği tanqisligi sababli narx baland' : reason === 'WEATHER' ? 'Yomon ob-havo sababli narx baland' : 'Ortiqça yuklama sababli narx baland');
export const surgeUntil = (s: Surge, now = Date.now()): string => (s.until ? `${stamp(s.until, now)} gaça` : 'özingiz öçirguningizça');

/** "300 000" -> 300000; "" -> null; letters -> NaN, so the field can say that it is wrong. */
export function typedSom(t: string): number | null { const x = t.replace(/\s/g, ''); return x === '' ? null : /^\d{1,11}$/.test(x) ? Number(x) : NaN; }
export const within = (n: number | null, [a, b]: readonly [number, number]): boolean => n !== null && n >= a && n <= b;
export const rangeText = ([a, b]: readonly [number, number]): string => `${num(a)} dan ${num(b)} gaça`;
/** "" = no limit (0), "6,5" -> 6500 m, anything else -> null. */
export function typedKm(t: string): number | null {
  const x = t.trim().replace(',', '.');
  if (x === '') return 0;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(x)) return null;
  const m = Math.round(Number(x) * 1000);
  return m >= 500 && m <= 100_000 ? m : null;
}
export const kmText = (m: number): string => String(m / 1000).replace('.', ',');
/** "+998901234567" from what was typed; null = not a number of ours. */
export function typedPhone(t: string): string | null {
  const d = t.replace(/\D/g, '');
  const local = d.length === 12 && d.startsWith('998') ? d.slice(3) : d.length === 9 ? d : null;
  return local && `+998${local}`;
}
export const clean = (t: string): string => t.trim().replace(/\s+/g, ' ');

// ---------------------------------------------------------------- restaurants
export interface RestaurantFull {
  id: string; slug: string; name: string; isActive: boolean; isPaused: boolean; staffLinked: boolean; hasPassword: boolean; hasFinancePin: boolean; enabledCards: number; pendingCards: number;
  phone: string | null; phone2: string | null; address: string | null; pausedUntil: string | null; pauseReason: string | null;
}
export interface Ratings {
  restaurants: Array<{ name: string; slug: string; count: number; avg: number | null; last30: { count: number; avg: number | null }; score: number }>;
  lowRecent: Array<{ restaurant: string; stars: number; reasons: string[]; note: string | null; at: string }>; reasonLabels: Record<string, string>;
}
export interface RemovalPlan { result: 'DELETE' | 'ARCHIVE' | 'BLOCKED'; name?: string; orders?: number; dueSom?: number; reason?: string; count?: number }
export const PAUSE_REASONS: Words = [['HOLIDAY', 'Bayram'], ['REPAIR', 'Ta’mir'], ['OTHER', 'Boşqa sabab']];
const WEEK = ['Yakşanba', 'Duşanba', 'Seşanba', 'Çorşanba', 'Payşanba', 'Juma', 'Şanba'];
export const weekday = (key: string): string => WEEK[new Date(`${key}T00:00:00Z`).getUTCDay()]!;
/** Tomorrow and the six days after it: the first day a closed place works again. Today is not a closing at all. */
export const openDays = (today = dayKey()): string[] => Array.from({ length: 7 }, (_, i) => shiftDay(today, i + 1));
export const openDayText = (key: string, today = dayKey()): string => `${key === shiftDay(today, 1) ? 'Ertaga' : weekday(key)}, ${dayName(key, today)}`;
/** What the customer reads on the closed place (the server's own sentence). */
export const closedText = (reason: string | null): string => (reason === 'HOLIDAY' ? 'Bayramda yopiq' : reason === 'REPAIR' ? 'Ta’mir uçun yopiq' : 'Vaqtinça yopiq');
export function shopState(r: RestaurantFull): { dot: 'green' | 'amber' | 'red'; text: string } {
  if (!r.isActive) return { dot: 'red', text: 'Töxtatilgan' };
  if (!r.isPaused) return { dot: 'green', text: 'Buyurtma oladi' };
  const until = ms(r.pausedUntil);
  return { dot: 'amber', text: closedText(r.pauseReason) + (until === null ? '' : `, ${dayName(dayKey(until))} ${clock(r.pausedUntil)} gaça`) };
}
export const shopOpen = (r: RestaurantFull): boolean => r.isActive && !r.isPaused;
export const shopMissing = (r: RestaurantFull): string[] => [!r.phone && 'telefoni yöq', !r.hasPassword && 'ilova paroli yöq', r.enabledCards === 0 && 'faol kartasi yöq'].filter((x): x is string => x !== false);

export function removalText(p: RemovalPlan, taxi = false): { title: string; text: string; go: string | null } {
  const n = p.orders ?? 0;
  if (p.result === 'DELETE') return { title: 'butunlay öçirilsinmi?', go: 'Ha, öçiriş', text: taxi ? 'Bu kompaniyada heç qanday taksi buyurtmasi yöq. Kompaniya va kiriş logini butunlay öçadi. Qaytarib bölmaydi.' : 'Buyurtma, tölov va komissiya yöq. Restoran, menyusi va kartalari butunlay öçadi. Qaytarib bölmaydi.' };
  if (p.result === 'ARCHIVE') return { title: 'arxivlansinmi?', go: 'Ha, arxivlaş', text: taxi ? `Tarixi bor: ${n} ta yozuv. Yozuvlar öçmaydi, kompaniya öçiriladi, kirişi yopiladi va nomi böşaydi.` : `Tarixi bor: ${n} ta buyurtma${p.dueSom ? `, tölanmagan komissiya ${som(p.dueSom)}` : ''}. Pul va yetkaziş yozuvlari öçmaydi. Restoran mijozlarga körinmaydi, kirişi yopiladi, kartalari öçadi, nomi böşaydi.` };
  const c = p.count ?? 0;
  return { title: 'hozir olib bölmaydi', go: null, text: p.reason === 'OPEN_ORDERS' ? `Tugamagan ${c} ta buyurtma bor. Avval ular yakunlansin yoki bekor qilinsin.` : p.reason === 'OPEN_DISPATCHES' ? `Tugamagan ${c} ta taksi buyurtmasi bor. Avval ular yakunlansin.` : p.reason === 'OPEN_REFUNDS' ? `Hal qilinmagan ${c} ta qaytariş sörovi bor.` : 'Tugamagan iş bor.' };
}

// ---------------------------------------------------------------- taxi companies
export interface Company { id: string; name: string; isActive: boolean; login: string | null; operatorLinked: boolean; reachable: boolean }
export interface TaxiProblem { id: string; orderCode: string; restaurantName: string; companyName: string; status: string; attemptNo: number; updatedAt: string }
export interface TaxiProblemDetail { id: string; orderCode: string; orderStatus: string; restaurantName: string; addressText: string; attemptNo: number; companyName: string; status: string; history: Array<{ attemptNo: number; companyName: string; status: string }>; open: boolean; companies: Array<{ id: string; name: string }> }
const TAXI: Record<string, string> = { SCHEDULED: 'navbatda', REQUESTED: 'javob kutilmoqda', ACCEPTED: 'qabul qilingan', ASSIGNED: 'haydovçi yuborilgan', DELIVERED: 'yetkazilgan', DECLINED: 'rad etilgan', NEEDS_HELP: 'yordam kerak', CANCELLATION_PENDING: 'javob keçikdi', CANCELLED: 'bekor qilingan' };
export const taxiText = (st: string): string => TAXI[st] ?? st;

// ---------------------------------------------------------------- offers and slides
export interface Dish { id: string; name: string; priceSom: number; category: string | null; isAvailable: boolean }
export interface Promo { id: string; title: string; isActive: boolean; maxFreePerOrder: number | null; restaurantId: string; restaurantName: string; productIds: string[]; dishes: Dish[] }
export interface Slide {
  id: string; title: string; position: number; isActive: boolean; restaurantId: string | null; restaurantName: string | null; promotionId: string | null; promotionTitle: string | null; hasImage: boolean; imageVersion: number | null; live: boolean;
  headline: string | null; subline: string | null; tone: string | null; productId: string | null; productName: string | null; cutoutVersion: number | null;
}
export interface PromoBoard { promotions: Promo[]; banners: Slide[]; restaurants: Array<{ id: string; name: string }> }
export const HEADLINE_MAX = 18, SUBLINE_MAX = 24;
/** Ready colours of a slide: ground, text, price. The same as .tone-* in src/styles.css, which the customer sees. */
export const TONES: ReadonlyArray<readonly [key: string, name: string, ground: string, ink: string]> = [['BROWN', 'Jigarrang', '#3a1708', '#fff3dc'], ['AMBER', 'Sariq', '#f7b52c', '#331500'], ['BLUE', 'Kök', '#1a5fae', '#ffffff'], ['GREEN', 'Yaşil', '#0b6b4c', '#f1fff8'], ['PURPLE', 'Binafşa', '#5a2673', '#fff1fb'], ['LIME', 'Oç yaşil', '#cfe45f', '#1d2a06'], ['RED', 'Qizil', '#b92d1a', '#fff4e6']];
export const slideTarget = (s: Slide): string => (s.promotionTitle ? `${s.promotionTitle} aksiyasi oçiladi` : s.restaurantName ? `${s.restaurantName} oçiladi` : 'bosilsa heç narsa oçilmaydi');
export const slideState = (s: Slide): { text: string; tone: string } => (!s.hasImage ? { text: 'Rasmi yöq', tone: 'bad' } : s.live ? { text: 'Mijoz köryapti', tone: 'ok' } : s.isActive ? { text: 'Yoqilgan, lekin körinmaydi', tone: 'warnc' } : { text: 'Öçiq', tone: '' });
/** What the moving slide of the new app still lacks. */
export const slideMissing = (s: Slide): string => [!s.headline && 'nomi', !s.tone && 'rangi', s.cutoutVersion === null && 'fonsiz rasmi'].filter(Boolean).join(', ');
/** The list after one card moved, and only the places that really changed. */
export function moved(list: readonly Slide[], id: string, to: number): { list: Slide[]; changed: Array<{ id: string; position: number }> } {
  const from = list.findIndex(s => s.id === id);
  if (from < 0) return { list: [...list], changed: [] };
  const next = [...list];
  next.splice(Math.max(0, Math.min(list.length - 1, to)), 0, ...next.splice(from, 1));
  return { list: next, changed: next.flatMap((s, i) => (s.position === i ? [] : [{ id: s.id, position: i }])) };
}

// ---------------------------------------------------------------- platform settings
export interface Platform {
  payments: { open: boolean; gateActive: boolean; mode: string; blockers: string[] }; cash: { enabled: boolean; maxOrderSom: number };
  fee: { mode: string; percentBp: number; lineSom?: number; lineWaived?: boolean }; taxiMode: 'READY' | 'LEAD';
}
export const FEES: ReadonlyArray<readonly [string, string, string]> = [
  ['FREE', 'Çegirma', 'Mijoz «Platforma xizmati» qatorini çizilgan holda köradi. Heç kimdan haq olinmaydi.'],
  ['LINE', 'Mijoz tölaydi', 'Savatda alohida qator böladi, summa jamiga qöşiladi.'],
  ['PERCENT', 'Foiz', 'Haq taom narxiga kiritiladi, mijoz yaxlit narxni köradi.'],
  ['TIERED', 'Poğonali', '50 000 sömgaça 10 foiz, undan yuqorisi 3 foiz. Taom narxiga kiritiladi.'],
];
export const feePick = (f: Platform['fee']): string => (f.mode === 'LINE' ? (f.lineWaived ? 'FREE' : 'LINE') : f.mode);
/** The body of the fee change; null = something typed is wrong. */
export function feeBody(pick: string, percent: string, line: string): { mode: string; percent?: number; lineSom?: number; lineWaived?: boolean } | null {
  if (pick === 'PERCENT') { const p = Number(percent.replace(',', '.')); return percent.trim() && p >= 1 && p <= 25 && Math.round(p * 100) / 100 === p ? { mode: 'PERCENT', percent: p } : null; }
  if (pick === 'FREE' || pick === 'LINE') { const n = typedSom(line); return within(n, [1000, 50_000]) ? { mode: 'LINE', lineSom: n!, lineWaived: pick === 'FREE' } : null; }
  return pick === 'TIERED' ? { mode: 'TIERED' } : null;
}

// ---------------------------------------------------------------- places on the map
export interface Landmark { id: string; name: string; kind: string; lat: number; lng: number; isActive: boolean }
const KINDS: Record<string, string> = {
  MARKET: 'Bozor', MOSQUE: 'Masjid', SCHOOL: 'Maktab', KINDERGARTEN: 'Boğça', PHARMACY: 'Dorixona', HOSPITAL: 'Şifoxona', BANK: 'Bank', SHOP: 'Dökon', CAFE: 'Kafe, çoyxona', GAS_STATION: 'Yoqilği quyiş', BUS_STOP: 'Bekat', OFFICE: 'Idora',
  VILLAGE: 'Mahalla, qişloq', RESIDENTIAL: 'Turar joy', JUNCTION: 'Çorraha, pereyezd', FACTORY: 'Zavod, baza', AUTO_SERVICE: 'Avtoservis, moyka', SPORT: 'Sport, stadion', PARK: 'Boğ, köngiloçar', OTHER: 'Boşqa',
};
export const kindText = (k: string): string => KINDS[k] ?? k;
export interface Quote { quote: { ok: boolean; reason?: string; priceSom?: number; dsShareSom?: number; courierSom?: number }; roadM?: number; inside?: boolean }
const NO_QUOTE: Record<string, string> = {
  RESTAURANT_NO_POINT: 'Restoranning xaritadagi nuqtasi belgilanmagan.', RESTAURANT_OUTSIDE: 'Restoran heç qaysi faol zonada emas.', RESTAURANT_AMBIGUOUS: 'Restoran ikki zonaning ustma-ust joyida.', CUSTOMER_OUTSIDE: 'Mijoz nuqtasi heç qaysi faol zonada emas.',
  CUSTOMER_AMBIGUOUS: 'Mijoz nuqtasi ikki zonaning ustma-ust joyida.', NO_PRICE: 'Km böyiça narx öçirilgan.', NO_ROAD: 'Bu manzilga maşina yöli topilmadi.', TOO_FAR: 'Kuryer uçun juda uzoq: taksi boradi.',
};
export const quoteWhy = (r: string | undefined): string => NO_QUOTE[r ?? ''] ?? 'Narx çiqmadi.';
/** "40.0304, 65.6672" as maps copy it. */
export function typedPoint(t: string): { lat: number; lng: number } | null {
  const m = /^\s*(-?\d{1,2}\.\d+)\s*[,; ]\s*(-?\d{1,3}\.\d+)\s*$/.exec(t);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
}
