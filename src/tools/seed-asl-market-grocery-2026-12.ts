import { db } from '../lib/db.js';

/**
 * Owner request 2026-12-15: more Asl Market (slug asl-market) goods. Source: 130 shop photos the owner uploaded to his Telegram
 * "Saved Messages" on 2026-12-15 13:11-13:17 (photos 17-146 of that chat), read one by one; the owner said "topganlaringni va aniq
 * bo'lganlarini qo'sh": only lines whose name AND price were clear on the shelf label go in.
 *
 * Reading notes:
 * - Loose goods are sold by weight in the shop (label = price per kg); they are added as "(1 kg)" items at that price.
 * - Left out (no price on the photo or not clear): Makiz pasta 400 g (two shelf prices 9 000 / 16 000), Makiz gorox 750 g, Rollton,
 *   three Hot Lunch flavours, Buldak cup, Marinelle cherry / assorti, Lyubimaya Xozyayka 5 L, Angel / Aldanamaya yeast, salt, soda,
 *   matches, all Ermak seeds, birthday candles / lantern / cups, Mummy dummies, Babkiny seeds, Korum Plus powders.
 * - Left out as unsure: loose "shakar", "un", white sugar cubes, "parvarda", "bug'doy/perlovka" 8 000 (no name on the weight label),
 *   loose teas (the owner has to say the pack size first), Divo Altaya 5 L (label says "Zabava"), Redi 1 L at 6 000, Chortoq apelsin
 *   28 000, Tropic (volume unknown).
 * - Fanta 1 L is already in "Ichimliklar" (same 12 000): kept as it is.
 * - Each juice / drink flavour is its own dish so the customer can choose it.
 *
 * Idempotent: a group that exists by name is reused (new dishes go after its last one); a dish whose name already exists in Asl Market
 * (any group, case-insensitive) is kept untouched. Prints the plan unless --apply is given.
 * No release needed: bash .claude/skills/menu-import/scripts/run-tool-on-prod.sh src/tools/seed-asl-market-grocery-2026-12.ts [--apply]
 */
const APPLY = process.argv.includes('--apply');
const ACTOR = 'owner-menu-import-20261215';
const SLUG = 'asl-market';
const log = (msg: string): void => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${msg}`);

type Dish = [name: string, priceSom: number];
const flavours = (brand: string, size: string, price: number, names: string[]): Dish[] => names.map(f => [`${brand} ${f} ${size}`, price]);

const MENU: Array<{ category: string; dishes: Dish[] }> = [
  { category: 'Yormalar va dukkaklilar', dishes: [
    ['Guruch "UzRice Alanga" 950 g', 21_000],
    ['Guruch (1 kg)', 23_000],
    ['Guruch maydalangan (1 kg)', 13_000],
    ['Mosh "UzRice" 950 g', 25_990],
    ['Mosh (1 kg)', 19_000],
    ['No‘xat "UzRice" 950 g', 38_500],
    ['No‘xat yormasi "UzRice" 950 g', 15_990],
    ['No‘xat yormasi (1 kg)', 9_000],
    ['Grechka "Millagro" 700 g', 14_000],
    ['Grechka (1 kg)', 16_000],
    ['Qizil yasmiq "Millagro" 700 g', 16_000],
    ['Yasmiq "UzRice" 950 g', 24_000],
    ['Loviya "UzRice" 850 g', 23_000],
    ['Oq loviya (1 kg)', 28_880],
    ['Tariq "Millagro" 700 g', 13_000],
    ['Tariq "UzRice" 950 g', 19_000],
    ['Perlovka "Millagro" 800 g', 10_000],
    ['Perlovka "UzRice" 950 g', 13_000],
    ['Go‘ja "Millagro" 700 g', 14_000],
    ['Suli yormasi "Millagro" 400 g', 8_000],
    ['Suli yormasi "UzRice" 500 g', 11_000],
    ['Suli yormasi (1 kg)', 12_000],
    ['Manniy yorma "Kichkintoy" 600 g', 10_000],
  ] },
  { category: 'Un, makaron, lapsha', dishes: [
    ['Un "Sam-Pasta" oliy nav 1 kg', 12_000],
    ['Lapsha "Makiz" 500 g', 8_990],
    ['Lapsha "Marjona" 200 g', 5_000],
    ['Makaron "Bran & Diet" 450 g', 19_990],
    ['Makaron "Bottega del Sole" 400 g', 6_990],
    ['Fetuchini "Bottega del Sole" 500 g', 8_990],
    ['Makaron rojki (1 kg)', 9_000],
    ['Makaron prujinka (1 kg)', 9_000],
    ['Makaron spiral (1 kg)', 9_000],
  ] },
  { category: 'Tez tayyor taomlar', dishes: [
    ['Hot Lunch sousli 90 g', 5_000],
    ['Hot Lunch achchiq tovuq 90 g', 4_000],
    ['Shin Ramyun "Nongshim" 120 g', 18_000],
    ['Fish Rice lapsha (stakan) 122 g', 15_990],
    ...flavours('Tokpokki "Wonder Pokki"', '120 g', 29_990, ['Jjajang', 'Rose', 'Super Hot Spicy']),
  ] },
  { category: 'Konservalar', dishes: [
    ['Tomat pastasi "O‘rikzor" 0.43 L', 17_000],
    ['Kabachok ikrasi "Marinelle" 430 g', 19_000],
    ['Marinadlangan pomidor "Marinelle" 720 ml', 15_000],
  ] },
  { category: 'O‘simlik yog‘i', dishes: [
    ['Kungaboqar yog‘i "Milter" 1 L', 23_000],
    ['Kungaboqar yog‘i "Milter" 3 L', 66_000],
    ['Kungaboqar yog‘i "Milter" 5 L', 110_000],
    ['Kungaboqar yog‘i "Sloboda" 1 L', 29_990],
    ['Kungaboqar yog‘i "Sloboda" 5 L', 148_000],
    ['Kungaboqar yog‘i "Shchedraya Osen" 5 L', 105_000],
    ['Kungaboqar yog‘i "Donskoy Yantar" 5 L', 118_000],
    ['Paxta yog‘i 2 L', 35_000],
  ] },
  { category: 'Navvot', dishes: [
    ['Navvot (1 kg)', 18_000],
    ['Navvot tayoqcha (1 kg)', 29_900],
  ] },
  { category: 'Sharbatlar', dishes: [
    ...flavours('Sharbat "Meva"', '1 L', 9_900, ['yashil olma', 'nok', 'qulupnay-limon']),
    ...flavours('Sharbat "Bliss"', '1 L', 12_990, ['olcha', 'o‘rik', 'olma-banan']),
    ...flavours('Sharbat "Sochnaya Dolina"', '1 L', 12_990, ['olcha', 'multifrukt', 'olma-barbaris']),
    ...flavours('Sharbat "DaDa"', '1 L', 15_000, ['rezavor mors', 'olma']),
    ...flavours('Sharbat "Moy"', '0.95 L', 16_000, ['shaftoli-olma', 'multifrukt']),
    ...flavours('Sharbat "Viko Premium"', '1 L', 16_000, ['ekzotik', 'multimeva']),
    ...flavours('Ichimlik "Behamad"', '1 L', 16_000, ['shaftoli', 'apelsin']),
    ...flavours('Kompot "Vostochnyy Sad"', '1 L', 18_000, ['olcha', 'limon', 'behi']),
    ['Sharbat "Chortoq Premium" olma 1 L', 19_990],
    ['Sharbat "Dobryy" olma 1 L', 20_990],
    ...flavours('Sharbat "Rich"', '1 L', 28_990, ['olcha', 'multifrukt', 'olma']),
  ] },
  { category: 'Ichimliklar', dishes: [
    ...flavours('Flavis', '0.5 L', 6_000, ['anor', 'mojito-qulupnay']),
    ...flavours('Micco', '', 12_000, ['olcha', 'anor', 'banan-qulupnay']).map(([n, p]): Dish => [n.trimEnd(), p]),
    ...flavours('Ays Tea', '', 12_000, ['o‘rmon mevalari', 'shaftoli']).map(([n, p]): Dish => [n.trimEnd(), p]),
    ...flavours('Limonad "Chernogolovka"', '0.5 L', 12_000, ['dyushes', 'limonad', 'laym-limon']),
    ...flavours('Limonad "Natakhtari"', '0.5 L', 15_000, ['feyxoa', 'krem-soda']),
    ...flavours('Limonad "Blanc Bleu"', '0.5 L', 16_000, ['Duchess', 'tarxun', 'mojito']),
  ] },
  { category: 'Kir yuvish vositalari', dishes: [
    ['Kir yuvish kukuni "Tide" 3 kg', 83_000],
    ['Kir yuvish kukuni "Ariel" 3 kg', 88_000],
    ['Kir yuvish kukuni "Ariel" 2.5 kg', 67_000],
    ['Kir yuvish kukuni "Persil Color" 3 kg', 79_900],
    ['Bolalar kir kukuni "Ya rodilsya" 2.4 kg', 59_000],
    ['Suyuq kir yuvish vositasi "Ariel"', 89_500],
    ['Qora kiyim uchun "Perwoll"', 54_990],
  ] },
];

const som = (n: number): string => n.toLocaleString('ru-RU');

async function main(): Promise<void> {
  const names = MENU.flatMap(g => g.dishes.map(d => d[0].toLowerCase()));
  const dup = names.find((n, i) => names.indexOf(n) !== i);
  if (dup) throw new Error(`duplicate name in MENU: ${dup}`);

  const r = await db.restaurant.findUnique({ where: { slug: SLUG }, select: { id: true, name: true, isActive: true, isPaused: true } });
  if (!r) { log(`no restaurant with slug "${SLUG}": nothing written`); return; }
  log(`${r.name}: active=${r.isActive} paused=${r.isPaused}`);

  let nextCatPos = ((await db.category.aggregate({ where: { restaurantId: r.id }, _max: { position: true } }))._max.position ?? -1) + 1;
  let made = 0; let kept = 0; let newGroups = 0;
  for (const group of MENU) {
    let cat = await db.category.findFirst({ where: { restaurantId: r.id, name: group.category }, select: { id: true } });
    let pos = cat ? ((await db.product.aggregate({ where: { categoryId: cat.id }, _max: { position: true } }))._max.position ?? 0) : 0;
    log(cat ? `group "${group.category}" exists: new dishes go after position ${pos}` : `group "${group.category}" NEW at position ${nextCatPos}`);
    if (!cat) {
      newGroups++;
      if (APPLY) cat = await db.category.create({ data: { restaurantId: r.id, name: group.category, position: nextCatPos }, select: { id: true } });
      nextCatPos++;
    }
    for (const [name, priceSom] of group.dishes) {
      const exists = await db.product.findFirst({ where: { restaurantId: r.id, name: { equals: name, mode: 'insensitive' }, archivedAt: null }, select: { priceSom: true } });
      if (exists) { kept++; log(`   = ${name} (already there, ${som(exists.priceSom)} so‘m, kept)`); continue; }
      made++; pos++;
      log(`   + ${name} — ${som(priceSom)} so‘m`);
      if (!APPLY || !cat) continue;
      const p = await db.product.create({ data: { restaurantId: r.id, categoryId: cat.id, name, priceSom, position: pos } });
      await db.catalogEvent.create({ data: { restaurantId: r.id, entity: 'PRODUCT', entityId: p.id, action: 'PRODUCT_CREATED', actorSessionId: ACTOR, after: { name, priceSom } } });
    }
  }
  log(`${r.name}: ${newGroups} new groups, ${made} new dishes, ${kept} already there (kept)`);
  if (APPLY) await db.adminAuditEvent.create({ data: { actorId: ACTOR, action: 'MENU_IMPORT', targetType: 'Restaurant', targetId: r.id, details: { source: 'telegram-photos-2026-12-15', groups: newGroups, dishes: made, kept } } });
  if (!APPLY) console.log('Nothing written. Add --apply to write.');
}

main().catch(e => { console.error('[FAILED]', e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => db.$disconnect());
