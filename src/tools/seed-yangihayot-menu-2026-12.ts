import { db } from '../lib/db.js';
import { archiveProduct, deleteCategory } from '../modules/restaurant-catalog/service.js';

/**
 * Owner request 2026-12-29: the first real menu of "Yangihayot shirinliklari" from seven photos with prices, and the two test dishes
 * ("tort", "tort katta", never ordered) with their empty group "tort" go away.
 * Prints the plan unless --apply is given. Test dishes are archived, not deleted; a changed test dish or a non-empty test group stops the run.
 *   bash .claude/skills/menu-import/scripts/run-tool-on-prod.sh src/tools/seed-yangihayot-menu-2026-12.ts [--apply]
 *
 * Reading notes:
 *  - The owner gave two breads both called "Non" (3 000 and 5 000) and two "Pirojniy dona" (15 000 and 5 000). Names are unique per restaurant,
 *    so the size is in brackets: (kichik) / (katta).
 *  - Pastry colours and cake designs change every day: ONE dish per price, the picture is a sample, the description says so. The shop replaces the
 *    picture itself in its app; a picture set by the shop is never overwritten by our tools.
 *  - Some price tags on the cakes in the photo read "130"; the owner's price for the small cake is 140 000 and is used here.
 */
const APPLY = process.argv.includes('--apply');
const ACTOR = 'owner-menu-import-20261229';
const SLUG = 'yangihayot-shirinliklari';
const log = (msg: string): void => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${msg}`);

const TEST_DISHES: Array<[name: string, priceSom: number]> = [['tort', 140_000], ['tort katta', 180_000]];
const TEST_CATEGORY = 'tort';

const CAKE = 'Bezagi har kuni yangi. Rasm namuna: bugun do‘konda bor tortlardan beriladi.';
type Dish = [name: string, priceSom: number, description?: string];
const MENU: Array<{ category: string; dishes: Dish[] }> = [
  { category: 'Tortlar', dishes: [
    ['Tort (kichkina)', 140_000, CAKE], ['Tort (o‘rta)', 180_000, CAKE], ['Tort (katta)', 240_000, CAKE],
  ] },
  { category: 'Pirojniylar', dishes: [
    ['Pirojniy (kichik)', 5_000, '1 dona. Rangi har kuni o‘zgaradi. Rasm namuna: bugun do‘konda bor turlaridan beriladi.'],
    ['Pirojniy (katta)', 15_000, '1 dona. Turi har kuni o‘zgaradi. Rasm namuna: bugun do‘konda bor turlaridan beriladi.'],
  ] },
  { category: 'Non va patir', dishes: [
    ['Yog‘li patir', 10_000], ['Qaymoqli patir', 15_000], ['Non (kichik)', 3_000], ['Non (katta)', 5_000],
  ] },
];

async function main(): Promise<void> {
  const r = await db.restaurant.findUnique({ where: { slug: SLUG }, select: { id: true, slug: true, name: true } });
  if (!r) { log(`no restaurant with slug "${SLUG}": nothing written`); return; }

  // 1. what must go: checked completely before the first write
  const tests: Array<{ id: string; name: string }> = [];
  for (const [name, priceSom] of TEST_DISHES) {
    const p = await db.product.findFirst({ where: { restaurantId: r.id, name, archivedAt: null }, select: { id: true, name: true, priceSom: true, _count: { select: { orderItems: true } } } });
    if (!p) { log(`test dish "${name}": already gone`); continue; }
    if (p.priceSom !== priceSom || p._count.orderItems > 0) throw new Error(`"${name}" is not the test dish we saw (price ${p.priceSom}, order lines ${p._count.orderItems}): nothing written`);
    tests.push(p);
  }
  const oldCat = await db.category.findFirst({ where: { restaurantId: r.id, name: TEST_CATEGORY }, select: { id: true, _count: { select: { products: { where: { archivedAt: null } } } } } });
  if (oldCat && oldCat._count.products > 0) throw new Error(`group "${TEST_CATEGORY}" has live dishes: nothing written`);
  for (const p of tests) { log(`remove test dish "${p.name}" (archived)`); if (APPLY) await archiveProduct(r.id, ACTOR, p.id); }
  if (oldCat) { log(`remove empty group "${TEST_CATEGORY}"`); if (APPLY) await deleteCategory(r.id, ACTOR, oldCat.id); }

  // 2. the menu; whatever already exists by name is kept
  let madeCats = 0; let madeDishes = 0; let kept = 0;
  for (const [ci, group] of MENU.entries()) {
    let cat = await db.category.findFirst({ where: { restaurantId: r.id, name: group.category }, select: { id: true } });
    if (!cat) {
      madeCats++;
      log(`group "${group.category}" (${group.dishes.length} dishes)`);
      if (APPLY) {
        cat = await db.category.create({ data: { restaurantId: r.id, name: group.category, position: ci + 1 }, select: { id: true } });
        await db.catalogEvent.create({ data: { restaurantId: r.id, entity: 'CATEGORY', entityId: cat.id, action: 'CATEGORY_CREATED', actorSessionId: ACTOR, after: { name: group.category, position: ci + 1 } } });
      }
    }
    for (const [di, [name, priceSom, description]] of group.dishes.entries()) {
      if (await db.product.findFirst({ where: { restaurantId: r.id, name: { equals: name, mode: 'insensitive' }, archivedAt: null }, select: { id: true } })) { kept++; continue; }
      madeDishes++;
      log(`   ${group.category} · ${name} — ${priceSom.toLocaleString('ru-RU')} so‘m${description ? ` (${description})` : ''}`);
      if (!APPLY || !cat) continue;
      const p = await db.product.create({ data: { restaurantId: r.id, categoryId: cat.id, name, priceSom, description: description ?? null, position: di + 1 } });
      await db.catalogEvent.create({ data: { restaurantId: r.id, entity: 'PRODUCT', entityId: p.id, action: 'PRODUCT_CREATED', actorSessionId: ACTOR, after: { name, priceSom } } });
    }
  }
  log(`${r.name}: ${tests.length} test dishes removed, ${madeCats} new groups, ${madeDishes} new dishes, ${kept} already there (kept)`);
  if (APPLY) await db.adminAuditEvent.create({ data: { actorId: ACTOR, action: 'MENU_IMPORT', targetType: 'Restaurant', targetId: r.id, details: { archived: tests.length, categories: madeCats, dishes: madeDishes, kept } } });
  if (!APPLY) console.log('Nothing written. Add --apply to write.');
}

main().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());
