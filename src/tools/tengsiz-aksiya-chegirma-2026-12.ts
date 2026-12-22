import { db } from '../lib/db.js';

/**
 * Owner request 2026-12-17:
 *  - Move Tengsiz food's "aksiya set" category (cmxqm4gl602l4p407y2bevjl6) to the first position and rename it to "Chegirma".
 *  - Rename its dish "акция сет" (cmxqm5xsr02lap40723y4dt4c) from Russian to Uzbek ("Aksiya set") and fill in its full set contents
 *    in the description, keeping its existing 130 000 so'm price, availability, and photo untouched.
 *
 * Idempotent: prints [PLAN] unless --apply is given; a second run does nothing.
 */
const APPLY = process.argv.includes('--apply');
const ACTOR = 'owner-tengsiz-chegirma-20261217';
const SLUG = 'tengsiz-food';
const CAT_ID = 'cmxqm4gl602l4p407y2bevjl6';
const PRODUCT_ID = 'cmxqm5xsr02lap40723y4dt4c';

const TARGET_CAT_NAME = 'Chegirma';
const TARGET_PROD_NAME = 'Aksiya set';
const TARGET_PROD_DESC = '4 ta tandir lavash, 2 ta gamburger, 1 ta kartoshka fri, 1 ta 1,5 L kola';
const TARGET_PROD_POS = 1;

const log = (msg: string): void => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${msg}`);

async function main(): Promise<void> {
  const r = await db.restaurant.findUnique({ where: { slug: SLUG }, select: { id: true, name: true, slug: true } });
  if (!r) throw new Error(`restaurant with slug "${SLUG}" not found`);

  const cat = await db.category.findUnique({
    where: { id: CAT_ID },
    select: { id: true, restaurantId: true, name: true, position: true, version: true },
  });
  if (!cat || cat.restaurantId !== r.id) {
    throw new Error(`category ${CAT_ID} not found on restaurant ${r.slug}`);
  }

  const prod = await db.product.findUnique({
    where: { id: PRODUCT_ID },
    select: { id: true, restaurantId: true, categoryId: true, name: true, description: true, priceSom: true, position: true, archivedAt: true, version: true },
  });
  if (!prod || prod.restaurantId !== r.id || prod.archivedAt !== null) {
    throw new Error(`active product ${PRODUCT_ID} not found on restaurant ${r.slug}`);
  }

  const minOtherAgg = await db.category.aggregate({
    where: { restaurantId: r.id, id: { not: cat.id } },
    _min: { position: true },
  });
  const minOtherPos = minOtherAgg._min.position ?? 0;
  const targetCatPos = cat.position < minOtherPos ? cat.position : minOtherPos - 1;

  const catNeedsUpdate = cat.name !== TARGET_CAT_NAME || cat.position !== targetCatPos;
  const prodNeedsUpdate =
    prod.name !== TARGET_PROD_NAME ||
    prod.description !== TARGET_PROD_DESC ||
    prod.categoryId !== cat.id ||
    prod.position !== TARGET_PROD_POS;

  if (!catNeedsUpdate && !prodNeedsUpdate) {
    log(`${r.name}: nothing to change (category "${cat.name}" at pos ${cat.position}, product "${prod.name}" already up to date)`);
    return;
  }

  if (catNeedsUpdate) {
    log(`${r.name}: category ${cat.id} "${cat.name}" (pos ${cat.position}) -> "${TARGET_CAT_NAME}" (pos ${targetCatPos})`);
  } else {
    log(`${r.name}: category ${cat.id} "${cat.name}" (pos ${cat.position}) already up to date`);
  }

  if (prodNeedsUpdate) {
    log(
      `${r.name}: product ${prod.id} "${prod.name}" (cat=${prod.categoryId}, pos=${prod.position}, desc=${JSON.stringify(prod.description)}) -> ` +
      `"${TARGET_PROD_NAME}" (cat=${cat.id}, pos=${TARGET_PROD_POS}, desc=${JSON.stringify(TARGET_PROD_DESC)}, price=${prod.priceSom} kept)`
    );
  } else {
    log(`${r.name}: product ${prod.id} "${prod.name}" already up to date`);
  }

  if (!APPLY) {
    console.log('Nothing written. Add --apply to write.');
    return;
  }

  await db.$transaction(async tx => {
    if (catNeedsUpdate) {
      await tx.category.update({
        where: { id: cat.id },
        data: { name: TARGET_CAT_NAME, position: targetCatPos, version: { increment: 1 } },
      });
      await tx.catalogEvent.create({
        data: {
          restaurantId: r.id,
          entity: 'CATEGORY',
          entityId: cat.id,
          action: 'CATEGORY_UPDATED',
          actorSessionId: ACTOR,
          before: { name: cat.name, position: cat.position },
          after: { name: TARGET_CAT_NAME, position: targetCatPos },
        },
      });
    }

    if (prodNeedsUpdate) {
      await tx.product.update({
        where: { id: prod.id },
        data: {
          name: TARGET_PROD_NAME,
          description: TARGET_PROD_DESC,
          categoryId: cat.id,
          position: TARGET_PROD_POS,
          version: { increment: 1 },
        },
      });
      await tx.catalogEvent.create({
        data: {
          restaurantId: r.id,
          entity: 'PRODUCT',
          entityId: prod.id,
          action: 'PRODUCT_UPDATED',
          actorSessionId: ACTOR,
          before: { name: prod.name, description: prod.description, categoryId: prod.categoryId, position: prod.position },
          after: { name: TARGET_PROD_NAME, description: TARGET_PROD_DESC, categoryId: cat.id, position: TARGET_PROD_POS },
        },
      });
    }

    await tx.adminAuditEvent.create({
      data: {
        actorId: ACTOR,
        action: 'MENU_UPDATE',
        targetType: 'Restaurant',
        targetId: r.id,
        details: {
          categoryUpdated: catNeedsUpdate,
          productUpdated: prodNeedsUpdate,
          categoryId: cat.id,
          productId: prod.id,
        },
      },
    });
  });

  log('done.');
}

main().catch(err => {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
