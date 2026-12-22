import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { db } from '../lib/db.js';

/**
 * Owner request 2026-12-17 (Xusniddin osh): flexible takeaway container pricing by osh count:
 * a small one holds 1 osh (3 000 so'm), a big one holds 3 osh (5 000 so'm). Linked only to osh dishes (not Gumma).
 *
 * Idempotent, prints the plan unless --apply is given:
 *  - base packaging becomes "Soboy idish", 3 000, capacity 1 (created if missing);
 *  - second packaging "Katta soboy idish", 5 000, capacity 3, is created as its bigger size (or updated when it exists);
 *  - each container gets its icon (prisma/seed-assets/soboy-idish-{kichik,katta}.png), keeping any restaurant-set picture unless --force-image;
 *  - active osh dishes (/\bosh\b/i) are linked to the base packaging.
 * --off clears capacity on the base and switches off the bigger size(s).
 * Run on production (plan / --apply):
 *   bash .claude/skills/menu-import/scripts/run-tool-on-prod.sh src/tools/xusniddin-packaging-sizes-2026-12.ts [--apply] [--off] [--force-image]
 */
const APPLY = process.argv.includes('--apply');
const OFF = process.argv.includes('--off');
const FORCE_IMAGE = process.argv.includes('--force-image');
const SLUG = 'xusniddin-osh';
const ACTOR = 'owner-xusniddin-packaging-20261217';
const SMALL = { name: 'Soboy idish', priceSom: 3000, capacity: 1, icon: 'soboy-idish-kichik.png' };
const BIG = { name: 'Katta soboy idish', priceSom: 5000, capacity: 3, icon: 'soboy-idish-katta.png' };
const log = (msg: string): void => console.log(`${APPLY ? '[APPLY]' : '[PLAN] '} ${msg}`);

type Row = { id: string; name: string; priceSom: number; isAvailable: boolean; packagingCapacity: number | null; packagingBaseId: string | null };
const pick = { id: true, name: true, priceSom: true, isAvailable: true, packagingCapacity: true, packagingBaseId: true } as const;
const snap = (p: Row) => ({ name: p.name, priceSom: p.priceSom, isAvailable: p.isAvailable, packagingCapacity: p.packagingCapacity, packagingBaseId: p.packagingBaseId });

async function change(restaurantId: string, before: Row, data: Partial<Omit<Row, 'id'>>): Promise<void> {
  const keys = (Object.keys(data) as Array<keyof typeof data>).filter(k => data[k] !== before[k]);
  if (!keys.length) { log(`"${before.name}": already as wanted, kept`); return; }
  log(`"${before.name}": ${keys.map(k => `${k} ${JSON.stringify(before[k])} -> ${JSON.stringify(data[k])}`).join(', ')}`);
  if (!APPLY) return;
  await db.$transaction(async tx => {
    const after = await tx.product.update({ where: { id: before.id }, data: { ...data, version: { increment: 1 } }, select: pick });
    await tx.catalogEvent.create({ data: { restaurantId, entity: 'PRODUCT', entityId: before.id, action: 'PRODUCT_UPDATED', actorSessionId: ACTOR, before: snap(before), after: snap(after) } });
  });
}

/** Sets the container's icon (PNG, transparent background) unless it already has it, or has a picture of its own and --force-image is not given. */
async function icon(restaurantId: string, productId: string, label: string, file: string): Promise<void> {
  const data = readFileSync(resolve(process.cwd(), 'prisma/seed-assets', file));
  const sha256 = createHash('sha256').update(data).digest('hex');
  const cur = await db.productImage.findUnique({ where: { productId }, select: { sha256: true, version: true } });
  if (cur?.sha256 === sha256) { log(`"${label}": icon already set, kept`); return; }
  if (cur && !FORCE_IMAGE) { log(`"${label}": has its own picture (version ${cur.version}), kept (--force-image replaces it)`); return; }
  log(`"${label}": icon ${file} (${data.length} bytes)${cur ? ` replaces version ${cur.version}` : ''}`);
  if (!APPLY) return;
  const version = (cur?.version ?? 0) + 1;
  const img = { mime: 'image/png', data: Uint8Array.from(data), sha256 };
  await db.$transaction(async tx => {
    await tx.productImage.upsert({ where: { productId }, create: { productId, ...img, version }, update: { ...img, version } });
    await tx.catalogEvent.create({ data: { restaurantId, entity: 'PRODUCT', entityId: productId, action: 'PRODUCT_IMAGE_SET', actorSessionId: ACTOR, after: { source: `prisma/seed-assets/${file} (drawn icon)`, version } } });
  });
}

async function main(): Promise<void> {
  const r = await db.restaurant.findUnique({ where: { slug: SLUG }, select: { id: true, name: true } });
  if (!r) throw new Error(`restaurant ${SLUG} not found`);

  const activeDishes = await db.product.findMany({
    where: { restaurantId: r.id, isPackaging: false, archivedAt: null },
    select: { id: true, name: true, packagingProductId: true },
    orderBy: { name: 'asc' },
  });
  const oshDishes = activeDishes.filter(p => /\bosh\b/i.test(p.name));
  if (!oshDishes.length) throw new Error(`${r.name}: no active osh dishes found`);
  const untouched = activeDishes.filter(p => !/\bosh\b/i.test(p.name));
  log(`${r.name}: dishes to link: ${oshDishes.map(d => d.name).join(', ')}; untouched: ${untouched.map(d => d.name).join(', ') || 'none'}`);

  const linkedBaseIds = [...new Set(oshDishes.map(d => d.packagingProductId).filter((id): id is string => id !== null))];
  if (linkedBaseIds.length > 1) {
    throw new Error(`${r.name}: expected osh dishes to share at most one packaging, found ${linkedBaseIds.length}`);
  }

  let base: Row | null = null;
  if (linkedBaseIds.length === 1) {
    base = await db.product.findFirst({ where: { id: linkedBaseIds[0]!, restaurantId: r.id, isPackaging: true, archivedAt: null }, select: pick });
    if (!base) throw new Error(`${r.name}: the linked packaging is missing, archived or not a packaging product`);
  } else {
    base = await db.product.findFirst({
      where: { restaurantId: r.id, isPackaging: true, archivedAt: null, packagingBaseId: null, name: SMALL.name },
      select: pick,
    });
  }

  if (OFF) {
    if (!base) { log(`${r.name}: no base packaging to turn off`); return; }
    const bigger = await db.product.findMany({ where: { restaurantId: r.id, isPackaging: true, archivedAt: null, packagingBaseId: base.id }, select: pick, orderBy: { createdAt: 'asc' } });
    await change(r.id, base, { packagingCapacity: null });
    for (const b of bigger) await change(r.id, b, { isAvailable: false });
    return;
  }

  if (base) {
    await change(r.id, base, { name: SMALL.name, priceSom: SMALL.priceSom, packagingCapacity: SMALL.capacity, isAvailable: true });
    await icon(r.id, base.id, SMALL.name, SMALL.icon);
  } else {
    log(`${r.name}: create "${SMALL.name}" ${SMALL.priceSom} (capacity ${SMALL.capacity})`);
    const smallData = readFileSync(resolve(process.cwd(), 'prisma/seed-assets', SMALL.icon));
    if (!APPLY) {
      log(`"${SMALL.name}": icon ${SMALL.icon} (${smallData.length} bytes)`);
    } else {
      base = await db.$transaction(async tx => {
        const p = await tx.product.create({
          data: { restaurantId: r.id, name: SMALL.name, priceSom: SMALL.priceSom, isPackaging: true, packagingCapacity: SMALL.capacity },
          select: pick,
        });
        await tx.catalogEvent.create({ data: { restaurantId: r.id, entity: 'PRODUCT', entityId: p.id, action: 'PRODUCT_CREATED', actorSessionId: ACTOR, after: { ...snap(p), isPackaging: true } } });
        return p;
      });
      await icon(r.id, base.id, SMALL.name, SMALL.icon);
    }
  }

  const bigger = base
    ? await db.product.findMany({ where: { restaurantId: r.id, isPackaging: true, archivedAt: null, packagingBaseId: base.id }, select: pick, orderBy: { createdAt: 'asc' } })
    : [];
  const bigExisting = bigger.find(b => b.packagingCapacity === BIG.capacity) ?? bigger[0];
  if (bigExisting) {
    await change(r.id, bigExisting, { name: BIG.name, priceSom: BIG.priceSom, packagingCapacity: BIG.capacity, isAvailable: true });
    await icon(r.id, bigExisting.id, BIG.name, BIG.icon);
  } else {
    log(`${r.name}: create "${BIG.name}" ${BIG.priceSom} (capacity ${BIG.capacity}, bigger size of "${SMALL.name}")`);
    const bigData = readFileSync(resolve(process.cwd(), 'prisma/seed-assets', BIG.icon));
    if (!APPLY) {
      log(`"${BIG.name}": icon ${BIG.icon} (${bigData.length} bytes)`);
    } else {
      const createdBig = await db.$transaction(async tx => {
        const p = await tx.product.create({
          data: { restaurantId: r.id, name: BIG.name, priceSom: BIG.priceSom, isPackaging: true, packagingCapacity: BIG.capacity, packagingBaseId: base!.id },
          select: pick,
        });
        await tx.catalogEvent.create({ data: { restaurantId: r.id, entity: 'PRODUCT', entityId: p.id, action: 'PRODUCT_CREATED', actorSessionId: ACTOR, after: { ...snap(p), isPackaging: true } } });
        return p;
      });
      await icon(r.id, createdBig.id, BIG.name, BIG.icon);
    }
  }

  for (const d of oshDishes) {
    if (base && d.packagingProductId === base.id) {
      log(`"${d.name}": already linked to "${SMALL.name}", kept`);
      continue;
    }
    log(`"${d.name}": packagingProductId ${JSON.stringify(d.packagingProductId)} -> "${SMALL.name}"`);
    if (!APPLY) continue;
    await db.$transaction(async tx => {
      const after = await tx.product.update({
        where: { id: d.id },
        data: { packagingProductId: base!.id, version: { increment: 1 } },
        select: { packagingProductId: true },
      });
      await tx.catalogEvent.create({
        data: {
          restaurantId: r.id,
          entity: 'PRODUCT',
          entityId: d.id,
          action: 'PRODUCT_UPDATED',
          actorSessionId: ACTOR,
          before: { packagingProductId: d.packagingProductId },
          after: { packagingProductId: after.packagingProductId },
        },
      });
    });
  }
}

try {
  await main();
  if (!APPLY) console.log('Nothing written. Add --apply to write.');
} catch (err) {
  console.error('[FAILED]', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally { await db.$disconnect(); }
