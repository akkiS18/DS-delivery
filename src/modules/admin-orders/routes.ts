import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adminAppEnabled } from '../../lib/features.js';
import { requireAdminSession } from '../admin-auth/routes.js';
import type { PaymentEngineV3 } from '../payment/engine.js';
import { REJECT_REASONS } from '../restaurant/acceptance.js';
import { ADMIN_ACTION_REASONS, ADMIN_ORDER_ACTIONS } from './actions.js';
import { adminOrderAction } from './service.js';

const codeParams = z.object({ code: z.string().regex(/^[A-Za-z0-9]{3,16}$/) }).strict();
const idField = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const actBody = z.object({
  action: z.enum(ADMIN_ORDER_ACTIONS),
  expectedStatus: z.string().regex(/^[A-Z_]{3,40}$/),
  reason: z.enum(ADMIN_ACTION_REASONS),
  note: z.string().trim().max(300).optional(),
  rejectReason: z.enum(REJECT_REASONS).optional(),
  courierId: idField.optional(),
  taxiCompanyId: idField.optional(),
  deliveryFeeSom: z.number().int().min(0).max(500_000).optional(),
}).strict();

/** DS Admin "Boshqarish": the administrator presses a restaurant's or taxi company's order button for them (owner decision 2026-12-16). */
export async function adminOrderRoutes(app: FastifyInstance, engine: PaymentEngineV3): Promise<void> {
  app.addHook('onRequest', async (_request, reply) => {
    if (!adminAppEnabled()) return reply.code(404).send({ error: 'NOT_FOUND' });
  });
  app.addHook('onSend', async (_request, reply, payload) => { reply.header('Cache-Control', 'no-store'); return payload; });

  app.post('/orders/:code/act', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { code } = codeParams.parse(request.params);
    const body = actBody.parse(request.body);
    const r = await adminOrderAction(engine, { adminTelegramId: s.telegramUserId, code, ...body });
    if (r.ok) return { ok: true, status: r.status };
    return reply.code(r.httpStatus).send({ error: r.error, ...(r.status ? { status: r.status } : {}) });
  });
}
