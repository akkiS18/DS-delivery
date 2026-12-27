import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { randomInt, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { setAdminMessenger } from '../modules/admin-auth/messenger.js';
import { createCourier, createZone, setRestaurantPoint, setZonePrices } from '../modules/courier/admin.js';
import { runCourierDispatchCycle } from '../modules/courier/dispatch.js';
import {
  acceptCourierOffer,
  completeCourierDelivery,
  markCourierPickedUp,
  setCourierDuty,
} from '../modules/courier/runtime.js';
import { setCourierSettings } from '../modules/courier/settings.js';
import { customerOrderView, loadCustomerOrder } from '../modules/miniapp/views.js';
import { checkoutRequestSchema, quoteCheckout, toPlaceOrderInput } from '../modules/orders/contract.js';
import { CheckoutError, placeOrder } from '../modules/orders/service.js';
import { PaymentEngineV3, defaultOptions } from '../modules/payment/engine.js';
import { getOrderView } from '../modules/restaurant-orders/service.js';
import { takeStaffAction } from '../modules/restaurant/service.js';

// DS Kuryer K4 DB tests: quoteCheckout zone pricing + NO_COURIER + NO_POINT, CARD & CASH courier checkout,
// Payment.amountTiyin = (food + courierFee) for CARD, VERIFY_PAYMENT exact match, stale delivery fee refusal,
// customerOrderView & restaurant getOrderView courier name/phone/stage visibility, and WALK_OK declined to courier.
const ADMIN = String(randomInt(500000000001, 600000000000));
const savedAdmin = process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = ADMIN;

const db = new PrismaClient();
const engine = new PaymentEngineV3(db, defaultOptions, () => {});
const nonce = randomUUID().slice(0, 8);
const phone = () => `+99894${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;

const SETTING_KEYS = [
  'courier_mode_enabled',
  'courier_taxi_backup',
  'courier_share_percent',
  'courier_offer_at',
  'courier_default_cash_limit_som',
  'cash_on_delivery_enabled',
];
let savedSettings: Array<{ key: string; value: string }> = [];

const courierIds: string[] = [];
const orderIds: string[] = [];
const customerIds: string[] = [];
const restaurantIds: string[] = [];
const zoneIds: string[] = [];
const cardIds: string[] = [];
let taxiCompanyId = '';

const BASE_LAT = 25 + randomInt(0, 30_000) / 1000;
const BASE_LNG = 95 + randomInt(0, 30_000) / 1000;
const r6 = (n: number): number => Number(n.toFixed(6));
const sq = (dLat: number, dLng: number, size = 0.02): Array<[number, number]> => {
  const la = r6(BASE_LAT + dLat), ln = r6(BASE_LNG + dLng);
  return [[la, ln], [la, r6(ln + size)], [r6(la + size), r6(ln + size)], [r6(la + size), ln]];
};

const REST_LAT = r6(BASE_LAT + 0.005);
const REST_LNG = r6(BASE_LNG + 0.005);
const CUST_LAT = r6(BASE_LAT + 0.012);
const CUST_LNG = r6(BASE_LNG + 0.012);
const OUT_LAT = r6(BASE_LAT + 0.25);
const OUT_LNG = r6(BASE_LNG + 0.25);

before(async () => {
  await db.$connect();
  const [{ name }] = await db.$queryRaw<{ name: string }[]>`select current_database() as name`;
  assert.match(name, /test/i, `refusing to run against database "${name}"`);
  savedSettings = await db.platformSetting.findMany({ where: { key: { in: SETTING_KEYS } }, select: { key: true, value: true } });
  setAdminMessenger(async () => {});
  const tc = await db.taxiCompany.create({ data: { name: `K4 Taxi ${nonce}`, isActive: true } });
  taxiCompanyId = tc.id;
});

after(async () => {
  setAdminMessenger(null);
  if (savedAdmin === undefined) delete process.env.SUPPORT_ADMIN_1_TELEGRAM_ID;
  else process.env.SUPPORT_ADMIN_1_TELEGRAM_ID = savedAdmin;

  await db.platformSetting.deleteMany({ where: { key: { in: SETTING_KEYS } } });
  for (const s of savedSettings) await db.platformSetting.create({ data: s });

  if (orderIds.length) {
    await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('ds.ledger_cleanup', 'on', true)`;
      await tx.courierLedgerEntry.deleteMany({ where: { OR: [{ orderId: { in: orderIds } }, ...(courierIds.length ? [{ courierId: { in: courierIds } }] : [])] } });
      await tx.commissionEvent.deleteMany({ where: { entry: { orderId: { in: orderIds } } } });
      await tx.commissionEntry.deleteMany({ where: { orderId: { in: orderIds } } });
    });
    await db.courierOffer.deleteMany({ where: { delivery: { orderId: { in: orderIds } } } });
    await db.courierDelivery.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.taxiDispatch.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.paymentEvent.deleteMany({ where: { payment: { orderId: { in: orderIds } } } });
    await db.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.orderEvent.deleteMany({ where: { orderId: { in: orderIds } } });
    await db.order.deleteMany({ where: { id: { in: orderIds } } });
  }
  if (cardIds.length) await db.card.deleteMany({ where: { id: { in: cardIds } } });
  if (customerIds.length) await db.customer.deleteMany({ where: { id: { in: customerIds } } });
  if (courierIds.length) {
    await db.courierOffer.deleteMany({ where: { courierId: { in: courierIds } } });
    await db.courierDelivery.deleteMany({ where: { courierId: { in: courierIds } } });
    await db.courier.deleteMany({ where: { id: { in: courierIds } } });
  }
  if (zoneIds.length) {
    await db.zonePrice.deleteMany({ where: { OR: [{ fromZoneId: { in: zoneIds } }, { toZoneId: { in: zoneIds } }] } });
    await db.deliveryZone.deleteMany({ where: { id: { in: zoneIds } } });
  }
  if (restaurantIds.length) {
    await db.product.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
    await db.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
  }
  if (taxiCompanyId) await db.taxiCompany.delete({ where: { id: taxiCompanyId } });
  await db.$disconnect();
});

async function mkFixture() {
  const rest = await db.restaurant.create({
    data: {
      slug: `k4-${nonce}`,
      name: `K4 Oшхона ${nonce}`,
      isActive: true,
      pickupAddress: 'Toshkent ko‘chasi 1',
      pickupPhone: phone(),
      walkingDeliveryEnabled: true,
    },
  });
  restaurantIds.push(rest.id);
  const prod = await db.product.create({
    data: { restaurantId: rest.id, name: 'Manti', priceSom: 30_000, isAvailable: true },
  });
  const card = await db.card.create({
    data: { last4: String(randomInt(7000, 9999)), label: 'MOCK K4', isTest: true, active: true, restaurantId: rest.id },
  });
  cardIds.push(card.id);
  const z = await createZone({ adminId: ADMIN, name: `K4 Zona ${nonce}`, points: sq(0, 0) });
  zoneIds.push(z.id);
  await setZonePrices({ adminId: ADMIN, prices: [{ fromZoneId: z.id, toZoneId: z.id, priceSom: 8_000 }] });
  await setRestaurantPoint({ adminId: ADMIN, restaurantId: rest.id, point: { lat: REST_LAT, lng: REST_LNG } });
  const courier = await createCourier({ adminId: ADMIN, name: 'Temur', phone: phone(), transport: 'BIKE' });
  courierIds.push(courier.id);
  const custTg = String(randomInt(7000000000, 7999999999));
  return { rest, prod, zone: z, courier, custTg };
}

test('quoteCheckout and card/cash courier checkout + lifecycle views', async () => {
  const fx = await mkFixture();
  await db.platformSetting.upsert({
    where: { key: 'cash_on_delivery_enabled' },
    create: { key: 'cash_on_delivery_enabled', value: 'true' },
    update: { value: 'true' },
  });

  // 1. Mode OFF: returns { modeEnabled: false }
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: false, taxiBackup: false, sharePercent: 15, offerAt: 'ACCEPTED' } });
  const qOff = await quoteCheckout({ restaurantId: fx.rest.id, items: [{ productId: fx.prod.id, quantity: 1 }], lat: CUST_LAT, lng: CUST_LNG }, { isTest: true });
  assert.equal(qOff.ok, true);
  if (qOff.ok) assert.deepEqual(qOff.courier, { modeEnabled: false });

  // 2. Mode ON, no online courier, taxiBackup OFF -> NO_COURIER
  await setCourierSettings({ adminId: ADMIN, patch: { modeEnabled: true, taxiBackup: false, sharePercent: 15, offerAt: 'ACCEPTED' } });
  const qNoCourier = await quoteCheckout({ restaurantId: fx.rest.id, items: [{ productId: fx.prod.id, quantity: 1 }], lat: CUST_LAT, lng: CUST_LNG }, { isTest: true });
  assert.equal(qNoCourier.ok, true);
  if (qNoCourier.ok) {
    assert.deepEqual(qNoCourier.courier, { modeEnabled: true, available: false, reason: 'NO_COURIER', taxiBackup: false });
  }

  // 3. Courier online -> NO_POINT when coords omitted; 8_000 inside zone; CUSTOMER_OUTSIDE outside
  await setCourierDuty({ courierId: fx.courier.id, online: true, lat: REST_LAT, lng: REST_LNG });
  const qNoPoint = await quoteCheckout({ restaurantId: fx.rest.id, items: [{ productId: fx.prod.id, quantity: 1 }] }, { isTest: true });
  assert.equal(qNoPoint.ok && qNoPoint.courier?.modeEnabled && !qNoPoint.courier.available && qNoPoint.courier.reason === 'NO_POINT', true);

  const qOk = await quoteCheckout({ restaurantId: fx.rest.id, items: [{ productId: fx.prod.id, quantity: 2 }], lat: CUST_LAT, lng: CUST_LNG }, { isTest: true });
  assert.equal(qOk.ok, true);
  if (qOk.ok) {
    assert.equal(qOk.totalSom, 60_000);
    assert.deepEqual(qOk.courier, { modeEnabled: true, available: true, priceSom: 8_000, taxiBackup: false });
  }

  const qOut = await quoteCheckout({ restaurantId: fx.rest.id, items: [{ productId: fx.prod.id, quantity: 1 }], lat: OUT_LAT, lng: OUT_LNG }, { isTest: true });
  assert.equal(qOut.ok && qOut.courier?.modeEnabled && !qOut.courier.available && qOut.courier.reason === 'CUSTOMER_OUTSIDE', true);

  // 4. Stale expectedDeliveryFeeSom is refused with NARX_OZGARGAN
  const staleReq = checkoutRequestSchema.parse({
    checkoutKey: randomUUID(),
    restaurantId: fx.rest.id,
    items: [{ productId: fx.prod.id, quantity: 1 }],
    expectedTotalSom: 30_000,
    expectedDeliveryFeeSom: 6_000,
    deliveryPreference: 'COURIER',
    address: { addressText: 'Chilonzor 12', lat: CUST_LAT, lng: CUST_LNG },
    phone: phone(),
  });
  const staleErr = await placeOrder(engine, toPlaceOrderInput(fx.custTg, 'Ali', { phone: staleReq.phone!, addressText: 'Chilonzor 12', lat: CUST_LAT, lng: CUST_LNG }, staleReq, 'MOCK')).catch(e => e);
  assert.ok(staleErr instanceof CheckoutError && staleErr.message === 'NARX_OZGARGAN');

  // 5. CARD courier checkout: food 30_000 + fee 8_000 => Payment.amountTiyin === 3_800_000n (38_000 som)
  const cardReq = checkoutRequestSchema.parse({
    checkoutKey: randomUUID(),
    restaurantId: fx.rest.id,
    items: [{ productId: fx.prod.id, quantity: 1 }],
    expectedTotalSom: 30_000,
    expectedDeliveryFeeSom: 8_000,
    deliveryPreference: 'COURIER',
    address: { addressText: 'Chilonzor 12', lat: CUST_LAT, lng: CUST_LNG },
    phone: phone(),
  });
  const cardPlaced = await placeOrder(engine, toPlaceOrderInput(fx.custTg, 'Ali', { phone: cardReq.phone!, addressText: 'Chilonzor 12', lat: CUST_LAT, lng: CUST_LNG }, cardReq, 'MOCK'));
  assert.ok(cardPlaced);
  orderIds.push(cardPlaced.id);
  const ordDb = await db.order.findUniqueOrThrow({ where: { id: cardPlaced.id }, include: { payment: true } });
  customerIds.push(ordDb.customerId);
  assert.equal(ordDb.totalSom, 30_000);
  assert.equal(ordDb.courierFeeSom, 8_000);
  assert.equal(ordDb.courierDsShareSom, 1_000); // 15% of 8_000 = 1_200 -> 1_000
  assert.equal(ordDb.deliveryMode, 'COURIER');
  assert.equal(ordDb.payment!.amountTiyin, 3_800_000n);

  // Verify mock payment & advance PREPARING -> READY -> dispatch -> PICKED_UP -> DELIVERED
  await db.payment.update({ where: { id: ordDb.payment!.id }, data: { status: 'MATCHED_UNVERIFIED', matchedAt: new Date() } });
  await db.order.update({ where: { id: cardPlaced.id }, data: { status: 'PAYMENT_MATCHED_UNVERIFIED' } });
  await takeStaffAction({ actorSystemId: 'TEST_MOCK', orderId: cardPlaced.id, action: 'VERIFY_PAYMENT' });
  await takeStaffAction({ actorRestaurantId: fx.rest.id, orderId: cardPlaced.id, action: 'START_PREPARING', prepMinutes: 15 });
  await takeStaffAction({ actorRestaurantId: fx.rest.id, orderId: cardPlaced.id, action: 'MARK_READY' });

  // While OFFERED: customer sees COURIER_SEARCHING and courier name/phone are STILL hidden
  const stats = await runCourierDispatchCycle(new Date(), { onlyOrderId: cardPlaced.id });
  assert.equal(stats.offered, 1);
  const viewSearching = customerOrderView((await loadCustomerOrder(fx.custTg, cardPlaced.id))!);
  assert.equal(viewSearching.stage, 'COURIER_SEARCHING');
  assert.equal(viewSearching.delivery.note, 'DS_COURIER');
  assert.equal(viewSearching.delivery.feeSom, 8_000);
  assert.equal(viewSearching.courier?.name, null);
  assert.equal(viewSearching.courier?.phone, null);

  // Courier accepts -> customer sees COURIER_ASSIGNED + name + phone; restaurant sees name + phone
  const offer = await db.courierOffer.findFirstOrThrow({ where: { courierId: fx.courier.id, delivery: { orderId: cardPlaced.id } } });
  await acceptCourierOffer({ courierId: fx.courier.id, offerId: offer.id });
  const viewAssigned = customerOrderView((await loadCustomerOrder(fx.custTg, cardPlaced.id))!);
  assert.equal(viewAssigned.stage, 'COURIER_ASSIGNED');
  assert.equal(viewAssigned.courier?.name, 'Temur');
  assert.equal(viewAssigned.courier?.phone, fx.courier.phone);
  const restViewAssigned = await getOrderView(fx.rest.id, cardPlaced.id);
  assert.equal(restViewAssigned?.courier?.name, 'Temur');
  assert.equal(restViewAssigned?.courier?.status, 'ASSIGNED');

  // Picked up -> COURIER_ON_WAY; Delivered -> DELIVERED
  const deliv = await db.courierDelivery.findFirstOrThrow({ where: { orderId: cardPlaced.id } });
  await markCourierPickedUp({ courierId: fx.courier.id, deliveryId: deliv.id, lat: REST_LAT, lng: REST_LNG });
  const viewOnWay = customerOrderView((await loadCustomerOrder(fx.custTg, cardPlaced.id))!);
  assert.equal(viewOnWay.stage, 'COURIER_ON_WAY');
  assert.equal(viewOnWay.courier?.name, 'Temur');

  await completeCourierDelivery({ courierId: fx.courier.id, deliveryId: deliv.id, lat: CUST_LAT, lng: CUST_LNG });
  const viewDelivered = customerOrderView((await loadCustomerOrder(fx.custTg, cardPlaced.id))!);
  assert.equal(viewDelivered.stage, 'DELIVERED');
  assert.ok(viewDelivered.deliveredAt);

  // 6. CASH courier checkout: food 30_000 + fee 8_000 => cash.dueSom === 38_000, Payment.amountTiyin === 3_000_000n
  const cashReq = checkoutRequestSchema.parse({
    checkoutKey: randomUUID(),
    restaurantId: fx.rest.id,
    items: [{ productId: fx.prod.id, quantity: 1 }],
    expectedTotalSom: 30_000,
    expectedDeliveryFeeSom: 8_000,
    deliveryPreference: 'COURIER',
    paymentMethod: 'CASH',
    address: { addressText: 'Chilonzor 15', lat: CUST_LAT, lng: CUST_LNG },
    phone: phone(),
  });
  const cashPlaced = await placeOrder(engine, toPlaceOrderInput(fx.custTg, 'Ali', { phone: cashReq.phone!, addressText: 'Chilonzor 15', lat: CUST_LAT, lng: CUST_LNG }, cashReq, 'MOCK'));
  assert.ok(cashPlaced);
  orderIds.push(cashPlaced.id);
  const cashView = customerOrderView((await loadCustomerOrder(fx.custTg, cashPlaced.id))!);
  assert.equal(cashView.payment?.method, 'CASH');
  assert.equal(cashView.payment?.amountSom, 30_000);
  assert.equal(cashView.delivery.feeSom, 8_000);
  assert.equal(cashView.payment?.cash?.foodSom, 30_000);
  assert.equal(cashView.payment?.cash?.deliveryFeeSom, 8_000);
  assert.equal(cashView.payment?.cash?.dueSom, 38_000);

  // 7. WALK_OK declined by restaurant at MARK_READY -> DS Courier + payAtDoor === true on customerOrderView
  const walkReq = checkoutRequestSchema.parse({
    checkoutKey: randomUUID(),
    restaurantId: fx.rest.id,
    items: [{ productId: fx.prod.id, quantity: 1 }],
    expectedTotalSom: 30_000,
    address: { addressText: 'Yaqin uy 2', lat: CUST_LAT, lng: CUST_LNG },
    phone: phone(),
  });
  const walkPlaced = await placeOrder(engine, toPlaceOrderInput(fx.custTg, 'Ali', { phone: walkReq.phone!, addressText: 'Yaqin uy 2', lat: CUST_LAT, lng: CUST_LNG }, walkReq, 'MOCK'));
  assert.ok(walkPlaced);
  orderIds.push(walkPlaced.id);
  // Placed before walking was limited to the neighbours (2026-12-28): this address is too far for a new one, an old one is still served.
  await db.order.update({ where: { id: walkPlaced.id }, data: { deliveryPreference: 'WALK_OK' } });
  const walkPay = await db.payment.findUniqueOrThrow({ where: { orderId: walkPlaced.id } });
  await db.payment.update({ where: { id: walkPay.id }, data: { status: 'MATCHED_UNVERIFIED', matchedAt: new Date() } });
  await db.order.update({ where: { id: walkPlaced.id }, data: { status: 'PAYMENT_MATCHED_UNVERIFIED' } });
  await takeStaffAction({ actorSystemId: 'TEST_MOCK', orderId: walkPlaced.id, action: 'VERIFY_PAYMENT' });
  await takeStaffAction({ actorRestaurantId: fx.rest.id, orderId: walkPlaced.id, action: 'START_PREPARING', prepMinutes: 10 });
  await takeStaffAction({ actorRestaurantId: fx.rest.id, orderId: walkPlaced.id, action: 'MARK_READY', delivery: 'TAXI' });

  const walkView = customerOrderView((await loadCustomerOrder(fx.custTg, walkPlaced.id))!);
  assert.equal(walkView.deliveryMode, 'COURIER');
  assert.equal(walkView.delivery.note, 'DS_COURIER');
  assert.equal(walkView.delivery.feeSom, 8_000);
  assert.equal(walkView.delivery.payAtDoor, true);
});
