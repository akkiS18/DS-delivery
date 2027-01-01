import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adminAppEnabled } from '../../lib/features.js';
import { requireAdminSession } from '../admin-auth/routes.js';
import { NO_CONTACT, restaurantContacts } from '../admin-money/contacts.js';
import { notifyAdmins } from '../admin-platform/service.js';
import { setPayoutCard } from './payout-card.js';
import { parseOptionalDateRange } from '../admin-today/history-query.js';
import { MAX_DAYS, isDateKey, markPayoutPaid, payoutDayDetail, payoutMarkers, payoutReport, unmarkPayoutPaid } from './service.js';

const listQuery = z.object({
  days: z.coerce.number().int().min(1).max(MAX_DAYS).default(7),
  from: z.string().max(20).optional(),
  to: z.string().max(20).optional(),
}).strict();
const paidSchema = z.object({ expectedSom: z.number().int().min(1).max(2_000_000_000), note: z.string().max(1000).optional() }).strict();
const unpaidSchema = z.object({ note: z.string().max(1000) }).strict();
const cardParams = z.object({ restaurantId: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/) }).strict();
// The number itself (16 digits, Luhn) is checked by setPayoutCard.
const cardSchema = z.object({ number: z.string().max(40) }).strict();
const dayParams = z.object({
  date: z.string().refine(isDateKey),
  restaurantId: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
}).strict();

/** DS Admin app, A5a: the daily payout report. Read only: it tells the administrator what to transfer to each restaurant, it never moves money. */
export async function adminPayoutsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (_request, reply) => {
    if (!adminAppEnabled()) return reply.code(404).send({ error: 'NOT_FOUND' });
  });
  app.addHook('onSend', async (_request, reply, payload) => { reply.header('Cache-Control', 'no-store'); return payload; });

  app.get('/payouts', async request => {
    await requireAdminSession(request);
    const q = listQuery.parse(request.query);
    const range = parseOptionalDateRange(q.from, q.to) ?? undefined;
    const report = await payoutReport(q.days, new Date(), undefined, range);
    const [contacts, markers] = await Promise.all([
      restaurantContacts(report.days.flatMap(d => d.restaurants.map(r => r.restaurantId))),
      payoutMarkers(report.days.flatMap(d => d.restaurants.filter(r => r.paid).map(r => ({ date: d.date, restaurantId: r.restaurantId })))),
    ]);
    return {
      ...report,
      days: report.days.map(d => ({ ...d, restaurants: d.restaurants.map(r => ({
        ...r, ...(contacts.get(r.restaurantId) ?? NO_CONTACT), paid: r.paid && { ...r.paid, byName: markers.get(`${d.date}|${r.restaurantId}`) ?? null },
      })) })),
    };
  });

  app.get('/payouts/:date/:restaurantId', async (request, reply) => {
    await requireAdminSession(request);
    const p = dayParams.parse(request.params);
    const d = await payoutDayDetail(p.date, p.restaurantId);
    if (!d) return reply.code(404).send({ error: 'NOT_FOUND' });
    const [contacts, markers] = await Promise.all([restaurantContacts([d.restaurantId]), payoutMarkers(d.paid ? [d] : [])]);
    return { ...d, ...(contacts.get(d.restaurantId) ?? NO_CONTACT), paid: d.paid && { ...d.paid, byName: markers.get(`${d.date}|${d.restaurantId}`) ?? null } };
  });

  // "I transferred it": remembers the amount for that day so it is not paid twice. The platform never moves money.
  app.post('/payouts/:date/:restaurantId/paid', async (request, reply) => {
    const s = await requireAdminSession(request);
    const p = dayParams.parse(request.params);
    const body = paidSchema.parse(request.body);
    try {
      const r = await markPayoutPaid({ adminId: s.telegramUserId, date: p.date, restaurantId: p.restaurantId, expectedSom: body.expectedSom, note: body.note });
      if (r.result === 'NOT_FOUND') return reply.code(404).send({ error: 'NOT_FOUND' });
      if (r.result === 'FUTURE_DAY') return reply.code(400).send({ error: 'FUTURE_DAY' });
      if (r.result === 'NOTHING_DUE') return reply.code(409).send({ error: 'NOTHING_TO_PAY' });
      if (r.result === 'ALREADY_PAID') return reply.code(409).send({ error: 'ALREADY_PAID' });
      if (r.result === 'CHANGED') return reply.code(409).send({ error: 'CHANGED', amountSom: r.payableSom });
      await notifyAdmins(`💸 To‘lov hisobi: ${p.date} kuni uchun restoranga o‘tkazma belgilandi — DS Admin ilovasi.`);
      return { ok: true, amountSom: r.amountSom };
    } catch (e) {
      if (e instanceof Error && e.message === 'ADMIN_IZOH_NOTOGRI') return reply.code(400).send({ error: 'NOTE_INVALID', message: 'Izoh 300 belgidan oshmasin.' });
      throw e;
    }
  });

  // Attaches (or replaces) the card the administrator transfers to. Both administrators hear about a change: a wrong card sends money to a stranger.
  app.post('/payout-cards/:restaurantId', async (request, reply) => {
    const s = await requireAdminSession(request);
    const { restaurantId } = cardParams.parse(request.params);
    const body = cardSchema.parse(request.body);
    const r = await setPayoutCard({ adminId: s.telegramUserId, restaurantId, number: body.number });
    if (r.result === 'NOT_FOUND') return reply.code(404).send({ error: 'NOT_FOUND' });
    if (r.result === 'CARD_NUMBER_INVALID') return reply.code(400).send({ error: 'CARD_NUMBER_INVALID' });
    if (r.result === 'SET') await notifyAdmins(`💳 Restoranga pul o‘tkazish kartasi belgilandi: ***${r.last4} — DS Admin ilovasi.`);
    return { ok: true, number: r.number };
  });

  app.post('/payouts/:date/:restaurantId/unpaid', async (request, reply) => {
    const s = await requireAdminSession(request);
    const p = dayParams.parse(request.params);
    const body = unpaidSchema.parse(request.body);
    try {
      const r = await unmarkPayoutPaid({ adminId: s.telegramUserId, date: p.date, restaurantId: p.restaurantId, note: body.note });
      if (r.result === 'NOT_PAID') return reply.code(409).send({ error: 'CHANGED' });
      await notifyAdmins(`↩️ To‘lov hisobi: ${p.date} kuni uchun o‘tkazma belgisi bekor qilindi — DS Admin ilovasi.`);
      return { ok: true };
    } catch (e) {
      if (e instanceof Error && e.message === 'ADMIN_IZOH_NOTOGRI') return reply.code(400).send({ error: 'NOTE_INVALID', message: 'Izoh 10–300 belgi bo‘lsin.' });
      throw e;
    }
  });
}
