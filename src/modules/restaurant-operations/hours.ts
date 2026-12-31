import type { Prisma } from '@prisma/client';
import { workingHoursSchema, type WorkingDay } from './service.js';

/**
 * Is a restaurant open for NEW checkouts right now? Evaluated in the restaurant's own IANA time zone, never the server's or the
 * customer's. A restaurant that never configured working hours (null) is treated as always open; a configured weekly schedule is
 * enforced: open on a day means openTime <= local time < closeTime.
 * A closeTime earlier than openTime is on the NEXT day (10:30-02:30): the night after midnight belongs to the day the shift started on. Orders already placed are never affected by closing time.
 */
export const DEFAULT_TIMEZONE = 'Asia/Tashkent';
const WEEKDAY: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export function isValidTimezone(tz: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

/** ISO weekday (1 = Monday) and minutes since local midnight in [timezone] at [now]. */
export function localTime(now: Date, timezone: string): { dayOfWeek: number; minutes: number } {
  const tz = isValidTimezone(timezone) ? timezone : DEFAULT_TIMEZONE;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return { dayOfWeek: WEEKDAY[get('weekday')] ?? 1, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

/** "2026-12-31": the calendar day in [timezone] at [now]. */
export function localDate(now: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: isValidTimezone(timezone) ? timezone : DEFAULT_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

const toMinutes = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/** A day's opening slot in minutes since ITS midnight; end is past 1440 when the shift runs over midnight. */
export function daySlot(d: Pick<WorkingDay, 'openTime' | 'closeTime'>): [start: number, end: number] {
  const start = toMinutes(d.openTime);
  const end = toMinutes(d.closeTime);
  return [start, end > start ? end : end + 1440];
}

export type OpenState =
  | { open: true; closesAt: string | null } // closesAt: closing time of the running shift "HH:MM" (after midnight for a night shift); null when there is no schedule (always open)
  | { open: false; reason: 'HOURS'; opensNext: { dayOffset: number; dayOfWeek: number; time: string } | null };

export function openState(row: { workingHours: Prisma.JsonValue | null; timezone: string }, now = new Date()): OpenState {
  if (row.workingHours === null || row.workingHours === undefined) return { open: true, closesAt: null };
  const parsed = workingHoursSchema.safeParse({ days: row.workingHours });
  if (!parsed.success) return { open: true, closesAt: null }; // unreadable schedule never silently locks customers out; operations API only ever writes valid ones
  const days = new Map<number, WorkingDay>(parsed.data.days.map(d => [d.dayOfWeek, d]));
  const { dayOfWeek, minutes } = localTime(now, row.timezone);
  const today = days.get(dayOfWeek);
  if (today?.isOpen) {
    const [start, end] = daySlot(today);
    if (start <= minutes && minutes < end) return { open: true, closesAt: today.closeTime };
  }
  const yesterday = days.get(((dayOfWeek + 5) % 7) + 1);
  if (yesterday?.isOpen && minutes + 1440 < daySlot(yesterday)[1]) return { open: true, closesAt: yesterday.closeTime }; // last night's shift is still running
  for (let offset = 0; offset < 8; offset++) {
    const dow = ((dayOfWeek - 1 + offset) % 7) + 1;
    const d = days.get(dow);
    if (!d?.isOpen) continue;
    if (offset === 0 && toMinutes(d.openTime) <= minutes) continue; // today's slot already ended
    return { open: false, reason: 'HOURS', opensNext: { dayOffset: offset, dayOfWeek: dow, time: d.openTime } };
  }
  return { open: false, reason: 'HOURS', opensNext: null };
}

/** Is the shift that started YESTERDAY still running (e.g. 01:00 of a 10:30-02:30 day)? */
export function inNightShift(row: { workingHours: Prisma.JsonValue | null; timezone: string }, now: Date): boolean {
  const parsed = workingHoursSchema.safeParse({ days: row.workingHours });
  if (!parsed.success) return false;
  const { dayOfWeek, minutes } = localTime(now, row.timezone);
  const yesterday = parsed.data.days.find(d => d.dayOfWeek === ((dayOfWeek + 5) % 7) + 1);
  return !!yesterday?.isOpen && minutes + 1440 < daySlot(yesterday)[1];
}

/** The first opening TIME on or after the local day of [now], whatever is open at [now] itself. null = no day is open; undefined = no schedule. */
export function firstOpening(row: { workingHours: Prisma.JsonValue | null; timezone: string }, now: Date): { dayOffset: number; minutes: number } | null | undefined {
  const parsed = workingHoursSchema.safeParse({ days: row.workingHours });
  if (!parsed.success) return undefined;
  const { dayOfWeek } = localTime(now, row.timezone);
  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    const d = parsed.data.days.find(x => x.dayOfWeek === ((dayOfWeek - 1 + dayOffset) % 7) + 1);
    if (d?.isOpen) return { dayOffset, minutes: toMinutes(d.openTime) };
  }
  return null;
}
