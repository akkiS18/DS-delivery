import { db } from '../lib/db.js';

/**
 * Marks a shop's loose goods ("Banan (1 kg)") as sold by weight, so customers pick grams or a sum. Owner request 2026-12-30.
 *   node dist/src/tools/set-weighed-goods.js --restaurant <slug> [--except "Butun tovuq"] [--apply]
 * Plan unless --apply. Goods already marked stay; --except (a part of the name, may be repeated) leaves out what cannot be cut.
 */
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const values = (name: string): string[] => args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]!] : []));

async function main(): Promise<void> {
  const slug = values('--restaurant')[0];
  if (!slug) throw new Error('usage: --restaurant <slug> [--except "..."] [--apply]');
  const except = values('--except').map(x => x.toLowerCase());
  const r = await db.restaurant.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!r) throw new Error(`no restaurant ${slug}`);
  const loose = await db.product.findMany({ where: { restaurantId: r.id, archivedAt: null, isPackaging: false, name: { endsWith: '(1 kg)' } }, orderBy: { name: 'asc' }, select: { id: true, name: true, priceSom: true, soldByWeight: true } });
  const left = loose.filter(p => except.some(x => p.name.toLowerCase().includes(x)));
  const todo = loose.filter(p => !p.soldByWeight && !left.includes(p));
  console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${r.name}: ${todo.length} to mark, ${loose.filter(p => p.soldByWeight).length} already, left out: ${left.map(p => p.name).join(', ') || 'none'}`);
  if (!APPLY || !todo.length) return;
  await db.$transaction([
    db.product.updateMany({ where: { id: { in: todo.map(p => p.id) }, soldByWeight: false }, data: { soldByWeight: true, version: { increment: 1 } } }),
    db.catalogEvent.createMany({ data: todo.map(p => ({ restaurantId: r.id, entity: 'PRODUCT', entityId: p.id, action: 'PRODUCT_UPDATED', actorSessionId: 'owner-weighed-goods', before: { soldByWeight: false }, after: { soldByWeight: true, minGrams: 100 } })) }),
  ]);
  console.log('done');
}

main().catch(e => { console.error('[FAILED]', e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => db.$disconnect());
