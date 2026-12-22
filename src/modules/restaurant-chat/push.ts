import { db } from '../../lib/db.js';
import { notificationKey } from '../../lib/notify-once.js';
import { isFcmEnabled, sendFcmData } from '../push/fcm.js';
import { claimAndSendSessionPush, type PushSender } from '../push/restaurant-push.js';

/** An older unread message is not pushed any more; the app shows it when it is opened. */
export const CHAT_PUSH_FRESH_MS = 30 * 60_000;

/** Wakes the restaurant's phones for an unread message from DS or a customer: one push per message and phone. The app decides how it sounds (never the order bell). */
export async function deliverChatPushes(opts: { sender?: PushSender; now?: Date } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  if (!opts.sender && !isFcmEnabled()) return 0;
  const sender = opts.sender ?? sendFcmData;
  const live = { revokedAt: null, expiresAt: { gt: now }, fcmToken: { not: null } };
  const rows = await db.restaurantChatMessage.findMany({
    where: { sender: { not: 'RESTAURANT' }, createdAt: { gte: new Date(now.getTime() - CHAT_PUSH_FRESH_MS) }, chat: { status: 'OPEN', restaurant: { sessions: { some: live } } } },
    orderBy: { createdAt: 'desc' }, take: 100,
    select: { id: true, createdAt: true, chat: { select: { id: true, kind: true, restaurantSeenAt: true, restaurant: { select: { sessions: { where: live, select: { id: true, fcmToken: true } } } } } } },
  });
  let sent = 0;
  for (const m of rows) {
    if (m.chat.restaurantSeenAt && m.chat.restaurantSeenAt >= m.createdAt) continue;
    for (const s of m.chat.restaurant.sessions) {
      const r = await claimAndSendSessionPush(sender, {
        dedupeKey: notificationKey('chat-fcm', m.id, s.id), kind: 'chat-fcm', sessionId: s.id, fcmToken: s.fcmToken!, orderId: null, orderCode: `chat_${m.chat.id}`,
        data: { type: 'CHAT', chatId: m.chat.id, chatKind: m.chat.kind },
      }, now, { ttlSeconds: CHAT_PUSH_FRESH_MS / 1000 });
      if (r === 'SENT') sent++;
    }
  }
  return sent;
}
