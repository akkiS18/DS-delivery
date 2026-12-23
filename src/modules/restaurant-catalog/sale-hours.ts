import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { daySlot, localTime } from '../restaurant-operations/hours.js';
import { workingHoursSchema } from '../restaurant-operations/service.js';

/**
 * "Is this dish on sale right now?" - the one rule every screen and the checkout use (docs/PLAN_DISH_SCHEDULE.md, owner 2026-12-20).
 *
 * Nothing switches dishes at a given minute: there is no job that could be missed. The answer is computed for each request from the dish's weekly sale
 * hours and a temporary decision of the staff. First match wins:
 *   1. archived                         -> not on sale
 *   2. isAvailable = false              -> OFF: until the staff switch it on ("Men yoqmaguncha")
 *   3. override OFF, not expired        -> SOLD_OUT ("Bugun tugadi"): comes back by itself on the next working day
 *   4. override ON, not expired         -> on sale, also outside its hours ("Hozir yoqish")
 *   5. sale hours, now outside of them  -> HOURS
 *   6. anything else                    -> on sale
 * Times are the restaurant's own time zone. The restaurant's opening hours and pause are checked separately (openState); here they only shape `next`.
 */
const DAY = 1440;
const WEEK = 7 * DAY;
/** "Bugun tugadi" at a restaurant without saved working hours ends at this time of the next day (not at midnight, when nobody is in the kitchen). */
const NO_HOURS_RETURN_MINUTE = 6 * 60;
const FROM = /^([01]\d|2[0-3]):[0-5]\d$/;
const TO = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

export const saleHoursSchema = z.object({
  ranges: z.array(z.object({
    /** 1 = Monday ... 7 = Sunday, the day the range STARTS on. */
    days: z.array(z.number().int().min(1).max(7)).min(1).max(7).refine(d => new Set(d).size === d.length, { message: 'days' }),
    /** Included. */
    from: z.string().regex(FROM),
    /** Not included ("11:00" = sold at 10:59, not at 11:00). Earlier than `from` = the range runs past midnight. */
    to: z.string().regex(TO),
  }).strict().refine(r => r.from !== r.to, { message: 'from = to' })).min(1).max(8),
}).strict();
export type SaleHours = z.infer<typeof saleHoursSchema>;
export type SaleAction = 'SOLD_OUT_TODAY' | 'ON_NOW' | 'CLEAR';
export type SaleNext = { dayOffset: number; dayOfWeek: number; time: string };

export type SaleState =
  | { onSale: true; reason: null; next: null; changeAt: Date | null; /** Today's end of its sale hours, "HH:MM"; null when nothing ends it. */ endsAt: string | null; forced: boolean; endedToday: false }
  | { onSale: false; reason: 'ARCHIVED' | 'OFF' | 'SOLD_OUT' | 'HOURS'; next: SaleNext | null; changeAt: Date | null; endsAt: null; forced: false; /** It was sold earlier today and its hours are over. */ endedToday: boolean };

export interface SaleFields {
  isAvailable: boolean;
  archivedAt?: Date | null;
  saleHours?: Prisma.JsonValue | null;
  saleOverride?: string | null;
  saleOverrideUntil?: Date | null;
}
/** What a query must select for saleState(). */
export const SALE_SELECT = { isAvailable: true, archivedAt: true, saleHours: true, saleOverride: true, saleOverrideUntil: true } as const;

const minutesOf = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const timeOf = (minute: number): string => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** Half-open [start, end) on the week's minute line (0 = Monday 00:00); end may pass the end of the week. */
type Slot = [start: number, end: number];
const inSlots = (slots: Slot[], t: number): boolean => {
  const m = ((t % WEEK) + WEEK) % WEEK;
  return slots.some(([s, e]) => (s <= m && m < e) || (s <= m + WEEK && m + WEEK < e));
};

/** The restaurant's clock at one moment; build it once per restaurant and request. */
export interface SaleClock {
  now: Date;
  /** Minutes since Monday 00:00 in the restaurant's time zone. */
  minute: number;
  /** Opening slots; null = no (readable) working hours, i.e. always open. */
  open: Slot[] | null;
}

export function saleClock(restaurant: { workingHours: Prisma.JsonValue | null; timezone: string }, now = new Date()): SaleClock {
  const { dayOfWeek, minutes } = localTime(now, restaurant.timezone);
  const parsed = restaurant.workingHours == null ? null : workingHoursSchema.safeParse({ days: restaurant.workingHours });
  const open = parsed?.success
    ? parsed.data.days.filter(d => d.isOpen).map((d): Slot => { const [start, end] = daySlot(d); return [(d.dayOfWeek - 1) * DAY + start, (d.dayOfWeek - 1) * DAY + end]; })
    : null;
  return { now, minute: (dayOfWeek - 1) * DAY + minutes, open };
}

/** A schedule nobody can read never hides a dish: it counts as "no restriction". The API only ever writes valid ones. */
export function readSaleHours(value: Prisma.JsonValue | null | undefined): SaleHours | null {
  if (value === null || value === undefined) return null;
  const parsed = saleHoursSchema.safeParse(value);
  if (!parsed.success) { console.warn('[SALE HOURS] unreadable value ignored'); return null; }
  return parsed.data;
}

const slotsOf = (hours: SaleHours): Slot[] => hours.ranges.flatMap(r => r.days.map((d): Slot => {
  const start = (d - 1) * DAY + minutesOf(r.from);
  const length = minutesOf(r.to) - minutesOf(r.from);
  return [start, start + (length > 0 ? length : length + DAY)];
}));

/** The moment `delta` whole minutes after the current one. */
const dateAt = (clock: SaleClock, delta: number): Date => new Date(Math.floor(clock.now.getTime() / 60_000) * 60_000 + delta * 60_000);
const nextAt = (clock: SaleClock, delta: number): SaleNext => {
  const t = (clock.minute % DAY) + delta;
  return { dayOffset: Math.floor(t / DAY), dayOfWeek: (Math.floor((clock.minute + delta) / DAY) % 7) + 1, time: timeOf(t % DAY) };
};

/** Minutes from now to the first moment, not earlier than `from`, that satisfies `test`. Only the given slot edges can be such a moment. Null = never within a week. */
function firstMoment(clock: SaleClock, from: number, edges: number[], test: (t: number) => boolean): number | null {
  const candidates = [from, ...edges.map(e => from + ((((e - clock.minute - from) % WEEK) + WEEK) % WEEK))].sort((a, b) => a - b);
  return candidates.find(d => test(clock.minute + d)) ?? null;
}

/** When the customer can next buy it: inside its hours AND while the restaurant is open. */
function nextSale(clock: SaleClock, slots: Slot[] | null, from: number): SaleNext | null {
  const edges = [...(slots ?? []).map(s => s[0]), ...(clock.open ?? []).map(s => s[0])];
  const delta = firstMoment(clock, from, edges, t => (!slots || inSlots(slots, t)) && (!clock.open || inSlots(clock.open, t)));
  return delta === null ? null : nextAt(clock, delta);
}

export function saleState(p: SaleFields, clock: SaleClock): SaleState {
  const off = (reason: 'ARCHIVED' | 'OFF' | 'SOLD_OUT' | 'HOURS', next: SaleNext | null = null, changeAt: Date | null = null, endedToday = false): SaleState =>
    ({ onSale: false, reason, next, changeAt, endsAt: null, forced: false, endedToday });
  if (p.archivedAt) return off('ARCHIVED');
  if (!p.isAvailable) return off('OFF');
  const until = p.saleOverride && p.saleOverrideUntil && p.saleOverrideUntil > clock.now ? p.saleOverrideUntil : null;
  const hours = readSaleHours(p.saleHours);
  if (!until && !hours) return { onSale: true, reason: null, next: null, changeAt: null, endsAt: null, forced: false, endedToday: false };
  const slots = hours ? slotsOf(hours) : null;
  if (until && p.saleOverride === 'OFF') {
    const from = Math.ceil((until.getTime() - dateAt(clock, 0).getTime()) / 60_000);
    return off('SOLD_OUT', nextSale(clock, slots, from), until);
  }
  if (until && p.saleOverride === 'ON') return { onSale: true, reason: null, next: null, changeAt: until, endsAt: null, forced: true, endedToday: false };
  if (!slots) return { onSale: true, reason: null, next: null, changeAt: null, endsAt: null, forced: false, endedToday: false };
  if (inSlots(slots, clock.minute)) {
    const end = firstMoment(clock, 1, slots.map(s => s[1]), t => !inSlots(slots, t));
    const today = end !== null && (clock.minute % DAY) + end <= DAY;
    return { onSale: true, reason: null, next: null, changeAt: end === null ? null : dateAt(clock, end), endsAt: today ? timeOf((clock.minute % DAY) + end) : null, forced: false, endedToday: false };
  }
  const start = firstMoment(clock, 1, slots.map(s => s[0]), t => inSlots(slots, t));
  const midnight = clock.minute - (clock.minute % DAY);
  const endedToday = slots.some(([s]) => s >= midnight && s < clock.minute);
  return off('HOURS', nextSale(clock, slots, 1), start === null ? null : dateAt(clock, start), endedToday);
}

/** "Bugun tugadi" lasts until the restaurant opens on its next working day; pressed after midnight in a night shift, that is this morning. */
export function soldOutUntil(clock: SaleClock): Date {
  const toMidnight = DAY - (clock.minute % DAY);
  const midnight = clock.minute - (clock.minute % DAY);
  const night = !!clock.open?.some(([s, e]) => [0, WEEK].some(w => s < midnight + w && clock.minute + w < e));
  const delta = clock.open?.length ? firstMoment(clock, night ? 1 : toMidnight, clock.open.map(s => s[0]), t => clock.open!.some(s => s[0] === t % WEEK)) : null;
  return dateAt(clock, delta ?? toMidnight + NO_HOURS_RETURN_MINUTE);
}

/** "Hozir yoqish" lasts until the dish's next sale range of today starts (the schedule takes over), else until the end of the day. */
export function onNowUntil(saleHours: SaleHours, clock: SaleClock): Date {
  const toMidnight = DAY - (clock.minute % DAY);
  const starts = slotsOf(saleHours).map(([s]) => s - clock.minute).filter(d => d > 0 && d < toMidnight);
  return dateAt(clock, Math.min(toMidnight, ...starts));
}

/** The override columns an action writes. */
export function overrideFor(action: SaleAction, saleHours: SaleHours | null, clock: SaleClock): { saleOverride: string | null; saleOverrideUntil: Date | null } {
  if (action === 'SOLD_OUT_TODAY') return { saleOverride: 'OFF', saleOverrideUntil: soldOutUntil(clock) };
  if (action === 'ON_NOW' && saleHours && !inSlots(slotsOf(saleHours), clock.minute)) return { saleOverride: 'ON', saleOverrideUntil: onNowUntil(saleHours, clock) };
  return { saleOverride: null, saleOverrideUntil: null };
}

// ---- what the customer is told (owner answers 3 and 5) ----
export interface CustomerSale {
  /** LATER: grey with "11:00 dan" (see saleNext). SOLD_OUT: grey with "Tugab qoldi". OFF: "Mavjud emas". null = can be ordered. */
  saleNote: 'LATER' | 'SOLD_OUT' | 'OFF' | null;
  saleNext: SaleNext | null;
  /** "11:00 gacha": only in the last hour. */
  saleEndsAt: string | null;
}
export const ENDS_SOON_MS = 3600_000;

export function customerSale(s: SaleState, now: Date): CustomerSale {
  if (s.onSale) return { saleNote: null, saleNext: null, saleEndsAt: s.endsAt && s.changeAt && s.changeAt.getTime() - now.getTime() <= ENDS_SOON_MS ? s.endsAt : null };
  if (s.reason === 'OFF' || s.reason === 'ARCHIVED') return { saleNote: 'OFF', saleNext: null, saleEndsAt: null };
  if (s.reason === 'SOLD_OUT') return { saleNote: 'SOLD_OUT', saleNext: s.next, saleEndsAt: null };
  return { saleNote: s.next?.dayOffset !== 0 && s.endedToday ? 'SOLD_OUT' : 'LATER', saleNext: s.next, saleEndsAt: null };
}

/**
 * Seconds until something on this list looks different (a dish starts, ends, or enters its last hour); null = nothing will change by itself.
 * A duration and not a time: a phone with a wrong clock still refreshes at the right moment.
 */
export function nextChangeInSeconds(states: SaleState[], now: Date): number | null {
  let first: number | null = null;
  for (const s of states) {
    if (!s.changeAt) continue;
    const change = s.changeAt.getTime() - now.getTime();
    const soon = s.onSale && s.endsAt ? change - ENDS_SOON_MS : 0;
    const ms = soon > 0 ? soon : change;
    if (ms > 0 && (first === null || ms < first)) first = ms;
  }
  return first === null ? null : Math.ceil(first / 1000);
}
