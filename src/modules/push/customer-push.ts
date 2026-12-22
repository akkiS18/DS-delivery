import { db } from '../../lib/db.js';
import { notificationKey } from '../../lib/notify-once.js';
import { isFcmEnabled, sendFcmData } from './fcm.js';
import { claimAndSendSessionPush, type PushSender } from './restaurant-push.js';

/** News older than this is not pushed: "your food is ready" an hour later only confuses. The same time is the life of a push for an offline phone. */
export const READY_FRESH_MS = 30 * 60_000;
export const ARRIVED_FRESH_MS = 15 * 60_000;

export type CustomerPushEvent = 'READY' | 'ARRIVED';
export type CustomerPushMode = 'TAXI' | 'COURIER' | 'SELF' | 'PICKUP';

interface Source {
  status: string;
  deliveryMode: string | null;
  readyAt: Date | null;
  taxiArrivedAt: Date | null;
  courierArrivedAt: Date | null;
}

const fresh = (at: Date | null, maxMs: number, now: Date): boolean => at !== null && now.getTime() - at.getTime() < maxMs;

/**
 * What this order's customer should hear now. Only a READY order has news here: a finished, cancelled or refunding one is silent.
 * ARRIVED needs somebody who said so (the DS courier's or the taxi operator's button); a taxi that was merely sent is never "arrived".
 * Once the courier is at the door, "ready" is old news and is not sent any more.
 */
export function customerPushEvent(o: Source, now: Date): CustomerPushEvent | null {
  if (o.status !== 'READY') return null;
  const arrivedAt = o.deliveryMode === 'PICKUP' || o.deliveryMode === 'SELF' ? null : o.courierArrivedAt ?? o.taxiArrivedAt;
  if (arrivedAt) return fresh(arrivedAt, ARRIVED_FRESH_MS, now) ? 'ARRIVED' : null;
  return fresh(o.readyAt, READY_FRESH_MS, now) ? 'READY' : null;
}

export const customerPushMode = (deliveryMode: string | null): CustomerPushMode =>
  deliveryMode === 'SELF' || deliveryMode === 'PICKUP' || deliveryMode === 'COURIER' ? deliveryMode : 'TAXI';

/** No text here: the app writes it in the language chosen on that phone (DsMessagingService.java). */
export function buildCustomerPushData(event: CustomerPushEvent, o: { id: string; code: string; deliveryMode: string | null; restaurantName: string }): Record<string, string> {
  return { type: event === 'READY' ? 'ORDER_READY' : 'COURIER_ARRIVED', orderId: o.id, orderCode: o.code, restaurant: o.restaurantName, mode: customerPushMode(o.deliveryMode) };
}

/** Pushes "food is ready" and "the courier is here" to the customer's phones with the APK. One push per order, event and phone. */
export async function deliverCustomerPushes(opts: { sender?: PushSender; now?: Date } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  if (!opts.sender && !isFcmEnabled()) return 0;
  const sender = opts.sender ?? sendFcmData;
  const live = { revokedAt: null, expiresAt: { gt: now }, pushToken: { not: null } };
  const orders = await db.order.findMany({
    where: {
      createdViaBot: true, isDemo: false, status: 'READY',
      OR: [
        { readyAt: { gte: new Date(now.getTime() - READY_FRESH_MS) } },
        { taxiDispatches: { some: { status: 'ASSIGNED', arrivedAt: { gte: new Date(now.getTime() - ARRIVED_FRESH_MS) } } } },
        { courierDeliveries: { some: { status: 'PICKED_UP', arrivedAt: { gte: new Date(now.getTime() - ARRIVED_FRESH_MS) } } } },
      ],
      customer: { guestSessions: { some: live } },
    },
    orderBy: { updatedAt: 'desc' }, take: 100,
    select: {
      id: true, code: true, status: true, deliveryMode: true, readyAt: true,
      restaurant: { select: { name: true } },
      taxiDispatches: { where: { status: 'ASSIGNED' }, select: { arrivedAt: true }, orderBy: { attemptNo: 'desc' }, take: 1 },
      courierDeliveries: { where: { status: 'PICKED_UP' }, select: { arrivedAt: true }, orderBy: { createdAt: 'desc' }, take: 1 },
      customer: { select: { guestSessions: { where: live, select: { id: true, pushToken: true } } } },
    },
  });
  let sent = 0;
  for (const o of orders) {
    const event = customerPushEvent({
      status: o.status, deliveryMode: o.deliveryMode, readyAt: o.readyAt,
      taxiArrivedAt: o.taxiDispatches[0]?.arrivedAt ?? null, courierArrivedAt: o.courierDeliveries[0]?.arrivedAt ?? null,
    }, now);
    if (!event) continue;
    const kind = event === 'READY' ? 'cust-push-ready' : 'cust-push-arrived';
    const data = buildCustomerPushData(event, { id: o.id, code: o.code, deliveryMode: o.deliveryMode, restaurantName: o.restaurant.name });
    for (const s of o.customer.guestSessions) {
      const token = s.pushToken;
      if (!token) continue;
      const r = await claimAndSendSessionPush(sender, {
        dedupeKey: notificationKey(kind, o.id, s.id), kind, sessionId: s.id, fcmToken: token, orderId: o.id, orderCode: o.code, data,
      }, now, {
        ttlSeconds: (event === 'READY' ? READY_FRESH_MS : ARRIVED_FRESH_MS) / 1000,
        forgetToken: () => db.guestSession.updateMany({ where: { id: s.id, pushToken: token }, data: { pushToken: null, pushTokenUpdatedAt: null } }),
      });
      if (r === 'SENT') sent++;
    }
  }
  return sent;
}
