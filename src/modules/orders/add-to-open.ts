import type { Prisma } from '@prisma/client';
import { checkCourierCheckoutAvailability, scheduleCourierForOrder } from '../courier/dispatch.js';
import { priceDelivery } from '../courier/quote.js';
import { loadCourierSettings } from '../courier/settings.js';
import { orderVerdict } from '../customer-strikes/service.js';
import { shortageOpen } from '../order-shortage/state.js';
import { CASH_ACCEPTED, CASH_PENDING, cashAcceptWindowMs, cashEnabled, loadCashMaxOrderSom } from '../payment/method.js';
import { realPaymentsGateActive, realPaymentsOpen } from '../platform/settings.js';
import { addToOpenEnabled } from './additions.js';
import { nearbyOf, walkingOffered } from './nearby.js';
import { samePhone, samePlace } from './same-place.js';
import type { CheckoutFee, CheckoutLine } from './service.js';

/**
 * One order instead of two (owner 2026-12-28: #CS37F + #KWJDP, the same customer 78 seconds apart, one courier, the way paid twice).
 *
 * A second CASH checkout of the same customer, restaurant, address and phone puts its dishes into the first order while the food has not been handed over:
 * one order for the kitchen, one delivery for the courier, one price of the way. The first order keeps its code, its price of the way and its courier.
 *  - the dishes cost exactly what the second checkout showed; the second price of the way is simply not charged, so nobody ever pays more than they saw;
 *  - an accepted order goes back to the kitchen's "new" list, so the bell rings again; a READY one goes back to PREPARING;
 *  - any doubt, and any refusal a normal checkout would give, is `null`: the caller goes on and places (or refuses) an order of its own, as before.
 * Cards are left out on purpose: the first payment was matched to an exact sum. Runs under the payment lock, then the order row's lock.
 */
type Tx = Prisma.TransactionClient;

/** An older order is probably finished and only not marked so. */
export const ADD_WINDOW_MS = 2 * 3_600_000;
/** After this many the next checkout is an order of its own. */
export const MAX_ADDITIONS = 3;

export interface AddRequest {
  restaurantId: string; telegramUserId?: string | undefined; customerId?: string | undefined; phone?: string | undefined; checkoutKey?: string | undefined;
  addressText?: string | undefined; deliveryLat?: number | undefined; deliveryLng?: number | undefined;
  deliveryPreference?: string | undefined; expectedDeliveryFeeSom?: number | undefined; paymentMode: 'MOCK' | 'REAL';
}
export interface AddBasket {
  lines: CheckoutLine[]; totalSom: number; fee: CheckoutFee;
  restaurant: { pickupLat: number | null; pickupLng: number | null; walkingDeliveryEnabled: boolean };
}

const OPEN_STATUSES = ['PAYMENT_PENDING', 'PAYMENT_CONFIRMED', 'PREPARING', 'READY'] as const;
/** The courier has not taken the food. Anything else (picked up, delivered, lost, cancelled, handed to a taxi) is no longer ours to change. */
const WAITING_DELIVERY = ['SEARCHING', 'OFFERED', 'ASSIGNED'];

const openSelect = {
  id: true, restaurantId: true, status: true, createdViaBot: true, deliveryPreference: true, deliveryMode: true, addressText: true, deliveryLat: true, deliveryLng: true, phoneSnapshot: true,
  totalSom: true, baseTotalSom: true, serviceFeeSom: true, feeRuleCode: true, taxiFareSom: true, fareOnCardSom: true, courierFeeSom: true, courierDsShareSom: true,
  payment: { select: { id: true, method: true, status: true, expiresAt: true } },
  courierDeliveries: { select: { id: true, status: true } },
  taxiDispatches: { select: { id: true, status: true } },
  _count: { select: { refundRequests: true, additions: true } },
} satisfies Prisma.OrderSelect;
type OpenOrder = Prisma.OrderGetPayload<{ select: typeof openSelect }>;

/** What the second checkout's way of delivery does to the first order: nothing, "now a courier is needed", or it does not fit. */
type Way = 'KEEP' | 'CALL_COURIER' | null;
function wayOf(o: OpenOrder, asked: string): Way {
  if (asked === 'PICKUP' || o.deliveryMode === 'SELF' || o.deliveryMode === 'PICKUP') return null;
  if (o.deliveryMode === 'COURIER') {
    if (o.courierDeliveries.some(d => !WAITING_DELIVERY.includes(d.status))) return null;
    // "Tayyor" and nobody was ever asked to carry it: something went another way.
    return o.status === 'READY' && o.courierDeliveries.length === 0 ? null : 'KEEP';
  }
  // A taxi operator is told the sum once; after that (or when the food is ready) nothing may change.
  if (o.status === 'READY' || o.courierDeliveries.length > 0 || o.taxiDispatches.some(d => d.status !== 'SCHEDULED')) return null;
  if (o.deliveryPreference === 'WALK_OK') return asked === 'WALK_OK' ? 'KEEP' : asked === 'COURIER' && o.taxiDispatches.length === 0 ? 'CALL_COURIER' : null;
  return asked === 'COURIER' ? null : 'KEEP';
}

function fits(o: OpenOrder, req: AddRequest, basket: AddBasket, now: Date): Way {
  const pay = o.payment;
  if (!pay || pay.method !== 'CASH' || !req.phone || !req.addressText) return null;
  if (o.status === 'PAYMENT_PENDING' ? pay.status !== CASH_PENDING || !pay.expiresAt || pay.expiresAt <= now : pay.status !== CASH_ACCEPTED) return null;
  if (o._count.refundRequests > 0 || o._count.additions >= MAX_ADDITIONS) return null;
  if (!samePhone(o.phoneSnapshot, req.phone)) return null;
  if (!samePlace({ addressText: o.addressText, lat: o.deliveryLat, lng: o.deliveryLng }, { addressText: req.addressText, lat: req.deliveryLat ?? null, lng: req.deliveryLng ?? null })) return null;
  // The platform's share was changed between the two checkouts: two rules cannot live in one order.
  if (o.feeRuleCode !== basket.fee.ruleCode) return null;
  return wayOf(o, req.deliveryPreference ?? 'TAXI');
}

/** The id of the order the dishes went into, or null: place an order of its own. Call inside PaymentEngineV3.runLocked. */
export async function addToOpenOrder(tx: Tx, req: AddRequest, basket: AddBasket, now = new Date()): Promise<string | null> {
  if (!req.checkoutKey || !(await addToOpenEnabled(tx))) return null;
  // The same tap twice: the other one was first.
  const done = await tx.orderAddition.findUnique({ where: { checkoutKey: req.checkoutKey }, select: { orderId: true } });
  if (done) return done.orderId;
  if (await tx.order.count({ where: { checkoutKey: req.checkoutKey } })) return null;

  const who = req.customerId ? { id: req.customerId } : req.telegramUserId ? { telegramUserId: req.telegramUserId } : null;
  const found = who && await tx.customer.findUnique({ where: who, select: { id: true, mergedIntoId: true } });
  if (!found) return null;
  const customerId = found.mergedIntoId ?? found.id;

  // Everything that would refuse a new cash order refuses the addition too; the normal checkout then says why.
  if (req.paymentMode === 'REAL' && realPaymentsGateActive() && !(await realPaymentsOpen(tx))) return null;
  if (!(await cashEnabled(tx)) || (await orderVerdict(tx, customerId, { cash: true })) !== 'OK') return null;
  if (req.deliveryPreference === 'WALK_OK' && !walkingOffered(basket.restaurant, await nearbyOf(basket.restaurant, { lat: req.deliveryLat, lng: req.deliveryLng }))) return null;

  const candidates = await tx.order.findMany({
    where: {
      customerId, restaurantId: req.restaurantId, createdViaBot: true, isDemo: false, paymentIsTest: req.paymentMode === 'MOCK',
      status: { in: [...OPEN_STATUSES] }, createdAt: { gte: new Date(now.getTime() - ADD_WINDOW_MS) }, payment: { is: { method: 'CASH' } },
    },
    orderBy: { createdAt: 'desc' }, take: 5, select: { id: true },
  });
  const cashMaxSom = await loadCashMaxOrderSom(tx);
  for (const { id } of candidates) {
    // The courier's "Taomni oldim", the kitchen's "Tayyor" and a cancellation wait for this lock (or were first, and then the order does not fit any more).
    // NO KEY: a courier accepting the offer holds the delivery row and writes the order's history; with a full lock here the two would wait for each other.
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${id} FOR NO KEY UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "CourierDelivery" WHERE "orderId" = ${id} ORDER BY "id" FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "TaxiDispatch" WHERE "orderId" = ${id} ORDER BY "id" FOR UPDATE`;
    const o = await tx.order.findUniqueOrThrow({ where: { id }, select: openSelect });
    const way = fits(o, req, basket, now);
    if (!way || o.totalSom + basket.totalSom > cashMaxSom || await shortageOpen(tx, id)) continue;
    const courier = way === 'CALL_COURIER' ? await courierFor(tx, o, req, basket) : null;
    if (way === 'CALL_COURIER' && !courier) continue;
    await write(tx, o, req, basket, courier, now);
    return id;
  }
  return null;
}

interface CourierFields { courierFeeSom: number; courierDsShareSom: number; courierFromZoneId: string | null; courierToZoneId: string | null; taxiFareSom: number | null }

/** The first order could be brought on foot, the second needs a courier: both go with him, for the lower of the two prices the customer has seen. */
async function courierFor(tx: Tx, o: OpenOrder, req: AddRequest, basket: AddBasket): Promise<CourierFields | null> {
  const settings = await loadCourierSettings(tx);
  if (!settings.modeEnabled || req.deliveryLat === undefined || req.deliveryLng === undefined) return null;
  if (!(await checkCourierCheckoutAvailability(tx, { deliveryPreference: 'COURIER' })).ok) return null;
  const q = await priceDelivery(tx, { restaurant: basket.restaurant, customer: [req.deliveryLat, req.deliveryLng], sharePercent: settings.sharePercent });
  // A price that moved since the customer saw it: the normal checkout asks again.
  if (!q.ok || (req.expectedDeliveryFeeSom !== undefined && req.expectedDeliveryFeeSom !== q.priceSom)) return null;
  const som = Math.min(q.priceSom, o.taxiFareSom ?? q.priceSom);
  return { courierFeeSom: som, courierDsShareSom: Math.min(q.dsShareSom, som), courierFromZoneId: q.fromZoneId, courierToZoneId: q.toZoneId, taxiFareSom: q.atDoor ? som : null };
}

async function write(tx: Tx, o: OpenOrder, req: AddRequest, basket: AddBasket, courier: CourierFields | null, now: Date): Promise<void> {
  const pay = o.payment!;
  const { fee } = basket;
  const addition = await tx.orderAddition.create({ data: { orderId: o.id, checkoutKey: req.checkoutKey!, addedSom: basket.totalSom, createdAt: now } });
  await tx.orderItem.createMany({ data: basket.lines.map(l => ({
    orderId: o.id, additionId: addition.id, productId: l.productId, name: l.name, unitSom: l.unitSom, quantity: l.quantity, subtotalSom: l.subtotalSom, ...(l.grams ? { grams: l.grams, askedSom: l.askedSom ?? null } : {}), ...(fee.ruleCode ? { baseUnitSom: l.baseUnitSom } : {}),
  })) });

  const totalSom = o.totalSom + basket.totalSom;
  const accepted = o.status === 'PREPARING' || o.status === 'READY';
  const status = o.status === 'READY' ? 'PREPARING' as const : o.status;
  const moved = await tx.order.updateMany({ where: { id: o.id, status: o.status }, data: {
    totalSom, status,
    ...(fee.ruleCode ? { baseTotalSom: (o.baseTotalSom ?? 0) + fee.baseTotalSom, serviceFeeSom: (o.serviceFeeSom ?? 0) + fee.feeSom } : {}),
    ...(fee.promoDiscountSom ? { promoDiscountSom: { increment: fee.promoDiscountSom } } : {}),
    // Nobody has said "Qabul qildim" to the new dishes: the order is in the kitchen's "new" list again and the bell rings.
    ...(accepted ? { prepChosenMinutes: null, prepChosenAt: null, readyAt: null } : {}),
    // A courier is coming, so the kitchen is not asked a second time whether it brings the food itself.
    ...(courier ? { ...courier, deliveryMode: 'COURIER', deliveryPreference: 'COURIER' } : o.deliveryMode === 'COURIER' && o.deliveryPreference === 'WALK_OK' ? { deliveryPreference: 'COURIER' } : {}),
  } });
  if (moved.count !== 1) throw new Error('HOLAT_ORALIQDA_OZGARDI');

  const paid = await tx.payment.updateMany({ where: { id: pay.id, method: 'CASH', status: pay.status }, data: {
    amountTiyin: BigInt(totalSom) * 100n, ...(pay.status === CASH_PENDING ? { expiresAt: new Date(now.getTime() + cashAcceptWindowMs()) } : {}),
  } });
  if (paid.count !== 1) throw new Error('HOLAT_ORALIQDA_OZGARDI');
  const actorId = req.telegramUserId ?? `guest:${req.customerId}`;
  await tx.paymentEvent.create({ data: {
    paymentId: pay.id, action: 'AMOUNT_CHANGED', fromStatus: pay.status, toStatus: pay.status, actorType: 'CUSTOMER', actorId, details: { reason: 'ORDER_ADDED', fromSom: o.totalSom, toSom: totalSom },
  } });
  await tx.orderEvent.create({ data: {
    orderId: o.id, actorTelegramId: actorId, actorType: 'CUSTOMER', action: 'ORDER_ADDED', fromStatus: o.status, toStatus: status,
    details: { additionId: addition.id, addedSom: basket.totalSom, fromSom: o.totalSom, toSom: totalSom, items: basket.lines.map(l => `${l.quantity}x ${l.name}`), ...(courier ? { courierCalled: true, deliveryFeeSom: courier.courierFeeSom } : {}) },
  } });

  // The courier (looking at the offer or already on the way) hands the restaurant, and takes from the customer, the new sum.
  await tx.courierDelivery.updateMany({ where: { orderId: o.id, status: { in: WAITING_DELIVERY } }, data: { foodCashSom: totalSom } });
  // Accepted before a courier was needed: he is called now, as "Qabul qildim" would have done.
  if (courier && accepted) await scheduleCourierForOrder(tx, { ...o, ...courier, totalSom, deliveryMode: 'COURIER', deliveryPreference: 'COURIER' }, 'PREPARING', now);
}
