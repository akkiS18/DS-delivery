import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { adminAppEnabled } from '../../lib/features.js';
import { db } from '../../lib/db.js';
import { requireAdminSession } from '../admin-auth/routes.js';
import { adminDisplayName } from '../admin-support/service.js';
import { requireRestaurantSession } from '../restaurant-auth/routes.js';
import { MOVE_REASONS, moveToDs, type MoveReason } from './feedback.js';
import { CHAT_TEXT_MAX, CHAT_TOPICS, chatThread, closeCall, listChats, noteChatApp, requestCall, sendToChat, sendToDs, supportPhone } from './service.js';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
export const clientKey = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
export const messageBody = z.object({ text: z.string().max(CHAT_TEXT_MAX + 200), clientKey }).strict();
const dsBody = messageBody.extend({ orderId: id.nullable().optional(), topic: z.enum(CHAT_TOPICS).optional() }).strict();
const phone = z.string().transform(p => p.replace(/[^\d+]/g, '')).pipe(z.string().regex(/^\+?\d{9,15}$/));
const callBody = z.object({ phone, orderId: id.nullable().optional(), clientKey }).strict();
const moveBody = z.object({ reason: z.enum(Object.keys(MOVE_REASONS) as [MoveReason, ...MoveReason[]]) }).strict();
const adminDsBody = messageBody.extend({ orderCode: z.string().regex(/^[A-Za-z0-9]{3,16}$/).optional() }).strict();
type Id = { Params: { id: string } };

/** SENT / DUPLICATE are success; NOT_FOUND is 404; too many unanswered messages 429; every other refusal is a 409 the app explains. */
export function respondChat(reply: FastifyReply, r: { result: string; chatId?: string }): unknown {
  if (r.result === 'SENT' || r.result === 'DUPLICATE') return reply.code(r.result === 'SENT' ? 201 : 200).send({ result: r.result, chatId: r.chatId });
  if (r.result === 'DONE') return { result: 'DONE' };
  return reply.code(r.result === 'NOT_FOUND' ? 404 : r.result === 'TOO_MANY' || r.result === 'LIMIT' ? 429 : 409).send({ error: r.result === 'NOT_FOUND' ? 'NOT_FOUND' : `CHAT_${r.result}` });
}

/** The restaurant's side. The restaurant id comes from the Bearer session only; bodies are strict. */
export async function restaurantChatRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onSend', async (_request, reply, payload) => { reply.header('Cache-Control', 'no-store'); return payload; });

  app.get('/chats', async request => {
    const s = await requireRestaurantSession(request);
    await noteChatApp(s.restaurant.id);
    const chats = await listChats({ as: 'RESTAURANT', restaurantId: s.restaurant.id });
    return { chats, unread: chats.reduce((n, c) => n + c.unread, 0), supportPhone: supportPhone() };
  });

  app.get<Id>('/chats/:id', async (request, reply) => {
    const s = await requireRestaurantSession(request);
    const t = await chatThread({ as: 'RESTAURANT', restaurantId: s.restaurant.id }, id.parse(request.params.id));
    return t ?? reply.code(404).send({ error: 'NOT_FOUND' });
  });

  // To DS support: general, or about one of the restaurant's own orders. Makes the conversation when it does not exist yet.
  app.post('/chats/ds', async (request, reply) => {
    const s = await requireRestaurantSession(request);
    const b = dsBody.parse(request.body);
    return respondChat(reply, await sendToDs(s.restaurant.id, b.orderId ?? null, { sender: 'RESTAURANT', actorId: s.sessionId, text: b.text, clientKey: b.clientKey, topic: b.topic ?? null }));
  });
  app.post('/chats/ds/call', async (request, reply) => {
    const s = await requireRestaurantSession(request);
    const b = callBody.parse(request.body);
    return respondChat(reply, await requestCall(s.restaurant.id, b.orderId ?? null, { phone: b.phone, actorId: s.sessionId, clientKey: b.clientKey }));
  });
  app.post<Id>('/chats/calls/:id/cancel', async (request, reply) => {
    const s = await requireRestaurantSession(request);
    return respondChat(reply, await closeCall({ as: 'RESTAURANT', restaurantId: s.restaurant.id }, id.parse(request.params.id), s.sessionId));
  });

  app.post<Id>('/chats/:id/messages', async (request, reply) => {
    const s = await requireRestaurantSession(request);
    const b = messageBody.parse(request.body);
    return respondChat(reply, await sendToChat({ as: 'RESTAURANT', restaurantId: s.restaurant.id }, id.parse(request.params.id), { sender: 'RESTAURANT', actorId: s.sessionId, ...b }));
  });
  // "Bu taom haqida emas: DSga yuborish". The answer does not name the customer's ticket.
  app.post<Id>('/chats/:id/to-ds', async (request, reply) => {
    const s = await requireRestaurantSession(request);
    const r = await moveToDs(s.restaurant.id, id.parse(request.params.id), moveBody.parse(request.body).reason);
    return respondChat(reply, { result: r.result });
  });
}

/** DS Admin: answers restaurants; reads (never answers) what customers and restaurants write to each other about the food. */
export async function adminRestaurantChatRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (_request, reply) => { if (!adminAppEnabled()) return reply.code(404).send({ error: 'NOT_FOUND' }); });
  app.addHook('onSend', async (_request, reply, payload) => { reply.header('Cache-Control', 'no-store'); return payload; });

  app.get('/restaurant-chats', async request => {
    await requireAdminSession(request);
    const q = z.object({ kind: z.enum(['DS', 'FEEDBACK']).default('DS') }).strict().parse(request.query);
    return { chats: await listChats({ as: 'ADMIN' }, { kind: q.kind, take: 100 }) };
  });
  app.get<Id>('/restaurant-chats/:id', async (request, reply) => {
    const s = await requireAdminSession(request);
    return await chatThread({ as: 'ADMIN', adminId: s.telegramUserId }, id.parse(request.params.id)) ?? reply.code(404).send({ error: 'NOT_FOUND' });
  });
  app.post<Id>('/restaurant-chats/:id/messages', async (request, reply) => {
    const s = await requireAdminSession(request);
    const b = messageBody.parse(request.body);
    return respondChat(reply, await sendToChat({ as: 'ADMIN' }, id.parse(request.params.id), { sender: 'ADMIN', actorId: s.telegramUserId, actorName: await adminDisplayName(s.telegramUserId), ...b }));
  });
  app.post<Id>('/restaurant-chats/calls/:id/done', async (request, reply) => {
    const s = await requireAdminSession(request);
    return respondChat(reply, await closeCall({ as: 'ADMIN' }, id.parse(request.params.id), s.telegramUserId));
  });
  // The administrator writes first: to the restaurant in general, or about one of its orders.
  app.post<Id>('/restaurants/:id/chat', async (request, reply) => {
    const s = await requireAdminSession(request);
    const restaurantId = id.parse(request.params.id);
    const b = adminDsBody.parse(request.body);
    const order = b.orderCode ? await db.order.findFirst({ where: { code: b.orderCode, restaurantId }, select: { id: true } }) : null;
    if (b.orderCode && !order) return reply.code(404).send({ error: 'NOT_FOUND' });
    return respondChat(reply, await sendToDs(restaurantId, order?.id ?? null, { sender: 'ADMIN', actorId: s.telegramUserId, actorName: await adminDisplayName(s.telegramUserId), text: b.text, clientKey: b.clientKey }));
  });
}
