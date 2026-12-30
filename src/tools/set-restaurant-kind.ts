import { db } from '../lib/db.js';

/**
 * Restaurant or shop: the word customers read (Restaurant.kind). Owner request 2026-12-30; later this moves to the DS Admin app.
 *   node dist/src/tools/set-restaurant-kind.js                                   # list
 *   node dist/src/tools/set-restaurant-kind.js --restaurant <slug> --kind SHOP [--apply]
 */
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const value = (name: string): string | undefined => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

async function main(): Promise<void> {
  const slug = value('--restaurant');
  const kind = value('--kind');
  const all = await db.restaurant.findMany({ orderBy: { name: 'asc' }, select: { id: true, slug: true, name: true, kind: true } });
  if (!slug) { for (const r of all) console.log(`${r.kind.padEnd(10)} ${r.slug}  (${r.name})`); return; }
  if (kind !== 'SHOP' && kind !== 'RESTAURANT') throw new Error('usage: --restaurant <slug> --kind SHOP|RESTAURANT [--apply]');
  const r = all.find(x => x.slug === slug);
  if (!r) throw new Error(`no restaurant ${slug}`);
  console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${r.name}: ${r.kind} -> ${kind}`);
  if (r.kind === kind || !APPLY) return;
  await db.$transaction([
    db.restaurant.update({ where: { id: r.id }, data: { kind } }),
    db.adminAuditEvent.create({ data: { actorId: 'owner-restaurant-kind', action: 'RESTAURANT_KIND_SET', targetType: 'Restaurant', targetId: r.id, details: { from: r.kind, to: kind } } }),
  ]);
  console.log('done');
}

main().catch(e => { console.error('[FAILED]', e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => db.$disconnect());
