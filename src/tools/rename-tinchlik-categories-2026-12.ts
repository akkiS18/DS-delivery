import { db } from '../lib/db.js';

/**
 * Tinchlik market: group names that did not fit a shop. Owner request 2026-12-30 ("lavash sotilmaydiku masalan dokonda").
 *   run-tool-on-prod.sh src/tools/rename-tinchlik-categories-2026-12.ts [--apply]
 * Plan unless --apply. A group the shop already renamed itself is left alone; goods, prices and the order of the groups do not change.
 * The shop's own good "non katta" had no group (it stood alone under "Boshqa taomlar"): it goes to the bread.
 */
const APPLY = process.argv.includes('--apply');
const SLUG = 'tinchlik-market';
const ACTOR = 'owner-category-names-20261230';
const NAMES: ReadonlyArray<readonly [from: string, to: string]> = [
  ['Non va lavash', 'Non va bulochkalar'],
  ['Un, shakar, pishiriq uchun', 'Un, shakar va xamir mahsulotlari'],
  ['Murabbo, pasta, quyultirilgan sut', 'Murabbo, shokolad pasta, quyultirilgan sut'],
  ['Bolalar uchun', 'Bolalar ozuqasi va parvarishi'],
  ['Bolalar tagliklari', 'Tagliklar (pampers)'],
  ['Soch bo‘yoqlari va parvarish', 'Soch bo‘yog‘i va parvarishi'],
  ['Soqol olish', 'Soqol olish vositalari'],
  ['Havo xushbo‘ylagichlar', 'Havo xushbo‘ylagichi'], // the long word broke in two on the card
  ['O‘yinchoqlar va kinderlar', 'O‘yinchoqlar va kinder tuxumlar'],
  ['Kiyim va to‘qimachilik', 'Paypoq, sochiq va kiyim'],
];
const BREAD = 'Non va bulochkalar';
const LOOSE = 'non katta';

async function main(): Promise<void> {
  const found = await db.restaurant.findMany({ where: { slug: SLUG }, select: { id: true } });
  if (found.length !== 1) throw new Error(`${SLUG}: ${found.length} restaurants, expected one`);
  const restaurantId = found[0]!.id;
  const tag = APPLY ? '[APPLY]' : '[PLAN] ';
  await db.$transaction(async tx => {
    const cats = await tx.category.findMany({ where: { restaurantId }, select: { id: true, name: true, position: true } });
    for (const [from, to] of NAMES) {
      const cat = cats.find(c => c.name === from);
      if (!cat) { console.log(`${tag} = ${from}: ${cats.some(c => c.name === to) ? 'already renamed' : 'not there'}`); continue; }
      if (cats.some(c => c.name === to)) throw new Error(`"${to}" exists next to "${from}"`);
      console.log(`${tag} ${from} -> ${to}`);
      if (!APPLY) continue;
      await tx.category.update({ where: { id: cat.id }, data: { name: to, version: { increment: 1 } } });
      await tx.catalogEvent.create({ data: { restaurantId, actorSessionId: ACTOR, entity: 'CATEGORY', entityId: cat.id, action: 'CATEGORY_UPDATED', before: { name: from, position: cat.position }, after: { name: to, position: cat.position } } });
    }
    const loose = await tx.product.findMany({ where: { restaurantId, name: LOOSE, categoryId: null, archivedAt: null }, select: { id: true } });
    for (const p of loose) {
      console.log(`${tag} "${LOOSE}" -> ${BREAD}`);
      if (!APPLY) continue;
      const bread = await tx.category.findFirstOrThrow({ where: { restaurantId, name: BREAD }, select: { id: true } });
      await tx.product.update({ where: { id: p.id }, data: { categoryId: bread.id, version: { increment: 1 } } });
      await tx.catalogEvent.create({ data: { restaurantId, actorSessionId: ACTOR, entity: 'PRODUCT', entityId: p.id, action: 'PRODUCT_UPDATED', before: { categoryId: null }, after: { categoryId: bread.id } } });
    }
  });
  console.log(APPLY ? 'done' : 'Nothing written. Add --apply to write.');
}

main().catch(e => { console.error('[FAILED]', e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => db.$disconnect());
