import { clock, dayKey, phoneShort, tookMin } from './format';
import { toCsv } from './csv';
import { modeText } from './road';
import type { Order } from './types';

export interface HistoryFilter { from: string; to: string; restaurantId: string; stage: string; delivery: string; payment: string }
export const historyPath = (f: HistoryFilter, offset: number, limit = 50): string =>
  `/orders?${new URLSearchParams({ period: 'ALL', from: f.from, to: f.to, stage: f.stage, payment: f.payment, delivery: f.delivery, ...(f.restaurantId ? { restaurantId: f.restaurantId } : {}), limit: String(limit), offset: String(offset) })}`;

export const payName = (m: string | null): string => (m === 'CASH' ? 'Naqd' : m ? 'Karta' : '');
export const wayName = (o: Order): string => (o.delivery.courierName ? `Kuryer ${o.delivery.courierName}` : modeText(o.delivery.mode));
export const stageName = (o: Order): string => (o.stage === 'DELIVERED' ? 'Yetkazildi' : o.stage === 'IN_PROGRESS' ? 'Jarayonda' : 'Bekor');

const mean = (list: number[]): number | null => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
/** Averages of the rows on the screen: minutes to the door, stars. */
export const averages = (rows: Order[]): { minutes: number | null; stars: number | null } => ({
  minutes: mean(rows.flatMap(o => tookMin(o.createdAt, o.delivery.deliveredAt) ?? [])), stars: mean(rows.flatMap(o => o.rating ?? [])),
});

export const historyCsv = (rows: Order[]): string => toCsv([
  ['Sana', 'Vaqt', 'Kod', 'Restoran', 'Mijoz', 'Telefon', 'Manzil', 'Yetkaziş', 'Tölov', 'Davomi, daqiqa', 'Holat', 'Sabab', 'Baho', 'Summa, söm'],
  ...rows.map(o => [dayKey(Date.parse(o.createdAt)), clock(o.createdAt), o.code, o.restaurantName, o.customer.name, o.customer.phone && phoneShort(o.customer.phone), o.delivery.address, wayName(o), payName(o.paymentMethod),
    tookMin(o.createdAt, o.delivery.deliveredAt), stageName(o), o.closeReason, o.rating, o.totalSom]),
]);
