import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adminAppEnabled } from '../../lib/features.js';
import { requireAdminSession } from '../admin-auth/routes.js';
import { notifyAdmins } from '../admin-platform/service.js';
import { loadSurge, setSurge, SURGE_REASONS, SURGE_TERMS, type Surge } from './surge.js';

const surgeSchema = z.object({
  surge: z.object({ percent: z.number().int(), reason: z.enum(SURGE_REASONS), term: z.enum(SURGE_TERMS) }).strict().nullable(),
}).strict();

const WHY: Record<Surge['reason'], string> = { LOAD: 'ortiqcha yuklama', FUEL: 'yoqilg‘i tanqisligi', WEATHER: 'yomon ob-havo' };
const clock = (iso: string): string => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** DS Admin: the "Ortiqcha yuklama" switch (surge.ts). */
export async function adminSurgeRoutes(app: FastifyInstance): Promise<void> {
  if (!adminAppEnabled()) return;

  app.get('/delivery-surge', async request => {
    await requireAdminSession(request);
    return { surge: await loadSurge(), serverNow: new Date().toISOString() };
  });

  app.put('/delivery-surge', async (request, reply) => {
    const s = await requireAdminSession(request);
    const body = surgeSchema.parse(request.body);
    try {
      const r = await setSurge({ adminId: s.telegramUserId, surge: body.surge });
      if (r.changed) {
        await notifyAdmins(r.surge
          ? `📈 Kuryer narxi +${r.surge.percent}% (${WHY[r.surge.reason]}), ${r.surge.until ? `${clock(r.surge.until)} gacha` : 'o‘chirilmaguncha'} — DS Admin ilovasi.`
          : '📉 Kuryer narxi odatdagiga qaytdi — DS Admin ilovasi.');
      }
      return { surge: r.surge, serverNow: new Date().toISOString() };
    } catch (e) {
      if (e instanceof Error && e.message === 'ADMIN_RUXSAT_YOQ') return reply.code(403).send({ error: e.message });
      if (e instanceof Error && e.message === 'SOZLAMA_NOTOGRI') return reply.code(400).send({ error: e.message });
      throw e;
    }
  });
}
