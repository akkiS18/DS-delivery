import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { db } from '../../lib/db.js';
import { courierAppEnabled } from '../../lib/features.js';
import { authenticateCourier, courierBearerToken, loginCourier, logoutCourier, type PublicCourier } from './auth.js';
import {
  acceptCourierOffer,
  completeCourierDelivery,
  declineCourierOffer,
  getCourierState,
  markCourierArrived,
  markCourierPickedUp,
  reportCourierNoShow,
  setCourierDuty,
  updateCourierLocation,
} from './runtime.js';
import { changeAddress, previewAddressChange } from './address-change.js';
import { courierAccount } from './ledger.js';
import { askCourierHelp, COURIER_HELP_REASONS } from './help.js';
import { loadCourierSettings } from './settings.js';
import { noteMockLocation, recordCourierTrack } from './track.js';
import { TRACK_BATCH_MAX } from './track-stats.js';
import { activeLandmarks } from '../landmarks/service.js';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const idParams = z.object({ id }).strict();
const loginSchema = z.object({ phone: z.string().min(1).max(40), password: z.string().min(1).max(200) }).strict();
// K8: `mock` = the phone says the fix comes from a mock (fake) location app.
// `ageMs` = how long ago the phone measured the point (its own stopwatch, not its clock); `gpsOn` = location is switched on and allowed.
const ageMs = z.number().int().min(0).max(30 * 86_400_000).optional();
export const locationSchema = z.object({ lat: z.number(), lng: z.number(), heading: z.number().min(0).max(360).nullable().optional(), mock: z.boolean().optional(), ageMs, gpsOn: z.boolean().optional() }).strict();
const optionalLocationSchema = z.object({ lat: z.number().optional(), lng: z.number().optional(), mock: z.boolean().optional(), ageMs }).strict();
// `code` = the restaurant's digits, not used since 2026-12-30; an installed app that still had the question open may send them.
const pickedUpSchema = optionalLocationSchema.extend({ code: z.string().regex(/^[0-9]{3}$/).optional() }).strict();
const newPlaceSchema = z.object({ lat: z.number(), lng: z.number() }).strict();
const newAddressSchema = newPlaceSchema.extend({ expectedSom: z.number().int().min(0).max(5_000_000), note: z.string().trim().max(120).optional() }).strict();
const helpSchema = z.object({ reason: z.enum(COURIER_HELP_REASONS) }).strict();
const trackSchema = z.object({
  points: z.array(z.object({
    lat: z.number(), lng: z.number(), at: z.number().int(),
    accuracy: z.number().min(0).max(100_000).nullable().optional(),
    speed: z.number().min(0).max(200).nullable().optional(),
    heading: z.number().min(0).max(360).nullable().optional(),
    mock: z.boolean().optional(),
  }).strict()).max(TRACK_BATCH_MAX),
}).strict();
const dutySchema = z.object({ online: z.boolean(), lat: z.number().optional(), lng: z.number().optional(), ageMs }).strict();

type Session = { sessionId: string; expiresAt: Date; courier: PublicCourier };
const httpError = (statusCode: number, message: string): Error => Object.assign(new Error(message), { statusCode });

/** Preflight for every protected courier route. The courier returned here is the ONLY one routes may use. */
export async function requireCourierSession(request: FastifyRequest): Promise<Session> {
  const auth = await authenticateCourier(courierBearerToken(request.headers.authorization));
  if (auth.ok) return auth;
  throw httpError(auth.reason === 'COURIER_INACTIVE' ? 403 : 401, auth.reason);
}

const KNOWN: Record<string, [number, string, string]> = {
  NUQTA_ESKIRGAN: [409, 'POINT_STALE', 'GPS joylashuvingiz eskirgan. Ochiq joyga chiqib, qayta bosing.'],
  NUQTA_NOTOGRI: [400, 'POINT_INVALID', 'GPS joylashuv aniqlanmadi. Joylashuvni yoqing va qayta urinib ko‘ring.'],
  KURYER_TOPILMADI: [404, 'NOT_FOUND', 'Kuryer topilmadi.'],
  TAKLIF_TOPILMADI: [404, 'OFFER_NOT_FOUND', 'Taklif topilmadi.'],
  YETKAZISH_TOPILMADI: [404, 'DELIVERY_NOT_FOUND', 'Buyurtma topilmadi.'],
  KURYER_RUXSAT_YOQ: [403, 'FORBIDDEN', 'Bu amalga ruxsat yo‘q.'],
  TAKLIF_ESKIRGAN: [409, 'OFFER_STALE', 'Taklif muddati tugagan yoki allaqachon yopilgan.'],
  YETKAZISH_ESKIRGAN: [409, 'DELIVERY_STALE', 'Buyurtma holati o‘zgargan. Ro‘yxatni yangilang.'],
  IKKI_BUYURTMA_CHEKLOVI: [409, 'BATCH_LIMIT_EXCEEDED', 'Bir vaqtda faqat bitta restorandan va bir yo‘ldagi 2 tagacha buyurtma olish mumkin.'],
  NAQD_LIMIT_OSHDI: [409, 'CASH_LIMIT_EXCEEDED', 'Qo‘lingizdagi naqd pul limitdan oshgan. Avval adminga topshiring.'],
  AVVAL_TAOMNI_OLING: [409, 'PICKUP_REQUIRED', 'Avval „Taomni oldim“ni bosing.'],
  BUYURTMA_HALI_TAYYOR_EMAS: [409, 'ORDER_NOT_READY', 'Taom hali tayyor emas. Restoran „Tayyor“ni belgilagandan keyin topshiring.'],
  BUYURTMA_BEKOR_QILINGAN: [409, 'ORDER_CANCELLED', 'Buyurtma bekor qilingan.'],
  QAYTARISH_JARAYONIDA: [409, 'REFUND_OPEN', 'Bu buyurtma bo‘yicha pulni qaytarish jarayoni bor.'],
  TOLOV_TASDIQLANMAGAN: [409, 'PAYMENT_NOT_CLEARED', 'Buyurtma to‘lovi tasdiqlanmagan.'],
  AVVAL_YETIB_BORING: [409, 'NOT_ARRIVED', 'Avval mijoz manziliga yetib borib „Manzilga yetdim“ni bosing.'],
  KUTISH_VAQTI_TUGAMADI: [409, 'WAIT_NOT_OVER', 'Mijozni kamida 10 daqiqa kutish kerak.'],
  MANZILDAN_UZOQ: [409, 'TOO_FAR', 'Siz mijoz manzilidan 300 metrdan uzoqdasiz. Manzil yonida qayta bosing.'],
  MANZIL_OZGARMAYDI: [409, 'ADDRESS_LOCKED', 'Bu buyurtmaning manzilini endi o‘zgartirib bo‘lmaydi.'],
  HAQ_KARTADA_TOLANGAN: [409, 'FEE_ON_CARD', 'Yo‘l haqi kartadan to‘langan. Manzilni o‘zgartirish uchun admin bilan bog‘laning.'],
  YANGI_NARX_YOQ: [409, 'NO_PRICE', 'Bu joyga narx hisoblab bo‘lmadi. Yo‘lga yaqinroq belgilang yoki admin bilan bog‘laning.'],
  NARX_OZGARDI: [409, 'PRICE_CHANGED', 'Narx o‘zgardi. Yangi narxni mijozga ayting.'],
  KURYER_BLOKLANGAN: [409, 'COURIER_BLOCKED', 'Siz vaqtincha bloklangansiz. Admin bilan bog‘laning.'],
};

function known(reply: FastifyReply, e: unknown): FastifyReply | null {
  const m = e instanceof Error ? e.message : '';
  const hit = KNOWN[m];
  if (!hit) return null;
  const extra = e as { remainingSeconds?: number; distanceM?: number; blockedUntil?: string; currentSom?: number };
  return reply.code(hit[0]).send({
    error: hit[1],
    message: hit[2],
    ...(extra.blockedUntil !== undefined ? { blockedUntil: extra.blockedUntil } : {}),
    ...(extra.remainingSeconds !== undefined ? { remainingSeconds: extra.remainingSeconds } : {}),
    ...(extra.distanceM !== undefined ? { distanceM: extra.distanceM } : {}),
    ...(extra.currentSom !== undefined ? { currentSom: extra.currentSom } : {}),
  });
}

async function guarded<T>(reply: FastifyReply, run: () => Promise<T>): Promise<T | FastifyReply> {
  try {
    return await run();
  } catch (e) {
    const r = known(reply, e);
    if (r) return r;
    throw e;
  }
}

/** DS Kuryer app API (/api/v1/courier). Off (404) unless COURIER_APP_ENABLED=true. */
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

  app.get('/state', async (request, reply) => {
    const s = await requireCourierSession(request);
    return guarded(reply, () => getCourierState(s.courier.id));
  });

  // The account's history; the balance itself also comes with /state.
  app.get('/account', async request => {
    const s = await requireCourierSession(request);
    return courierAccount(s.courier.id);
  });

  app.get('/landmarks', async request => {
    await requireCourierSession(request);
    const landmarks = await activeLandmarks();
    return { landmarks };
  });

  app.post('/duty', async (request, reply) => {
    const s = await requireCourierSession(request);
    const body = dutySchema.parse(request.body);
    return guarded(reply, () => setCourierDuty({ courierId: s.courier.id, online: body.online, lat: body.lat, lng: body.lng, ageMs: body.ageMs }));
  });

  app.post('/location', async (request, reply) => {
    const s = await requireCourierSession(request);
    const body = locationSchema.parse(request.body);
    return guarded(reply, () => updateCourierLocation({ courierId: s.courier.id, lat: body.lat, lng: body.lng, heading: body.heading ?? null, mock: body.mock, ageMs: body.ageMs, gpsOn: body.gpsOn }));
  });

  // K8: GPS points of the active delivery (route statistics). The phone keeps them while offline and sends them when the network is back.
  app.post('/track', { bodyLimit: 256 * 1024 }, async (request, reply) => {
    const s = await requireCourierSession(request);
    const body = trackSchema.parse(request.body);
    return guarded(reply, () => recordCourierTrack({ courierId: s.courier.id, points: body.points }));
  });

  app.post('/offers/:id/accept', async (request, reply) => {
    const s = await requireCourierSession(request);
    const { id: offerId } = idParams.parse(request.params);
    const body = request.body === undefined || request.body === null ? {} : optionalLocationSchema.parse(request.body);
    return guarded(reply, () => acceptCourierOffer({ courierId: s.courier.id, offerId, lat: body.lat, lng: body.lng, ageMs: body.ageMs }));
  });

  app.post('/offers/:id/decline', async (request, reply) => {
    const s = await requireCourierSession(request);
    const { id: offerId } = idParams.parse(request.params);
    return guarded(reply, () => declineCourierOffer({ courierId: s.courier.id, offerId }));
  });

  app.post('/deliveries/:id/picked-up', async (request, reply) => {
    const s = await requireCourierSession(request);
    const { id: deliveryId } = idParams.parse(request.params);
    const body = request.body === undefined || request.body === null ? {} : pickedUpSchema.parse(request.body);
    if (body.mock === true) await noteMockLocation({ courierId: s.courier.id, deliveryIds: [deliveryId] }).catch(() => undefined);
    return guarded(reply, () => markCourierPickedUp({ courierId: s.courier.id, deliveryId, lat: body.lat, lng: body.lng, ageMs: body.ageMs }));
  });

  app.post('/deliveries/:id/arrived', async (request, reply) => {
    const s = await requireCourierSession(request);
    const { id: deliveryId } = idParams.parse(request.params);
    const body = locationSchema.parse(request.body);
    if (body.mock === true) await noteMockLocation({ courierId: s.courier.id, deliveryIds: [deliveryId] }).catch(() => undefined);
    return guarded(reply, () => markCourierArrived({ courierId: s.courier.id, deliveryId, lat: body.lat, lng: body.lng, ageMs: body.ageMs }));
  });

  app.post('/deliveries/:id/delivered', async (request, reply) => {
    const s = await requireCourierSession(request);
    const { id: deliveryId } = idParams.parse(request.params);
    const body = locationSchema.parse(request.body);
    return guarded(reply, () => completeCourierDelivery({ courierId: s.courier.id, deliveryId, lat: body.lat, lng: body.lng, mock: body.mock, ageMs: body.ageMs }));
  });

  // "Manzil o'zgardi": the courier marks the place, the server names the price (address-change.ts).
  app.post('/deliveries/:id/address/preview', async (request, reply) => {
    const s = await requireCourierSession(request);
    const { id: deliveryId } = idParams.parse(request.params);
    const body = newPlaceSchema.parse(request.body);
    return guarded(reply, () => previewAddressChange({ actor: { kind: 'COURIER', courierId: s.courier.id, deliveryId }, ...body }));
  });

  app.post('/deliveries/:id/address', async (request, reply) => {
    const s = await requireCourierSession(request);
    const { id: deliveryId } = idParams.parse(request.params);
    const body = newAddressSchema.parse(request.body);
    return guarded(reply, () => changeAddress({ actor: { kind: 'COURIER', courierId: s.courier.id, deliveryId }, ...body }));
  });

  // "Yordam": tells the administrators what went wrong; changes nothing in the order (help.ts).
  app.post('/deliveries/:id/help', async (request, reply) => {
    const s = await requireCourierSession(request);
    const { id: deliveryId } = idParams.parse(request.params);
    const body = helpSchema.parse(request.body);
    return guarded(reply, () => askCourierHelp({ courierId: s.courier.id, deliveryId, reason: body.reason }));
  });

  app.post('/deliveries/:id/no-show', async (request, reply) => {
    const s = await requireCourierSession(request);
    const { id: deliveryId } = idParams.parse(request.params);
    const body = locationSchema.parse(request.body);
    if (body.mock === true) await noteMockLocation({ courierId: s.courier.id, deliveryIds: [deliveryId] }).catch(() => undefined);
    return guarded(reply, () => reportCourierNoShow({ courierId: s.courier.id, deliveryId, lat: body.lat, lng: body.lng, ageMs: body.ageMs }));
  });
}
