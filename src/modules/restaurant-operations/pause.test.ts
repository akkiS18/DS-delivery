import assert from 'node:assert/strict';
import test from 'node:test';
import { closedUntil, nextMorning, pauseOpensNext } from './pause.js';
import { openState } from './hours.js';
import { overrideFor, saleClock } from '../restaurant-catalog/sale-hours.js';
import { DEFAULT_WORKING_DAYS } from './service.js';

const tz = 'Asia/Tashkent'; // UTC+5, no DST
const at = (s: string) => new Date(`${s}:00+05:00`);
const row = { timezone: tz, workingHours: DEFAULT_WORKING_DAYS as never }; // Mon-Fri 09:00, Sat-Sun 10:00

test('"ertagacha" ends at the next working day opening', () => {
  assert.deepEqual(nextMorning(row, at('2026-12-22T14:38')), at('2026-12-23T09:00')); // Tuesday
  assert.deepEqual(nextMorning(row, at('2026-12-25T20:00')), at('2026-12-26T10:00')); // Friday -> Saturday
  assert.deepEqual(nextMorning(row, at('2026-12-22T07:00')), at('2026-12-23T09:00')); // before opening: still tomorrow
  assert.deepEqual(nextMorning(row, at('2026-12-23T00:30')), at('2026-12-23T09:00')); // after midnight: this morning
  const closedWed = { ...row, workingHours: DEFAULT_WORKING_DAYS.map(d => ({ ...d, isOpen: d.dayOfWeek !== 3 })) as never };
  assert.deepEqual(nextMorning(closedWed, at('2026-12-22T14:00')), at('2026-12-24T09:00'));
  assert.deepEqual(nextMorning({ timezone: tz, workingHours: null }, at('2026-12-22T14:00')), at('2026-12-23T09:00'));
  assert.equal(nextMorning({ ...row, workingHours: DEFAULT_WORKING_DAYS.map(d => ({ ...d, isOpen: false })) as never }, at('2026-12-22T14:00')), null);
});

test('the administrator closes a restaurant for some days: it opens on the chosen day at its own opening time', () => {
  const now = at('2026-12-31T15:00'); // Thursday
  assert.deepEqual(closedUntil(row, '2027-01-01', now), at('2027-01-01T09:00'));
  assert.deepEqual(closedUntil(row, '2027-01-03', now), at('2027-01-03T10:00')); // Sunday opens at 10:00
  const sundayOff = { ...row, workingHours: DEFAULT_WORKING_DAYS.map(d => ({ ...d, isOpen: d.dayOfWeek !== 7 })) as never };
  assert.deepEqual(closedUntil(sundayOff, '2027-01-03', now), at('2027-01-04T09:00')); // a day off: the next working day
  assert.deepEqual(closedUntil({ timezone: tz, workingHours: null }, '2027-01-03', now), at('2027-01-03T09:00'));
  assert.equal(closedUntil({ ...row, workingHours: DEFAULT_WORKING_DAYS.map(d => ({ ...d, isOpen: false })) as never }, '2027-01-03', now), null);
  // after midnight "today" is still a usable day, until it has opened
  assert.deepEqual(closedUntil(row, '2027-01-01', at('2027-01-01T01:00')), at('2027-01-01T09:00'));
  assert.equal(closedUntil(row, '2027-01-01', at('2027-01-01T09:00')), undefined);
  assert.deepEqual(closedUntil(row, '2027-03-01', now), at('2027-03-01T09:00')); // 60 days
  for (const bad of ['2026-12-30', '2027-03-02', '2027-02-31', 'nope']) assert.equal(closedUntil(row, bad, now), undefined, bad);
  // what customers read then: Sunday 10:00, three days ahead; eight days ahead stays eight, not "tomorrow"
  const next = (day: string) => pauseOpensNext({ ...row, isPaused: true, pausedUntil: closedUntil(row, day, now)! }, now);
  assert.deepEqual(next('2027-01-03'), { dayOffset: 3, dayOfWeek: 7, time: '10:00' });
  assert.deepEqual(next('2027-01-08'), { dayOffset: 8, dayOfWeek: 5, time: '09:00' });
});

test('customers see when orders open again', () => {
  const p = (until: string | null, now = '2026-12-22T14:38') => pauseOpensNext({ ...row, isPaused: true, pausedUntil: until ? at(until) : null }, at(now));
  assert.deepEqual(p('2026-12-22T15:38'), { dayOffset: 0, dayOfWeek: 2, time: '15:38' });
  assert.deepEqual(p('2026-12-23T09:00'), { dayOffset: 1, dayOfWeek: 3, time: '09:00' });
  assert.deepEqual(p('2026-12-22T22:30', '2026-12-22T21:30'), { dayOffset: 1, dayOfWeek: 3, time: '09:00' }); // the pause ends after closing time
  assert.deepEqual(p('2026-12-23T00:20', '2026-12-22T23:50'), { dayOffset: 1, dayOfWeek: 3, time: '09:00' });
  assert.equal(p(null), null);
  assert.equal(pauseOpensNext({ ...row, isPaused: false, pausedUntil: null }, at('2026-12-22T14:00')), null);
});

test('a day that closes after midnight (10:30-02:30) stays open through the night', () => {
  const hours = (closed: number[] = []) => ({ timezone: tz, workingHours: DEFAULT_WORKING_DAYS.map(d => ({ ...d, isOpen: !closed.includes(d.dayOfWeek), openTime: '10:30', closeTime: '02:30' })) as never });
  const n = hours();
  const open = { open: true, closesAt: '02:30' };
  assert.deepEqual(openState(n, at('2026-12-22T10:30')), open);
  assert.deepEqual(openState(n, at('2026-12-22T23:59')), open);
  assert.deepEqual(openState(n, at('2026-12-23T00:00')), open);
  assert.deepEqual(openState(n, at('2026-12-23T02:29')), open);
  assert.deepEqual(openState(n, at('2026-12-23T02:30')), { open: false, reason: 'HOURS', opensNext: { dayOffset: 0, dayOfWeek: 3, time: '10:30' } });
  assert.equal(openState(n, at('2026-12-28T01:00')).open, true); // Sunday's shift on Monday morning
  assert.equal(openState(hours([1]), at('2026-12-28T01:00')).open, true); // even when Monday itself is closed
  assert.equal(openState(hours([7]), at('2026-12-28T01:00')).open, false); // Sunday was closed
  // "ertagacha" ends at the next opening, not at midnight in the middle of the shift
  assert.deepEqual(nextMorning(n, at('2026-12-22T22:00')), at('2026-12-23T10:30'));
  assert.deepEqual(nextMorning(n, at('2026-12-23T01:00')), at('2026-12-23T10:30'));
  assert.deepEqual(pauseOpensNext({ ...n, isPaused: true, pausedUntil: at('2026-12-23T00:20') }, at('2026-12-22T23:50')), { dayOffset: 1, dayOfWeek: 3, time: '00:20' });
  // "Bugun tugadi" too
  const back = (when: string) => overrideFor('SOLD_OUT_TODAY', null, saleClock(n, at(when))).saleOverrideUntil;
  assert.deepEqual(back('2026-12-22T22:00'), at('2026-12-23T10:30'));
  assert.deepEqual(back('2026-12-23T01:00'), at('2026-12-23T10:30'));
  assert.deepEqual(back('2026-12-28T01:00'), at('2026-12-28T10:30')); // Monday night: the week wraps
  assert.deepEqual(back('2026-12-23T05:00'), at('2026-12-24T10:30')); // outside a shift: as before
});
