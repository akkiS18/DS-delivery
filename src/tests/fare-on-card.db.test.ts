import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { setAdminMessenger } from '../modules/admin-auth/messenger.js';
import { changeAddress, previewAddressChange, type AddressActor } from '../modules/courier/address-change.js';
import { scheduleCourierForOrder } from '../modules/courier/dispatch.js';
import { setKmTariff } from '../modules/courier/km-tariff.js';
import { taxiFareSom } from '../modules/courier/quote.js';
import { completeCourierDelivery, getCourierState } from '../modules/courier/runtime.js';
import { setCourierSettings } from '../modules/courier/settings.js';
import { switchOrderToCash } from '../modules/orders/cash.js';
import { quoteCheckout } from '../modules/orders/contract.js';
import { placeOrder } from '../modules/orders/service.js';
import { customerOrderView, loadCustomerOrder } from '../modules/miniapp/views.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { getRequest } from '../modules/taxi-app/service.js';
import { respondToTaxi } from '../modules/taxi/service.js';
import { renderOrderCard, type CardOrder } from '../bot/order-card.js';

// Card = food + way onto the platform's card, DS pays the driver (owner 2026-12-23). ds_delivery_test only, MOCK payments; settings are put back.
const ADMIN = String(randomInt(500000000001, 600000000000));
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;
const db = new PrismaClient();
const engine = new PaymentEngineV3(db, defaultOptions, () => {});
const nonce = randomUUID().slice(0, 8);
const keys = { OR: [{ key: { startsWith: 'km_tariff_' } }, { key: 'delivery_surge' }, { key: { startsWith: 'courier_' } }] };
const told: string[] = [];
let saved: Array<{ key: string; value: string }> = [], otherZones: string[] = [];
let pool = '', own = '', poolDish = '', ownDish = '', customerId = '', zoneId = '', companyId = '', courierId = '';
const REST = { pickupLat: 40.02904, pickupLng: 65.658476 };
const NEAR = { lat: 40.029693, lng: 65.673037 }, FAR = { lat: 40.036526, lng: 65.705471 };
const CENTRE = [[40.036058, 65.653396], [40.033652, 65.651633], [40.019821, 65.666254], [40.014903, 65.674606], [40.017587, 65.682059], [40.03446, 65.689595], [40.036524, 65.685586], [40.047279, 65.664371], [40.047774, 65.664073]];
const FOOD = 40_000;

before(async () => {
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  setAdminMessenger(async (_id: string, html: string) => { told.push(html); return 1 as never; });
  saved = await db.platformSetting.findMany({ where: keys, select: { key: true, value: true } });
  await db.platformSetting.deleteMany({ where: keys });
  otherZones = (await db.deliveryZone.findMany({ where: { isActive: true }, select: { id: true } })).map(z => z.id);
  await db.deliveryZone.updateMany({ where: { id: { in: otherZones } }, data: { isActive: false } });
  zoneId = (await db.deliveryZone.create({ data: { name: `Foc ${nonce}`, polygon: CENTRE, createdBy: ADMIN } })).id;
  await setKmTariff({ adminId: ADMIN, patch: { enabled: true } });
  const make = async (slug: string, collectsToPlatform: boolean) => {
    const id = (await db.restaurant.create({ data: { slug: `${slug}-${nonce}`, name: `${slug} ${nonce}`, pickupAddress: 'Markaz', collectsToPlatform, ...REST } })).id;
    return [id, (await db.product.create({ data: { restaurantId: id, name: 'Osh', priceSom: FOOD } })).id] as const;
  };
  [pool, poolDish] = await make('foc-pool', true);
  [own, ownDish] = await make('foc-own', false);
  customerId = (await db.customer.create({ data: { displayName: `Foc ${nonce}`, phone: '+998930000000' } })).id;
  companyId = (await db.taxiCompany.create({ data: { name: `Foc taxi ${nonce}`, operatorTelegramUserId: String(randomInt(600000000001, 700000000000)) } })).id;
  courierId = (await db.courier.create({ data: { name: `Foc ${nonce}`, phone: `+99890${randomInt(1000000, 9999999)}`, passwordHash: 'x', transport: 'MOTO', createdBy: ADMIN } })).id;
});
after(async () => {
  await db.order.deleteMany({ where: { restaurantId: { in: [pool, own] }, courierLedgerEntries: { none: {} } } }).catch(e => console.error('cleanup', e.message));
  await db.platformSetting.deleteMany({ where: keys });
  for (const s of saved) await db.platformSetting.create({ data: { ...s, updatedBy: 'test' } });
  if (zoneId) await db.deliveryZone.deleteMany({ where: { id: zoneId } });
  await db.deliveryZone.updateMany({ where: { id: { in: otherZones } }, data: { isActive: true } });
  await db.$disconnect();
});

const place = async (more: object = {}, at = NEAR, restaurantId = pool) => {
  const o = await placeOrder(engine, { restaurantId, customerId, phone: '+998930000000', addressText: 'Eski uy', deliveryLat: at.lat, deliveryLng: at.lng,
    items: [{ productId: restaurantId === pool ? poolDish : ownDish, quantity: 1 }], paymentMode: 'MOCK', paymentMethod: 'CARD', checkoutKey: randomUUID(), ...more } as Parameters<typeof placeOrder>[1]);
  return db.order.findUniqueOrThrow({ where: { id: o!.id }, include: { payment: true } });
};
const fareTo = async (at: typeof NEAR) => (await taxiFareSom(db, REST, at))!;
const onCard = async (at = NEAR) => { const fee = await fareTo(at); return { fee, o: await place({ expectedDeliveryFeeSom: fee, deliveryFeeOnCard: true }, at) }; };
const seen = async (id: string) => customerOrderView((await loadCustomerOrder({ customerId }, id))!);

test('checkout: the card takes food + way only when the app showed it and the platform collects', async () => {
  const fee = await fareTo(NEAR);
  const q = await quoteCheckout({ restaurantId: pool, items: [{ productId: poolDish, quantity: 1 }], ...NEAR }, { isTest: true });
  assert.ok(q.ok && q.fare?.ok);
  assert.deepEqual([q.fare.onCard, q.fare.som, q.totalSom], [true, fee, FOOD]);
  const q2 = await quoteCheckout({ restaurantId: own, items: [{ productId: ownDish, quantity: 1 }], ...NEAR }, { isTest: true });
  assert.ok(q2.ok && q2.fare?.ok && !q2.fare.onCard);

  const money = (o: Awaited<ReturnType<typeof place>>) => [o.totalSom, o.taxiFareSom, o.fareOnCardSom, Number(o.payment!.amountTiyin / 100n)];
  const { o } = await onCard();
  assert.deepEqual(money(o), [FOOD, fee, fee, FOOD + fee]);
  assert.deepEqual(money(await place({ expectedDeliveryFeeSom: fee })), [FOOD, fee, null, FOOD], 'an older app: at the door, as its screen says');
  assert.deepEqual(money(await place({ deliveryFeeOnCard: true })), [FOOD, fee, null, FOOD], 'no price was shown: nothing extra is charged');
  assert.deepEqual(money(await place({ expectedDeliveryFeeSom: fee, deliveryFeeOnCard: true, paymentMethod: 'CASH' })), [FOOD, fee, null, FOOD]);
  await assert.rejects(() => place({ expectedDeliveryFeeSom: fee, deliveryFeeOnCard: true }, NEAR, own), /NARX_OZGARGAN/, 'the restaurant has its own card');
  await assert.rejects(() => place({ expectedDeliveryFeeSom: fee - 500, deliveryFeeOnCard: true }), /NARX_OZGARGAN/);
});

test('the customer: one sum on the card, nothing at the door, in the app and in the bot', async () => {
  const { o, fee } = await onCard();
  await db.order.update({ where: { id: o.id }, data: { createdViaBot: true } });
  const v = await seen(o.id);
  assert.deepEqual([v.payment?.amountSom, v.delivery.feeSom, v.delivery.payAtDoor, v.delivery.onCardSom, v.delivery.doorSom], [FOOD + fee, fee, false, fee, 0]);
  const row = await db.order.findUniqueOrThrow({ where: { id: o.id }, include: { restaurant: true, items: true, payment: true, taxiDispatches: true, courierDeliveries: true } });
  const text = renderOrderCard({ ...row, restaurantName: row.restaurant.name } as unknown as CardOrder);
  assert.match(text, /Yetkazish — /);
  assert.doesNotMatch(text, /uni kuryerga berasiz/);
});

test('a queued card order moved to cash: the way is paid at the door again', async () => {
  const { o } = await onCard();
  await db.payment.update({ where: { orderId: o.id }, data: { status: 'QUEUED', cardId: null } });
  await db.order.update({ where: { id: o.id }, data: { createdViaBot: true } });
  const r = await switchOrderToCash(engine, { telegramUserId: '', orderId: o.id, customerId });
  const now = await db.order.findUniqueOrThrow({ where: { id: o.id }, include: { payment: true } });
  if (now.payment!.method !== 'CASH') assert.fail(`not switched: ${JSON.stringify(r)}`);
  assert.deepEqual([now.fareOnCardSom, Number(now.payment!.amountTiyin / 100n)], [null, FOOD]);
});

test('taxi: the operator is told that DS pays; the debt is written once', async () => {
  const { o, fee } = await onCard();
  await db.order.update({ where: { id: o.id }, data: { createdViaBot: true, status: 'READY', readyAt: new Date(), paymentIsTest: false } });
  await db.payment.update({ where: { orderId: o.id }, data: { status: 'CONFIRMED_MANUAL' } });
  const d = await db.taxiDispatch.create({ data: { orderId: o.id, taxiCompanyId: companyId, attemptNo: 1, status: 'ACCEPTED', dueAt: new Date() } });
  const v = (await getRequest(companyId, d.id))!;
  assert.deepEqual([v.fare.som, v.fare.paidBy, v.payment.method === 'CARD' && v.payment.dsPaysTaxi], [fee, 'DS', true]);
  assert.match(v.delivery.address, /mijozdan pul olmang/);
  const operator = (await db.taxiCompany.findUniqueOrThrow({ where: { id: companyId } })).operatorTelegramUserId!;
  const act = () => respondToTaxi({ actorTelegramId: operator, dispatchId: d.id, action: 'SENT' });
  assert.deepEqual((await Promise.all([act(), act()])).map(x => x.changed).sort(), [false, true]);
  const debts = await db.courierTaxiFallback.findMany({ where: { orderId: o.id } });
  assert.deepEqual(debts.map(x => [x.deliveryId, x.customerPaidFeeSom, x.paidAt]), [[null, fee, null]]);

  // The place changed: the card keeps its part, the customer hands over only the difference.
  const far = await fareTo(FAR);
  told.length = 0;
  await changeAddress({ actor: { kind: 'ADMIN', adminTelegramId: ADMIN, code: o.code }, ...FAR, expectedSom: far });
  const after1 = (await getRequest(companyId, d.id))!;
  assert.deepEqual([after1.fare.som, after1.fare.paidBy, after1.payment.method === 'CARD' && after1.payment.dsPaysTaxi === true], [far - fee, 'CUSTOMER', false]);
  assert.match(after1.delivery.address, /Mijozdan faqat .* oling, qolganini DS to‘laydi/);
  assert.match(told[0]!, /Eshik oldida olinadi/);
  const c = await seen(o.id);
  assert.deepEqual([c.delivery.feeSom, c.delivery.onCardSom, c.delivery.doorSom, c.payment?.amountSom], [far, fee, far - fee, FOOD + fee]);
});

test('DS courier: takes nothing at the door, DS owes him; after a changed address only the difference', async () => {
  const { o, fee } = await onCard();
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true } });
  await db.payment.update({ where: { orderId: o.id }, data: { status: 'CONFIRMED_MANUAL' } });
  await db.order.update({ where: { id: o.id }, data: { createdViaBot: true, status: 'READY', readyAt: new Date(), deliveryMode: 'COURIER', deliveryPreference: 'COURIER', courierFeeSom: fee, courierDsShareSom: 1_000 } });
  const row = await db.order.findUniqueOrThrow({ where: { id: o.id }, include: { payment: true } });
  await db.$transaction(tx => scheduleCourierForOrder(tx, row, 'READY', new Date()));
  const made = await db.courierDelivery.findFirstOrThrow({ where: { orderId: o.id } });
  assert.deepEqual([made.deliveryFeeSom, made.feeCashSom, made.foodCashSom], [fee, 0, 0]);
  await db.courierDelivery.update({ where: { id: made.id }, data: { status: 'PICKED_UP', courierId, assignedAt: new Date(), pickedUpAt: new Date() } });
  const shown = async () => (await getCourierState(courierId)).activeDeliveries.find(x => x.id === made.id)!;
  assert.deepEqual([(await shown()).payment.collectFromCustomerSom, (await shown()).canChangeAddress], [0, true]);

  const actor: AddressActor = { kind: 'COURIER', courierId, deliveryId: made.id }, far = await fareTo(FAR);
  const p = await previewAddressChange({ actor, ...FAR });
  assert.deepEqual([p.newSom, p.onCardSom, p.collectSom], [far, fee, far - fee]);
  await changeAddress({ actor, ...FAR, expectedSom: far });
  assert.equal((await shown()).payment.collectFromCustomerSom, far - fee);
  await completeCourierDelivery({ courierId, deliveryId: made.id, ...FAR });
  const d = await db.courierDelivery.findUniqueOrThrow({ where: { id: made.id } });
  const entry = await db.courierLedgerEntry.findFirstOrThrow({ where: { deliveryId: made.id } });
  const due = far - d.dsShareSom - (far - fee);
  assert.deepEqual([d.feeCashSom, entry.cardEarningDeltaSom, entry.dsShareDebtDeltaSom], [far - fee, Math.max(0, due), Math.max(0, -due)]);

  // The checkout itself, ordered from a DS courier: the same single card sum.
  await setCourierSettings({ adminId: ADMIN, patch: { taxiBackup: true } });
  try {
    const c = await place({ expectedDeliveryFeeSom: fee, deliveryFeeOnCard: true, deliveryPreference: 'COURIER' });
    assert.deepEqual([c.deliveryMode, c.courierFeeSom, c.taxiFareSom, c.fareOnCardSom, Number(c.payment!.amountTiyin / 100n)], ['COURIER', fee, fee, fee, FOOD + fee]);
  } finally { await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: false, taxiBackup: false } }); }
});
