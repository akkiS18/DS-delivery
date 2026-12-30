import { createHash } from 'node:crypto';
import { customerWhere, type CustomerOwner } from '../../lib/customer-owner.js';
import { db } from '../../lib/db.js';
import { orderVerdict } from '../customer-strikes/service.js';
import { reorderLines } from '../miniapp/reorder.js';
import type { PaymentEngineV3 } from '../payment/engine.js';
import { CASH_ACCEPTED, CASH_ACTIVE_LIMIT, CASH_PENDING, cashEnabled, loadCashMaxOrderSom } from '../payment/method.js';
import { cancelUnpaidWithin } from '../refunds/service.js';
import type { UnpaidReason } from '../refunds/workflow.js';
import { acceptanceRequired } from '../restaurant/acceptance.js';
import { pickupAvailable, pickupOpen } from './pickup.js';
import { CheckoutError, placeOrder, type PlaceOrderInput } from './service.js';

/**
 * "Nega bekor qilyapsiz?" (owner 2026-12-25): instead of losing the order, the customer may pay in cash or collect the food.
 *
 * The unpaid order is not rewritten. It is cancelled and the same dishes are ordered again, both in ONE transaction under the payment lock:
 *  - a card that was already shown stays on the cancelled payment, so money sent to it later is recognised (LATE_FOR_EXPIRED_PAYMENT, a person decides)
 *    and is never mistaken for the new order's payment. This is why a card order may become a cash order here, while switchOrderToCash may not touch
 *    a payment that has a card;
 *  - the new order passes every check of a normal checkout (hours, dishes, prices, cash limit, strikes, pickup switches). If any refuses, nothing
 *    has changed and the old order is still open;
 *  - money that was matched, or a restaurant that accepted, a moment earlier wins: the replacement is refused.
 */
export type ReplaceTo = 'CASH' | 'PICKUP';
const REASON: Record<ReplaceTo, UnpaidReason> = { CASH: 'CARD_PROBLEM', PICKUP: 'COURIER_PRICE' };

/** One order can turn into one cash and one pickup order at most: a double tap or a lost response finds the first one again. */
export function replacementKey(orderId: string, to: ReplaceTo): string {
  const h = createHash('sha256').update(`replace:${orderId}:${to}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const loadOwned = (owner: CustomerOwner, orderId: string) => db.order.findFirst({
  where: { id: orderId, createdViaBot: true, customer: customerWhere(owner) },
  include: {
    items: { where: { supersededAt: null }, select: { productId: true, quantity: true, grams: true, askedSom: true, product: { select: { isPackaging: true } } } },
    payment: { select: { method: true, status: true } },
    restaurant: { select: { customerPickupEnabled: true, pickupAddress: true } },
  },
});
type Owned = NonNullable<Awaited<ReturnType<typeof loadOwned>>>;

/** The price of the way as the customer saw it (null = none was shown). */
const waySom = (o: Owned): number | null => (o.deliveryMode === 'PICKUP' ? null : o.deliveryMode === 'COURIER' ? o.courierFeeSom : o.deliveryPreference === 'WALK_OK' ? null : o.taxiFareSom);

/** Returns the id of the new order, or null when the order is not this customer's (or does not exist). Refusals are CheckoutErrors. */
export async function replaceUnpaidOrder(engine: PaymentEngineV3, input: { owner: CustomerOwner; actorLabel: string; orderId: string; to: ReplaceTo }): Promise<string | null> {
  const old = await loadOwned(input.owner, input.orderId);
  if (!old) return null;
  const checkoutKey = replacementKey(old.id, input.to);
  const done = await db.order.findFirst({ where: { checkoutKey, customer: customerWhere(input.owner) }, select: { id: true } });
  if (done) return done.id;

  const cash = old.payment?.method === 'CASH';
  const pickup = old.deliveryMode === 'PICKUP';
  if (old.status !== 'PAYMENT_PENDING' || !old.payment || !old.phoneSnapshot || (input.to === 'CASH' ? cash : pickup)) throw new CheckoutError('BUYURTMA_OZGARGAN', 409);
  // Packaging is added by the checkout itself; a dish that was deleted from the menu cannot be ordered again.
  const dishes = old.items.filter(i => !i.product?.isPackaging);
  if (dishes.length === 0 || dishes.some(i => !i.productId)) throw new CheckoutError('MAHSULOT_MAVJUD_EMAS', 409);

  const toPickup = input.to === 'PICKUP';
  // An order a DS courier took over from an older app asked for a taxi and saw no price (courier/old-app.ts): it is placed again exactly so.
  const oldApp = old.deliveryMode === 'COURIER' && old.deliveryPreference === 'TAXI';
  const fee = oldApp ? null : old.deliveryMode === 'COURIER' ? old.courierFeeSom : old.taxiFareSom;
  const preference = old.deliveryPreference as NonNullable<PlaceOrderInput['deliveryPreference']>;
  const placed = await placeOrder(engine, {
    restaurantId: old.restaurantId,
    ...(typeof input.owner === 'string' ? { telegramUserId: input.owner } : { customerId: input.owner.customerId }),
    phone: old.phoneSnapshot, createdViaBot: true, checkoutKey,
    items: reorderLines(dishes),
    expectedTotalSom: old.totalSom, // the customer agreed to this sum: a changed price refuses instead of charging another one
    paymentMode: old.paymentIsTest ? 'MOCK' : 'REAL',
    paymentMethod: toPickup && !cash ? 'CARD' : 'CASH',
    ...(toPickup || pickup ? { deliveryPreference: 'PICKUP' as const } : {
      deliveryPreference: preference,
      addressText: old.addressText,
      ...(old.deliveryLat !== null && old.deliveryLng !== null ? { deliveryLat: old.deliveryLat, deliveryLng: old.deliveryLng } : {}),
      ...(old.taxiCompanyId ? { taxiCompanyId: old.taxiCompanyId } : preference === 'COURIER' ? {} : { autoTaxi: true }),
      allowTaxiFallback: old.allowTaxiFallback,
      ...(fee !== null ? { expectedDeliveryFeeSom: fee } : {}),
    }),
  }, {
    beforeCreate: async tx => {
      const r = await cancelUnpaidWithin(engine, tx, { orderId: old.id, actorLabel: input.actorLabel, reasonCode: REASON[input.to], replacedBy: input.to });
      if (r.result !== 'CANCELLED') throw new CheckoutError('BUYURTMA_OZGARGAN', 409); // paid, accepted, expired or cancelled meanwhile
    },
  });
  if (!placed) throw new Error('ORDER_NOT_CREATED');
  return placed.id;
}

export interface CancelOffers {
  /** "Naqd to‘layman": what would be handed over when the food comes. null = not possible. */
  cash: { dueSom: number } | null;
  /** "O‘zim olib ketaman": the price of the way that is saved. null = not possible, or there is no price to save. */
  pickup: { saveSom: number } | null;
}

/** What may be offered instead of cancelling. A preview: replaceUnpaidOrder checks everything again. null = not this customer's order. */
export async function cancelOffers(owner: CustomerOwner, orderId: string): Promise<CancelOffers | null> {
  const o = await loadOwned(owner, orderId);
  if (!o) return null;
  if (o.status !== 'PAYMENT_PENDING' || !o.payment || acceptanceRequired(o.paymentIsTest ? 'MOCK' : 'REAL')) return { cash: null, pickup: null };
  const way = waySom(o);
  const cashAllowed = async (): Promise<boolean> => {
    if (o.payment!.method === 'CASH' || !(await cashEnabled(db)) || o.totalSom > (await loadCashMaxOrderSom(db))) return false;
    if ((await orderVerdict(db, o.customerId, { cash: true })) !== 'OK') return false;
    return (await db.order.count({
      where: { customerId: o.customerId, payment: { is: { method: 'CASH', status: { in: [CASH_PENDING, CASH_ACCEPTED] } } },
        status: { in: ['PAYMENT_PENDING', 'PAYMENT_CONFIRMED', 'PREPARING', 'READY', 'TAXI_REQUESTED', 'DRIVER_ASSIGNED', 'DELIVERY_ASSUMED'] } },
    })) < CASH_ACTIVE_LIMIT;
  };
  const canPickup = o.deliveryMode !== 'PICKUP' && way !== null && way > 0 && Boolean(o.restaurant.pickupAddress?.trim()) && pickupAvailable(o.restaurant, await pickupOpen(db));
  return { cash: (await cashAllowed()) ? { dueSom: o.totalSom + (way ?? 0) } : null, pickup: canPickup ? { saveSom: way! } : null };
}
