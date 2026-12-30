import { Prisma, type RestaurantKind } from '@prisma/client';
import { db } from '../../lib/db.js';
import { REASON_LABEL } from '../ratings/service.js';
import { requireAdmin } from '../support/service.js';

/**
 * Conversations of the restaurant app (docs/PLAN_RESTAURANT_APP.md stage 5, docs/PLAN_FEEDBACK.md):
 *   DS       - the restaurant and DS support: one general one, and one per order it asks about. Administrators answer in DS Admin.
 *   FEEDBACK - a customer and the restaurant about the FOOD. Administrators only read it and are never pinged. The restaurant never learns who wrote.
 * Every read and write is scoped by the caller's own restaurant / customer; a foreign and an unknown id look the same (null / NOT_FOUND).
 */
export const CHAT_TEXT_MAX = 1000;
/** A side that keeps writing without any answer can send this many in a row (a flood guard). */
export const MAX_UNANSWERED = 20;
export const MAX_UNANSWERED_CUSTOMER = 10;
export const CHAT_TOPICS = ['TAXI_LATE', 'DISH_OUT', 'CUSTOMER_NO_ANSWER', 'PAYMENT', 'OTHER'] as const;
export type ChatTopic = (typeof CHAT_TOPICS)[number];
export const TOPIC_LABEL: Record<ChatTopic, string> = {
  TAXI_LATE: 'Taksi kelmayapti', DISH_OUT: 'Taom tugab qoldi', CUSTOMER_NO_ANSWER: 'Mijoz telefonni ko‘tarmayapti', PAYMENT: 'To‘lov haqida savol', OTHER: 'Boshqa savol',
};
export type ChatKind = 'DS' | 'FEEDBACK';
export type ChatSender = 'RESTAURANT' | 'ADMIN' | 'CUSTOMER';
type Tx = Prisma.TransactionClient;
/** Who is looking: decides the rows, the "seen" mark and what is hidden. */
export type Viewer = { as: 'RESTAURANT'; restaurantId: string } | { as: 'CUSTOMER'; customerId: string } | { as: 'ADMIN'; adminId?: string };

const isUnique = (err: unknown): boolean => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
/** The number DS support answers; null = not configured, then the apps show no call button. */
export const supportPhone = (env: NodeJS.ProcessEnv = process.env): string | null => {
  const p = env.SUPPORT_PHONE?.replace(/[^\d+]/g, '') ?? '';
  return /^\+?\d{4,15}$/.test(p) ? p : null;
};

const scope = (v: Viewer): Prisma.RestaurantChatWhereInput =>
  v.as === 'RESTAURANT' ? { restaurantId: v.restaurantId, status: { not: 'MOVED' } } : v.as === 'CUSTOMER' ? { customerId: v.customerId, kind: 'FEEDBACK' } : {};

export interface ChatRow {
  id: string; kind: ChatKind; status: string; restaurantId: string; restaurantName: string; restaurantKind: RestaurantKind; orderId: string | null; orderCode: string | null;
  lastText: string; lastFrom: ChatSender; lastAt: string; unread: number; /** A "call me" nobody has answered yet. */ callWaiting: boolean;
}
const PREVIEW = 140;
const rowSelect = {
  id: true, kind: true, status: true, restaurantId: true, orderId: true, lastAt: true, restaurantSeenAt: true, otherSeenAt: true, createdAt: true,
  restaurant: { select: { name: true, kind: true } }, order: { select: { code: true } },
  messages: { orderBy: { createdAt: 'desc' as const }, take: 30, select: { sender: true, text: true, createdAt: true, callState: true } },
} satisfies Prisma.RestaurantChatSelect;
type RowSource = Prisma.RestaurantChatGetPayload<{ select: typeof rowSelect }>;

/** Pure. Unread = the other side's messages since this side last looked. An administrator only reads FEEDBACK, so nothing there is "unread" for him. */
export function toChatRow(c: RowSource, v: Viewer): ChatRow {
  const mine: ChatSender = v.as;
  const seen = v.as === 'RESTAURANT' ? c.restaurantSeenAt : c.otherSeenAt;
  const last = c.messages[0];
  return {
    id: c.id, kind: c.kind as ChatKind, status: c.status, restaurantId: c.restaurantId, restaurantName: c.restaurant.name, restaurantKind: c.restaurant.kind, orderId: c.orderId, orderCode: c.order?.code ?? null,
    lastText: (last?.text ?? '').slice(0, PREVIEW), lastFrom: (last?.sender ?? 'RESTAURANT') as ChatSender, lastAt: c.lastAt.toISOString(),
    unread: v.as === 'ADMIN' && c.kind === 'FEEDBACK' ? 0 : c.messages.filter(m => m.sender !== mine && (!seen || m.createdAt > seen)).length,
    callWaiting: c.messages.some(m => m.callState === 'WAITING'),
  };
}

export async function listChats(v: Viewer, opts: { kind?: ChatKind; take?: number } = {}): Promise<ChatRow[]> {
  const rows = await db.restaurantChat.findMany({
    where: { ...scope(v), ...(opts.kind ? { kind: opts.kind } : {}), messages: { some: {} } }, orderBy: { lastAt: 'desc' }, take: opts.take ?? 60, select: rowSelect,
  });
  return rows.map(r => toChatRow(r, v));
}

export interface ChatMessageView {
  id: string; from: ChatSender; text: string; topic: string | null; at: string; seen: boolean;
  /** For an administrator: which OTHER administrator wrote it. */
  byName?: string | null;
  call: { phone: string; state: 'WAITING' | 'DONE' | 'CANCELLED' } | null;
}
export interface ChatThread {
  chat: { id: string; kind: ChatKind; status: string; restaurantId: string; restaurantName: string; restaurantKind: RestaurantKind; restaurantPhone: string | null; orderId: string | null; orderCode: string | null; createdAt: string; ticketId: string | null };
  order: { id: string; code: string; status: string; totalSom: number; items: string } | null;
  /** The customer's stars for this order, for a FEEDBACK conversation. */
  rating: { stars: number; reasons: string[]; note: string | null } | null;
  messages: ChatMessageView[];
}

/** The conversation, oldest first. Opening it marks it as read, except when an administrator only reads the customer's one. */
export async function chatThread(v: Viewer, chatId: string): Promise<ChatThread | null> {
  const c = await db.restaurantChat.findFirst({
    where: { id: chatId, ...scope(v) },
    select: {
      id: true, kind: true, status: true, restaurantId: true, ticketId: true, createdAt: true, restaurantSeenAt: true, otherSeenAt: true,
      restaurant: { select: { name: true, kind: true, pickupPhone: true } },
      order: { select: { id: true, code: true, status: true, totalSom: true,
        items: { where: { supersededAt: null }, orderBy: { id: 'asc' }, select: { name: true, quantity: true } }, rating: { select: { stars: true, reasons: true, note: true } } } },
      messages: { orderBy: { createdAt: 'desc' }, take: 300, select: { id: true, sender: true, actorId: true, actorName: true, text: true, topic: true, createdAt: true, phone: true, callState: true } },
    },
  });
  if (!c) return null;
  if (!(v.as === 'ADMIN' && c.kind === 'FEEDBACK')) {
    await db.restaurantChat.updateMany({ where: { id: c.id }, data: v.as === 'RESTAURANT' ? { restaurantSeenAt: new Date() } : { otherSeenAt: new Date() } });
  }
  const showPhone = v.as === 'ADMIN' && c.kind === 'DS';
  return {
    chat: { id: c.id, kind: c.kind as ChatKind, status: c.status, restaurantId: c.restaurantId, restaurantName: c.restaurant.name, restaurantKind: c.restaurant.kind, restaurantPhone: showPhone ? c.restaurant.pickupPhone : null,
      orderId: c.order?.id ?? null, orderCode: c.order?.code ?? null, createdAt: c.createdAt.toISOString(), ticketId: v.as === 'RESTAURANT' ? null : c.ticketId },
    order: c.order ? { id: c.order.id, code: c.order.code, status: c.order.status, totalSom: c.order.totalSom, items: c.order.items.map(i => `${i.quantity}× ${i.name}`).join(', ') } : null,
    rating: c.kind === 'FEEDBACK' && c.order?.rating ? { stars: c.order.rating.stars, reasons: c.order.rating.reasons.map(r => REASON_LABEL[r as keyof typeof REASON_LABEL] ?? r), note: c.order.rating.note } : null,
    messages: c.messages.reverse().map(m => {
      const seenBy = m.sender === 'RESTAURANT' ? c.otherSeenAt : c.restaurantSeenAt;
      return { id: m.id, from: m.sender as ChatSender, text: m.text, topic: m.topic ? TOPIC_LABEL[m.topic as ChatTopic] ?? null : null, at: m.createdAt.toISOString(),
        ...(v.as === 'ADMIN' ? { byName: m.sender === 'ADMIN' && m.actorId !== v.adminId ? m.actorName : null } : {}),
        seen: seenBy !== null && seenBy >= m.createdAt, call: m.callState ? { phone: m.phone!, state: m.callState as 'WAITING' | 'DONE' | 'CANCELLED' } : null };
    }),
  };
}

export type SendResult = { result: 'SENT' | 'DUPLICATE'; chatId: string } | { result: 'NOT_FOUND' | 'CLOSED' | 'TOO_MANY' | 'NOT_ALLOWED' };
export interface Draft { sender: ChatSender; actorId: string; actorName?: string | null; text: string; clientKey: string; topic?: ChatTopic | null; phone?: string }

export function cleanText(raw: string): string {
  const text = raw.trim();
  if (!text || text.length > CHAT_TEXT_MAX) throw Object.assign(new Error('TEXT_INVALID'), { statusCode: 400 });
  return text;
}

/** Appends one message under the conversation's row lock. The same (actor, clientKey) again is a DUPLICATE and writes nothing. */
async function append(tx: Tx, chatId: string, d: Draft): Promise<SendResult> {
  const text = cleanText(d.text);
  const rows = await tx.$queryRaw<Array<{ status: string; kind: string }>>`SELECT "status", "kind" FROM "RestaurantChat" WHERE "id" = ${chatId} FOR UPDATE`;
  const chat = rows[0];
  if (!chat) return { result: 'NOT_FOUND' };
  const before = await tx.restaurantChatMessage.findUnique({ where: { actorId_clientKey: { actorId: d.actorId, clientKey: d.clientKey } }, select: { chatId: true } });
  if (before) return { result: 'DUPLICATE', chatId: before.chatId };
  if (chat.status !== 'OPEN') return { result: 'CLOSED' };
  if (chat.kind === 'FEEDBACK' ? d.sender === 'ADMIN' : d.sender === 'CUSTOMER') return { result: 'NOT_ALLOWED' };
  const limit = d.sender === 'CUSTOMER' ? MAX_UNANSWERED_CUSTOMER : d.sender === 'RESTAURANT' ? MAX_UNANSWERED : null;
  if (limit !== null) {
    const recent = await tx.restaurantChatMessage.findMany({ where: { chatId }, orderBy: { createdAt: 'desc' }, take: limit, select: { sender: true } });
    if (recent.length === limit && recent.every(m => m.sender === d.sender)) return { result: 'TOO_MANY' };
  }
  const now = new Date();
  await tx.restaurantChatMessage.create({ data: {
    chatId, sender: d.sender, actorId: d.actorId, actorName: d.actorName?.slice(0, 100) ?? null, text, topic: d.topic ?? null, clientKey: d.clientKey, createdAt: now,
    ...(d.phone ? { phone: d.phone, callState: 'WAITING' } : {}),
  } });
  // Writing is also reading: the writer has seen what was above.
  await tx.restaurantChat.update({ where: { id: chatId }, data: { lastAt: now, ...(d.sender === 'RESTAURANT' ? { restaurantSeenAt: now } : { otherSeenAt: now }) } });
  return { result: 'SENT', chatId };
}

/** Writes into an existing conversation of the viewer. */
export async function sendToChat(v: Viewer, chatId: string, d: Draft): Promise<SendResult> {
  if (v.as !== d.sender) throw new Error('CHAT_SENDER');
  const own = await db.restaurantChat.findFirst({ where: { id: chatId, ...scope(v) }, select: { id: true } });
  if (!own) return { result: 'NOT_FOUND' };
  return once(tx => append(tx, chatId, d));
}

/** A parallel copy of the same tap (or of the same new conversation) loses the unique index: look again, the stored one is found. */
async function once(run: (tx: Tx) => Promise<SendResult>): Promise<SendResult> {
  for (let attempt = 0; ; attempt++) {
    try { return await db.$transaction(run); }
    catch (err) { if (attempt < 3 && isUnique(err)) continue; throw err; }
  }
}

/** The restaurant's DS conversation about [orderId] (its own order) or the general one; made on the first message, from either side. */
export async function sendToDs(restaurantId: string, orderId: string | null, d: Draft): Promise<SendResult> {
  cleanText(d.text);
  if (orderId !== null && !(await db.order.findFirst({ where: { id: orderId, restaurantId, createdViaBot: true }, select: { id: true } }))) return { result: 'NOT_FOUND' };
  if (!(await db.restaurant.findUnique({ where: { id: restaurantId }, select: { id: true } }))) return { result: 'NOT_FOUND' };
  return once(async tx => {
    const where = { kind: 'DS', restaurantId, orderId };
    const chat = await tx.restaurantChat.findFirst({ where, select: { id: true } }) ?? await tx.restaurantChat.create({ data: where, select: { id: true } });
    if (d.phone) {
      // One waiting request is enough: a second tap shows the first one.
      const waiting = await tx.restaurantChatMessage.findFirst({ where: { chatId: chat.id, callState: 'WAITING' }, select: { id: true } });
      if (waiting) return { result: 'DUPLICATE', chatId: chat.id };
    }
    return append(tx, chat.id, d);
  });
}

export async function requestCall(restaurantId: string, orderId: string | null, input: { phone: string; actorId: string; clientKey: string }): Promise<SendResult> {
  return sendToDs(restaurantId, orderId, { sender: 'RESTAURANT', actorId: input.actorId, clientKey: input.clientKey, phone: input.phone, text: 'Menga qo‘ng‘iroq qiling' });
}

/** The restaurant takes its request back, or an administrator marks it as called. Compare-and-swap: only a waiting one changes. */
export async function closeCall(v: Extract<Viewer, { as: 'RESTAURANT' | 'ADMIN' }>, messageId: string, actorId: string): Promise<{ result: 'DONE' | 'NOT_FOUND' | 'STALE' }> {
  if (v.as === 'ADMIN') requireAdmin(actorId);
  const where = { id: messageId, phone: { not: null }, chat: { kind: 'DS', ...scope(v) } };
  if (!(await db.restaurantChatMessage.findFirst({ where, select: { id: true } }))) return { result: 'NOT_FOUND' };
  const { count } = await db.restaurantChatMessage.updateMany({
    where: { id: messageId, callState: 'WAITING' }, data: { callState: v.as === 'ADMIN' ? 'DONE' : 'CANCELLED', callClosedAt: new Date(), callClosedBy: actorId },
  });
  return { result: count === 1 ? 'DONE' : 'STALE' };
}

/** Marks that this restaurant runs an app that can show conversations: only then may customers write to it (PLAN_FEEDBACK, "eski ilovalar"). */
export async function noteChatApp(restaurantId: string, now = new Date()): Promise<void> {
  await db.restaurant.updateMany({ where: { id: restaurantId, OR: [{ chatAppSeenAt: null }, { chatAppSeenAt: { lt: new Date(now.getTime() - 3600_000) } }] }, data: { chatAppSeenAt: now } });
}

/** What waits for an administrator: DS conversations with an unread message or an unanswered "call me". */
export async function countDsWaiting(): Promise<number> {
  return (await listChats({ as: 'ADMIN' }, { kind: 'DS', take: 200 })).filter(c => c.unread > 0 || c.callWaiting).length;
}
