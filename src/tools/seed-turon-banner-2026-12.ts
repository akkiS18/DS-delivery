import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { db } from '../lib/db.js';
import { sniffImage } from '../modules/refunds/receipts.js';

/**
 * Owner request 2026-12-17 (prints the plan unless --apply is given; safe to run twice):
 *  - Adds the Turon launch announcement slide at position 0 on the home carousel (shifting existing slides down by +1),
 *    so customers see Turon right away and tapping it opens Turon's menu.
 */
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const arg = (name: string): string | undefined => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const FILE = resolve(process.cwd(), arg('--file') ?? 'prisma/seed-assets/turon/banner.webp');
const SLUG = 'turon';
const TITLE = 'Turon restorani — endi DS ilovasida';
const ACTOR = 'owner-turon-banner-20261217';
const log = (msg: string): void => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${msg}`);

async function main(): Promise<void> {
  const bytes = readFileSync(FILE);
  if (sniffImage(bytes) !== 'image/webp' || bytes.length < 1024 || bytes.length > 1024 * 1024) {
    throw new Error(`not a WebP picture of 1 KB - 1 MB: ${FILE}`);
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex');

  const r = await db.restaurant.findUnique({ where: { slug: SLUG }, select: { id: true, name: true } });
  if (!r) throw new Error(`${SLUG} not found`);

  const existing = await db.banner.findFirst({
    where: { restaurantId: r.id, promotionId: null, isActive: true, image: { sha256 } },
    select: { id: true, title: true, position: true },
  });
  if (existing) {
    log(`${r.name}: banner "${existing.title}" (${existing.id}) already live at position ${existing.position}`);
    return;
  }

  const others = await db.banner.findMany({
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, title: true, position: true, isActive: true },
  });
  log(`${others.length} existing banner(s) will shift position +1; "${TITLE}" will be created at position 0 (${Math.round(bytes.length / 1024)} KB)`);
  for (const b of others) log(`  shift "${b.title}" (${b.id}): ${b.position} -> ${b.position + 1} (active=${b.isActive})`);

  if (!APPLY) {
    console.log('Nothing written. Add --apply to write.');
    return;
  }

  const created = await db.$transaction(async tx => {
    await tx.banner.updateMany({ where: { position: { gte: 0 } }, data: { position: { increment: 1 } } });
    const b = await tx.banner.create({ data: { title: TITLE, restaurantId: r.id, position: 0, isActive: true } });
    await tx.bannerImage.create({ data: { bannerId: b.id, mime: 'image/webp', data: Uint8Array.from(bytes), sha256, version: 1 } });
    await tx.adminAuditEvent.create({ data: { actorId: ACTOR, action: 'BANNER_CREATED', targetType: 'Banner', targetId: b.id, details: { title: TITLE, restaurantId: r.id, position: 0, bytes: bytes.length } } });
    return b;
  });
  log(`done: banner ${created.id} created at position 0`);
}

main().catch(err => {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
