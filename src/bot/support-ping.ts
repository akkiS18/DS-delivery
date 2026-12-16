import { Markup, type Context, type Telegraf } from 'telegraf';
import { db } from '../lib/db.js';
import { miniAppUrl } from './miniapp-launch.js';

/**
 * Owner decision 2026-12-16: what an administrator writes is read only in the app chats (Mini App and Android app). A customer who uses
 * Telegram gets one short ping without the text ("DS yordam sizga yozdi" + a button that opens that chat), and only one per unread run:
 * a second message before the customer opened the chat sends nothing new. A deleted message takes its ping away while nothing else unread
 * is left. Telegram lets a bot delete its own message for 48 hours; an older ping simply stays (it holds no text).
 */

const PING_RETRIES = 3;
const PING_DELETE_WINDOW_MS = 47 * 3_600_000;

/** The Mini App opened straight in this conversation (`s_<ticketId>`, see routeFromStartParam in the Mini App router). */
export function ticketAppUrl(ticketId: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const base = miniAppUrl(env);
  if (!base) return null;
  const url = new URL(base);
  url.searchParams.set('tgWebAppStartParam', `s_${ticketId}`);
  return url.toString();
}

export function pingText(orderCode: string | null): string {
  return `💬 <b>DS yordam xizmati sizga yozdi</b>${orderCode ? ` (buyurtma #${orderCode})` : ''}\nJavobni ilovadagi chatda o‘qing.`;
}

/** The newest moment the customer looked at the ticket in an app; null = never. */
const seenAt = (t: { customerSeenAt: Date | null }): number => t.customerSeenAt?.getTime() ?? 0;

/**
 * Called by the support worker for an administrator message already leased to it. Marks the message delivered in every outcome except a
 * retryable Telegram error: the text itself is always in the app, so a failed ping never makes the message "not delivered".
 */
export async function pingCustomerForAdminMessage<C extends Context>(bot: Telegraf<C>, messageId: string): Promise<'PINGED' | 'SKIPPED' | 'RETRY'> {
  const m = await db.supportTicketMessage.findUnique({
    where: { id: messageId },
    select: { id: true, deliveryAttempts: true, deletedAt: true, createdAt: true,
      ticket: { select: { id: true, customerSeenAt: true, order: { select: { code: true } }, customer: { select: { telegramUserId: true } } } } },
  });
  if (!m) return 'SKIPPED';
  const done = (data: { notifyMessageId?: number; notifiedAt?: Date; lastError?: string | null } = {}) => db.supportTicketMessage.update({
    where: { id: m.id }, data: { deliveredAt: new Date(), deliveryAttempts: m.deliveryAttempts + 1, lastError: null, ...data },
  });
  const to = m.ticket.customer.telegramUserId;
  if (m.deletedAt || !to) { await done(); return 'SKIPPED'; }
  // A ping still in his Telegram that he has not acted on yet (sent after he last opened this chat) covers this message too.
  const open = await db.supportTicketMessage.count({
    where: { ticketId: m.ticket.id, senderType: 'ADMIN', notifyRemovedAt: null, notifiedAt: { gt: new Date(seenAt(m.ticket)) }, id: { not: m.id } },
  });
  if (open > 0) { await done(); return 'SKIPPED'; }
  const url = ticketAppUrl(m.ticket.id);
  try {
    const sent = await bot.telegram.sendMessage(to, pingText(m.ticket.order?.code ?? null), {
      parse_mode: 'HTML',
      ...(url ? { reply_markup: Markup.inlineKeyboard([[Markup.button.webApp('💬 Chatni ochish', url)]]).reply_markup } : {}),
    });
    await done({ notifyMessageId: sent.message_id, notifiedAt: new Date() });
    return 'PINGED';
  } catch (err) {
    const code = (err as { response?: { error_code?: number } }).response?.error_code;
    const reason = `ping: ${(err instanceof Error ? err.message : 'Unknown error')}`.slice(0, 200);
    const attempts = m.deliveryAttempts + 1;
    if (code === 403 || code === 400 || attempts >= PING_RETRIES) { await done({ lastError: reason }); return 'SKIPPED'; }
    await db.supportTicketMessage.update({
      where: { id: m.id }, data: { deliveryAttempts: attempts, lastError: reason, nextAttemptAt: new Date(Date.now() + 30_000 * attempts) },
    });
    return 'RETRY';
  }
}

/**
 * Takes back pings whose reason is gone: every administrator message they announced was deleted before the customer opened the chat.
 * A ping is settled (notifyRemovedAt) once it is deleted, the customer has opened the chat, or Telegram would no longer delete it.
 */
export async function removeStalePings<C extends Context>(bot: Telegraf<C>, onlyTicketIds?: string[]): Promise<number> {
  const pings = await db.supportTicketMessage.findMany({
    where: { notifyMessageId: { not: null }, notifyRemovedAt: null, deletedAt: { not: null }, ...(onlyTicketIds ? { ticketId: { in: onlyTicketIds } } : {}) },
    orderBy: { createdAt: 'asc' }, take: 20,
    select: { id: true, notifyMessageId: true, notifiedAt: true, ticket: { select: { id: true, customerSeenAt: true, customer: { select: { telegramUserId: true } } } } },
  });
  let removed = 0;
  for (const p of pings) {
    const settle = () => db.supportTicketMessage.updateMany({ where: { id: p.id, notifyRemovedAt: null }, data: { notifyRemovedAt: new Date() } });
    const sentAt = p.notifiedAt?.getTime() ?? 0;
    const to = p.ticket.customer.telegramUserId;
    if (!to || !p.notifyMessageId || seenAt(p.ticket) >= sentAt || Date.now() - sentAt > PING_DELETE_WINDOW_MS) { await settle(); continue; }
    const stillShown = await db.supportTicketMessage.count({
      where: { ticketId: p.ticket.id, senderType: 'ADMIN', deletedAt: null, createdAt: { gt: new Date(seenAt(p.ticket)) } },
    });
    if (stillShown > 0) continue; // another unread message still needs this ping; checked again on the next run
    if ((await settle()).count !== 1) continue;
    await bot.telegram.deleteMessage(to, p.notifyMessageId).then(() => { removed++; }, () => undefined);
  }
  return removed;
}
