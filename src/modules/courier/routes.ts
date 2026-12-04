import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { db } from '../../lib/db.js';
import { courierAppEnabled } from '../../lib/features.js';
import { authenticateCourier, courierBearerToken, loginCourier, logoutCourier, type PublicCourier } from './auth.js';
import { loadCourierSettings } from './settings.js';

const loginSchema = z.object({ phone: z.string().min(1).max(40), password: z.string().min(1).max(200) }).strict();

type Session = { sessionId: string; expiresAt: Date; courier: PublicCourier };
const httpError = (statusCode: number, message: string): Error => Object.assign(new Error(message), { statusCode });

/** Preflight for every protected courier route. The courier returned here is the ONLY one routes may use. */
export async function requireCourierSession(request: FastifyRequest): Promise<Session> {
  const auth = await authenticateCourier(courierBearerToken(request.headers.authorization));
  if (auth.ok) return auth;
  throw httpError(auth.reason === 'COURIER_INACTIVE' ? 403 : 401, auth.reason);
}

/** DS Kuryer app API (/api/v1/courier), K0: sign-in only. Off (404) unless COURIER_APP_ENABLED=true. Orders come in K2/K3. */
export async function courierAppRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (_request, reply) => {
    if (!courierAppEnabled()) return reply.code(404).send({ error: 'NOT_FOUND' });
  });
  app.addHook('onSend', async (_request, reply, payload) => { reply.header('Cache-Control', 'no-store'); return payload; });

  app.post('/auth/login', async (request, reply) => {
    const body = loginSchema.parse(request.body);
    const r = await loginCourier({ phone: body.phone, password: body.password, ip: request.ip });
    if (r.result === 'OK') return reply.send({ accessToken: r.token, tokenType: 'Bearer', expiresAt: r.expiresAt.toISOString(), courier: r.courier });
    if (r.result === 'LOCKED') return reply.code(429).header('Retry-After', String(r.retryAfterSeconds)).send({ error: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: r.retryAfterSeconds });
    if (r.result === 'INACTIVE') return reply.code(403).send({ error: 'COURIER_INACTIVE' });
    return reply.code(401).send({ error: 'INVALID_CREDENTIALS' });
  });

  app.post('/auth/logout', async (request, reply) => {
    const s = await requireCourierSession(request);
    await logoutCourier(s.sessionId);
    return reply.code(204).send();
  });

  app.get('/auth/me', async request => {
    const s = await requireCourierSession(request);
    const [row, settings] = await Promise.all([
      db.courier.findUniqueOrThrow({ where: { id: s.courier.id }, select: { cashLimitSom: true } }),
      loadCourierSettings(),
    ]);
    return { courier: s.courier, cashLimitSom: row.cashLimitSom ?? settings.defaultCashLimitSom, session: { expiresAt: s.expiresAt.toISOString() } };
  });
}
