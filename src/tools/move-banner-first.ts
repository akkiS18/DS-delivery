import { db } from '../lib/db.js';

/**
 * Moves one home slide to the first place; the others keep their order behind it. Owner request 2026-12-29 (Yangihayot shirinliklari).
 *   run-tool-on-prod.sh src/tools/move-banner-first.ts --restaurant <slug> [--apply]
 * Plan unless --apply. Refuses when the restaurant does not have exactly one active slide.
 */
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const i = args.indexOf('--restaurant');
const SLUG = i >= 0 ? args[i + 1] : undefined;
const ACTOR = `owner-banner-order-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`;

async function main(): Promise<void> {
  if (!SLUG) throw new Error('usage: --restaurant <slug> [--apply]');
  const all = await db.banner.findMany({ orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], select: { id: true, title: true, position: true, isActive: true, restaurant: { select: { slug: true } } } });
  const mine = all.filter(b => b.isActive && b.restaurant?.slug === SLUG);
  if (mine.length !== 1) throw new Error(`${SLUG}: ${mine.length} active slides, expected exactly one`);
  const order = [mine[0]!, ...all.filter(b => b.id !== mine[0]!.id)];
  const moves = order.map((b, position) => ({ ...b, to: position })).filter(b => b.position !== b.to);
  order.forEach((b, position) => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${b.position} -> ${position}  ${b.title}${b.isActive ? '' : ' [off]'}`));
  if (!moves.length) { console.log('Already in this order.'); return; }
  if (!APPLY) { console.log('Nothing written. Add --apply to write.'); return; }
  await db.$transaction([
    ...moves.map(b => db.banner.update({ where: { id: b.id }, data: { position: b.to } })),
    db.adminAuditEvent.create({ data: { actorId: ACTOR, action: 'BANNER_REORDERED', targetType: 'Banner', targetId: mine[0]!.id, details: { from: mine[0]!.position, to: 0 } } }),
  ]);
  console.log('done');
}

main().catch(e => { console.error('[FAILED]', e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => db.$disconnect());
