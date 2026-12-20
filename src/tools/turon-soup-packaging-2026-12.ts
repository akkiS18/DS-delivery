import { db } from '../lib/db.js';

/**
 * Owner request 2026-12-20 (Turon): liquid dishes get a takeaway container, "Soboy idish" 2 000 so'm, one per portion, added by the program.
 * No packagingCapacity: the plain one-container-per-dish-unit rule (promotions/rules.ts packagingUnits) is exactly what was asked.
 *
 * The list was made from the menu and the dish pictures (2026-12-20). Not liquid, so left out: Qovurma lag'mon (fried), Tuxum,
 * "Sho'rva (1 kg)" in 2-taom (its picture is a plate of boiled meat), ayron / qatiq / suzma (drinks and salads, not soups).
 *
 * Idempotent, prints the plan unless --apply is given. Refuses when a listed dish is missing or already has another packaging.
 * --off unlinks the dishes and switches the container off.
 *   bash .claude/skills/menu-import/scripts/run-tool-on-prod.sh src/tools/turon-soup-packaging-2026-12.ts [--apply] [--off]
 */
const APPLY = process.argv.includes('--apply');
const OFF = process.argv.includes('--off');
const SLUG = 'turon';
const ACTOR = 'owner-turon-packaging-20261220';
const PACK = { name: 'Soboy idish', priceSom: 2000 };
const DISHES = [
  'Qaynatma sho‘rva (1 porsiya)',
  'Qaynatma sho‘rva (0,7 porsiya)',
  'Tefteli sho‘rva (1 porsiya)',
  'Tefteli sho‘rva (0,7 porsiya)',
  'Oq sho‘rva (1 porsiya)',
  'Tushonka sho‘rva (1 porsiya)',
  'Tuyoq sho‘rva (1 porsiya)',
  'Ovoshnoy sho‘rva (1 porsiya)',
  'Achchiqse (1 porsiya)',
  'Grudinka (mol go‘shti, 1 porsiya)',
  'Lag‘mon',
  'Bulyon',
];
const log = (msg: string): void => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${msg}`);
const pick = { id: true, name: true, priceSom: true, isAvailable: true, isPackaging: true, packagingCapacity: true } as const;

async function main(): Promise<void> {
  const r = await db.restaurant.findUnique({ where: { slug: SLUG }, select: { id: true, name: true } });
  if (!r) throw new Error(`restaurant ${SLUG} not found`);

  const named = await db.product.findFirst({ where: { restaurantId: r.id, name: PACK.name, archivedAt: null }, select: pick });
  if (named && !named.isPackaging) throw new Error(`"${PACK.name}" exists but is an ordinary dish`);
  const dishes = await db.product.findMany({
    where: { restaurantId: r.id, name: { in: DISHES }, isPackaging: false, archivedAt: null },
    select: { id: true, name: true, packagingProductId: true },
  });
  const missing = DISHES.filter(n => !dishes.some(d => d.name === n));
  if (missing.length) throw new Error(`dishes not found: ${missing.join(', ')}`);
  const foreign = dishes.filter(d => d.packagingProductId !== null && d.packagingProductId !== named?.id);
  if (foreign.length) throw new Error(`already have another packaging: ${foreign.map(d => d.name).join(', ')}`);

  await db.$transaction(async tx => {
    let packId = named?.id ?? null;
    if (!named) {
      if (OFF) { log('no container, nothing to switch off'); return; }
      log(`create "${PACK.name}" ${PACK.priceSom} so'm (one per portion)`);
      if (APPLY) {
        const p = await tx.product.create({ data: { restaurantId: r.id, name: PACK.name, priceSom: PACK.priceSom, isPackaging: true }, select: pick });
        await tx.catalogEvent.create({ data: { restaurantId: r.id, entity: 'PRODUCT', entityId: p.id, action: 'PRODUCT_CREATED', actorSessionId: ACTOR, after: p } });
        packId = p.id;
      }
    } else {
      const data = OFF ? { isAvailable: false } : { priceSom: PACK.priceSom, isAvailable: true, packagingCapacity: null };
      const changed = (Object.keys(data) as Array<keyof typeof named>).some(k => (data as Partial<typeof named>)[k] !== named[k]);
      log(`"${PACK.name}": ${changed ? JSON.stringify(data) : 'already as wanted, kept'}`);
      if (APPLY && changed) {
        const after = await tx.product.update({ where: { id: named.id }, data: { ...data, version: { increment: 1 } }, select: pick });
        await tx.catalogEvent.create({ data: { restaurantId: r.id, entity: 'PRODUCT', entityId: named.id, action: 'PRODUCT_UPDATED', actorSessionId: ACTOR, before: named, after } });
      }
    }
    for (const name of DISHES) {
      const d = dishes.find(x => x.name === name)!;
      if (OFF ? d.packagingProductId === null : packId !== null && d.packagingProductId === packId) { log(`   "${name}": already as wanted, kept`); continue; }
      log(`   "${name}": ${OFF ? 'container removed' : `+ 1 x "${PACK.name}" per portion`}`);
      if (!APPLY) continue;
      const to = OFF ? null : packId;
      await tx.product.update({ where: { id: d.id }, data: { packagingProductId: to, version: { increment: 1 } } });
      await tx.catalogEvent.create({ data: { restaurantId: r.id, entity: 'PRODUCT', entityId: d.id, action: 'PRODUCT_UPDATED', actorSessionId: ACTOR, before: { packagingProductId: d.packagingProductId }, after: { packagingProductId: to } } });
    }
  }, { timeout: 30_000 });
  log(`${r.name}: ${DISHES.length} liquid dishes`);
}

try {
  await main();
  if (!APPLY) console.log('Nothing written. Add --apply to write.');
} catch (err) {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally { await db.$disconnect(); }
