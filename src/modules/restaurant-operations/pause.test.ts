import assert from 'node:assert/strict';
import test from 'node:test';
import { nextMorning, pauseOpensNext } from './pause.js';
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

test('customers see when orders open again', () => {
  const p = (until: string | null, now = '2026-12-22T14:38') => pauseOpensNext({ ...row, isPaused: true, pausedUntil: until ? at(until) : null }, at(now));
  assert.deepEqual(p('2026-12-22T15:38'), { dayOffset: 0, dayOfWeek: 2, time: '15:38' });
  assert.deepEqual(p('2026-12-23T09:00'), { dayOffset: 1, dayOfWeek: 3, time: '09:00' });
  assert.deepEqual(p('2026-12-22T22:30', '2026-12-22T21:30'), { dayOffset: 1, dayOfWeek: 3, time: '09:00' }); // the pause ends after closing time
  assert.deepEqual(p('2026-12-23T00:20', '2026-12-22T23:50'), { dayOffset: 1, dayOfWeek: 3, time: '09:00' });
  assert.equal(p(null), null);
  assert.equal(pauseOpensNext({ ...row, isPaused: false, pausedUntil: null }, at('2026-12-22T14:00')), null);
});
