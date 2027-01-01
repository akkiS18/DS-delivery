import { toCsv } from './csv';
import { dayName, num } from './format';
import { periodText, type Period } from './period';

export interface Report {
  range: { all: boolean; from: string | null; to: string | null; days: number | null }; previousRange: { from: string; to: string } | null;
  summary: { total: number; delivered: number; cancelled: number; inProgress: number; revenueSom: number; dsShareSom: number; cardSom: number; cashSom: number; cardOrders: number; cashOrders: number; avgCheckSom: number };
  compare: { deliveredPct: number | null; revenuePct: number | null; dsSharePct: number | null; avgCheckPct: number | null; prevDelivered: number; prevRevenueSom: number; prevCancelled?: number; prevAvgDeliveryMinutes?: number | null } | null;
  cancelReasons: Array<{ key: string; label: string; count: number }>;
  restaurants: Array<{ restaurantId: string; name: string; total: number; delivered: number; cancelled: number; revenueSom: number; dsShareSom: number; avgPrepMinutes: number | null; avgStars?: number | null }>;
  byHour: Array<{ hour: number; total: number; delivered: number; revenueSom: number }>;
  byDay: Array<{ date: string; total: number; delivered: number; cancelled: number; revenueSom: number }>;
  topDishes: Array<{ name: string; restaurantName: string; quantity: number; revenueSom: number }>;
  delivery: { avgDeliveryMinutes: number | null; modes: Array<{ mode: string; total: number; delivered: number; avgMinutes: number | null }> };
  customers: { unique: number; newCount: number; returningCount: number };
}
export const reportPath = (p: Period, restaurantId: string): string =>
  `/reports?${new URLSearchParams({ ...(p.span === 'ALL' ? { all: '1' } : { from: p.from, to: p.to }), ...(restaurantId ? { restaurantId } : {}) })}`;

/** One column: `label` stands under it when there is room, `name` is what the pointer reads. */
export interface Bar { label: string; name: string; value: number; count: number }
const MONTH = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];
/** More columns than this are too thin to point at: whole months then. */
export const MAX_DAY_BARS = 62;

export function revenueBars(r: Report): { title: string; bars: Bar[] } {
  if (r.byDay.length <= 1) return { title: 'Soatlar böyiça aylanma', bars: workHours(r).map(h => ({ label: `${h.hour}`, name: `${h.hour}:00`, value: h.revenueSom, count: h.delivered })) };
  if (r.byDay.length <= MAX_DAY_BARS) return { title: 'Kunlar böyiça aylanma', bars: r.byDay.map(d => ({ label: String(Number(d.date.slice(8))), name: dayName(d.date), value: d.revenueSom, count: d.delivered })) };
  const by = new Map<string, Bar>();
  for (const d of r.byDay) {
    const k = d.date.slice(0, 7), m = MONTH[Number(k.slice(5)) - 1]!;
    const b = by.get(k) ?? { label: m, name: `${m} ${k.slice(0, 4)}`, value: 0, count: 0 };
    by.set(k, { ...b, value: b.value + d.revenueSom, count: b.count + d.delivered });
  }
  return { title: 'Oylar böyiça aylanma', bars: [...by.values()] };
}
/** From the first hour with an order to the last one, at least 10 to 22. */
export function workHours(r: Report): Report['byHour'] {
  const used = r.byHour.filter(h => h.total > 0).map(h => h.hour);
  return r.byHour.filter(h => h.hour >= Math.min(10, ...used) && h.hour <= Math.max(22, ...used));
}
/** The round number the top line stands for: 970 000 -> 1 000 000. */
export function niceTop(max: number): number {
  if (max <= 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(max));
  return unit * [1, 2, 3, 4, 5, 6, 8, 10].find(k => unit * k >= max)!;
}
/** "1,2 mln", "500 ming", "0". */
export const compact = (n: number): string => (n >= 1e6 ? `${String(Math.round(n / 1e5) / 10).replace('.', ',')} mln` : n >= 1000 ? `${num(n / 1000)} ming` : String(n));

export interface Delta { text: string; tone: 'good' | 'bad' | '' }
/** null = nothing to compare with (the whole time, or an empty stretch before). */
export function pctDelta(pct: number | null | undefined): Delta | null { return pct == null ? null : pct === 0 ? { text: 'özgarmagan', tone: '' } : { text: `${Math.abs(pct)}% ${pct > 0 ? 'köp' : 'kam'}`, tone: pct > 0 ? 'good' : 'bad' }; }
/** [lessIsBetter]: cancelled orders and minutes. */
export function countDelta(now: number | null, was: number | null | undefined, unit: string, more: string, less: string, lessIsBetter = false): Delta | null {
  if (now === null || was == null) return null;
  const d = now - was;
  return d === 0 ? { text: 'özgarmagan', tone: '' } : { text: `${num(Math.abs(d))} ${unit} ${d > 0 ? more : less}`, tone: (d > 0) === lessIsBetter ? 'bad' : 'good' };
}
export const shopSide = (r: Report): number => r.cancelReasons.filter(x => x.key.startsWith('RESTAURANT_') || x.key.includes(':RESTAURANT_')).reduce((n, x) => n + x.count, 0);
export const MODE: Record<string, string> = { TAXI: 'Taksi', COURIER: 'DS kuryer', SELF: 'Restoran özi', PICKUP: 'Olib ketiş' };

export function reportCsv(r: Report, p: Period, shop: string): string {
  const s = r.summary;
  return toCsv([
    ['DS Delivery hisoboti'], ['Davr', periodText(p)], ['Restoran', shop], ['Yetkazilgan', s.delivered], ['Bekor', s.cancelled], ['Aylanma, söm', s.revenueSom], ['DS uluşi, söm', s.dsShareSom], ['Karta, söm', s.cardSom], ['Naqd, söm', s.cashSom], ['Örtaça çek, söm', s.avgCheckSom], [],
    ['Restoran', 'Buyurtma', 'Yetkazilgan', 'Bekor', 'Aylanma, söm', 'DS uluşi, söm', 'Tayyorlaş, daq', 'Baho'], ...r.restaurants.map(x => [x.name, x.total, x.delivered, x.cancelled, x.revenueSom, x.dsShareSom, x.avgPrepMinutes, x.avgStars == null ? null : String(x.avgStars).replace('.', ',')]), [],
    ['Kun', 'Buyurtma', 'Yetkazilgan', 'Bekor', 'Aylanma, söm'], ...r.byDay.map(d => [d.date, d.total, d.delivered, d.cancelled, d.revenueSom]), [],
    ['Bekor sababi', 'Soni'], ...r.cancelReasons.map(x => [x.label, x.count]), [],
    ['Taom', 'Restoran', 'Soni', 'Aylanma, söm'], ...r.topDishes.map(d => [d.name, d.restaurantName, d.quantity, d.revenueSom]),
  ]);
}
