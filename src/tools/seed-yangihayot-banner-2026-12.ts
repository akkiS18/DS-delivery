import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { db } from '../lib/db.js';
import { cleanLine, hasAlpha, HEADLINE_MAX, SUBLINE_MAX, type BannerTone } from '../modules/promotions/scene.js';
import { sniffImage } from '../modules/refunds/receipts.js';

/**
 * Owner pick 2026-12-29 (variant C, a drawn slice of cake): a home slide for Yangihayot shirinliklari, LAST in the row; the other slides keep their
 * places. No dish and no price on it: it opens the shop's menu. Prints the plan unless --apply is given; safe to run twice.
 *   run-tool-on-prod.sh src/tools/seed-yangihayot-banner-2026-12.ts --files <folder with banner-2x1.webp and banner-cutout.webp> -- [--apply]
 */
const APPLY = process.argv.includes('--apply');
const DIR = '/tmp/ds-tool/files';
const SLUG = 'yangihayot-shirinliklari';
const TITLE = 'Yangihayot shirinliklari — Tort va pirojniy';
const TONE: BannerTone = 'RED';
const ACTOR = 'owner-yangihayot-banner-20261229';
const log = (msg: string): void => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${msg}`);

function picture(name: string): { mime: string; data: Uint8Array<ArrayBuffer>; sha256: string } {
  const bytes = readFileSync(resolve(DIR, name));
  if (sniffImage(bytes) !== 'image/webp' || bytes.length < 1024 || bytes.length > 1024 * 1024) throw new Error(`not a WebP picture of 1 KB - 1 MB: ${name}`);
  return { mime: 'image/webp', data: Uint8Array.from(bytes), sha256: createHash('sha256').update(bytes).digest('hex') };
}

async function main(): Promise<void> {
  const flat = picture('banner-2x1.webp');
  const cutout = picture('banner-cutout.webp');
  if (!hasAlpha(Buffer.from(cutout.data))) throw new Error('banner-cutout.webp is not see-through');
  const headline = cleanLine('Tort va pirojniy', HEADLINE_MAX);
  const subline = cleanLine('Non va patir ham bor', SUBLINE_MAX);
  const r = await db.restaurant.findUnique({ where: { slug: SLUG }, select: { id: true, name: true } });
  if (!r) throw new Error(`${SLUG} not found`);
  const mine = await db.banner.findFirst({ where: { restaurantId: r.id, title: TITLE }, select: { id: true, position: true, isActive: true } });
  if (mine) { log(`slide "${TITLE}" is already there (position ${mine.position}, active=${mine.isActive}): nothing to do`); return; }
  const last = (await db.banner.aggregate({ _max: { position: true } }))._max.position ?? -1;
  log(`new slide "${headline} / ${subline}" ${TONE} for ${r.name}, position ${last + 1} (last); flat ${Math.round(flat.data.length / 1024)} KB, cut-out ${Math.round(cutout.data.length / 1024)} KB`);
  if (!APPLY) { console.log('Nothing written. Add --apply to write.'); return; }
  const id = await db.$transaction(async tx => {
    const b = await tx.banner.create({ data: { title: TITLE, restaurantId: r.id, position: last + 1, isActive: true, headline, subline, tone: TONE } });
    await tx.bannerImage.create({ data: { bannerId: b.id, ...flat } });
    await tx.bannerCutout.create({ data: { bannerId: b.id, ...cutout } });
    await tx.adminAuditEvent.create({ data: { actorId: ACTOR, action: 'BANNER_CREATED', targetType: 'Banner', targetId: b.id, details: { title: TITLE, restaurantId: r.id, position: last + 1 } } });
    return b.id;
  });
  log(`done: slide ${id}`);
}

main().catch(err => { console.error('[FAILED]', err instanceof Error ? err.message : err); process.exitCode = 1; }).finally(() => db.$disconnect());
