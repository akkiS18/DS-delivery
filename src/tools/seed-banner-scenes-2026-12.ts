import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { db } from '../lib/db.js';
import { cleanLine, hasAlpha, HEADLINE_MAX, SUBLINE_MAX, type BannerTone } from '../modules/promotions/scene.js';

/**
 * Bubble slider (owner pick 2026-12-23, variant B): gives the six slides on the home screen their parts - name, colour, the dish they sell and its
 * see-through picture. Prints the plan unless --apply is given; safe to run twice. The flat pictures, order and on/off state are not touched, so older
 * apps keep showing the slides as before. Prices are never written here: the app reads them from the menu through the linked dish.
 */
const APPLY = process.argv.includes('--apply');
const ACTOR = 'owner-bubble-slider-20261223';
const DIR = 'prisma/seed-assets/banners';
const log = (msg: string): void => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${msg}`);

const SCENES: Array<{ title: string; dish: string; headline: string; subline: string; tone: BannerTone; file: string }> = [
  { title: 'Tengsiz food — Aksiya set', dish: 'Aksiya set', headline: 'Aksiya set', subline: '4 lavash + 2 burger', tone: 'BROWN', file: 'cut-set.webp' },
  { title: 'Kinder Chocolate -35%', dish: 'Kinder Chocolate 100 g (aksiya)', headline: 'Kinder Chocolate', subline: '100 g', tone: 'AMBER', file: 'cut-kinder.webp' },
  { title: 'Lavash 1+1', dish: 'LAVASH 1+1', headline: 'Lavash 1+1', subline: '', tone: 'BLUE', file: 'cut-lavash2.webp' },
  { title: 'Lavash 3+1 + 1 L Cola', dish: 'LAVASH 3+1 + 1 L COLA', headline: 'Lavash 3+1', subline: '+ 1 L kola', tone: 'GREEN', file: 'cut-lavash4.webp' },
  { title: '3 ta pitsa + 1 L Cola', dish: '3 TA PITSA + 1 L COLA', headline: '3 ta pitsa', subline: '+ 1 L kola', tone: 'PURPLE', file: 'cut-pitsa.webp' },
  { title: 'Donar 3+1 + 1 L Coca-Cola', dish: 'DONAR 3+1 + 1 L COCA-COLA', headline: 'Donar 3+1', subline: '+ 1 L kola', tone: 'LIME', file: 'cut-donar.webp' },
];

async function main(): Promise<void> {
  let missing = 0;
  for (const s of SCENES) {
    const bytes = readFileSync(resolve(process.cwd(), DIR, s.file));
    if (!hasAlpha(bytes) || bytes.length > 1024 * 1024) throw new Error(`not a see-through picture under 1 MB: ${s.file}`);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const headline = cleanLine(s.headline, HEADLINE_MAX);
    const subline = cleanLine(s.subline, SUBLINE_MAX);
    const found = await db.banner.findMany({
      where: s.dish === 'Aksiya set' ? { title: { startsWith: s.title } } : { title: s.title }, orderBy: [{ isActive: 'desc' }, { position: 'asc' }],
      select: { id: true, title: true, isActive: true, position: true, restaurantId: true, headline: true, subline: true, tone: true, productId: true, cutout: { select: { sha256: true } }, restaurant: { select: { name: true } } },
    });
    const b = found[0];
    if (!b || !b.restaurantId) { missing++; log(`"${s.title}": slide not found, skipped`); continue; }
    const dishes = await db.product.findMany({ where: { restaurantId: b.restaurantId, archivedAt: null, isPackaging: false, name: { equals: s.dish, mode: 'insensitive' } }, select: { id: true, name: true, priceSom: true, oldPriceSom: true, isAvailable: true } });
    if (dishes.length !== 1) { missing++; log(`"${s.title}": ${dishes.length} dishes named "${s.dish}" in ${b.restaurant?.name}, skipped`); continue; }
    const d = dishes[0]!;
    const same = b.headline === headline && b.subline === subline && b.tone === s.tone && b.productId === d.id && b.cutout?.sha256 === sha256;
    log(`${b.position}. ${b.restaurant?.name}: "${headline}${subline ? ` / ${subline}` : ''}" ${s.tone}, dish "${d.name}" ${d.oldPriceSom ? `${d.oldPriceSom} -> ` : ''}${d.priceSom}${d.isAvailable ? '' : ' (OFF: the slide will hide)'}, ${s.file} ${Math.round(bytes.length / 1024)} KB${b.isActive ? '' : ' [slide is off]'}${same ? ' - already set' : ''}`);
    if (!APPLY || same) continue;
    const data = Uint8Array.from(bytes);
    await db.$transaction([
      db.banner.update({ where: { id: b.id }, data: { headline, subline, tone: s.tone, productId: d.id } }),
      ...(b.cutout?.sha256 === sha256 ? [] : [db.bannerCutout.upsert({ where: { bannerId: b.id }, create: { bannerId: b.id, mime: 'image/webp', data, sha256 }, update: { mime: 'image/webp', data, sha256, version: { increment: 1 } } })]),
      db.adminAuditEvent.create({ data: { actorId: ACTOR, action: 'BANNER_SCENE_SET', targetType: 'Banner', targetId: b.id, details: { headline, subline, tone: s.tone, productId: d.id, file: s.file } } }),
    ]);
  }
  console.log(APPLY ? 'Done.' : 'Nothing written. Add --apply to write.');
  if (missing) process.exitCode = 2;
}

main().catch(err => { console.error('[FAILED]', err instanceof Error ? err.message : err); process.exitCode = 1; }).finally(() => db.$disconnect());
