import { Prisma, type RestaurantKind } from '@prisma/client';
import { db } from '../../lib/db.js';
import { addAppCustomerMessage } from '../support/conversation.js';
import { createAppTicket } from '../support/service.js';
import { CHAT_TEXT_MAX, cleanText, sendToChat, type SendResult } from './service.js';

/** The customer's side of a conversation about the food, and the two ways out of it to DS (docs/PLAN_FEEDBACK.md, owner answers of 2026-12-22). */
export const FEEDBACK_ORDER_WINDOW_MS = 3 * 24 * 3600_000;
/** A restaurant whose phones have not opened the new app for this long gets no feedback: nobody would read it. */
export const CHAT_APP_FRESH_MS = 7 * 24 * 3600_000;
export const MOVE_REASONS = { DELIVERY: 'Yetkazib berish haqida', APP: 'Ilova haqida', PAYMENT: 'To‘lov haqida' } as const;
export type MoveReason = keyof typeof MOVE_REASONS;

/** Kill switch: RESTAURANT_FEEDBACK=false hides the choice; everything goes to DS as before. */
export const feedbackEnabled = (env: NodeJS.ProcessEnv = process.env): boolean => env.RESTAURANT_FEEDBACK?.trim().toLowerCase() !== 'false';
const reachable = (now: Date): Prisma.RestaurantWhereInput => ({ isActive: true, chatAppSeenAt: { gte: new Date(now.getTime() - CHAT_APP_FRESH_MS) } });

/** Delivered (handed over) in the last three days, by the moment the order was completed. */
const eligibleOrder = (customerId: string, now: Date): Prisma.OrderWhereInput => {
  const since = new Date(now.getTime() - FEEDBACK_ORDER_WINDOW_MS);
  return { customerId, createdViaBot: true, isDemo: false, status: 'COMPLETED', events: { some: { toStatus: 'COMPLETED', createdAt: { gte: since } } } };
};

export interface FeedbackOptions {
  orders: Array<{ id: string; code: string; restaurantName: string; restaurantKind: RestaurantKind; deliveredAt: string; items: string; chatId: string | null }>;
  restaurants: Array<{ id: string; name: string; kind: RestaurantKind; chatId: string | null }>;
}
/** What the customer may choose from; both empty = the question "about what?" is not asked at all. */
export async function feedbackOptions(customerId: string, now = new Date()): Promise<FeedbackOptions> {
  if (!feedbackEnabled()) return { orders: [], restaurants: [] };
  const [orders, restaurants, open] = await Promise.all([
    db.order.findMany({ where: { ...eligibleOrder(customerId, now), restaurant: reachable(now) }, orderBy: { updatedAt: 'desc' }, take: 10,
      select: { id: true, code: true, updatedAt: true, events: { where: { toStatus: 'COMPLETED' }, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } }, restaurant: { select: { name: true, kind: true } }, items: { where: { supersededAt: null }, orderBy: { id: 'asc' }, select: { name: true, quantity: true } } } }),
    db.restaurant.findMany({ where: reachable(now), orderBy: { name: 'asc' }, select: { id: true, name: true, kind: true } }),
    db.restaurantChat.findMany({ where: { kind: 'FEEDBACK', customerId, status: 'OPEN' }, select: { id: true, orderId: true, restaurantId: true } }),
  ]);
  return {
    orders: orders.map(o => ({ id: o.id, code: o.code, restaurantName: o.restaurant.name, restaurantKind: o.restaurant.kind, deliveredAt: (o.events[0]?.createdAt ?? o.updatedAt).toISOString(),
      items: o.items.map(i => `${i.quantity}× ${i.name}`).join(', '), chatId: open.find(c => c.orderId === o.id)?.id ?? null })),
    restaurants: restaurants.map(r => ({ ...r, chatId: open.find(c => c.orderId === null && c.restaurantId === r.id)?.id ?? null })),
  };
}

export const customerActor = (customerId: string): string => `app:${customerId}`;

/** The first message (or the next one, when the conversation already exists). */
export async function writeFeedback(customerId: string, target: { orderId: string } | { restaurantId: string }, input: { text: string; clientKey: string }, now = new Date()): Promise<SendResult> {
  cleanText(input.text);
  if (!feedbackEnabled()) return { result: 'NOT_ALLOWED' };
  let subject: { restaurantId: string; orderId: string | null };
  if ('orderId' in target) {
    const own = await db.order.findFirst({ where: { id: target.orderId, customerId }, select: { id: true } });
    if (!own) return { result: 'NOT_FOUND' };
    const order = await db.order.findFirst({ where: { id: own.id, ...eligibleOrder(customerId, now), restaurant: reachable(now) }, select: { id: true, restaurantId: true } });
    if (!order) return { result: 'NOT_ALLOWED' };
    subject = { restaurantId: order.restaurantId, orderId: order.id };
  } else {
    const r = await db.restaurant.findFirst({ where: { id: target.restaurantId, ...reachable(now) }, select: { id: true } });
    if (!r) return { result: 'NOT_FOUND' };
    subject = { restaurantId: r.id, orderId: null };
  }
  const where = { kind: 'FEEDBACK', customerId, ...subject };
  // An order's conversation that was passed to DS stays there: a second one is not opened.
  const find = () => db.restaurantChat.findFirst({ where: { ...where, ...(subject.orderId === null ? { status: 'OPEN' } : {}) }, select: { id: true } });
  let chat = await find();
  if (!chat) {
    try { chat = await db.restaurantChat.create({ data: where, select: { id: true } }); }
    catch (err) { if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err; chat = await find(); }
  }
  if (!chat) return { result: 'CLOSED' };
  return sendToChat({ as: 'CUSTOMER', customerId }, chat.id, { sender: 'CUSTOMER', actorId: customerActor(customerId), text: input.text, clientKey: input.clientKey });
}

type Lines = Array<{ sender: string; text: string }>;
/** Pure: the conversation as one support message. The newest lines are kept when it is too long. */
export function transcript(head: string, lines: Lines): string {
  const all = lines.map(l => `${l.sender === 'CUSTOMER' ? 'Mijoz' : 'Restoran'}: ${l.text}`);
  let body = '';
  for (const line of all.reverse()) {
    const next = body ? `${line}\n${body}` : line;
    if (head.length + next.length + 3 > CHAT_TEXT_MAX) break;
    body = next;
  }
  return body ? `${head}\n${body}` : (`${head}\n${all[0] ?? ''}`).slice(0, CHAT_TEXT_MAX);
}

export type ToDsResult = { result: 'DONE'; ticketId: string } | { result: 'NOT_FOUND' | 'UNAVAILABLE' | 'LIMIT' | 'CLOSED' };

/** Copies the conversation into the customer's support ticket (its open one for the same order, else a new one). Safe to repeat: the copy carries a fixed key. */
async function copyToDs(chatId: string, head: string, key: string): Promise<ToDsResult> {
  const c = await db.restaurantChat.findUniqueOrThrow({ where: { id: chatId },
    select: { customerId: true, orderId: true, order: { select: { code: true } }, restaurant: { select: { name: true } }, messages: { orderBy: { createdAt: 'asc' }, take: 300, select: { sender: true, text: true } } } });
  const message = transcript(`${head} (${c.restaurant.name}${c.order ? `, #${c.order.code}` : ''})`, c.messages);
  const t = await createAppTicket({ customerId: c.customerId!, orderId: c.orderId, message });
  if (t.result === 'CREATED') return { result: 'DONE', ticketId: t.ticketId };
  if (t.result !== 'ALREADY_OPEN') return { result: t.result === 'NOT_FOUND' ? 'NOT_FOUND' : t.result };
  const added = await addAppCustomerMessage({ customerId: c.customerId!, ticketId: t.ticketId, text: message, clientKey: `${key}-${chatId}` });
  if (added.result === 'SENT' || added.result === 'DUPLICATE') return { result: 'DONE', ticketId: t.ticketId };
  return { result: added.result === 'TOO_MANY' ? 'LIMIT' : 'CLOSED' };
}

/** "Bu taom haqida emas: DSga yuborish": the restaurant passes the conversation on; it leaves the restaurant's list and the customer goes on with DS. */
export async function moveToDs(restaurantId: string, chatId: string, reason: MoveReason): Promise<ToDsResult> {
  const c = await db.restaurantChat.findFirst({ where: { id: chatId, restaurantId, kind: 'FEEDBACK' }, select: { status: true, ticketId: true } });
  if (!c) return { result: 'NOT_FOUND' };
  if (c.status === 'MOVED' && c.ticketId) return { result: 'DONE', ticketId: c.ticketId };
  // Claimed first, so two phones cannot make two tickets; given back when DS could not take it.
  const { count } = await db.restaurantChat.updateMany({ where: { id: chatId, status: 'OPEN' }, data: { status: 'MOVED' } });
  if (count !== 1) return { result: 'CLOSED' };
  try {
    const r = await copyToDs(chatId, `Restoran yubordi: ${MOVE_REASONS[reason]}`, 'move');
    await db.restaurantChat.updateMany({ where: { id: chatId, status: 'MOVED' }, data: r.result === 'DONE' ? { ticketId: r.ticketId } : { status: 'OPEN' } });
    return r;
  } catch (err) {
    await db.restaurantChat.updateMany({ where: { id: chatId, status: 'MOVED', ticketId: null }, data: { status: 'OPEN' } });
    throw err;
  }
}

/** "Pulni qaytarishni so'rash": money is DS's business (owner answer 2). The conversation with the restaurant stays open. */
export async function askRefund(customerId: string, chatId: string): Promise<ToDsResult> {
  const c = await db.restaurantChat.findFirst({ where: { id: chatId, customerId, kind: 'FEEDBACK', orderId: { not: null } }, select: { status: true, ticketId: true } });
  if (!c) return { result: 'NOT_FOUND' };
  if (c.status === 'MOVED' && c.ticketId) return { result: 'DONE', ticketId: c.ticketId };
  return copyToDs(chatId, 'Pulni qaytarishni so‘rayman', 'refund');
}
