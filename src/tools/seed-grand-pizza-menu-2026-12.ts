import { db } from '../lib/db.js';

/**
 * Owner request 2026-12-25: the menu of "Grand pizza (Pizza Kabob)" (slug grand-pizza-pizza-kabob), read from two photos of its printed
 * menu "Grand Kebab & Pizzeria".
 * Idempotent: a category / dish that already exists (same name) is kept as it is, so a price the restaurant changed in its app stays.
 * Prints the plan unless --apply is given; nothing is written unless the restaurant with the slug exists.
 *
 * Reading notes (check these with the restaurant):
 *  - Many dishes have 2-5 prices and no size printed. Each price is its own dish named by that price ("Lavash (30 minglik)"); sizes are not guessed.
 *  - NOT added, no price printed: 8 pizzas (Kolbasali, Go'shtli, Assorti, Tovuqli, Qo'ziqorinli, Qazili, Pomidorli, GRAND).
 *  - NOT added, price unclear: Kapuchinno (stickers 8 000 and 10 000), Coffee 3x1 (printed 8 000, sticker 6 000).
 *  - Spelling: Xotdoog -> Xot-dog, Chikken -> Chicken, Coffee -> Kofe, Lavash sir / Donar sir kept. "Haggi" kept as printed.
 */
const APPLY = process.argv.includes('--apply');
const ACTOR = 'owner-menu-import-20261225';
const SLUG = 'grand-pizza-pizza-kabob';
const log = (msg: string): void => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${msg}`);

type Dish = [name: string, priceSom: number, description?: string];

const MENU: Array<{ category: string; dishes: Dish[] }> = [
  { category: 'Lavashlar', dishes: [
    ['Lavash (30 minglik)', 30_000],
    ['Lavash (35 minglik)', 35_000],
    ['Lavash (40 minglik)', 40_000],
    ['Lavash (45 minglik)', 45_000],
    ['Lavash (50 minglik)', 50_000],
    ['Lavash go‘shtli (40 minglik)', 40_000],
    ['Lavash go‘shtli (60 minglik)', 60_000],
    ['Lavash sir (35 minglik)', 35_000],
    ['Lavash sir (45 minglik)', 45_000],
    ['Lavash sir (50 minglik)', 50_000],
    ['Lavash tandir (30 minglik)', 30_000],
    ['Lavash tandir (40 minglik)', 40_000],
    ['Lavash tandir (50 minglik)', 50_000],
    ['Lavash tovuq', 25_000],
  ] },
  { category: 'Donarlar', dishes: [
    ['Donar (30 minglik)', 30_000],
    ['Donar (35 minglik)', 35_000],
    ['Donar (40 minglik)', 40_000],
    ['Donar (45 minglik)', 45_000],
    ['Donar (50 minglik)', 50_000],
    ['Donar sir (35 minglik)', 35_000],
    ['Donar sir (45 minglik)', 45_000],
    ['Donar sir (50 minglik)', 50_000],
    ['Donar go‘shtli (40 minglik)', 40_000],
    ['Donar go‘shtli (60 minglik)', 60_000],
    ['Donar tovuqli', 25_000],
  ] },
  { category: 'Xot-doglar', dishes: [
    ['Xot-dog sosiska (16 minglik)', 16_000],
    ['Xot-dog sosiska (20 minglik)', 20_000],
    ['Xot-dog sosiska (25 minglik)', 25_000],
    ['Xot-dog sosiska (30 minglik)', 30_000],
    ['Xot-dog pishloqli', 25_000],
    ['Xot-dog go‘shtli', 30_000],
    ['Xot-dog shashlik', 25_000],
  ] },
  { category: 'Burger va sendvichlar', dishes: [
    ['Gamburger (30 minglik)', 30_000],
    ['Gamburger (45 minglik)', 45_000],
    ['Chizburger (35 minglik)', 35_000],
    ['Chizburger (50 minglik)', 50_000],
    ['Chicken burger', 25_000],
    ['Haggi', 45_000],
    ['Klab sendvich', 45_000],
  ] },
  { category: 'Kabob va tovuq', dishes: [
    ['BBQ tovuqcha (80 minglik)', 80_000],
    ['BBQ tovuqcha (100 minglik)', 100_000],
    ['KFC qanotcha/laxim (70 minglik)', 70_000],
    ['KFC qanotcha/laxim (80 minglik)', 80_000],
    ['Iskandar kabob', 50_000],
    ['Turk kabob (35 minglik)', 35_000],
    ['Turk kabob (45 minglik)', 45_000],
    ['Turk kabob (50 minglik)', 50_000],
  ] },
  { category: 'Fri', dishes: [
    ['Fri', 15_000],
    ['Fri katlet (30 minglik)', 30_000],
    ['Fri katlet (45 minglik)', 45_000],
    ['Fri sosiska', 25_000],
  ] },
  { category: 'Shirinliklar', dishes: [
    ['Gonkong vaflisi', 50_000],
    ['Vafli', 40_000],
  ] },
  { category: 'Ichimliklar', dishes: [
    ['Coca-Cola 0,5 L', 9_000],
    ['Coca-Cola 1 L', 14_000],
    ['Coca-Cola 1,5 L', 17_000],
    ['Pepsi 0,5 L', 9_000],
    ['Pepsi 1 L', 14_000],
    ['Pepsi 1,5 L', 17_000],
    ['Fanta 0,5 L', 9_000],
    ['Fanta 1 L', 14_000],
    ['Fanta 1,5 L', 17_000],
    ['Sok 1 L', 16_000],
    ['Flash', 14_000],
    ['Adrenaline', 17_000],
  ] },
  { category: 'Kofe va choy', dishes: [
    ['Americano', 15_000],
    ['Qora kofe', 12_000],
    ['Limon choy', 15_000],
    ['Qora choy', 5_000],
    ['Ko‘k choy', 5_000],
  ] },
];

async function main(): Promise<void> {
  const r = await db.restaurant.findUnique({ where: { slug: SLUG }, select: { id: true, slug: true, name: true } });
  if (!r) { log(`no restaurant with slug "${SLUG}": nothing written`); return; }
  const maxPos = (await db.category.aggregate({ where: { restaurantId: r.id }, _max: { position: true } }))._max.position ?? -1;
  let madeCats = 0; let madeDishes = 0; let keptDishes = 0;
  const seen = new Set<string>();
  for (const [ci, group] of MENU.entries()) {
    let cat = await db.category.findFirst({ where: { restaurantId: r.id, name: group.category }, select: { id: true } });
    if (!cat) {
      madeCats++;
      log(`${r.name}: category "${group.category}" (${group.dishes.length} dishes)`);
      if (APPLY) cat = await db.category.create({ data: { restaurantId: r.id, name: group.category, position: maxPos + 1 + ci }, select: { id: true } });
    }
    for (const [di, [name, priceSom, description]] of group.dishes.entries()) {
      if (seen.has(name)) throw new Error(`duplicate name in the plan: ${name}`);
      seen.add(name);
      const exists = await db.product.findFirst({ where: { restaurantId: r.id, name, archivedAt: null }, select: { id: true } });
      if (exists) { keptDishes++; continue; }
      madeDishes++;
      log(`   ${group.category} · ${name} — ${priceSom.toLocaleString('ru-RU')} so‘m${description ? ` (${description})` : ''}`);
      if (!APPLY || !cat) continue;
      const p = await db.product.create({ data: { restaurantId: r.id, categoryId: cat.id, name, priceSom, description: description ?? null, position: di + 1 } });
      await db.catalogEvent.create({ data: { restaurantId: r.id, entity: 'PRODUCT', entityId: p.id, action: 'PRODUCT_CREATED', actorSessionId: ACTOR, after: { name, priceSom } } });
    }
  }
  log(`${r.name} (${r.slug}): ${madeCats} new categories, ${madeDishes} new dishes, ${keptDishes} already there (kept)`);
  if (APPLY) await db.adminAuditEvent.create({ data: { actorId: ACTOR, action: 'MENU_IMPORT', targetType: 'Restaurant', targetId: r.id, details: { categories: madeCats, dishes: madeDishes, kept: keptDishes } } });
  if (!APPLY) console.log('Nothing written. Add --apply to write.');
}

main().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());
