import 'dotenv/config';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { db } from '../lib/db.js';
import { restaurantCards, restaurantMenu } from '../modules/miniapp/views.js';

const TAG = `kind-${Date.now().toString(36)}`;
after(async () => {
  await db.product.deleteMany({ where: { restaurant: { slug: { startsWith: TAG } } } });
  await db.restaurant.deleteMany({ where: { slug: { startsWith: TAG } } });
  await db.$disconnect();
});

test('a new place is a restaurant; a shop says so in the list and in its menu', async () => {
  const cafe = await db.restaurant.create({ data: { slug: `${TAG}-cafe`, name: `${TAG} cafe` } });
  const shop = await db.restaurant.create({ data: { slug: `${TAG}-shop`, name: `${TAG} shop`, kind: 'SHOP', products: { create: { name: 'Non', priceSom: 5000 } } } });
  assert.equal(cafe.kind, 'RESTAURANT');
  const cards = await restaurantCards([cafe.id, shop.id]);
  assert.deepEqual(Object.fromEntries(cards.map(c => [c.slug, c.kind])), { [`${TAG}-cafe`]: 'RESTAURANT', [`${TAG}-shop`]: 'SHOP' });
  assert.equal((await restaurantMenu(shop.slug))?.restaurant.kind, 'SHOP');
});
