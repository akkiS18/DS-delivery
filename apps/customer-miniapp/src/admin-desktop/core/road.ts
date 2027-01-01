import { clock, figure, ms, short, som, stamp, waitClock } from './format';
import type { Order } from './types';

/** How far an order is and what is written under the arc: the same rules as OrderRoadModel.kt on the phone. Pure. */
export type Mark = 'bell' | 'card' | 'pot' | 'bag' | 'car' | 'walk' | 'check' | 'x';
export type Look = 'RUNNING' | 'URGENT' | 'DELIVERED' | 'CLOSED';
export interface Road { at: number; mark: Mark; look: Look; figure: string; unit: string; title: string; note: string }

/** Not real distances: every step has its own place on the arc, always the same one. */
const placeOf = (key: string | undefined): number => (key === 'ACCEPTED' ? 0.33 : key === 'READY' ? 0.52 : key === 'ON_WAY' ? 0.7 : 0.17);

const between = (from: string | null | undefined, to: number | null): number | null => {
  const a = ms(from);
  if (a === null || to === null) return null;
  const s = Math.floor((to - a) / 1000);
  return s >= 0 ? s : null;
};

const URGENT: Record<string, [Mark, string, string]> = {
  TAXI_NEEDS_HELP: ['car', 'Taksi muammoli', 'Taksini tekşiriş kerak'],
  READY_NO_TAXI: ['car', 'Taksi kutilmoqda', 'Taksini tekşiriş kerak'],
  PICKUP_WAITING: ['bag', 'Mijoz olib ketmadi', 'Mijozga qönğiroq qiliş vaqti keldi'],
  NOT_DELIVERED: ['car', 'Yetkazildimi?', 'Yetkazilgani hali tasdiqlanmagan'],
  SHORTAGE_NO_ANSWER: ['bell', 'Mijoz javob bermadi', 'Taom tugagan, mijozga qönğiroq qiling'],
  PAYMENT_UNVERIFIED: ['card', 'Pul tasdiqlanmagan', 'Restoranga qönğiroq qiliş vaqti keldi'],
};
export const OFFLINE = 'RESTAURANT_OFFLINE';

export function roadOf(o: Order, urgentKind: string | null, urgentAgeSec: number | null, now: number): Road | null {
  const track = o.track;
  if (!track.length) return null;
  const at = (key: string): string | null => track.find(t => t.key === key)?.at ?? null;

  if (o.stage === 'DELIVERED') {
    const [f, u] = figure(between(o.createdAt, ms(at('DONE') ?? o.delivery.deliveredAt)));
    const cook = between(at('ACCEPTED'), ms(at('READY')));
    const way = between(at('ON_WAY'), ms(at('DONE')));
    const note = [cook === null ? '' : `tayyorlaş ${short(cook)}`, way === null ? '' : `yölda ${short(way)}`].filter(Boolean).join(', ');
    return { at: 1, mark: 'check', look: 'DELIVERED', figure: f, unit: u, title: track.at(-1)!.label, note: note.charAt(0).toUpperCase() + note.slice(1) };
  }
  if (o.stage === 'CANCELLED') {
    const last = track.at(-1)!;
    const [f, u] = figure(between(o.createdAt, ms(last.at)));
    const title = last.label === 'Rad etildi' ? 'Restoran rad etdi' : last.label === 'Bekor' ? 'Bekor qilindi' : last.label;
    return { at: placeOf(track.filter(t => t.state === 'DONE').at(-1)?.key), mark: 'x', look: 'CLOSED', figure: f, unit: u, title, note: o.closeReason ?? '' };
  }

  const i = Math.max(0, track.findIndex(t => t.state === 'CURRENT'));
  const step = track[i]!;
  const place = placeOf(step.key);
  if (urgentKind && urgentKind !== OFFLINE) {
    const [mark, title, note] = URGENT[urgentKind] ?? ['bell', 'Javob kutilmoqda', 'Restoranga qönğiroq qiliş vaqti keldi'];
    // A DS courier's order has no taxi to look at.
    const courier = urgentKind === 'READY_NO_TAXI' && o.delivery.mode === 'COURIER';
    const s = urgentAgeSec === null ? null : Math.max(0, urgentAgeSec);
    const [f, u] = s !== null && s < 3600 ? [waitClock(s), ''] : figure(s);
    return { at: place, mark: courier ? 'bag' : mark, look: 'URGENT', figure: f, unit: u, title: courier ? 'Kuryer kutilmoqda' : title, note: courier ? 'Hali heç bir kuryer olmadi' : note };
  }

  const [f, u] = figure(between(step.at, now));
  const running = (mark: Mark, title: string, note: string): Road => ({ at: place, mark, look: 'RUNNING', figure: f, unit: u, title, note });
  const cook = between(at('ACCEPTED'), ms(at('READY')));
  const cooked = cook === null ? '' : `Tayyorlaş ${short(cook)}`;
  const mode = o.delivery.mode;
  if (step.key === 'ACCEPTED') {
    // A card order also waits for the money, so its minutes say nothing about the restaurant.
    const s = o.paymentMethod === 'CASH' ? between(o.createdAt, ms(step.at)) : null;
    const quick = s === null ? null : Math.floor(s / 60);
    return running('pot', 'Tayyorlanmoqda', quick === null ? (step.at ? `Qabul qilindi: ${clock(step.at)}` : '') : quick === 0 ? 'Restoran darrov qabul qildi' : `Restoran ${quick} daqiqada qabul qildi`);
  }
  if (step.key === 'READY') {
    if (mode === 'PICKUP') return running('bag', 'Mijoz kutilmoqda', cooked);
    if (mode === 'SELF') return running('walk', 'Restoran yetkazadi', cooked);
    return running('bag', mode === 'COURIER' ? 'Kuryer kutilmoqda' : 'Taksi kutilmoqda', cooked);
  }
  if (step.key === 'ON_WAY') {
    const age = between(o.createdAt, now);
    return running(mode === 'COURIER' ? 'bag' : 'car', mode === 'COURIER' ? 'Kuryer yölda' : 'Taksi yölda', age === null ? '' : `Buyurtma tuşganiga ${short(age)} böldi`);
  }
  return track[i + 1]?.key === 'PAID' ? running('card', 'Tölov kutilmoqda', 'Pul hali tasdiqlanmagan') : running('bell', 'Javob kutilmoqda', 'Restoran hali qabul qilmadi');
}

/** The arc of the panel (340 x 113): from the restaurant (18, 76) over (170, -34) to the customer (322, 76). */
export function arcTo(t: number): { path: string; x: number; y: number } {
  const mix = (a: number, b: number): number => a + (b - a) * t;
  const cx = mix(18, 170), cy = mix(76, -34), x = mix(cx, mix(170, 322)), y = mix(cy, mix(-34, 76));
  return { path: `M18 76Q${cx} ${cy} ${x} ${y}`, x, y };
}

export function shortageText(o: Order): { text: string; warn: boolean } | null {
  const s = o.shortage;
  if (!s) return null;
  const gone = `Tugagan: ${s.missing.map(m => m.name).join(', ')}.`;
  if (s.state === 'ASKED') return { text: `${gone} Mijoz javobi kutilmoqda${s.answerBy ? `, muddati ${clock(s.answerBy)}` : ''}`, warn: true };
  if (s.state === 'PAYING') return { text: `${gone} Mijoz boşqa taom tanladi, farqi ${som(s.extraSom > 0 ? s.extraSom : (s.newTotalSom ?? o.totalSom) - o.totalSom)}ni tölayapti`, warn: true };
  if (s.state === 'CANCELLED') return { text: `${gone} Mijoz buyurtmani bekor qildi`, warn: false };
  const plus = s.added.length ? ` Qöşildi: ${s.added.map(a => `${a.quantity}× ${a.name}`).join(', ')}.` : '';
  return { text: gone + plus + (s.refundSom > 0 ? ` Mijozga ${som(s.refundSom)} qaytariladi` : s.extraSom > 0 ? ` Mijoz ${som(s.extraSom)} qöşib töladi` : ' Buyurtma yangilandi'), warn: false };
}

/** Second line of a finished order: when, and who handed it over or why it was closed. */
export function finishedLine(o: Order): string {
  if (o.stage === 'CANCELLED') return `${stamp(o.track.at(-1)?.at ?? o.createdAt)}, ${o.closeReason ?? 'Bekor qilindi'}`;
  const d = o.delivery;
  const who = d.confirmedBy === 'TAXI' ? d.taxiCompany ?? 'Taksi' : d.confirmedBy === 'COURIER' ? d.courierName ?? 'DS kuryer'
    : d.confirmedBy === 'RESTAURANT' ? (d.mode === 'PICKUP' ? 'mijoz olib ketdi' : 'restoran özi') : modeText(d.mode);
  return `${stamp(d.deliveredAt ?? o.createdAt)}, ${who}`;
}
export const modeText = (mode: string): string => ({ PICKUP: 'Mijoz özi oladi', SELF: 'Restoran yetkazadi', COURIER: 'DS kuryer', TAXI: 'Taksi' }[mode] ?? mode);
export const payText = (method: string | null): string => ({ CARD: 'Karta', CASH: 'Naqd', CARD_MANUAL: 'Restoran kartasi' }[method ?? ''] ?? 'Tölov tanlanmagan');
