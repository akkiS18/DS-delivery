import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { localTime, openState } from './hours.js';

/**
 * Timed pause (owner decision 2026-12-22): "30 daqiqa", "1 soat", "ertagacha" or "men yoqmaguncha". `Restaurant.isPaused` stays the only thing
 * every checkout looks at; `pausedUntil` only says when [resumeTimedPauses] may switch it off again.
 */
const MINUTE = 60_000;
/** Pressed after midnight, "ertagacha" still means the coming morning, not the one after it. */
const NIGHT_ENDS = 4 * 60;
type Hours = { timezone: string; workingHours: Prisma.JsonValue | null };

/** The next working day's opening time; null when no day is open (then the pause has no end). Without a schedule: 09:00. */
export function nextMorning(row: Hours, now: Date): Date | null {
  const { minutes } = localTime(now, row.timezone);
  const midnight = Math.floor(now.getTime() / MINUTE) * MINUTE - minutes * MINUTE;
  const from = midnight + (minutes < NIGHT_ENDS ? 0 : 1440 * MINUTE);
  const state = openState(row, new Date(from));
  if (state.open) return new Date(from + (state.closesAt === null ? 9 * 60 : 0) * MINUTE);
  if (!state.opensNext) return null;
  const [h, m] = state.opensNext.time.split(':').map(Number) as [number, number];
  return new Date(from + (state.opensNext.dayOffset * 1440 + h * 60 + m) * MINUTE);
}

/** When customers can order again after a timed pause, in the same shape as "opens next" of the working hours; null = not known. */
export function pauseOpensNext(row: Hours & { isPaused: boolean; pausedUntil: Date | null }, now: Date): { dayOffset: number; dayOfWeek: number; time: string } | null {
  if (!row.isPaused || !row.pausedUntil) return null;
  const until = row.pausedUntil > now ? row.pausedUntil : now;
  const at = localTime(until, row.timezone);
  const local = (d: Date) => Math.floor((d.getTime() / MINUTE - localTime(d, row.timezone).minutes) / 1440 + 0.5);
  const days = local(until) - local(now);
  const state = openState(row, until);
  if (state.open) return { dayOffset: days, dayOfWeek: at.dayOfWeek, time: hhmm(at.minutes) };
  return state.opensNext && { ...state.opensNext, dayOffset: state.opensNext.dayOffset + days };
}

export const hhmm = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Opens restaurants whose pause is over. The conditions are checked in the UPDATE itself, so a pause changed meanwhile is never cut short. */
export async function resumeTimedPauses(now = new Date()): Promise<number> {
  return (await db.restaurant.updateMany({ where: { isPaused: true, isActive: true, pausedUntil: { lte: now } }, data: { isPaused: false, pausedUntil: null } })).count;
}
