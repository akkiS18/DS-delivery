import { db } from '../lib/db.js';

/**
 * Owner request 2026-12-19: the menu of "Temurbek restoran" (slug temurbek-restoran), from the owner's typed list (newest prices) and two
 * photos of the printed menu. The typed list wins where both have a dish; dishes only on the photos keep the printed price.
 * Also archives the placeholder dish "test" (10 000) that was the only product of the restaurant.
 * Idempotent: a category / dish that already exists (same name) is kept as it is, so a price the restaurant changed in its app stays.
 * Prints the plan unless --apply is given; nothing is written unless the restaurant with the slug exists.
 *
 * Reading notes (check these with the restaurant):
 *  - Removed by the owner's list ("o'chiriladi"): Barbekyu shirboz (1 kg) 250 000, Sirlik kofte 40 000.
 *  - Price changed against the printed menu: Meva assorti 60/100 -> 80/120, Svejiy 12 -> 18, Chiroqchi 15 -> 22, Kuskavoy mol (katta) 56 -> 60,
 *    Kuskavoy shirboz (katta) 58 -> 60, Tovuq barbekyu 70 -> 65, Uyg'urcha jiz 240 -> 245, Vaguri jiz 270 -> 265, Baliq 75 -> 65.
 *  - Both kept: "Somsa (katta)" 15 000 (photo) next to "Somsa qovurg'a" 20 000 (list); "Chakki" 10 000 (photo) next to "Chakki turp" 12 000
 *    (list); "Zelen assorti" (photo, greens) next to "Salyoniy assorti" (list, pickles), both 15 000.
 *  - "Temurbek go'shtlik assorti 0.5" is taken as half a portion. The jiz dishes and Qashqadaryo Tandir have no weight on the menu.
 *  - One printed line, two dishes: "Moxito (Qulupnay Klassik)" and "Gorilla, Flash". "Sok" / "Sok Viko" / "Ayron" have no volume printed.
 */
const APPLY = process.argv.includes('--apply');
const ACTOR = 'owner-menu-import-20261219';
const SLUG = 'temurbek-restoran';
const log = (msg: string): void => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${msg}`);

type Dish = [name: string, priceSom: number, description?: string];

const MENU: Array<{ category: string; dishes: Dish[] }> = [
  { category: '1-ovqatlar', dishes: [
    ['Mastava (0,7)', 27_000],
    ['Mastava (1)', 33_000],
    ['Qaynatma sho‘rva (0,7)', 27_000],
    ['Qaynatma sho‘rva (1)', 33_000],
    ['G‘ilak sho‘rva (0,7)', 27_000],
    ['G‘ilak sho‘rva (1)', 33_000],
    ['Achchiq say', 35_000],
    ['Pachoq say', 38_000],
    ['Osh (0,7)', 30_000],
    ['Osh (1)', 40_000],
  ] },
  { category: '2-ovqatlar', dishes: [
    ['Somsa (kichik)', 12_000],
    ['Somsa (katta)', 15_000],
    ['Somsa qovurg‘a', 20_000],
    ['Manti', 10_000],
    ['File jiz', 230_000],
    ['Uyg‘urcha jiz', 245_000],
    ['Qarshi jiz', 250_000],
    ['Vaguri jiz (shirboz)', 265_000],
    ['Qashqadaryo Tandir', 270_000],
    ['Temurbek go‘shtlik assorti', 450_000],
    ['Temurbek go‘shtlik assorti (0,5)', 250_000],
    ['Baliq (1 kg)', 65_000],
    ['KFC (1 kg)', 79_000],
    ['Uyg‘urcha tovuq', 85_000],
    ['Fri', 15_000],
  ] },
  { category: 'Shashliklar', dishes: [
    ['Kuskavoy mol (katta)', 60_000],
    ['Kuskavoy mol (kichik)', 30_000],
    ['Kuskavoy shirboz (katta)', 60_000],
    ['Kuskavoy shirboz (kichik)', 30_000],
    ['Farsh (katta)', 50_000],
    ['Farsh (kichik)', 25_000],
    ['Marvarid', 35_000],
    ['Kolbaski', 28_000],
    ['Dumba shashlik', 25_000],
    ['Tovuq', 25_000],
    ['Tovuq barbekyu (1 kg)', 65_000],
    ['Pomidor shashlik', 10_000],
  ] },
  { category: 'Assorti', dishes: [
    ['Zelen assorti', 15_000],
    ['Ovoshnoy assorti (katta)', 35_000],
    ['Meva assorti (kichik)', 80_000],
    ['Meva assorti (katta)', 120_000],
    ['Yaxna assorti (kichik)', 100_000],
    ['Yaxna assorti (katta)', 130_000],
  ] },
  { category: 'Salatlar', dishes: [
    ['Svejiy', 18_000],
    ['Chakki', 10_000],
    ['Chakki turp', 12_000],
    ['Chiroqchi', 22_000],
    ['Salyoniy', 12_000],
    ['Salyoniy assorti', 15_000],
    ['Bahor salati', 15_000],
    ['Gurman', 30_000],
    ['Mevali salat', 30_000],
    ['Viktoria', 35_000],
    ['Imperial', 35_000],
    ['Vdoxnavinya', 35_000],
    ['Grechiski', 35_000],
    ['Sezar', 35_000],
    ['Pekin', 35_000],
    ['Arabskiy', 35_000],
    ['Aristokrat', 35_000],
    ['Temurbek salati', 35_000],
  ] },
  { category: 'Ichimliklar', dishes: [
    ['Coca-Cola 0,5 L', 8_000],
    ['Coca-Cola 1 L', 13_000],
    ['Coca-Cola 1,5 L', 16_000],
    ['Coca-Cola 2 L', 20_000],
    ['Fanta 0,5 L', 8_000],
    ['Fanta 1 L', 13_000],
    ['Fanta 1,5 L', 16_000],
    ['Fanta 2 L', 20_000],
    ['Pepsi 1,5 L', 16_000],
    ['Sprite 1 L', 13_000],
    ['Sprite 1,5 L', 16_000],
    ['Moxito (klassik)', 30_000],
    ['Moxito (qulupnay)', 30_000],
    ['Sok', 15_000],
    ['Sok Viko', 20_000],
    ['Gorilla', 15_000],
    ['Flash', 15_000],
    ['Ayron', 20_000],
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
  // The placeholder goes last, so the live menu is never empty. Products are archived, never hard-deleted.
  const tests = await db.product.findMany({ where: { restaurantId: r.id, name: 'test', archivedAt: null }, select: { id: true, name: true, priceSom: true } });
  for (const t of tests) {
    log(`archive placeholder "${t.name}" — ${t.priceSom} so‘m`);
    if (!APPLY) continue;
    await db.product.update({ where: { id: t.id }, data: { archivedAt: new Date(), isAvailable: false, version: { increment: 1 } } });
    await db.catalogEvent.create({ data: { restaurantId: r.id, entity: 'PRODUCT', entityId: t.id, action: 'PRODUCT_ARCHIVED', actorSessionId: ACTOR, before: { name: t.name, priceSom: t.priceSom }, after: { archived: true } } });
  }
  log(`${r.name} (${r.slug}): ${madeCats} new categories, ${madeDishes} new dishes, ${keptDishes} already there (kept)`);
  if (APPLY) await db.adminAuditEvent.create({ data: { actorId: ACTOR, action: 'MENU_IMPORT', targetType: 'Restaurant', targetId: r.id, details: { categories: madeCats, dishes: madeDishes, kept: keptDishes, archivedPlaceholders: tests.length } } });
  if (!APPLY) console.log('Nothing written. Add --apply to write.');
}

main().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());
