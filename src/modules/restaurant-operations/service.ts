import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { db } from '../../lib/db.js';
import { isValidTimezone, localDate, localTime } from './hours.js';
import { hhmm, nextMorning, resumeTimedPauses } from './pause.js';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const time = z.string().regex(HHMM);

/** isPaused alone = until somebody switches it on. With a pause: `minutes` from now, `nextDay` ("ertagacha"), or `extendMinutes` added to the running timer. */
export const statusSchema = z.object({
  isPaused: z.boolean(), minutes: z.number().int().min(5).max(720).optional(), nextDay: z.literal(true).optional(), extendMinutes: z.number().int().min(5).max(120).optional(),
}).strict().superRefine((v, ctx) => {
  const given = [v.minutes, v.nextDay, v.extendMinutes].filter(x => x !== undefined).length;
  if (given > (v.isPaused ? 1 : 0)) ctx.addIssue({ code: 'custom', message: 'one duration, and only with isPaused: true' });
});
export type PauseRequest = z.infer<typeof statusSchema>;
export const timezoneSchema = z.object({ timezone: z.string().min(3).max(64).refine(isValidTimezone, 'IANA time zone') }).strict();
export const prepSchema = z.object({ defaultPrepMinutes: z.number().int().min(5).max(120) }).strict();
/** "Mijoz o‘zi olib ketadi" (owner request 2026-11-22): on for every restaurant by default; the restaurant can turn it off. */
export const customerPickupSchema = z.object({ enabled: z.boolean() }).strict();
const dayShape = z.object({ dayOfWeek: z.number().int().min(1).max(7), isOpen: z.boolean(), openTime: time, closeTime: time }).strict();
/** Exactly one entry per ISO weekday (1 = Monday .. 7 = Sunday). A closeTime earlier than openTime means the next day (10:30-02:30); equal times are refused. */
export const workingHoursSchema = z.object({
  days: z.array(dayShape).length(7),
}).strict().superRefine((v, ctx) => {
  const seen = new Set(v.days.map(d => d.dayOfWeek));
  if (seen.size !== 7) ctx.addIssue({ code: 'custom', message: 'each weekday exactly once' });
  v.days.forEach((d, i) => {
    if (d.isOpen && d.closeTime === d.openTime) {
      ctx.addIssue({ code: 'custom', path: ['days', i, 'closeTime'], message: 'closeTime must differ from openTime' });
    }
  });
});
export type WorkingDay = z.infer<typeof dayShape>;

export const DEFAULT_WORKING_DAYS: WorkingDay[] = [1, 2, 3, 4, 5, 6, 7].map(dayOfWeek => ({
  dayOfWeek, isOpen: true,
  openTime: dayOfWeek >= 6 ? '10:00' : '09:00',
  closeTime: dayOfWeek === 5 || dayOfWeek === 6 ? '23:00' : '22:00',
}));

/** Stored JSON is only ever written by workingHoursSchema; anything unreadable falls back to the defaults. */
function readDays(raw: Prisma.JsonValue | null): WorkingDay[] {
  const parsed = workingHoursSchema.safeParse({ days: raw });
  return parsed.success ? parsed.data.days.slice().sort((a, b) => a.dayOfWeek - b.dayOfWeek) : DEFAULT_WORKING_DAYS;
}

const select = { isPaused: true, pausedUntil: true, defaultPrepMinutes: true, workingHours: true, timezone: true, customerPickupEnabled: true } as const;
type Row = { isPaused: boolean; pausedUntil: Date | null; defaultPrepMinutes: number; workingHours: Prisma.JsonValue | null; timezone: string; customerPickupEnabled: boolean };
/** false = no schedule was ever saved: customers are NOT limited by hours (always open) even though `workingDays` shows the defaults; the app says so and offers to save them. */
const hoursSaved = (raw: Prisma.JsonValue | null): boolean => workingHoursSchema.safeParse({ days: raw }).success;
/** The phone's own clock may be wrong, so it gets the remaining seconds and the ready "15:38" besides the moment itself. */
const pauseView = (r: Row, now = new Date()) => (r.isPaused && r.pausedUntil ? {
  pausedUntil: r.pausedUntil.toISOString(), pausedUntilTime: hhmm(localTime(r.pausedUntil, r.timezone).minutes),
  pausedUntilToday: localDate(r.pausedUntil, r.timezone) === localDate(now, r.timezone), // not the weekday: an administrator may close it for a week
  pauseSecondsLeft: Math.max(0, Math.ceil((r.pausedUntil.getTime() - now.getTime()) / 1000)),
} : { pausedUntil: null, pausedUntilTime: null, pausedUntilToday: null, pauseSecondsLeft: null });
const view = (r: Row) => ({ isPaused: r.isPaused, ...pauseView(r), defaultPrepMinutes: r.defaultPrepMinutes, workingDays: readDays(r.workingHours), workingHoursSet: hoursSaved(r.workingHours), timezone: r.timezone,
  customerPickupEnabled: r.customerPickupEnabled });

export async function getOperations(restaurantId: string) {
  await resumeTimedPauses(); // the few seconds before the next sweep must not show a pause that is already over
  return view(await db.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select }));
}

/** Idempotent set (not a toggle). Only Restaurant.isPaused changes: orders already accepted or in progress are not
 *  touched, while new checkouts and not-yet-accepted orders keep being refused by the existing isPaused checks. */
export async function setPaused(restaurantId: string, req: PauseRequest, now = new Date()) {
  return view(await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Restaurant" WHERE "id" = ${restaurantId} FOR UPDATE`; // two phones pressing "yana 30 daqiqa" both count
    const r = await tx.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select });
    let until: Date | null = null;
    if (req.minutes) until = new Date(now.getTime() + req.minutes * 60_000);
    else if (req.nextDay) until = nextMorning(r, now);
    else if (req.extendMinutes) {
      // An endless pause stays endless; one that has just run out starts again from now.
      if (!r.isPaused || r.pausedUntil) until = new Date(Math.max(now.getTime(), r.pausedUntil?.getTime() ?? 0) + req.extendMinutes * 60_000);
    }
    return tx.restaurant.update({ where: { id: restaurantId }, data: { isPaused: req.isPaused, pausedUntil: until,
      ...(req.extendMinutes && r.isPaused ? {} : { pauseReason: null }) }, select }); // the restaurant's own choice replaces the administrator's reason
  }));
}

export async function setWorkingHours(restaurantId: string, days: WorkingDay[]) {
  const sorted = days.slice().sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  return view(await db.restaurant.update({ where: { id: restaurantId }, data: { workingHours: sorted }, select }));
}

export async function setTimezone(restaurantId: string, timezone: string) {
  return view(await db.restaurant.update({ where: { id: restaurantId }, data: { timezone }, select }));
}

export async function setDefaultPrep(restaurantId: string, defaultPrepMinutes: number) {
  return view(await db.restaurant.update({ where: { id: restaurantId }, data: { defaultPrepMinutes }, select }));
}

/** Idempotent set. Only new checkouts are affected: pickup orders already placed keep going (the customer is coming for them). */
export async function setCustomerPickup(restaurantId: string, enabled: boolean) {
  return view(await db.restaurant.update({ where: { id: restaurantId }, data: { customerPickupEnabled: enabled }, select }));
}
