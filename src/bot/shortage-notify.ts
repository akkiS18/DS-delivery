import { Markup, type Context, type Telegraf } from 'telegraf';
import { db } from '../lib/db.js';
import { placeText } from '../lib/place-kind.js';
import { notificationKey, sendOnce, type Sender } from '../lib/notify-once.js';
import { escapeHtml } from '../modules/legal/pages.js';
import { isFcmEnabled, sendFcmData } from '../modules/push/fcm.js';
import { claimAndSendSessionPush, type PushSender } from '../modules/push/restaurant-push.js';
import { miniAppUrl, openOrderKeyboard } from './miniapp-launch.js';

/** News older than this is not sent any more: the app shows it when it is opened. */
const FRESH_MS = 30 * 60_000;
const names = (missing: unknown): string => (missing as Array<{ name: string }>).map(m => m.name).join(', ');

/** "A dish ran out": the customer is asked where they are, one message per question. The answer is given in the app. */
export async function deliverShortageNotices<C extends Context>(bot: Telegraf<C>, now = new Date()): Promise<void> {
  const rows = await db.orderShortage.findMany({
    where: { status: 'ASKED', askedAt: { gte: new Date(now.getTime() - FRESH_MS) }, order: { customer: { telegramUserId: { not: null } } } }, take: 50,
    select: { id: true, missing: true, order: { select: { id: true, code: true, customer: { select: { telegramUserId: true } }, restaurant: { select: { name: true, kind: true } } } } },
  });
  for (const r of rows) {
    const o = r.order;
    await sendOnce(bot as unknown as Sender, {
      key: notificationKey('shortage-ask', r.id), kind: 'shortage-ask', chatId: o.customer.telegramUserId!, orderId: o.id,
      text: `😔 Buyurtma <b>#${escapeHtml(o.code)}</b>: ${escapeHtml(names(r.missing))} tugab qolibdi. Uzr so‘raymiz!\n${placeText(o.restaurant.kind, 'Qolganini olasizmi, boshqa taom tanlaysizmi yoki bekor qilasizmi? Javobingizni kutyapmiz, taom hali tayyorlanmayapti.')}`,
      extra: { parse_mode: 'HTML', ...openOrderKeyboard(o.id) },
    }, now);
  }
}

/** The Mini App opened straight in the conversation with the restaurant (`f_<chatId>`, see routeFromStartParam). */
function feedbackUrl(chatId: string): string | null {
  const base = miniAppUrl();
  if (!base) return null;
  const url = new URL(base);
  url.searchParams.set('tgWebAppStartParam', `f_${chatId}`);
  return url.toString();
}

/** "The restaurant answered you": one ping per unread run (keyed by when the customer last looked), never the text itself, as for DS support. */
export async function deliverFeedbackPings<C extends Context>(bot: Telegraf<C>, now = new Date()): Promise<void> {
  const rows = await db.restaurantChatMessage.findMany({
    where: { sender: 'RESTAURANT', createdAt: { gte: new Date(now.getTime() - FRESH_MS) }, chat: { customer: { telegramUserId: { not: null } } } },
    orderBy: { createdAt: 'desc' }, take: 100, distinct: ['chatId'],
    select: { createdAt: true, chat: { select: { id: true, otherSeenAt: true, customer: { select: { telegramUserId: true } }, restaurant: { select: { name: true } } } } },
  });
  for (const m of rows) {
    const seen = m.chat.otherSeenAt;
    if (seen && seen >= m.createdAt) continue;
    const url = feedbackUrl(m.chat.id);
    await sendOnce(bot as unknown as Sender, {
      key: notificationKey('feedback-ping', m.chat.id, seen?.getTime() ?? 0), kind: 'feedback-ping', chatId: m.chat.customer!.telegramUserId!,
      text: `💬 <b>${escapeHtml(m.chat.restaurant.name)}</b> sizga javob yozdi.\nJavobni ilovadagi chatda o‘qing.`,
      extra: { parse_mode: 'HTML', ...(url ? { reply_markup: Markup.inlineKeyboard([[Markup.button.webApp('💬 Chatni ochish', url)]]).reply_markup } : {}) },
    }, now);
  }
}

/** Pushes: the question to the customer's phones, the answer to the restaurant's phones. One per event and phone. */
export async function deliverShortagePushes(opts: { sender?: PushSender; now?: Date } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  if (!opts.sender && !isFcmEnabled()) return 0;
  const sender = opts.sender ?? sendFcmData;
  const since = new Date(now.getTime() - FRESH_MS);
  const rows = await db.orderShortage.findMany({
    where: { OR: [{ status: 'ASKED', askedAt: { gte: since } }, { status: { in: ['KEPT', 'CANCELLED'] }, answeredAt: { gte: since }, restaurantSeenAt: null }] }, take: 100,
    select: { id: true, status: true, missing: true, order: { select: {
      id: true, code: true,
      restaurant: { select: { name: true, sessions: { where: { revokedAt: null, expiresAt: { gt: now }, fcmToken: { not: null } }, select: { id: true, fcmToken: true } } } },
      customer: { select: { guestSessions: { where: { revokedAt: null, expiresAt: { gt: now }, pushToken: { not: null } }, select: { id: true, pushToken: true } } } },
    } } },
  });
  let sent = 0;
  for (const r of rows) {
    const o = r.order;
    const base = { orderId: o.id, orderCode: o.code };
    if (r.status === 'ASKED') {
      for (const s of o.customer.guestSessions) {
        const x = await claimAndSendSessionPush(sender, { ...base, dedupeKey: notificationKey('cust-push-shortage', r.id, s.id), kind: 'cust-push-shortage', sessionId: s.id, fcmToken: s.pushToken!,
          data: { type: 'DISH_GONE', orderId: o.id, orderCode: o.code, restaurant: o.restaurant.name, dish: names(r.missing).slice(0, 200) } }, now,
        { ttlSeconds: FRESH_MS / 1000, forgetToken: () => db.guestSession.updateMany({ where: { id: s.id, pushToken: s.pushToken }, data: { pushToken: null, pushTokenUpdatedAt: null } }) });
        if (x === 'SENT') sent++;
      }
    } else {
      for (const s of o.restaurant.sessions) {
        const x = await claimAndSendSessionPush(sender, { ...base, dedupeKey: notificationKey('shortage-fcm', r.id, r.status, s.id), kind: 'shortage-fcm', sessionId: s.id, fcmToken: s.fcmToken!,
          data: { type: 'ORDER_CHANGED', orderId: o.id, orderCode: o.code, state: r.status } }, now, { ttlSeconds: FRESH_MS / 1000 });
        if (x === 'SENT') sent++;
      }
    }
  }
  return sent;
}
