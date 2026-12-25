import { db } from '../lib/db.js';
import { orderPhones } from '../modules/restaurant/contact-phones.js';
import { cleanRestaurantPhone } from '../modules/restaurant/provision.js';

/**
 * Phone and / or pick-up address of ONE restaurant, for numbers the owner sends in chat (the same thing DS Admin's "Telefon va manzil" does).
 * Prints old -> new and writes nothing unless --apply is given. The numbers are arguments, not in this file.
 *   bash .claude/skills/menu-import/scripts/run-tool-on-prod.sh src/tools/set-restaurant-contact.ts --restaurant <slug> [--phone <n>] [--phone2 <n>] [--address "<text>"] [--apply]
 */
const arg = (name: string): string | undefined => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
const APPLY = process.argv.includes('--apply');
const ACTOR = `owner-request-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;

async function main(): Promise<void> {
  const slug = arg('restaurant');
  const phoneArg = arg('phone'), phone2Arg = arg('phone2'), addressArg = arg('address')?.trim().slice(0, 200);
  if (!slug || (phoneArg === undefined && phone2Arg === undefined && addressArg === undefined)) throw new Error('--restaurant <slug> and --phone, --phone2 or --address are required');
  if (addressArg !== undefined && addressArg.length < 3) throw new Error('address is too short');
  await db.$transaction(async tx => {
    const r = await tx.restaurant.findUnique({ where: { slug }, select: { id: true, name: true, pickupPhone: true, pickupPhone2: true, pickupAddress: true } });
    if (!r) throw new Error(`restaurant ${slug} not found`);
    const from = { phone: r.pickupPhone, phone2: r.pickupPhone2, address: r.pickupAddress };
    const phones = orderPhones(phoneArg === undefined ? from.phone : cleanRestaurantPhone(phoneArg), phone2Arg === undefined ? from.phone2 : cleanRestaurantPhone(phone2Arg));
    const to = { ...phones, address: addressArg ?? from.address };
    const same = from.phone === to.phone && from.phone2 === to.phone2 && from.address === to.address;
    console.log(`${same ? '[SAME] ' : APPLY ? '[APPLY]' : '[PLAN] '} ${r.name}: ${from.phone ?? '-'} / ${from.phone2 ?? '-'} | ${from.address}  ->  ${to.phone ?? '-'} / ${to.phone2 ?? '-'} | ${to.address}`);
    if (same || !APPLY) return;
    await tx.restaurant.update({ where: { id: r.id }, data: { pickupPhone: to.phone, pickupPhone2: to.phone2, pickupAddress: to.address } });
    await tx.adminAuditEvent.create({ data: { actorId: ACTOR, action: 'RESTAURANT_CONTACT_UPDATED', targetType: 'Restaurant', targetId: r.id, details: { from, to } } });
  });
}

main().then(() => db.$disconnect()).catch(async e => { console.error(e instanceof Error ? e.message : e); await db.$disconnect(); process.exit(1); });
