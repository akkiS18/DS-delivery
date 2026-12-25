import { db } from '../lib/db.js';
import { openState } from '../modules/restaurant-operations/hours.js';
import { workingHoursSchema } from '../modules/restaurant-operations/service.js';

/**
 * The same working hours for all seven days of ONE restaurant, for hours the owner sends in chat. A closing time earlier than the opening one is the next day.
 * Prints old -> new and writes nothing unless --apply is given.
 *   bash .claude/skills/menu-import/scripts/run-tool-on-prod.sh src/tools/set-restaurant-hours.ts --restaurant <slug> --open 10:00 --close 02:00 [--apply]
 */
const arg = (name: string): string | undefined => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
const APPLY = process.argv.includes('--apply');
const ACTOR = `owner-request-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;

async function main(): Promise<void> {
  const slug = arg('restaurant'), openTime = arg('open'), closeTime = arg('close');
  if (!slug || !openTime || !closeTime) throw new Error('--restaurant <slug> --open HH:MM --close HH:MM are required');
  const { days } = workingHoursSchema.parse({ days: [1, 2, 3, 4, 5, 6, 7].map(dayOfWeek => ({ dayOfWeek, isOpen: true, openTime, closeTime })) });
  await db.$transaction(async tx => {
    const r = await tx.restaurant.findUnique({ where: { slug }, select: { id: true, name: true, workingHours: true, timezone: true, isPaused: true } });
    if (!r) throw new Error(`restaurant ${slug} not found`);
    console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${r.name}: ${JSON.stringify(r.workingHours)}  ->  every day ${openTime}-${closeTime} (${r.timezone})`);
    console.log(`now: ${JSON.stringify(openState({ workingHours: days, timezone: r.timezone }))}, paused: ${r.isPaused}`);
    if (!APPLY) return;
    await tx.restaurant.update({ where: { id: r.id }, data: { workingHours: days } });
    await tx.adminAuditEvent.create({ data: { actorId: ACTOR, action: 'RESTAURANT_HOURS_UPDATED', targetType: 'Restaurant', targetId: r.id, details: { from: r.workingHours, to: days } } });
  });
}

main().then(() => db.$disconnect()).catch(async e => { console.error(e instanceof Error ? e.message : e); await db.$disconnect(); process.exit(1); });
