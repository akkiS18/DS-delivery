import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { adminAppEnabled } from '../../lib/features.js';
import { requireAdminSession } from '../admin-auth/routes.js';
import type { PaymentEngineV3 } from '../payment/engine.js';
import { REJECT_REASONS } from '../restaurant/acceptance.js';
import { AddressChangeError, changeAddress, previewAddressChange } from '../courier/address-change.js';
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

const placeBody = z.object({ lat: z.number(), lng: z.number(), arrived: z.boolean() }).strict();
const addressBody = placeBody.extend({ expectedSom: z.number().int().min(0).max(5_000_000), note: z.string().trim().max(120).optional() }).strict();
const ADDRESS_ERRORS: Record<string, [number, string]> = {
  NUQTA_NOTOGRI: [400, 'POINT_INVALID'], BUYURTMA_TOPILMADI: [404, 'NOT_FOUND'], MANZIL_OZGARMAYDI: [409, 'ADDRESS_LOCKED'],
  HAQ_KARTADA_TOLANGAN: [409, 'FEE_ON_CARD'], HALI_YOLGA_CHIQMAGAN: [409, 'NOT_ON_WAY'], YANGI_NARX_YOQ: [409, 'NO_PRICE'], NARX_OZGARDI: [409, 'PRICE_CHANGED'],
};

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

  // "Manzil o'zgardi" for a taxi (the operator has no map) or a DS courier: the administrator marks the place, the server names the price.
  const address = async <T>(reply: FastifyReply, run: () => Promise<T>): Promise<T | FastifyReply> => {
    try { return await run(); }
    catch (e) {
      const hit = e instanceof Error ? ADDRESS_ERRORS[e.message] : undefined;
      if (!hit) throw e;
      return reply.code(hit[0]).send({ error: hit[1], ...(e instanceof AddressChangeError && e.currentSom !== undefined ? { currentSom: e.currentSom } : {}) });
    }
  };
  app.post('/orders/:code/address/preview', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { code } = codeParams.parse(request.params);
    const body = placeBody.parse(request.body);
    return address(reply, () => previewAddressChange({ actor: { kind: 'ADMIN', adminTelegramId: s.telegramUserId, code }, ...body }));
  });
  app.post('/orders/:code/address', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { code } = codeParams.parse(request.params);
    const body = addressBody.parse(request.body);
    return address(reply, () => changeAddress({ actor: { kind: 'ADMIN', adminTelegramId: s.telegramUserId, code }, ...body }));
  });
}
