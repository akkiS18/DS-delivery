import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adminAppEnabled } from '../../lib/features.js';
import { requireAdminSession } from '../admin-auth/routes.js';
import { restaurantMenu } from '../miniapp/views.js';
import type { PaymentEngineV3 } from '../payment/engine.js';
import { cancelPrepared, createForCustomer, createSchema, preparedForAdmin, quoteForAdmin, quoteSchema } from './service.js';

const idParams = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }).strict();

/** DS Admin "Yangi buyurtma". Refusals of the checkout itself (closed, price moved, cash limit...) are CheckoutErrors with their usual codes. */
export async function adminNewOrderRoutes(app: FastifyInstance, engine: PaymentEngineV3): Promise<void> {
  app.addHook('onRequest', async (_request, reply) => {
    if (!adminAppEnabled()) return reply.code(404).send({ error: 'NOT_FOUND' });
  });
  app.addHook('onSend', async (_request, reply, payload) => { reply.header('Cache-Control', 'no-store'); return payload; });

  /** The same menu the customer sees now: prices are the restaurant's own, isAvailable = can be ordered at this minute. */
  app.get('/new-order/menu/:id', async (request, reply) => {
    await requireAdminSession(request);
    return await restaurantMenu(idParams.parse(request.params).id) ?? reply.code(404).send({ error: 'NOT_FOUND' });
  });
  app.post('/new-order/quote', async request => {
    const s = await requireAdminSession(request);
    return quoteForAdmin(s.telegramUserId, quoteSchema.parse(request.body));
  });
  app.post('/new-order', async (request, reply) => {
    const s = await requireAdminSession(request);
    return reply.code(201).send(await createForCustomer(engine, s.telegramUserId, createSchema.parse(request.body)));
  });
  app.get('/new-order/prepared', async request => {
    const s = await requireAdminSession(request);
    return { prepared: await preparedForAdmin(s.telegramUserId) };
  });
  app.post('/new-order/prepared/:id/cancel', async (request, reply) => {
    const s = await requireAdminSession(request);
    const r = await cancelPrepared(s.telegramUserId, idParams.parse(request.params).id);
    return r === 'CANCELLED' ? { ok: true } : reply.code(r === 'NOT_FOUND' ? 404 : 409).send({ error: r });
  });
}
