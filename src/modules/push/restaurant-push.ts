import { db } from '../../lib/db.js';
import { LEASE_MS, MAX_ATTEMPTS, notificationKey } from '../../lib/notify-once.js';
import { CARD_MANUAL, CASH_PENDING, RESTAURANT_CHECK } from '../payment/status.js';
import { additionKeyPart } from '../orders/additions.js';
import { isFcmEnabled, sendFcmData, type FcmSendResult } from './fcm.js';

export const PUSH_REMINDER_AFTER_MS = 90_000;
export const PUSH_WINDOW_MS = 2 * 3600_000;
/** How long Google keeps a push for a phone without internet. Each push is sent once, so a short life would lose it for a phone that was offline;
 *  a late one is harmless: it only wakes the app, which asks the server what is really waiting. */
export const PUSH_TTL_SECONDS = PUSH_WINDOW_MS / 1000;

export function buildOrderPushData(order: {
  id: string;
  code: string;
  totalSom: number;
  status: string;
  paymentMethod: string | null;
}): Record<string, string> {
  return {
    type: 'NEW_ORDER',
    orderId: order.id,
    orderCode: order.code,
    totalSom: String(order.totalSom),
    status: order.status,
    paymentMethod: order.paymentMethod ?? 'CARD',
  };
}

export function shouldSendReminderPush(
  waitingSince: Date,
  now: Date,
  reminderAfterMs = PUSH_REMINDER_AFTER_MS,
): boolean {
  return now.getTime() - waitingSince.getTime() >= reminderAfterMs;
}

export type PushSender = (token: string, data: Record<string, string>, opts?: { ttlSeconds?: number; collapseKey?: string }) => Promise<FcmSendResult>;

/** One push per dedupeKey (claimed by compare-and-swap). `forgetToken` drops a token Google no longer knows; the default is the restaurant session's. */
export async function claimAndSendSessionPush(
  sender: PushSender,
  input: {
    dedupeKey: string;
    kind: string;
    sessionId: string;
    fcmToken: string;
    orderId: string | null;
    orderCode: string;
    data: Record<string, string>;
  },
  now: Date,
  opts: { ttlSeconds?: number; forgetToken?: () => Promise<unknown> } = {},
): Promise<'SENT' | 'SKIPPED' | 'UNREGISTERED' | 'FAILED'> {
  await db.notificationLog.createMany({
    data: [{ dedupeKey: input.dedupeKey, kind: input.kind, chatId: input.sessionId, orderId: input.orderId }],
    skipDuplicates: true,
  });
  const claimed = await db.notificationLog.updateMany({
    where: {
      dedupeKey: input.dedupeKey,
      sentAt: null,
      attempts: { lt: MAX_ATTEMPTS },
      OR: [{ claimedAt: null }, { claimedAt: { lt: new Date(now.getTime() - LEASE_MS) } }],
    },
    data: { claimedAt: now, attempts: { increment: 1 } },
  });
  if (claimed.count !== 1) return 'SKIPPED';

  const res = await sender(input.fcmToken, input.data, { ttlSeconds: opts.ttlSeconds ?? PUSH_TTL_SECONDS, collapseKey: `order_${input.orderCode}` });
  if (res.status === 'SENT') {
    await db.notificationLog.updateMany({
      where: { dedupeKey: input.dedupeKey, sentAt: null },
      data: { sentAt: new Date(), claimedAt: null, lastError: null },
    });
    return 'SENT';
  }
  if (res.status === 'UNREGISTERED') {
    if (opts.forgetToken) await opts.forgetToken();
    else await db.restaurantSession.updateMany({
      where: { id: input.sessionId, fcmToken: input.fcmToken },
      data: { fcmToken: null, fcmTokenUpdatedAt: null },
    });
    await db.notificationLog.updateMany({
      where: { dedupeKey: input.dedupeKey, sentAt: null },
      data: { sentAt: new Date(), claimedAt: null, lastError: 'UNREGISTERED' },
    });
    return 'UNREGISTERED';
  }
  if (res.status === 'DISABLED') {
    await db.notificationLog.updateMany({
      where: { dedupeKey: input.dedupeKey, sentAt: null },
      data: { claimedAt: null, lastError: 'FCM_DISABLED' },
    });
    return 'SKIPPED';
  }
  await db.notificationLog.updateMany({
    where: { dedupeKey: input.dedupeKey, sentAt: null },
    data: { claimedAt: null, lastError: res.error.slice(0, 300) },
  });
  return 'FAILED';
}

/**
 * Sends high-priority FCM data messages to active restaurant sessions that registered a device token,
 * waking up sleeping / background-killed Android phones whenever an order enters the `new` bucket.
 */
export async function deliverRestaurantPushAlerts(opts: { sender?: PushSender; now?: Date } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const sender = opts.sender ?? sendFcmData;
  if (!opts.sender && !isFcmEnabled()) return 0;

  const orders = await db.order.findMany({
    where: {
      createdViaBot: true,
      isDemo: false,
      updatedAt: { gte: new Date(now.getTime() - PUSH_WINDOW_MS) },
      OR: [
        { status: { in: ['WAITING_RESTAURANT', 'PAYMENT_MATCHED_UNVERIFIED', 'PAYMENT_CONFIRMED'] } },
        { status: 'PREPARING', prepChosenMinutes: null },
        { status: 'PAYMENT_PENDING', payment: { is: { method: 'CASH', status: CASH_PENDING } } },
        { status: 'PAYMENT_PENDING', payment: { is: { method: CARD_MANUAL, status: RESTAURANT_CHECK } } },
      ],
      restaurant: {
        sessions: { some: { revokedAt: null, expiresAt: { gt: now }, fcmToken: { not: null } } },
      },
    },
    orderBy: { updatedAt: 'asc' },
    take: 100,
    select: {
      id: true,
      code: true,
      totalSom: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      preparingStartedAt: true,
      paymentVerifiedAt: true,
      payment: { select: { method: true, matchedAt: true } },
      additions: { orderBy: { createdAt: 'desc' }, select: { createdAt: true } },
      restaurant: {
        select: {
          sessions: {
            where: { revokedAt: null, expiresAt: { gt: now }, fcmToken: { not: null } },
            select: { id: true, fcmToken: true },
          },
        },
      },
    },
  });

  let sent = 0;
  for (const order of orders) {
    const data = buildOrderPushData({
      id: order.id,
      code: order.code,
      totalSom: order.totalSom,
      status: order.status,
      paymentMethod: order.payment?.method ?? null,
    });
    const waitingSince = order.additions[0]?.createdAt ?? order.preparingStartedAt ?? order.paymentVerifiedAt ?? order.payment?.matchedAt ?? order.createdAt;
    const sendReminder = shouldSendReminderPush(waitingSince, now);

    for (const session of order.restaurant.sessions) {
      if (!session.fcmToken) continue;
      const primary = await claimAndSendSessionPush(sender, {
        dedupeKey: notificationKey('order-fcm', order.id, session.id, ...additionKeyPart(order.additions.length)),
        kind: 'order-fcm',
        sessionId: session.id,
        fcmToken: session.fcmToken,
        orderId: order.id,
        orderCode: order.code,
        data,
      }, now);
      if (primary === 'SENT') sent++;
      if (primary === 'UNREGISTERED' || !sendReminder) continue;

      const reminder = await claimAndSendSessionPush(sender, {
        dedupeKey: notificationKey('order-fcm-rem', order.id, session.id, ...additionKeyPart(order.additions.length)),
        kind: 'order-fcm-rem',
        sessionId: session.id,
        fcmToken: session.fcmToken,
        orderId: order.id,
        orderCode: order.code,
        data,
      }, now);
      if (reminder === 'SENT') sent++;
    }
  }
  return sent;
}
