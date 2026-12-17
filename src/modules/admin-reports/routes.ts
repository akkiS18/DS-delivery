import type { FastifyInstance } from 'fastify';
import { adminAppEnabled } from '../../lib/features.js';
import { requireAdminSession } from '../admin-auth/routes.js';
import { parseReportQuery } from './query.js';
import { exportReportCsv, loadReport } from './service.js';

/** DS Admin B2/B5: period reports and Excel-compatible CSV export. Read-only, 404 unless ADMIN_APP_ENABLED=true. */
export async function adminReportsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (_request, reply) => {
    if (!adminAppEnabled()) return reply.code(404).send({ error: 'NOT_FOUND' });
  });
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.get('/reports', async request => {
    await requireAdminSession(request);
    const q = parseReportQuery((request.query ?? {}) as Record<string, unknown>);
    return loadReport(q);
  });

  app.get('/reports/export.csv', async (request, reply) => {
    await requireAdminSession(request);
    const q = parseReportQuery((request.query ?? {}) as Record<string, unknown>);
    const { filename, csv } = await exportReportCsv(q);
    return reply
      .type('text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .send(csv);
  });
}
