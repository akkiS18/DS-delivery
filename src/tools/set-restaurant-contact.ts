import { db } from '../lib/db.js';
import { cleanRestaurantPhone } from '../modules/restaurant/provision.js';

/**
 * Phone and / or pick-up address of ONE restaurant, for numbers the owner sends in chat (the same thing DS Admin's "Telefon va manzil" does).
 * Prints old -> new and writes nothing unless --apply is given. The numbers are arguments, not in this file.
 *   bash .claude/skills/menu-import/scripts/run-tool-on-prod.sh src/tools/set-restaurant-contact.ts --restaurant <slug> [--phone <n>] [--address "<text>"] [--apply]
 */
const arg = (name: string): string | undefined => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
const APPLY = process.argv.includes('--apply');
const ACTOR = `owner-request-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;

async function main(): Promise<void> {
  const slug = arg('restaurant');
  const phoneArg = arg('phone'), addressArg = arg('address')?.trim().slice(0, 200);
  if (!slug || (phoneArg === undefined && addressArg === undefined)) throw new Error('--restaurant <slug> and --phone or --address are required');
  if (addressArg !== undefined && addressArg.length < 3) throw new Error('address is too short');
  await db.$transaction(async tx => {
    const r = await tx.restaurant.findUnique({ where: { slug }, select: { id: true, name: true, pickupPhone: true, pickupAddress: true } });
    if (!r) throw new Error(`restaurant ${slug} not found`);
    const from = { phone: r.pickupPhone, address: r.pickupAddress };
    const to = { phone: phoneArg === undefined ? from.phone : cleanRestaurantPhone(phoneArg), address: addressArg ?? from.address };
    const same = from.phone === to.phone && from.address === to.address;
    console.log(`${same ? '[SAME] ' : APPLY ? '[APPLY]' : '[PLAN] '} ${r.name}: ${from.phone ?? '-'} | ${from.address}  ->  ${to.phone ?? '-'} | ${to.address}`);
    if (same || !APPLY) return;
    await tx.restaurant.update({ where: { id: r.id }, data: { pickupPhone: to.phone, pickupAddress: to.address } });
    await tx.adminAuditEvent.create({ data: { actorId: ACTOR, action: 'RESTAURANT_CONTACT_UPDATED', targetType: 'Restaurant', targetId: r.id, details: { from, to } } });
  });
}

main().then(() => db.$disconnect()).catch(async e => { console.error(e instanceof Error ? e.message : e); await db.$disconnect(); process.exit(1); });
