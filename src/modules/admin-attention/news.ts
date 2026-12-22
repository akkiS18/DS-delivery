import type { Prisma } from '@prisma/client';
import { db } from '../../lib/db.js';
import { closeReasonOf } from '../admin-today/orders.js';

/**
 * Things that simply HAPPENED (owner request 2026-12-12: "I do not see new orders that have no problem, nor the tickets"). Unlike an attention item
 * a news line is not a problem, is not listed and cannot be acknowledged: the DS Admin app shows each key once as a pop-up notification with sound.
 * Only the last [NEWS_WINDOW_MS] are sent; the phone remembers what it has shown. An older app ignores the field.
 */
export const NEWS_WINDOW_MS = 30 * 60_000;
const NEWS_LIMIT = 50;

export type NewsKind = 'NEW_ORDER' | 'ORDER_CLOSED' | 'TICKET_NEW' | 'TICKET_MESSAGE' | 'RESTAURANT_MESSAGE' | 'RESTAURANT_CALL';
export interface NewsItem { key: string; kind: NewsKind; title: string; detail: string; orderCode: string | null; at: string; /** The conversation to open on a tap, and what several messages of one customer are grouped by. */ ticketId: string | null; /** Who wrote, for a ticket line. */ customerName: string | null; /** The restaurant conversation to open on a tap. */ chatId?: string }

const orderSelect = {
  id: true, code: true, status: true, totalSom: true, createdAt: true, deliveryMode: true, paymentVerifiedAt: true,
  rejectedAt: true, rejectReason: true, cancelledAt: true, cancelReason: true, updatedAt: true,
  restaurant: { select: { name: true } }, payment: { select: { method: true, matchedAt: true } },
} satisfies Prisma.OrderSelect;
export type NewsOrder = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

const som = (n: number): string => `${n.toLocaleString('en-US').replace(/,/g, ' ')} söm`;
const MODE: Partial<Record<string, string>> = { PICKUP: 'olib ketadi', SELF: 'restoran olib boradi', COURIER: 'kuryer' };

/** When the order became real for the restaurant: a card order when its money came, any other one when it was placed. null = an unpaid card order (most are abandoned). */
export function orderStartedAt(o: Pick<NewsOrder, 'createdAt' | 'paymentVerifiedAt' | 'payment' | 'status'>): Date | null {
  if (o.payment?.method === 'CARD') return o.payment.matchedAt ?? o.paymentVerifiedAt;
  if (!o.payment) return null; // waiting for the restaurant's consent, no payment chosen yet: announced once it is
  return o.createdAt;
}

/** Closed against the customer's wish, or after it had really started. An order that just ran out of payment time is not news. */
function orderClosedAt(o: NewsOrder): Date | null {
  if (o.status === 'RESTAURANT_REJECTED') return o.rejectedAt ?? o.updatedAt;
  if (o.status === 'RESTAURANT_EXPIRED') return o.updatedAt;
  if (o.status === 'CANCELLED' && o.cancelReason !== 'CUSTOMER_UNPAID') return o.cancelledAt ?? o.updatedAt;
  return null;
}

/** Already over: "a new order" would only send the administrator to look for something that is gone. */
const OVER: ReadonlySet<string> = new Set(['CANCELLED', 'CUSTOMER_CANCELLED', 'PAYMENT_EXPIRED', 'FAILED']);

/** Pure: the news lines of these orders that are not older than [since]. */
export function orderNews(rows: NewsOrder[], since: Date): NewsItem[] {
  const out: NewsItem[] = [];
  for (const o of rows) {
    const started = orderStartedAt(o);
    const closed = orderClosedAt(o);
    const pay = o.payment?.method === 'CASH' ? 'naqd' : 'karta';
    if (started && started >= since && !closed && !OVER.has(o.status)) {
      const mode = MODE[o.deliveryMode ?? ''];
      out.push({ key: `NEW_ORDER:${o.id}`, kind: 'NEW_ORDER', title: `Yangi buyurtma · ${o.restaurant.name}`,
        detail: `#${o.code} · ${som(o.totalSom)} · ${pay}${mode ? ` · ${mode}` : ''}`, orderCode: o.code, at: started.toISOString(), ticketId: null, customerName: null });
    }
    if (closed && closed >= since) {
      out.push({ key: `ORDER_CLOSED:${o.id}`, kind: 'ORDER_CLOSED', title: `Buyurtma yopildi · ${o.restaurant.name}`,
        detail: `#${o.code} · ${som(o.totalSom)} · ${closeReasonOf(o) ?? 'bekor qilindi'}`, orderCode: o.code, at: closed.toISOString(), ticketId: null, customerName: null });
    }
  }
  return out;
}

const preview = (text: string): string => { const t = text.replace(/\s+/g, ' ').trim(); return t.length > 120 ? `${t.slice(0, 119)}…` : t; };

export async function collectNews(now = new Date()): Promise<NewsItem[]> {
  const since = new Date(now.getTime() - NEWS_WINDOW_MS);
  const [orders, tickets, messages, fromRestaurants] = await Promise.all([
    db.order.findMany({
      where: { createdViaBot: true, paymentIsTest: false, isDemo: false, updatedAt: { gte: since }, createdAt: { gte: new Date(now.getTime() - 3 * 86_400_000) } },
      orderBy: { updatedAt: 'desc' }, take: NEWS_LIMIT, select: orderSelect,
    }),
    // message = '' is a conversation the administrator started: not news to them.
    db.supportTicket.findMany({ where: { createdAt: { gte: since }, message: { not: '' } }, orderBy: { createdAt: 'desc' }, take: NEWS_LIMIT,
      select: { id: true, number: true, message: true, createdAt: true, order: { select: { code: true } }, customer: { select: { displayName: true } } } }),
    db.supportTicketMessage.findMany({ where: { createdAt: { gte: since }, senderType: 'CUSTOMER' }, orderBy: { createdAt: 'desc' }, take: NEWS_LIMIT,
      select: { id: true, text: true, createdAt: true, ticketId: true, ticket: { select: { number: true, order: { select: { code: true } }, customer: { select: { displayName: true } } } } } }),
    // Only conversations with DS: what customers write to restaurants about the food never pings an administrator (owner 2026-12-22).
    db.restaurantChatMessage.findMany({ where: { createdAt: { gte: since }, sender: 'RESTAURANT', chat: { kind: 'DS' } }, orderBy: { createdAt: 'desc' }, take: NEWS_LIMIT,
      select: { id: true, text: true, createdAt: true, phone: true, callState: true, chatId: true, chat: { select: { restaurant: { select: { name: true } }, order: { select: { code: true } } } } } }),
  ]);
  const about = (code: string | undefined): string => (code ? ` · #${code}` : '');
  return [
    ...orderNews(orders, since),
    ...tickets.map((t): NewsItem => ({ key: `TICKET_NEW:${t.id}`, kind: 'TICKET_NEW', title: `Yangi murojaat #${t.number}${about(t.order?.code)}`, detail: preview(t.message), orderCode: t.order?.code ?? null, at: t.createdAt.toISOString(), ticketId: t.id, customerName: t.customer.displayName })),
    ...messages.map((m): NewsItem => ({ key: `TICKET_MESSAGE:${m.id}`, kind: 'TICKET_MESSAGE', title: `Mijoz yozdi · murojaat #${m.ticket.number}${about(m.ticket.order?.code)}`, detail: preview(m.text), orderCode: m.ticket.order?.code ?? null, at: m.createdAt.toISOString(), ticketId: m.ticketId, customerName: m.ticket.customer.displayName })),
    ...fromRestaurants.filter(m => m.callState !== 'CANCELLED').map((m): NewsItem => ({ key: `RESTAURANT_${m.phone ? 'CALL' : 'MESSAGE'}:${m.id}`, kind: m.phone ? 'RESTAURANT_CALL' : 'RESTAURANT_MESSAGE',
      title: `${m.chat.restaurant.name}${about(m.chat.order?.code)}${m.phone ? ' · qo‘ng‘iroq so‘radi' : ' yozdi'}`, detail: m.phone ?? preview(m.text), orderCode: m.chat.order?.code ?? null, at: m.createdAt.toISOString(), ticketId: null, customerName: `${m.chat.restaurant.name}${about(m.chat.order?.code)}`, chatId: m.chatId })),
  ].sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key));
}
