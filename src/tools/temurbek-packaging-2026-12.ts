import { db } from '../lib/db.js';
import { packagingUnits, type PackSize } from '../modules/promotions/rules.js';

/**
 * Owner request 2026-12-27 (Temurbek): dishes that need a takeaway container get "Soboy idish" 5 000 so'm added by the program; fish needs a
 * big one, 8 000 so'm. The reason was the last order (GDQ2D): Fri + Farsh (katta) + a drink, no container charged.
 *
 * Three containers (names are unique per restaurant):
 *  - "Soboy idish" 5 000, one per portion: soups, osh, salads, assorti, chicken, the jiz / tandir / meat dishes;
 *  - "Soboy idish (quruq taom)" 5 000, shared: up to SHARED portions of shashlik / fri / manti go into one, so 5 skewers do not cost 5 containers;
 *  - "Katta soboy idish" 8 000, one per fish (1 kg).
 * No container: somsa (paper bag) and drinks. Which dish goes where, and SHARED, are my reading of the menu, not the owner's words.
 *
 * Idempotent, prints the plan unless --apply is given. Refuses when a listed dish is missing or already has another packaging.
 * --off unlinks the dishes and switches the containers off.
 *   bash .claude/skills/menu-import/scripts/run-tool-on-prod.sh src/tools/temurbek-packaging-2026-12.ts [--apply] [--off]
 */
const APPLY = process.argv.includes('--apply');
const OFF = process.argv.includes('--off');
const SLUG = 'temurbek-restoran';
const ACTOR = 'owner-temurbek-packaging-20261227';
const SHARED = 4;
type Pack = { name: string; priceSom: number; capacity: number | null; dishes: string[] };
const PACKS: Pack[] = [
  { name: 'Soboy idish', priceSom: 5000, capacity: null, dishes: [
    'Mastava (0,7)', 'Mastava (1)', 'Qaynatma sho‘rva (0,7)', 'Qaynatma sho‘rva (1)', 'G‘ilak sho‘rva (0,7)', 'G‘ilak sho‘rva (1)', 'Achchiq say', 'Osh (1)',
    'File jiz', 'Uyg‘urcha jiz', 'Qarshi jiz', 'Vaguri jiz (shirboz)', 'Qashqadaryo Tandir', 'Temurbek go‘shtlik assorti', 'Temurbek go‘shtlik assorti (0,5)',
    'KFC (1 kg)', 'Uyg‘urcha tovuq', 'Tovuq barbekyu (1 kg)',
    'Zelen assorti', 'Ovoshnoy assorti (katta)', 'Meva assorti (kichik)', 'Meva assorti (katta)', 'Yaxna assorti (kichik)', 'Yaxna assorti (katta)',
    'Svejiy', 'Chakki', 'Chakki turp', 'Chiroqchi', 'Salyoniy', 'Salyoniy assorti', 'Bahor salati', 'Gurman', 'Mevali salat', 'Viktoria', 'Imperial',
    'Vdoxnavinya', 'Grechiski', 'Sezar', 'Pekin', 'Arabskiy', 'Aristokrat', 'Temurbek salati',
  ] },
  { name: 'Soboy idish (quruq taom)', priceSom: 5000, capacity: SHARED, dishes: [
    'Kuskavoy mol (katta)', 'Kuskavoy mol (kichik)', 'Kuskavoy shirboz (katta)', 'Kuskavoy shirboz (kichik)', 'Farsh (katta)', 'Farsh (kichik)',
    'Kolbaski', 'Dumba shashlik', 'Tovuq', 'Pomidor shashlik', 'Fri', 'Manti',
  ] },
  { name: 'Katta soboy idish', priceSom: 8000, capacity: null, dishes: ['Baliq (1 kg)'] },
];
const log = (msg: string): void => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${msg}`);
const pick = { id: true, name: true, priceSom: true, isAvailable: true, isPackaging: true, packagingCapacity: true } as const;

/** What the server's own rule would add to a basket of these dishes ("3 x Farsh"), printed so the plan can be read as money. */
function example(basket: Record<string, number>): string {
  const packOf = (dish: string): Pack | undefined => PACKS.find(p => p.dishes.includes(dish));
  const lines = Object.entries(basket).map(([dish, quantity]) => ({ quantity, packagingProductId: packOf(dish)?.name ?? null }));
  const sizes = new Map<string, PackSize[]>(PACKS.map(p => [p.name, [{ id: p.name, capacity: p.capacity ?? 1, priceSom: p.priceSom }]]));
  const units = [...packagingUnits(lines, sizes)];
  const sum = units.reduce((n, [name, q]) => n + q * PACKS.find(p => p.name === name)!.priceSom, 0);
  return `${Object.entries(basket).map(([d, q]) => `${q} x ${d}`).join(' + ')} -> ${units.map(([n, q]) => `${q} x ${n}`).join(', ') || 'no container'} = ${sum} so'm`;
}

async function main(): Promise<void> {
  const r = await db.restaurant.findUnique({ where: { slug: SLUG }, select: { id: true, name: true } });
  if (!r) throw new Error(`restaurant ${SLUG} not found`);
  const all = PACKS.flatMap(p => p.dishes);
  if (new Set(all).size !== all.length) throw new Error('a dish is listed twice');

  const packs = await db.product.findMany({ where: { restaurantId: r.id, name: { in: PACKS.map(p => p.name) }, archivedAt: null }, select: pick });
  const ordinary = packs.filter(p => !p.isPackaging);
  if (ordinary.length) throw new Error(`exists but is an ordinary dish: ${ordinary.map(p => p.name).join(', ')}`);
  const menu = await db.product.findMany({ where: { restaurantId: r.id, isPackaging: false, archivedAt: null }, select: { id: true, name: true, packagingProductId: true } });
  const missing = all.filter(n => !menu.some(d => d.name === n));
  if (missing.length) throw new Error(`dishes not found: ${missing.join(', ')}`);
  const ours = new Set(packs.map(p => p.id));
  const foreign = menu.filter(d => all.includes(d.name) && d.packagingProductId !== null && !ours.has(d.packagingProductId));
  if (foreign.length) throw new Error(`already have another packaging: ${foreign.map(d => d.name).join(', ')}`);

  await db.$transaction(async tx => {
    for (const want of PACKS) {
      const named = packs.find(p => p.name === want.name);
      let packId = named?.id ?? null;
      if (!named) {
        if (OFF) { log(`"${want.name}": does not exist, nothing to switch off`); continue; }
        log(`create "${want.name}" ${want.priceSom} so'm (${want.capacity ? `one per up to ${want.capacity} portions` : 'one per portion'})`);
        if (APPLY) {
          const p = await tx.product.create({ data: { restaurantId: r.id, name: want.name, priceSom: want.priceSom, isPackaging: true, packagingCapacity: want.capacity }, select: pick });
          await tx.catalogEvent.create({ data: { restaurantId: r.id, entity: 'PRODUCT', entityId: p.id, action: 'PRODUCT_CREATED', actorSessionId: ACTOR, after: p } });
          packId = p.id;
        }
      } else {
        const data = OFF ? { isAvailable: false } : { priceSom: want.priceSom, isAvailable: true, packagingCapacity: want.capacity };
        const changed = (Object.keys(data) as Array<keyof typeof named>).some(k => (data as Partial<typeof named>)[k] !== named[k]);
        log(`"${want.name}": ${changed ? JSON.stringify(data) : 'already as wanted, kept'}`);
        if (APPLY && changed) {
          const after = await tx.product.update({ where: { id: named.id }, data: { ...data, version: { increment: 1 } }, select: pick });
          await tx.catalogEvent.create({ data: { restaurantId: r.id, entity: 'PRODUCT', entityId: named.id, action: 'PRODUCT_UPDATED', actorSessionId: ACTOR, before: named, after } });
        }
      }
      const to = OFF ? null : packId;
      const todo = want.dishes.map(n => menu.find(d => d.name === n)!).filter(d => (OFF || packId !== null ? d.packagingProductId !== to : true));
      log(`   ${todo.length} of ${want.dishes.length} dishes to ${OFF ? 'unlink' : 'link'}${todo.length ? `: ${todo.map(d => d.name).join(', ')}` : ''}`);
      if (!APPLY) continue;
      for (const d of todo) {
        await tx.product.update({ where: { id: d.id }, data: { packagingProductId: to, version: { increment: 1 } } });
        await tx.catalogEvent.create({ data: { restaurantId: r.id, entity: 'PRODUCT', entityId: d.id, action: 'PRODUCT_UPDATED', actorSessionId: ACTOR, before: { packagingProductId: d.packagingProductId }, after: { packagingProductId: to } } });
      }
    }
  }, { timeout: 30_000 });

  log(`no container: ${menu.filter(d => !all.includes(d.name)).map(d => d.name).join(', ')}`);
  const baskets: Array<Record<string, number>> = [{ Fri: 1, 'Farsh (katta)': 1, 'Coca-Cola 1,5 L': 1 }, { 'Farsh (kichik)': 5 }, { 'Qaynatma sho‘rva (1)': 2, Sezar: 1 }, { 'Baliq (1 kg)': 2 }];
  for (const b of baskets) console.log(`  e.g. ${example(b)}`);
}

try {
  await main();
  if (!APPLY) console.log('Nothing written. Add --apply to write.');
} catch (err) {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally { await db.$disconnect(); }
