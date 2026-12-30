import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { adminAppEnabled } from '../../lib/features.js';
import { requireAdminSession } from '../admin-auth/routes.js';
import { notifyAdmins } from '../admin-platform/service.js';
import { RECEIPT_TYPES } from '../refunds/receipts.js';
import {
  adminAssignCourier, adminMarkCourierLost, createCourier, lostAlertText, createZone, listAdminCourierDeliveries, listCouriers, listRestaurantPoints, previewQuote, previewWay,
  resetCourierPassword, setRestaurantPoint, setZonePrices, TRANSPORTS, updateCourier, updateZone, zoneBoard,
} from './admin.js';
import { COURIER_PHOTO_MAX_BYTES, courierPhotoUrl, deleteCourierPhoto, parsePhotoKind, setCourierPhoto } from './photos.js';
import {
  adminCourierAccount,
  courierMoneyOverview,
  moveCourierAccount,
  recordCashHandover,
  recordCourierPayout,
  settleTaxiFallbackExpense,
  switchAllRestaurantsToPlatformCards,
} from './ledger.js';
import { ACCOUNT_MOVE_MAX_SOM } from './ledger-rules.js';
import { loadKmTariff, setKmTariff } from './km-tariff.js';
import { loadCourierSettings, setCourierSettings } from './settings.js';
import { courierTestOrdersEnabled, createCourierTestOrder } from './test-order.js';
import { adminAddCourierStrike, adminRevokeCourierStrike, adminUnblockCourier, listCourierStrikes, strikeSummaryText } from './strikes.js';
import { adminDeliveryRoute, adminDeliveryStats } from './track.js';
import { adminCourierBoard } from './board.js';
import { STRIKE_KINDS } from './watchdog-rules.js';
import { escapeHtml } from '../legal/pages.js';

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const idParams = z.object({ id }).strict();
const photoParams = z.object({ id, kind: z.enum(['driver', 'vehicle']) }).strict();
const point = z.tuple([z.number(), z.number()]);
const limit = z.number().int().nullable();

const createCourierSchema = z.object({
  name: z.string().max(200),
  phone: z.string().max(40),
  transport: z.enum(TRANSPORTS),
  cashLimitSom: limit.optional(),
  vehicleModel: z.string().max(80).nullable().optional(),
  vehicleColor: z.string().max(60).nullable().optional(),
  vehiclePlate: z.string().max(32).nullable().optional(),
}).strict();
const updateCourierSchema = z.object({
  name: z.string().max(200).optional(),
  transport: z.enum(TRANSPORTS).optional(),
  cashLimitSom: limit.optional(),
  isActive: z.boolean().optional(),
  vehicleModel: z.string().max(80).nullable().optional(),
  vehicleColor: z.string().max(60).nullable().optional(),
  vehiclePlate: z.string().max(32).nullable().optional(),
}).strict();
const createZoneSchema = z.object({ name: z.string().max(200), points: z.array(point).max(301) }).strict();
const updateZoneSchema = z.object({ name: z.string().max(200).optional(), points: z.array(point).max(301).optional(), isActive: z.boolean().optional() }).strict();
const pricesSchema = z.object({ prices: z.array(z.object({ fromZoneId: id, toZoneId: id, priceSom: z.number().int().nullable() }).strict()).max(400) }).strict();
const settingsSchema = z.object({
  modeEnabled: z.boolean().optional(), taxiBackup: z.boolean().optional(), sharePercent: z.number().int().optional(),
  offerAt: z.enum(['ACCEPTED', 'READY']).optional(), defaultCashLimitSom: z.number().int().optional(),
}).strict();
const tariffSchema = z.object({
  enabled: z.boolean().optional(), insideSom: z.number().int().optional(), outsideSom: z.number().int().optional(), minSom: z.number().int().optional(),
  courierMaxM: z.number().int().optional(),
}).strict();
const pointSchema = z.object({ lat: z.number(), lng: z.number() }).strict().nullable();
const quoteQuery = z.object({ restaurantId: id, lat: z.coerce.number(), lng: z.coerce.number() }).strict();
const assignSchema = z.object({ courierId: id }).strict();
const lostSchema = z.object({ redispatch: z.boolean(), debtSom: z.number().int().min(0).max(100_000_000).nullable().optional(), note: z.string().max(300).nullable().optional() }).strict();
const strikeSchema = z.object({ kind: z.enum(STRIKE_KINDS), deliveryId: id.nullable().optional(), note: z.string().max(300).nullable().optional() }).strict();
const statsQuery = z.object({ days: z.coerce.number().int().min(1).max(365).optional() }).strict();
const handoverSchema = z.object({ amountSom: z.number().int().min(1).max(100_000_000), note: z.string().max(300).optional() }).strict();
const payoutSchema = z.object({ expectedSom: z.number().int().min(1).max(100_000_000), note: z.string().max(300).optional() }).strict();
const accountMoveSchema = z.object({ amountSom: z.number().int().min(1).max(ACCOUNT_MOVE_MAX_SOM), requestId: z.string().uuid(), note: z.string().max(300).optional() }).strict();
const settleFallbackSchema = z.object({ actualTaxiSom: z.number().int().min(0).max(1_000_000), note: z.string().max(300).optional() }).strict();
const testOrderSchema = z.object({
  paymentMethod: z.enum(['CARD', 'CASH']).default('CARD'),
  restaurantId: id.nullable().optional(),
  totalSom: z.number().int().min(1000).max(5_000_000).optional(),
  deliveryFeeSom: z.number().int().min(1000).max(200_000).nullable().optional(),
  addressText: z.string().max(200).nullable().optional(),
  courierId: id.nullable().optional(),
}).strict();

/** Service error codes -> HTTP answers the admin app shows. Anything else is a real failure (500). */
const KNOWN: Record<string, [number, string]> = {
  NOM_NOTOGRI: [400, 'NAME_INVALID'], TELEFON_NOTOGRI: [400, 'PHONE_INVALID'], TRANSPORT_NOTOGRI: [400, 'TRANSPORT_INVALID'],
  NAQD_LIMIT_NOTOGRI: [400, 'CASH_LIMIT_INVALID'], SOZLAMA_NOTOGRI: [400, 'SETTING_INVALID'], ULUSH_NOTOGRI: [400, 'SHARE_INVALID'],
  KURYER_BOR: [409, 'COURIER_EXISTS'], ZONA_SHAKLI_NOTOGRI: [400, 'ZONE_SHAPE_INVALID'], ZONA_USTMA_UST: [409, 'ZONE_OVERLAP'],
  ZONA_NOMI_BOR: [409, 'ZONE_NAME_EXISTS'], NARXLAR_SONI_NOTOGRI: [400, 'PRICES_INVALID'], NARX_TAKRORLANDI: [400, 'PRICE_DUPLICATE'],
  NARX_NOTOGRI: [400, 'PRICE_INVALID'], MARKAZ_YOQ: [409, 'NO_CENTRE'], ZONA_TOPILMADI: [404, 'ZONE_NOT_FOUND'], NUQTA_NOTOGRI: [400, 'POINT_INVALID'],
  ADMIN_RUXSAT_YOQ: [403, 'FORBIDDEN'],
  YETKAZISH_TOPILMADI: [404, 'DELIVERY_NOT_FOUND'], KURYER_TOPILMADI: [404, 'COURIER_NOT_FOUND'],
  KURYER_FAOL_EMAS: [409, 'COURIER_INACTIVE'], ALMASHTIRIB_BOLMAYDI: [409, 'CANNOT_REASSIGN'],
  SUMMA_NOTOGRI: [400, 'AMOUNT_INVALID'], SUMMA_ORTIQCHA: [409, 'AMOUNT_EXCEEDS_HELD'],
  HISOBDA_YETARLI_EMAS: [409, 'BALANCE_TOO_LOW'], SOROV_NOTOGRI: [400, 'REQUEST_ID_INVALID'], SOROV_BAND: [409, 'REQUEST_ID_USED'],
  TOLOV_YOQ: [409, 'NOTHING_DUE'], SUMMA_OZGARDI: [409, 'AMOUNT_CHANGED'],
  ADMIN_IZOH_NOTOGRI: [400, 'NOTE_INVALID'], PLATFORMA_KARTASI_YOQ: [409, 'NO_POOL_CARD'],
  TAKSI_XARAJAT_TOPILMADI: [404, 'FALLBACK_NOT_FOUND'],
  PRODDA_MUMKIN_EMAS: [403, 'PRODUCTION_FORBIDDEN'], RESTORAN_TOPILMADI: [404, 'RESTAURANT_NOT_FOUND'],
  VEHICLE_INFO_INVALID: [400, 'VEHICLE_INFO_INVALID'], RASM_NOTOGRI: [400, 'IMAGE_INVALID'],
  KURYER_BLOKLANGAN: [409, 'COURIER_BLOCKED'], YOQOLDI_BOLMAYDI: [409, 'CANNOT_MARK_LOST'], YETKAZISH_ESKIRGAN: [409, 'DELIVERY_STALE'],
  STRIKE_TURI_NOTOGRI: [400, 'STRIKE_KIND_INVALID'], STRIKE_TOPILMADI: [404, 'STRIKE_NOT_FOUND'],
};
function known(reply: FastifyReply, e: unknown): FastifyReply | null {
  const m = e instanceof Error ? e.message : '';
  const hit = KNOWN[m];
  if (!hit) return null;
  const extra = e as { reason?: string; zoneName?: string; payoutSom?: number };
  return reply.code(hit[0]).send({
    error: hit[1],
    ...(extra.reason ? { reason: extra.reason } : {}),
    ...(extra.zoneName ? { zoneName: extra.zoneName } : {}),
    ...(extra.payoutSom !== undefined ? { payoutSom: extra.payoutSom } : {}),
  });
}
async function guarded<T>(reply: FastifyReply, run: () => Promise<T>): Promise<T | FastifyReply> {
  try { return await run(); } catch (e) { const r = known(reply, e); if (r) return r; throw e; }
}

/**
 * DS Admin app, DS Kuryer K0: couriers, zones, the price table, restaurant points and the courier settings. Off (404) with the rest of the
 * admin API unless ADMIN_APP_ENABLED=true. A generated courier password is in the answer exactly once, never logged and never sent to the chat.
 */
export async function adminCourierRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (_request, reply) => {
    if (!adminAppEnabled()) return reply.code(404).send({ error: 'NOT_FOUND' });
  });
  app.addHook('onSend', async (_request, reply, payload) => { reply.header('Cache-Control', 'no-store'); return payload; });

  app.get('/couriers', async request => {
    const s = await requireAdminSession(request);
    return { couriers: await listCouriers(s.telegramUserId), testOrdersEnabled: courierTestOrdersEnabled() };
  });

  app.post('/couriers', async (request, reply) => {
    const s = await requireAdminSession(request);
    const body = createCourierSchema.parse(request.body);
    return guarded(reply, async () => {
      const r = await createCourier({ adminId: s.telegramUserId, ...body });
      await notifyAdmins(`🛵 Kuryer qo‘shildi: ${r.name} (${r.phone}) — DS Admin ilovasi.`);
      return reply.code(201).send({ ok: true, id: r.id, name: r.name, phone: r.phone, password: r.password });
    });
  });

  app.patch('/couriers/:id', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: courierId } = idParams.parse(request.params);
    const patch = updateCourierSchema.parse(request.body);
    return guarded(reply, async () => {
      const r = await updateCourier({ adminId: s.telegramUserId, courierId, patch });
      if (!r) return reply.code(404).send({ error: 'NOT_FOUND' });
      return { courier: r };
    });
  });

  app.post('/couriers/:id/password', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: courierId } = idParams.parse(request.params);
    const r = await resetCourierPassword({ adminId: s.telegramUserId, courierId });
    if (!r) return reply.code(404).send({ error: 'NOT_FOUND' });
    await notifyAdmins(`🔑 Kuryer ${r.name}: paroli yangilandi, barcha qurilmalar chiqarildi — DS Admin ilovasi.`);
    return { ok: true, name: r.name, phone: r.phone, password: r.password };
  });

  // Courier photos (driver portrait + vehicle photo): compressed to <= 65 KB WebP before DB storage.
  app.addContentTypeParser([...RECEIPT_TYPES], { parseAs: 'buffer', bodyLimit: COURIER_PHOTO_MAX_BYTES }, (_request, body, done) => done(null, body));
  app.put('/couriers/:id/photo/:kind', {
    bodyLimit: COURIER_PHOTO_MAX_BYTES,
    onRequest: async request => { await requireAdminSession(request); },
  }, async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: courierId, kind: rawKind } = photoParams.parse(request.params);
    const kind = parsePhotoKind(rawKind)!;
    return guarded(reply, async () => {
      const r = await setCourierPhoto({ adminId: s.telegramUserId, courierId, kind, bytes: request.body as Buffer });
      if (!r) return reply.code(404).send({ error: 'NOT_FOUND' });
      return { ok: true, version: r.version, photoUrl: courierPhotoUrl(courierId, rawKind, r.version) };
    });
  });

  app.delete('/couriers/:id/photo/:kind', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: courierId, kind: rawKind } = photoParams.parse(request.params);
    const kind = parsePhotoKind(rawKind)!;
    return guarded(reply, async () => {
      const ok = await deleteCourierPhoto({ adminId: s.telegramUserId, courierId, kind });
      if (!ok) return reply.code(404).send({ error: 'NOT_FOUND' });
      return { ok: true };
    });
  });

  app.get('/courier-zones', async request => {
    const s = await requireAdminSession(request);
    return zoneBoard(s.telegramUserId);
  });

  app.post('/courier-zones', async (request, reply) => {
    const s = await requireAdminSession(request);
    const body = createZoneSchema.parse(request.body);
    return guarded(reply, async () => reply.code(201).send({ zone: await createZone({ adminId: s.telegramUserId, name: body.name, points: body.points }) }));
  });

  app.put('/courier-zones/prices', async (request, reply) => {
    const s = await requireAdminSession(request);
    const body = pricesSchema.parse(request.body);
    return guarded(reply, async () => ({ ok: true, ...(await setZonePrices({ adminId: s.telegramUserId, prices: body.prices })) }));
  });

  app.get('/courier-zones/quote', async (request, reply) => {
    const s = await requireAdminSession(request);
    const q = quoteQuery.parse(request.query);
    return guarded(reply, async () => {
      const quote = await previewQuote({ adminId: s.telegramUserId, restaurantId: q.restaurantId, lat: q.lat, lng: q.lng });
      if (!quote) return reply.code(404).send({ error: 'NOT_FOUND' });
      return { quote, ...await previewWay({ adminId: s.telegramUserId, restaurantId: q.restaurantId, lat: q.lat, lng: q.lng }) };
    });
  });

  app.patch('/courier-zones/:id', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: zoneId } = idParams.parse(request.params);
    const patch = updateZoneSchema.parse(request.body);
    return guarded(reply, async () => {
      const zone = await updateZone({ adminId: s.telegramUserId, zoneId, patch });
      if (!zone) return reply.code(404).send({ error: 'NOT_FOUND' });
      return { zone };
    });
  });

  app.get('/courier-points', async request => {
    const s = await requireAdminSession(request);
    return { restaurants: await listRestaurantPoints(s.telegramUserId) };
  });

  app.put('/courier-points/:id', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: restaurantId } = idParams.parse(request.params);
    const body = pointSchema.parse(request.body);
    return guarded(reply, async () => {
      const r = await setRestaurantPoint({ adminId: s.telegramUserId, restaurantId, point: body });
      if (!r) return reply.code(404).send({ error: 'NOT_FOUND' });
      return { restaurant: r };
    });
  });

  app.get('/courier-settings', async request => {
    await requireAdminSession(request);
    return { settings: await loadCourierSettings() };
  });

  app.put('/courier-settings', async (request, reply) => {
    const s = await requireAdminSession(request);
    const patch = settingsSchema.parse(request.body);
    return guarded(reply, async () => {
      const r = await setCourierSettings({ adminId: s.telegramUserId, patch });
      if (r.changed.includes('modeEnabled')) await notifyAdmins(r.settings.modeEnabled ? '🛵 Kuryer rejimi YOQILDI — DS Admin ilovasi.' : '🛵 Kuryer rejimi o‘chirildi — DS Admin ilovasi.');
      if (r.changed.includes('taxiBackup')) await notifyAdmins(r.settings.taxiBackup ? '🚕 Taksi zaxira yoqildi — DS Admin ilovasi.' : '🚕 Taksi zaxira o‘chirildi — DS Admin ilovasi.');
      return r;
    });
  });

  // The delivery price by kilometres (km-tariff.ts): one tariff for couriers and the taxi.
  app.get('/km-tariff', async request => {
    await requireAdminSession(request);
    return { tariff: await loadKmTariff() };
  });

  app.put('/km-tariff', async (request, reply) => {
    const s = await requireAdminSession(request);
    const patch = tariffSchema.parse(request.body);
    return guarded(reply, async () => {
      const r = await setKmTariff({ adminId: s.telegramUserId, patch });
      const t = r.tariff;
      if (r.changed.includes('enabled')) await notifyAdmins(t.enabled ? '📏 Km bo‘yicha yetkazish narxi YOQILDI — DS Admin ilovasi.' : '📏 Km bo‘yicha yetkazish narxi o‘chirildi — DS Admin ilovasi.');
      else if (r.changed.length) await notifyAdmins(`📏 Yetkazish narxi o‘zgardi: markazda ${t.insideSom}, tashqarida ${t.outsideSom} so‘m/km, eng kami ${t.minSom} so‘m — DS Admin ilovasi.`);
      return r;
    });
  });

  app.get('/courier-deliveries', async request => {
    const s = await requireAdminSession(request);
    return { deliveries: await listAdminCourierDeliveries(s.telegramUserId), testOrdersEnabled: courierTestOrdersEnabled() };
  });

  app.post('/courier-test-orders', async (request, reply) => {
    const s = await requireAdminSession(request);
    const body = testOrderSchema.parse(request.body ?? {});
    return guarded(reply, async () => {
      const r = await createCourierTestOrder({ adminId: s.telegramUserId, ...body });
      await notifyAdmins(
        `🧪 SINOV kuryer buyurtmasi #${r.orderCode} (${r.restaurantName}, ${r.paymentMethod === 'CASH' ? 'naqd' : 'karta'})` +
          (r.offeredToName ? ` → ${r.offeredToName}` : '') +
          ' — DS Admin ilovasi.',
      );
      return reply.code(201).send(r);
    });
  });

  app.post('/courier-deliveries/:id/assign', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: deliveryId } = idParams.parse(request.params);
    const body = assignSchema.parse(request.body);
    return guarded(reply, async () => {
      const r = await adminAssignCourier({ adminId: s.telegramUserId, deliveryId, courierId: body.courierId });
      if (r.changed) await notifyAdmins(`🛵 Buyurtma #${r.orderCode} kuryerga biriktirildi: ${r.courierName} — DS Admin ilovasi.`);
      return r;
    });
  });

  // K8: the courier vanished with the order (see adminMarkCourierLost).
  app.post('/courier-deliveries/:id/lost', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: deliveryId } = idParams.parse(request.params);
    const body = lostSchema.parse(request.body);
    return guarded(reply, async () => {
      const r = await adminMarkCourierLost({ adminId: s.telegramUserId, deliveryId, redispatch: body.redispatch, debtSom: body.debtSom ?? null, note: body.note ?? null });
      if (r.changed) await notifyAdmins(`${lostAlertText(r)} — DS Admin ilovasi.`);
      return r;
    });
  });

  app.get('/courier-deliveries/:id/route', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: deliveryId } = idParams.parse(request.params);
    return guarded(reply, () => adminDeliveryRoute(s.telegramUserId, deliveryId));
  });

  // K8: the couriers map + list (where, what he carries, his account, DS's share he owes).
  app.get('/courier-board', async request => {
    const s = await requireAdminSession(request);
    return adminCourierBoard(s.telegramUserId);
  });

  app.get('/courier-stats', async request => {
    const s = await requireAdminSession(request);
    const q = statsQuery.parse(request.query);
    return adminDeliveryStats(s.telegramUserId, q.days ?? 30);
  });

  app.get('/couriers/:id/strikes', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: courierId } = idParams.parse(request.params);
    return guarded(reply, () => listCourierStrikes(s.telegramUserId, courierId));
  });

  app.post('/couriers/:id/strikes', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: courierId } = idParams.parse(request.params);
    const body = strikeSchema.parse(request.body);
    return guarded(reply, async () => {
      const r = await adminAddCourierStrike({ adminId: s.telegramUserId, courierId, kind: body.kind, deliveryId: body.deliveryId ?? null, note: body.note ?? null });
      if (r.created) {
        const c = await listCouriers(s.telegramUserId).then(list => list.find(x => x.id === courierId));
        await notifyAdmins(`⚠️ Kuryerga ogohlantirish: ${escapeHtml(c?.name ?? courierId)} — ${strikeSummaryText(r)} (DS Admin ilovasi).`);
      }
      return { created: r.created, activeStrikes: r.activeStrikes, level: r.level, blockedUntil: r.blockedUntil?.toISOString() ?? null };
    });
  });

  app.post('/courier-strikes/:id/revoke', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: strikeId } = idParams.parse(request.params);
    return guarded(reply, () => adminRevokeCourierStrike({ adminId: s.telegramUserId, strikeId }));
  });

  app.post('/couriers/:id/unblock', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: courierId } = idParams.parse(request.params);
    return guarded(reply, () => adminUnblockCourier({ adminId: s.telegramUserId, courierId }));
  });

  app.get('/courier-money', async request => {
    const s = await requireAdminSession(request);
    return courierMoneyOverview(s.telegramUserId);
  });

  app.get('/courier-money/:id/account', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: courierId } = idParams.parse(request.params);
    return guarded(reply, () => adminCourierAccount(s.telegramUserId, courierId));
  });

  // One account per courier (owner 2026-12-30): any sum in, any sum up to the balance out. /handover and /payout below stay for the installed admin app.
  for (const [path, move] of [['topup', 'TOPUP'], ['withdraw', 'WITHDRAW']] as const) {
    app.post(`/courier-money/:id/${path}`, async (request, reply) => {
      const s = await requireAdminSession(request);
      const { id: courierId } = idParams.parse(request.params);
      const body = accountMoveSchema.parse(request.body);
      return guarded(reply, async () => {
        const r = await moveCourierAccount({ adminId: s.telegramUserId, courierId, move, amountSom: body.amountSom, requestId: body.requestId, note: body.note });
        const sum = (n: number) => `${n.toLocaleString('ru-RU')} so‘m`;
        if (r.changed) {
          const what = move === 'TOPUP' ? `💵 Kuryer hisobi to‘ldirildi: ${escapeHtml(r.courierName)} +${sum(r.amountSom)}` : `💳 Kuryer hisobidan pul berildi: ${escapeHtml(r.courierName)} −${sum(r.amountSom)}`;
          await notifyAdmins(`${what}. Hisobida: ${sum(r.balanceAfter.balanceSom)} (DS Admin ilovasi).`).catch(() => undefined);
        }
        return r;
      });
    });
  }

  app.post('/courier-money/:id/handover', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: courierId } = idParams.parse(request.params);
    const body = handoverSchema.parse(request.body);
    return guarded(reply, async () => {
      const r = await recordCashHandover({ adminId: s.telegramUserId, courierId, amountSom: body.amountSom, note: body.note });
      await notifyAdmins(`💵 Naqd qabul qilindi: ${r.courierName} — ${r.amountSom} so‘m (DS Admin ilovasi).`);
      return r;
    });
  });

  app.post('/courier-money/:id/payout', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id: courierId } = idParams.parse(request.params);
    const body = payoutSchema.parse(request.body);
    return guarded(reply, async () => {
      const r = await recordCourierPayout({ adminId: s.telegramUserId, courierId, expectedSom: body.expectedSom, note: body.note });
      await notifyAdmins(`💳 Kuryerga to‘landi: ${r.courierName} — ${r.payoutSom} so‘m (DS Admin ilovasi).`);
      return r;
    });
  });

  app.post('/courier-taxi-fallbacks/:id/settle', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { id } = idParams.parse(request.params);
    const body = settleFallbackSchema.parse(request.body);
    return guarded(reply, () => settleTaxiFallbackExpense({ adminId: s.telegramUserId, id, actualTaxiSom: body.actualTaxiSom, note: body.note }));
  });

  app.post('/courier-settings/platform-cards', async (request, reply) => {
    const s = await requireAdminSession(request);
    return guarded(reply, async () => {
      const r = await switchAllRestaurantsToPlatformCards({ adminId: s.telegramUserId });
      await notifyAdmins(`💳 Platforma kartalari: ${r.switched.length} ta restoran o‘tkazildi, ${r.skipped.length} tasi kutmoqda (DS Admin ilovasi).`);
      return r;
    });
  });
}
