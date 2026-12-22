import assert from 'node:assert/strict';
import test from 'node:test';
import { customerSale, nextChangeInSeconds, overrideFor, saleClock, saleHoursSchema, saleState, type SaleFields, type SaleHours } from './sale-hours.js';

const ALL = [1, 2, 3, 4, 5, 6, 7];
const hours = (...ranges: Array<[from: string, to: string, days?: number[]]>): SaleHours => ({ ranges: ranges.map(([from, to, days]) => ({ days: days ?? ALL, from, to })) });
const work = (openTime: string, closeTime: string, closed: number[] = []) => ALL.map(dayOfWeek => ({ dayOfWeek, isOpen: !closed.includes(dayOfWeek), openTime, closeTime }));
/** 2026-12-21 is a Monday; Tashkent is UTC+5 without daylight saving. */
const at = (day: number, time: string) => new Date(`2026-12-${20 + day}T${time}:00+05:00`);
const rest = (workingHours: unknown = null, timezone = 'Asia/Tashkent') => ({ workingHours: workingHours as never, timezone });
const dish = (over: Partial<SaleFields> = {}): SaleFields => ({ isAvailable: true, archivedAt: null, saleHours: null, saleOverride: null, saleOverrideUntil: null, ...over });
const state = (p: SaleFields, now: Date, r = rest()) => saleState(p, saleClock(r, now));

const OSH = hours(['11:00', '24:00']);
const GUMMA = hours(['00:00', '11:00']);

test('a dish without hours is on sale, as before', () => {
  assert.deepEqual(state(dish(), at(1, '03:00')), { onSale: true, reason: null, next: null, changeAt: null, endsAt: null, forced: false, endedToday: false });
});

test('the minute of the change: 10:59 and 11:00', () => {
  assert.equal(state(dish({ saleHours: OSH }), at(1, '10:59')).onSale, false);
  assert.equal(state(dish({ saleHours: OSH }), at(1, '11:00')).onSale, true);
  assert.equal(state(dish({ saleHours: GUMMA }), at(1, '10:59')).onSale, true);
  assert.equal(state(dish({ saleHours: GUMMA }), at(1, '11:00')).onSale, false);
  // the seconds of 10:59 still belong to 10:59
  assert.equal(state(dish({ saleHours: GUMMA }), new Date('2026-12-21T10:59:59.900+05:00')).onSale, true);
});

test('next and changeAt of a dish that starts later', () => {
  const s = state(dish({ saleHours: OSH }), at(1, '09:30'));
  assert.equal(s.reason, 'HOURS');
  assert.deepEqual(s.next, { dayOffset: 0, dayOfWeek: 1, time: '11:00' });
  assert.equal(s.changeAt?.toISOString(), at(1, '11:00').toISOString());
});

test('priority: archived, then off by hand, then the overrides, then the hours', () => {
  const later = at(1, '23:00');
  const on = { saleOverride: 'ON', saleOverrideUntil: later } as const;
  assert.equal(state(dish({ archivedAt: at(1, '01:00'), ...on }), at(1, '12:00')).reason, 'ARCHIVED');
  assert.equal(state(dish({ isAvailable: false, ...on }), at(1, '12:00')).reason, 'OFF');
  assert.equal(state(dish({ saleHours: OSH, saleOverride: 'OFF', saleOverrideUntil: later }), at(1, '12:00')).reason, 'SOLD_OUT');
  const forced = state(dish({ saleHours: OSH, ...on }), at(1, '09:00'));
  assert.equal(forced.onSale, true);
  assert.equal(forced.forced, true);
});

test('an override ends exactly at its time', () => {
  const p = dish({ saleOverride: 'OFF', saleOverrideUntil: at(2, '09:00') });
  assert.equal(state(p, at(2, '08:59')).onSale, false);
  assert.equal(state(p, at(2, '09:00')).onSale, true);
});

test('"Bugun tugadi" comes back when the restaurant opens on its next working day', () => {
  const until = (r: ReturnType<typeof rest>, now: Date) => overrideFor('SOLD_OUT_TODAY', OSH, saleClock(r, now)).saleOverrideUntil?.toISOString();
  assert.equal(until(rest(work('09:00', '22:00')), at(1, '15:00')), at(2, '09:00').toISOString());
  assert.equal(until(rest(work('09:00', '22:00', [2])), at(1, '15:00')), at(3, '09:00').toISOString(), 'Tuesday is closed');
  assert.equal(until(rest(work('09:00', '22:00')), at(1, '07:00')), at(2, '09:00').toISOString(), 'pressed before opening: still today');
  assert.equal(until(rest(work('09:00', '22:00')), at(7, '15:00')), new Date('2026-12-28T09:00:00+05:00').toISOString(), 'Sunday to Monday');
  assert.equal(until(rest(), at(1, '15:00')), at(2, '06:00').toISOString(), 'no working hours saved');
  assert.equal(until(rest(work('09:00', '22:00', ALL)), at(1, '15:00')), at(2, '06:00').toISOString(), 'never open');
});

test('a sold out dish says when it can be bought again, not when the override ends', () => {
  const r = rest(work('09:00', '22:00'));
  const over = overrideFor('SOLD_OUT_TODAY', OSH, saleClock(r, at(1, '15:00')));
  assert.deepEqual(state(dish({ saleHours: OSH, ...over }), at(1, '15:00'), r).next, { dayOffset: 1, dayOfWeek: 2, time: '11:00' });
  assert.deepEqual(state(dish(over), at(1, '15:00'), r).next, { dayOffset: 1, dayOfWeek: 2, time: '09:00' });
});

test('"Hozir yoqish": until the next range of today, else until midnight; nothing to override inside the hours', () => {
  const run = (h: SaleHours | null, now: Date) => overrideFor('ON_NOW', h, saleClock(rest(), now));
  assert.deepEqual(run(OSH, at(1, '10:40')), { saleOverride: 'ON', saleOverrideUntil: at(1, '11:00') });
  assert.deepEqual(run(GUMMA, at(1, '11:30')), { saleOverride: 'ON', saleOverrideUntil: at(2, '00:00') });
  assert.deepEqual(run(OSH, at(1, '12:00')), { saleOverride: null, saleOverrideUntil: null });
  assert.deepEqual(run(null, at(1, '12:00')), { saleOverride: null, saleOverrideUntil: null });
  assert.deepEqual(overrideFor('CLEAR', OSH, saleClock(rest(), at(1, '10:40'))), { saleOverride: null, saleOverrideUntil: null });
});

test('two ranges in one day', () => {
  const h = hours(['09:00', '11:00'], ['17:00', '20:00']);
  assert.equal(state(dish({ saleHours: h }), at(1, '10:00')).endsAt, '11:00');
  const gap = state(dish({ saleHours: h }), at(1, '12:00'));
  assert.deepEqual(gap.next, { dayOffset: 0, dayOfWeek: 1, time: '17:00' });
  assert.equal(customerSale(gap, at(1, '12:00')).saleNote, 'LATER', 'it comes back today, so it is not "Tugab qoldi"');
  assert.deepEqual(state(dish({ saleHours: h }), at(1, '20:00')).next, { dayOffset: 1, dayOfWeek: 2, time: '09:00' });
});

test('touching and overlapping ranges are one sale', () => {
  const s = state(dish({ saleHours: hours(['09:00', '12:00'], ['11:00', '14:00'], ['14:00', '15:00']) }), at(1, '10:00'));
  assert.equal(s.endsAt, '15:00');
});

test('weekdays', () => {
  const friday = hours(['11:00', '15:00', [5]]);
  assert.equal(state(dish({ saleHours: friday }), at(5, '12:00')).onSale, true);
  const thursday = state(dish({ saleHours: friday }), at(4, '12:00'));
  assert.deepEqual(thursday.next, { dayOffset: 1, dayOfWeek: 5, time: '11:00' });
  assert.equal(customerSale(thursday, at(4, '12:00')).saleNote, 'LATER');
  assert.deepEqual(state(dish({ saleHours: friday }), at(5, '15:00')).next, { dayOffset: 7, dayOfWeek: 5, time: '11:00' });
});

test('a range past midnight belongs to the day it starts on, also from Sunday to Monday', () => {
  const night = hours(['22:00', '02:00', [7]]);
  assert.equal(state(dish({ saleHours: night }), at(7, '23:00')).onSale, true);
  assert.equal(state(dish({ saleHours: night }), at(8, '01:59')).onSale, true);
  assert.equal(state(dish({ saleHours: night }), at(8, '02:00')).onSale, false);
  assert.equal(state(dish({ saleHours: night }), at(7, '01:00')).onSale, false);
  assert.equal(state(dish({ saleHours: night }), at(7, '23:00')).endsAt, null, 'it does not end today');
});

test('all day, every day never changes by itself', () => {
  const s = state(dish({ saleHours: hours(['00:00', '24:00']) }), at(1, '12:00'));
  assert.equal(s.onSale, true);
  assert.equal(s.changeAt, null);
});

test('next respects the opening hours: not "00:00 dan" but when the restaurant opens', () => {
  const r = rest(work('09:00', '22:00'));
  assert.deepEqual(state(dish({ saleHours: GUMMA }), at(1, '12:00'), r).next, { dayOffset: 1, dayOfWeek: 2, time: '09:00' });
  assert.equal(state(dish({ saleHours: hours(['23:00', '24:00']) }), at(1, '12:00'), r).next, null, 'the restaurant is never open at that time');
});

test('another time zone', () => {
  // 11:00 in Moscow = 13:00 in Tashkent
  assert.equal(state(dish({ saleHours: OSH }), at(1, '12:59'), rest(null, 'Europe/Moscow')).onSale, false);
  assert.equal(state(dish({ saleHours: OSH }), at(1, '13:00'), rest(null, 'Europe/Moscow')).onSale, true);
});

test('an unreadable schedule does not hide the dish', () => {
  assert.equal(state(dish({ saleHours: { ranges: 'x' } as never }), at(1, '03:00')).onSale, true);
});

test('what the customer reads', () => {
  const note = (p: SaleFields, now: Date) => customerSale(state(p, now, rest(work('08:00', '22:00'))), now);
  assert.deepEqual(note(dish({ saleHours: OSH }), at(1, '09:00')), { saleNote: 'LATER', saleNext: { dayOffset: 0, dayOfWeek: 1, time: '11:00' }, saleEndsAt: null });
  assert.equal(note(dish({ saleHours: GUMMA }), at(1, '11:00')).saleNote, 'SOLD_OUT');
  assert.equal(note(dish({ saleOverride: 'OFF', saleOverrideUntil: at(2, '08:00') }), at(1, '12:00')).saleNote, 'SOLD_OUT');
  assert.equal(note(dish({ isAvailable: false }), at(1, '12:00')).saleNote, 'OFF');
  assert.equal(note(dish({ saleHours: GUMMA }), at(1, '09:59')).saleEndsAt, null);
  assert.equal(note(dish({ saleHours: GUMMA }), at(1, '10:00')).saleEndsAt, '11:00');
});

test('the menu refreshes at the first visible change', () => {
  const now = at(1, '09:00');
  const states = [dish(), dish({ saleHours: GUMMA }), dish({ saleHours: OSH })].map(p => state(p, now));
  assert.equal(nextChangeInSeconds(states, now), 3600, 'gumma enters its last hour at 10:00');
  assert.equal(nextChangeInSeconds([state(dish({ saleHours: OSH }), now)], now), 7200);
  assert.equal(nextChangeInSeconds([state(dish(), now)], now), null);
});

test('input rules', () => {
  const ok = (v: unknown) => saleHoursSchema.safeParse(v).success;
  assert.equal(ok(OSH), true);
  assert.equal(ok(hours(['22:00', '02:00'])), true);
  assert.equal(ok(hours(['11:00', '11:00'])), false);
  assert.equal(ok(hours(['24:00', '11:00'])), false);
  assert.equal(ok(hours(['9:00', '11:00'])), false);
  assert.equal(ok(hours(['09:00', '11:00', []])), false);
  assert.equal(ok(hours(['09:00', '11:00', [1, 1]])), false);
  assert.equal(ok(hours(['09:00', '11:00', [8]])), false);
  assert.equal(ok({ ranges: [] }), false);
  assert.equal(ok({ ranges: Array.from({ length: 9 }, () => OSH.ranges[0]) }), false);
  assert.equal(ok({ ...OSH, restaurantId: 'x' }), false);
});
